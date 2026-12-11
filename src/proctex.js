// GPU-baked procedural PBR textures (colour / normal / AO-rough-metal), read back into
// ordinary 8-bit textures so they mip-map, filter anisotropically and cost nothing per frame.
import * as THREE from 'three';

const COMMON = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform int uMode;
uniform float uNormalStrength;
uniform float uMetal;
uniform sampler2D uInput;
uniform vec2 uSize;     // physical size (m) where relevant
uniform float uSeed;

vec4 mod289(vec4 x){return x - floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+10.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314*r;}
vec2 fade(vec2 t){return t*t*t*(t*(t*6.0-15.0)+10.0);}
float pnoise(vec2 P, vec2 rep){
  vec4 Pi = floor(P.xyxy) + vec4(0.0,0.0,1.0,1.0);
  vec4 Pf = fract(P.xyxy) - vec4(0.0,0.0,1.0,1.0);
  Pi = mod(Pi, rep.xyxy);
  Pi = mod289(Pi);
  vec4 ix = Pi.xzxz; vec4 iy = Pi.yyww; vec4 fx = Pf.xzxz; vec4 fy = Pf.yyww;
  vec4 i = permute(permute(ix)+iy);
  vec4 gx = fract(i*(1.0/41.0))*2.0-1.0;
  vec4 gy = abs(gx)-0.5;
  vec4 tx = floor(gx+0.5);
  gx = gx - tx;
  vec2 g00=vec2(gx.x,gy.x), g10=vec2(gx.y,gy.y), g01=vec2(gx.z,gy.z), g11=vec2(gx.w,gy.w);
  vec4 norm = taylorInvSqrt(vec4(dot(g00,g00),dot(g01,g01),dot(g10,g10),dot(g11,g11)));
  g00*=norm.x; g01*=norm.y; g10*=norm.z; g11*=norm.w;
  float n00=dot(g00,vec2(fx.x,fy.x)), n10=dot(g10,vec2(fx.y,fy.y));
  float n01=dot(g01,vec2(fx.z,fy.z)), n11=dot(g11,vec2(fx.w,fy.w));
  vec2 f=fade(Pf.xy);
  vec2 nx=mix(vec2(n00,n01),vec2(n10,n11),f.x);
  return 2.3*mix(nx.x,nx.y,f.y);
}
float noise(vec2 p){ return pnoise(p, vec2(289.0)); }
float pfbm(vec2 p, vec2 per, int oct){
  float a=0.5, s=0.0;
  for(int i=0;i<9;i++){ if(i>=oct) break; s+=a*pnoise(p,per); p*=2.0; per*=2.0; a*=0.5; }
  return s;
}
float fbm(vec2 p, int oct){
  float a=0.5, s=0.0;
  mat2 r = mat2(0.8,-0.6,0.6,0.8);
  for(int i=0;i<9;i++){ if(i>=oct) break; s+=a*noise(p); p=r*p*2.03+11.7; a*=0.5; }
  return s;
}
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 toSRGB(vec3 c){ c=clamp(c,0.0,1.0); return mix(c*12.92, 1.055*pow(c,vec3(1.0/2.4))-0.055, step(0.0031308,c)); }
vec3 fromSRGB(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045,c)); }
// periodic voronoi: returns (F1, F2, cell id hash)
vec3 pvoronoi(vec2 p, vec2 per){
  vec2 ip = floor(p), fp = fract(p);
  float f1=8.0, f2=8.0, id=0.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g = vec2(float(i),float(j));
    vec2 c = mod(ip+g, per);
    vec2 o = hash22(c + uSeed);
    vec2 r = g + o - fp;
    float d = dot(r,r);
    if(d<f1){ f2=f1; f1=d; id=hash12(c*1.37+uSeed); } else if(d<f2){ f2=d; }
  }
  return vec3(sqrt(f1), sqrt(f2), id);
}
`;

const MAIN = /* glsl */ `
void main(){
  vec3 c; float h, r, ao;
  surface(vUv, c, h, r, ao);
  if(uMode==0){ gl_FragColor = vec4(toSRGB(c),1.0); }
  else if(uMode==1){
    vec2 e = 1.0/uRes;
    vec3 c2; float hx, hy, r2, ao2;
    surface(vUv+vec2(e.x,0.0), c2, hx, r2, ao2);
    surface(vUv+vec2(0.0,e.y), c2, hy, r2, ao2);
    vec3 n = normalize(vec3((h-hx)*uNormalStrength, (h-hy)*uNormalStrength, 1.0));
    gl_FragColor = vec4(n*0.5+0.5, 1.0);
  } else {
    gl_FragColor = vec4(ao, r, uMetal, 1.0);
  }
}
`;

export const SURFACES = {
  // White/grey polished marble floor, 4x4 tiles per texture, each tile from a different slab.
  floorMarble: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 t = uv*4.0; vec2 cell = floor(t); vec2 f = fract(t);
    float rnd = hash12(cell+uSeed);
    vec2 p = f*vec2(1.6) + rnd*31.0;
    vec2 q = vec2(fbm(p*1.2,5), fbm(p*1.2+5.2,5));
    vec2 w = p + q*1.6;
    float n = fbm(w*1.4, 6);
    // main veins (ridged, warped)
    float v1 = abs(fbm(w*0.7+vec2(rnd*7.0), 6));
    float vein = (1.0 - smoothstep(0.0, 0.02 + 0.03*smoothstep(0.2,0.7,fbm(p*2.0+1.0,3)), v1)) * smoothstep(-0.3, 0.3, fbm(p*0.8+4.0, 3));
    float v2 = abs(fbm(w*1.9+3.1, 5));
    float hair = (1.0 - smoothstep(0.0, 0.008, v2)) * smoothstep(0.0, 0.4, fbm(p*1.3+9.0,3));
    float cloud = fbm(p*3.0+q, 6);
    vec3 base = mix(vec3(0.60,0.595,0.58), vec3(0.78,0.77,0.75), smoothstep(-0.4,0.5,cloud));
    base *= 0.94 + 0.08*rnd;
    base = mix(base, vec3(0.62,0.62,0.63), smoothstep(0.25,0.8,n)*0.35);
    col = mix(base, vec3(0.36,0.355,0.35), vein*0.7);
    col = mix(col, vec3(0.52,0.51,0.49), hair*0.4);
    col = mix(col, vec3(0.70,0.62,0.48), smoothstep(0.55,0.9,fbm(w*0.6+9.0,4))*0.25);
    // grout
    vec2 d = min(f, 1.0-f) * 0.9; // metres (tile 0.9m)
    float g = min(d.x,d.y);
    float grout = 1.0 - smoothstep(0.0012, 0.0026, g);
    col = mix(col, vec3(0.50,0.49,0.47), grout);
    h = 0.5 - grout*0.5 + (rnd-0.5)*0.02 - vein*0.01;
    r = mix(0.06 + 0.06*smoothstep(-0.3,0.6,fbm(p*6.0,4)) + vein*0.05, 0.75, grout);
    ao = 1.0 - grout*0.4;
  }`,
  // Verde antico style green marble: dark serpentine with pale veins & breccia.
  greenMarble: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 per = vec2(2.0);
    vec2 p = uv*per;
    vec2 q = vec2(pfbm(p*1.0, per, 5), pfbm(p+vec2(1.7,9.2), per, 5));
    vec2 w = p + q*0.9;
    float n = pfbm(w*1.5, per*1.5, 7);
    float n2 = pfbm(w*4.0+5.0, per*4.0, 5);
    // network of fine, irregular veins (thin ridges of warped noise)
    float v1 = abs(pfbm(w*2.0+q, per*2.0, 6));
    float v2 = abs(pfbm(w*5.0-q*2.0+3.3, per*5.0, 5));
    float vein = (1.0 - smoothstep(0.0, 0.022, v1)) * smoothstep(-0.2, 0.4, pfbm(p*0.5+7.0, per*0.5, 3));
    float hair = (1.0 - smoothstep(0.0, 0.012, v2)) * 0.6;
    vec3 dark = vec3(0.008,0.022,0.016);
    vec3 mid = vec3(0.022,0.060,0.042);
    vec3 jade = vec3(0.06,0.13,0.09);
    col = mix(dark, mid, smoothstep(-0.45,0.35,n));
    col = mix(col, jade, smoothstep(0.25,0.7,n2)*0.55);
    col = mix(col, dark*0.6, smoothstep(0.35,0.75,-n)*0.6);
    col = mix(col, vec3(0.42,0.50,0.44), vein*0.6);
    col = mix(col, vec3(0.22,0.30,0.25), hair*0.5);
    h = 0.5 - vein*0.01;
    r = 0.06 + 0.04*smoothstep(0.0,0.6,pfbm(p*5.0, per*5.0, 3));
    ao = 1.0;
  }`,
  // Large field rug with border. uSize = rug size in metres.
  rug: /* glsl */ `
  float petals(vec2 p, float R, float n, float sharp){
    float a = atan(p.y,p.x); float d = length(p);
    float rr = R*(0.55+0.45*pow(abs(cos(a*n*0.5)), sharp));
    return 1.0 - smoothstep(rr-0.003, rr+0.003, d);
  }
  float leaf(vec2 p, vec2 c, float ang, float L, float W){
    p -= c; float cs=cos(ang), sn=sin(ang); p = vec2(cs*p.x+sn*p.y, -sn*p.x+cs*p.y);
    p.x /= L; p.y /= W*(1.0-0.6*abs(p.x));
    return 1.0 - smoothstep(0.85, 1.0, length(p));
  }
  float ring(vec2 p, float r, float w){ return 1.0 - smoothstep(w*0.5, w*0.5+0.003, abs(length(p)-r)); }
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 P = uv*uSize; // metres
    vec2 E = min(P, uSize-P); float e = min(E.x,E.y);
    vec3 crimson = vec3(0.115,0.007,0.013);
    vec3 crimsonL = vec3(0.19,0.018,0.022);
    vec3 wine = vec3(0.075,0.006,0.012);
    vec3 cream = vec3(0.42,0.33,0.21);
    vec3 gold = vec3(0.36,0.22,0.07);
    vec3 navy = vec3(0.03,0.035,0.065);
    vec3 green = vec3(0.07,0.09,0.05);
    float carve = 0.0;
    col = crimson;
    float tone = fbm(P*0.9, 4);
    if(e < 0.07){ col = wine; }
    else if(e < 0.085){ col = gold; carve = 0.8; }
    else if(e < 0.12){ col = navy; }
    else if(e < 0.13){ col = cream*0.8; carve = 0.6; }
    else if(e < 0.52){
      // main border: running vine with alternating rosettes & palmettes
      float s = (E.x < E.y) ? P.y : P.x;
      float acr = e - 0.325;
      col = mix(wine, crimson, 0.55);
      float cell = 0.42;
      float k = mod(s, cell) - cell*0.5;
      float idx = floor(s/cell);
      vec2 bp = vec2(k, acr);
      float vine = 1.0 - smoothstep(0.004, 0.008, abs(acr - 0.11*sin(s/cell*3.14159)));
      col = mix(col, gold*0.9, vine);
      if(mod(idx,2.0)<1.0){
        float r1 = petals(bp, 0.12, 8.0, 0.8);
        float r2 = petals(bp, 0.075, 8.0, 0.8);
        float r3 = petals(bp, 0.035, 5.0, 1.0);
        col = mix(col, cream, r1); col = mix(col, crimsonL, r2); col = mix(col, navy, r3);
        carve = r1*0.7;
      } else {
        float pal = petals(bp*vec2(1.0,0.8)+vec2(0.0,0.02), 0.1, 6.0, 2.0);
        col = mix(col, green*1.3, pal); col = mix(col, gold, petals(bp, 0.04, 6.0, 1.0));
        carve = pal*0.6;
      }
      float lf = max(leaf(bp, vec2(0.12,-0.06), 0.6, 0.06, 0.02), leaf(bp, vec2(-0.12,0.06), 0.6, 0.06, 0.02));
      col = mix(col, green*1.4, lf*0.85);
    }
    else if(e < 0.53){ col = cream*0.8; carve = 0.6; }
    else if(e < 0.58){ col = navy; }
    else if(e < 0.595){ col = gold; carve = 0.8; }
    else {
      // field: dense herati-style lattice (small lozenges, rosettes and curved leaves)
      vec2 cs = vec2(0.30, 0.34);
      vec2 g = P / cs; vec2 gi = floor(g); vec2 gf = (fract(g) - 0.5)*cs;
      float alt = mod(gi.x+gi.y, 2.0);
      float lz = abs(gf.x)/cs.x + abs(gf.y)/cs.y; // lozenge distance
      float lattice = 1.0 - smoothstep(0.012, 0.03, abs(lz - 0.42)*cs.x);
      col = mix(crimson, crimsonL, 0.35 + 0.35*tone);
      col = mix(col, wine, lattice*0.9);
      float ro = petals(gf, alt>0.5 ? 0.055 : 0.042, alt>0.5 ? 8.0 : 6.0, 0.9);
      float ro2 = petals(gf, 0.022, 5.0, 1.0);
      float lv = 0.0;
      for(int i=0;i<4;i++){
        float a = float(i)*1.5708 + 0.785;
        vec2 c = vec2(cos(a), sin(a))*0.085;
        lv = max(lv, leaf(gf, c, a+0.9, 0.05, 0.016));
      }
      // corner blossoms at lattice nodes
      vec2 nd = (fract(g+0.5)-0.5)*cs;
      float nb = petals(nd, 0.028, 4.0, 1.0);
      col = mix(col, green*1.25, lv*0.8);
      col = mix(col, alt>0.5 ? cream : gold, ro);
      col = mix(col, alt>0.5 ? crimsonL*1.2 : navy, ro2);
      col = mix(col, cream*0.85, nb*0.9);
      carve = max(max(ro, lv*0.7), nb*0.6) + lattice*0.25;
      // subtle central medallion zone: slightly darker field with a large ring
      vec2 c = P - uSize*0.5;
      float md = length(c*vec2(1.0, uSize.x/uSize.y*0.9));
      col = mix(col, col*0.82, (1.0 - smoothstep(1.4, 1.6, md))*0.6);
      float rg = ring(c*vec2(1.0, uSize.x/uSize.y*0.9), 1.5, 0.03);
      col = mix(col, gold, rg*0.35);
    }
    // abrash (dye-lot banding), wear & pile glints
    col *= 0.88 + 0.16*smoothstep(-0.5,0.5,fbm(vec2(P.x*0.15, P.y*1.6)+3.0, 3));
    col *= 0.95 + 0.08*tone;
    col *= 0.96 + 0.06*hash12(floor(P*300.0));
    h = 0.5 + carve*0.35 + 0.05*fbm(P*40.0,2);
    if(e < 0.012) h -= 0.3;
    r = 0.9;
    ao = 1.0 - (1.0-smoothstep(0.0,0.02,e))*0.5;
  }`,
  // Stair runner: u across width, v along length (tiles). uSize = (width, repeatLength)
  runner: /* glsl */ `
  float rosette(vec2 p, float R, float petals){
    float a = atan(p.y,p.x); float d = length(p);
    float rr = R*(0.62+0.38*abs(cos(a*petals*0.5)));
    return 1.0 - smoothstep(rr-0.003, rr+0.003, d);
  }
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 P = uv*uSize;
    float e = min(P.x, uSize.x-P.x);
    vec3 crimson = vec3(0.16,0.011,0.017);
    vec3 wine = vec3(0.07,0.006,0.012);
    vec3 gold = vec3(0.36,0.22,0.07);
    vec3 cream = vec3(0.42,0.33,0.21);
    col = crimson; float carve=0.0;
    if(e<0.035) { col = wine; }
    else if(e<0.05) { col = gold; carve=1.0; }
    else if(e<0.16) {
      col = wine*1.3;
      float s = mod(P.y, 0.25)-0.125;
      float ro = rosette(vec2(e-0.105, s), 0.045, 6.0);
      col = mix(col, gold, ro); carve = ro;
    }
    else if(e<0.175) { col = cream; carve=0.7; }
    else {
      float s = mod(P.y, 0.5)-0.25;
      float xx = P.x - uSize.x*0.5;
      float ro = rosette(vec2(mod(xx+0.25,0.5)-0.25, s), 0.06, 8.0);
      float dm = 1.0 - smoothstep(0.006,0.012, abs(abs(mod(xx+0.25,0.5)-0.25)+abs(s)-0.2));
      col = mix(crimson, wine, dm*0.7);
      col = mix(col, cream*0.9, ro*0.8);
      carve = ro*0.6 + dm*0.2;
    }
    col *= 0.93 + 0.1*pfbm(uv*vec2(4.0,8.0), vec2(4.0,8.0), 4);
    h = 0.5 + carve*0.3 + 0.05*pfbm(uv*vec2(64.0,128.0), vec2(64.0,128.0), 2);
    r = 0.9; ao = 1.0;
  }`,
  // Cream + sage damask derived from the jacquard scan (uInput = luminance source).
  damask: /* glsl */ `
  // Tone-on-tone damask: half-drop repeat of an ogee medallion with palmette, leaves and scrolls.
  // 1 uv = 0.5 m; repeat 0.25 m wide x 0.33 m tall. Motif woven in satin (glossier), ground in matte twill.
  float ell(vec2 p, vec2 c, float a, vec2 r){ p -= c; float cs=cos(a), sn=sin(a); p = vec2(cs*p.x+sn*p.y, -sn*p.x+cs*p.y); return length(p/r); }
  float motif(vec2 q){
    vec2 m = vec2(abs(q.x), q.y);
    float v = 0.0;
    // continuous ogee lattice shared with neighbouring repeats (pinched top/bottom, wide at mid-height)
    float edge = 0.47*pow(0.5+0.5*cos(6.2831*q.y), 0.75);
    v = max(v, 1.0 - smoothstep(0.012, 0.02, abs(m.x - edge)));
    // fleuron where the lattice pinches
    float yy = 0.5 - abs(q.y);
    v = max(v, 1.0-smoothstep(0.9,1.0, ell(vec2(m.x, yy), vec2(0.0,0.06), 0.0, vec2(0.035,0.07))));
    v = max(v, 1.0-smoothstep(0.9,1.0, ell(vec2(m.x, yy), vec2(0.06,0.03), 0.9, vec2(0.05,0.018))));
    // central palmette: fan of petals on a stem
    for(int i=0;i<5;i++){
      float fi = float(i);
      float a = 0.15 + 0.32*fi;
      vec2 c = vec2(0.0,-0.05) + vec2(sin(a), cos(a))*0.10;
      v = max(v, 1.0-smoothstep(0.85,1.0, ell(m, c, -a, vec2(0.022, 0.065))));
    }
    v = max(v, 1.0-smoothstep(0.85,1.0, ell(m, vec2(0.0,0.10), 0.0, vec2(0.022,0.075))));
    v = max(v, 1.0-smoothstep(0.85,1.0, ell(m, vec2(0.0,-0.07), 0.0, vec2(0.05,0.035))));
    v = max(v, step(m.x,0.008)*step(-0.30,q.y)*step(q.y,-0.07));
    // pair of curling leaves at the foot of the stem
    float leafc = ell(m, vec2(0.09,-0.22), 0.8, vec2(0.08,0.024));
    v = max(v, 1.0-smoothstep(0.85,1.0,leafc));
    float curl = abs(length(m-vec2(0.17,-0.12))-0.035);
    v = max(v, (1.0-smoothstep(0.006,0.011,curl))*step(-0.14,q.y));
    return clamp(v,0.0,1.0);
  }
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 rep = vec2(2.0, 1.5);
    vec2 g = uv*rep;
    vec2 q = fract(g) - 0.5;
    q.y *= 1.0;
    float m = motif(q);
    // soften edges by supersampling a little
    float e = 0.004;
    m = (m + motif(q+vec2(e,0.0)) + motif(q-vec2(e,0.0)) + motif(q+vec2(0.0,e)) + motif(q-vec2(0.0,e)))/5.0;
    // weave: twill for ground, long satin floats for motif
    vec2 px = uv*uRes;
    float twill = fract((px.x + px.y)*0.25);
    twill = smoothstep(0.0,0.5,twill)*smoothstep(1.0,0.5,twill);
    float satin = 0.5+0.5*sin(px.x*0.8 + 0.6*sin(px.y*0.4));
    float weave = mix(twill, satin, m);
    vec3 ground = vec3(0.60,0.52,0.38);
    vec3 motifC = vec3(0.72,0.62,0.44);
    vec3 outline = vec3(0.38,0.30,0.19);
    col = mix(ground, motifC, m);
    // darker contour where motif meets ground (woven outline thread)
    col = mix(col, outline, 0.55*m*(1.0-m)*4.0);
    col *= 0.92 + 0.12*weave;
    col *= 0.96 + 0.08*fbm(uv*vec2(7.0,5.0),3);
    h = m*0.55 + weave*0.2;
    r = mix(0.82, 0.48, m);
    ao = 1.0 - 0.15*(1.0-weave)*(1.0-m);
  }`,
  // Blue & white porcelain (sometsuke). u around, v up (0..1 of vase height).
  porcelain: /* glsl */ `
  float pet(vec2 p, float R, float n, float ph){
    float a = atan(p.y,p.x)+ph; float d = length(p);
    float rr = R*(0.62+0.38*pow(abs(cos(a*n*0.5)),0.7));
    return d/rr;
  }
  float lineAt(float d, float w){ return 1.0 - smoothstep(w*0.5, w*0.5+0.0025, abs(d)); }
  float leafD(vec2 p, vec2 c, float ang, float L, float W){
    p -= c; float cs=cos(ang), sn=sin(ang); p = vec2(cs*p.x+sn*p.y, -sn*p.x+cs*p.y);
    p.x /= L; p.y /= W*(1.0-0.7*abs(p.x));
    return length(p);
  }
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec3 white = vec3(0.84,0.86,0.89);
    vec3 cobalt = vec3(0.004,0.02,0.17);
    vec2 P = vec2(uv.x*1.8, uv.y*1.04);
    float line = 0.0, wash = 0.0;
    // --- shoulder: ruyi cloud collar
    if(uv.y > 0.78 && uv.y < 0.9){
      float cx = mod(P.x, 0.3) - 0.15; float cy = P.y - 0.9*1.04 + 0.04;
      float d = length(vec2(cx, cy*1.4));
      float collar = 1.0 - smoothstep(0.09, 0.093, d);
      wash = max(wash, collar*0.8);
      line = max(line, lineAt(d-0.09, 0.006) + lineAt(d-0.06, 0.003));
    }
    // --- base: lotus panels
    if(uv.y > 0.05 && uv.y < 0.2){
      float cx = mod(P.x, 0.12) - 0.06; float cy = P.y - 0.05*1.04;
      float d = abs(cx)/0.05 + pow(cy/0.15, 2.0);
      line = max(line, lineAt(d-1.0, 0.06)*0.9);
      wash = max(wash, (1.0 - smoothstep(0.55,0.6,d))*0.75);
    }
    // bands
    for(int i=0;i<4;i++){
      float bv = i==0 ? 0.05 : i==1 ? 0.2 : i==2 ? 0.78 : 0.92;
      line = max(line, lineAt(uv.y - bv, 0.006));
    }
    line = max(line, step(0.93,uv.y)*step(uv.y,0.97)*0.85);
    // --- main field: three peonies with leaves, linked by scrolling vines
    if(uv.y > 0.21 && uv.y < 0.77){
      for(int k=0;k<3;k++){
        float cxk = (float(k)+0.5)/3.0*1.8;
        float cyk = (0.47 + 0.07*sin(float(k)*2.1))*1.04;
        vec2 d = vec2(mod(P.x - cxk + 0.9, 1.8) - 0.9, P.y - cyk);
        float o = pet(d, 0.15, 8.0, 0.2);
        float m = pet(d, 0.10, 8.0, 0.6);
        float i2 = pet(d, 0.05, 6.0, 0.0);
        wash = max(wash, (1.0-smoothstep(0.95,1.0,o))*0.72);
        float ang = atan(d.y,d.x); line = max(line, (1.0-smoothstep(0.95,1.0,o))*step(1.0-0.0,1.0)*lineAt(sin(ang*16.0)*0.03,0.012)*step(0.55,o)*0.9);
        wash = max(wash, (1.0-smoothstep(0.95,1.0,m))*0.9);
        line = max(line, lineAt(o-1.0, 0.05) + lineAt(m-1.0, 0.06) + (1.0-smoothstep(0.9,1.0,i2)));
        for(int j=0;j<5;j++){
          float a = float(j)*1.25 + float(k);
          vec2 c = vec2(cos(a), sin(a))*0.21;
          float ld = leafD(d, c, a+0.5, 0.09, 0.035);
          wash = max(wash, (1.0 - smoothstep(0.9,1.0,ld))*0.85);
          line = max(line, lineAt(ld-1.0, 0.06));
        }
      }
      float x = uv.x*6.2831;
      float vine = P.y - (0.47*1.04 + 0.2*sin(x*3.0+0.6) + 0.03*sin(x*11.0));
      line = max(line, lineAt(vine, 0.012));
      float tend = P.y - (0.47*1.04 + 0.25*sin(x*6.0+1.0));
      line = max(line, lineAt(tend, 0.003)*0.7);
    }
    float bl = clamp(max(line, wash), 0.0, 1.0);
    float var = 0.95 + 0.3*fbm(uv*vec2(30.0,18.0),4); // heaped & piled cobalt
    col = mix(white, cobalt, clamp(bl*var*1.2,0.0,1.0));
    col *= 0.97 + 0.03*fbm(uv*80.0,3);
    h = 0.5 + bl*0.01;
    r = 0.06; ao = 1.0;
  }`,
  // Leaded stained glass for the Tiffany-style lamp shade. u around (periodic), v up.
  tiffany: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 per = vec2(44.0, 12.0);
    vec3 v = pvoronoi(uv*per, per);
    float lead = 1.0 - smoothstep(0.03, 0.07, v.y - v.x);
    vec3 amber = vec3(0.80,0.42,0.10);
    vec3 honey = vec3(0.92,0.66,0.26);
    vec3 green = vec3(0.30,0.45,0.15);
    vec3 red = vec3(0.75,0.15,0.08);
    vec3 c = mix(amber, honey, v.z);
    float flowerBand = smoothstep(0.25,0.35,uv.y)*(1.0-smoothstep(0.62,0.7,uv.y));
    float fl = step(0.72, fract(v.z*7.3)) * flowerBand;
    float lf = step(0.55, fract(v.z*3.1)) * step(fract(v.z*7.3),0.72) * flowerBand;
    c = mix(c, red*(0.8+0.4*v.z), fl);
    c = mix(c, green*(0.8+0.5*v.z), lf);
    if(uv.y<0.1) c = mix(vec3(0.85,0.55,0.18), green, step(0.5,fract(uv.x*28.0)));
    c *= 0.85 + 0.3*fbm(uv*vec2(60.0,20.0),3);
    col = mix(c, vec3(0.035,0.03,0.025), lead);
    h = 0.5 + lead*0.4; r = mix(0.12, 0.45, lead); ao = 1.0;
  }`,
  // Nihonga-style Mt. Fuji painting, aspect 2:1.
  fuji: /* glsl */ `
  float mountain(float x){
    float d = abs(x-0.52);
    float hgt = 0.80 - 1.05*pow(d,1.18) - 0.012*smoothstep(0.0,0.03,0.03-d);
    hgt += 0.006*noise(vec2(x*60.0,1.0));
    return hgt;
  }
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 p = uv;
    // sky: warm gold leaf haze at top, pale blue at horizon
    vec3 skyTop = vec3(0.40,0.52,0.64);
    vec3 skyLow = vec3(0.80,0.76,0.64);
    col = mix(skyLow, skyTop, smoothstep(0.35,1.0,p.y));
    col += 0.05*fbm(p*vec2(6.0,3.0),5);
    // distant ranges
    float r1 = 0.36 + 0.06*fbm(vec2(p.x*3.0, 2.0),4);
    col = mix(col, vec3(0.34,0.42,0.50), smoothstep(0.003,0.0,p.y-r1)*0.8);
    // Fuji
    float m = mountain(p.x);
    float inM = smoothstep(0.002,-0.002, p.y-m);
    vec3 rock = mix(vec3(0.16,0.20,0.32), vec3(0.30,0.32,0.45), smoothstep(0.3,0.75,p.y));
    rock *= 0.85 + 0.3*fbm(vec2(p.x*40.0, p.y*8.0),4);
    float gx = (p.x-0.52)/(0.15+(0.8-p.y)); float gully = pow(0.5+0.5*sin(gx*55.0+3.0*noise(vec2(gx*12.0,0.0))),3.0)*1.4 - 0.3;
    float snowLine = 0.62 - 0.07*gully + 0.02*fbm(vec2(p.x*20.0,p.y),3) - 0.06*smoothstep(0.1,0.0,abs(p.x-0.52));
    float snow = smoothstep(snowLine-0.012, snowLine+0.004, p.y);
    vec3 snowC = mix(vec3(0.80,0.82,0.86), vec3(0.97,0.95,0.90), smoothstep(0.42,0.62,p.x));
    vec3 mc = mix(rock, snowC, snow);
    col = mix(col, mc, inM);
    // suyari-gasumi: horizontal gold-leaf mist bands with rounded ends (classic nihonga device)
    float gold = 0.0;
    for(int i=0;i<5;i++){
      float fi = float(i);
      float by = i==0 ? 0.30 : i==1 ? 0.24 : i==2 ? 0.40 : i==3 ? 0.88 : 0.80;
      float bx0 = i==0 ? -0.1 : i==1 ? 0.45 : i==2 ? 0.62 : i==3 ? -0.1 : 0.70;
      float bx1 = i==0 ? 0.52 : i==1 ? 1.1 : i==2 ? 1.1 : i==3 ? 0.34 : 1.1;
      float bh = i==2 ? 0.035 : 0.05;
      vec2 c = vec2(clamp(p.x, bx0+bh, bx1-bh), by);
      float d = length((p - c)*vec2(1.0, 1.0)) - bh;
      gold = max(gold, smoothstep(0.004, -0.004, d + 0.006*noise(p*vec2(80.0,40.0)+fi)));
    }
    vec3 goldC = vec3(0.74,0.56,0.26) * (0.85 + 0.25*fbm(p*vec2(60.0,30.0),4));
    // faint square leaf-joins (kirihaku grid) in the gold
    vec2 lg = abs(fract(p*vec2(18.0,9.0))-0.5);
    goldC *= 1.0 - 0.06*smoothstep(0.47,0.5,max(lg.x,lg.y));
    col = mix(col, goldC, gold);
    // foreground hills with pines
    float hill = 0.16 + 0.05*sin(p.x*7.0+1.0) + 0.03*fbm(vec2(p.x*8.0,0.0),4);
    float inH = smoothstep(0.003,-0.003, p.y-hill);
    vec3 hc = mix(vec3(0.07,0.12,0.08), vec3(0.18,0.25,0.14), fbm(p*vec2(30.0,15.0),4)*0.5+0.5);
    col = mix(col, hc, inH);
    // pine copses: layered flat-topped crowns (painted, not a picket row)
    float tree = 0.0;
    for(int k=0;k<2;k++){
      float sc = k==0 ? 14.0 : 23.0;
      float tx = fract(p.x*sc + float(k)*0.37)-0.5; float ti = floor(p.x*sc + float(k)*0.37);
      float keep = step(0.45, hash12(vec2(ti, 7.0+float(k))));
      float base = hill - 0.01 + 0.015*float(k);
      float top = base + 0.05 + 0.04*hash12(vec2(ti,3.0));
      for(int t=0;t<3;t++){
        float ty = mix(base+0.02, top, float(t)/2.0);
        float w = (0.34 - 0.08*float(t)) * (0.8+0.4*hash12(vec2(ti,float(t))));
        float e = length(vec2(tx/w, (p.y-ty)/0.012));
        tree = max(tree, keep*smoothstep(1.0, 0.85, e + 0.25*noise(p*vec2(300.0,120.0))));
      }
      tree = max(tree, keep*step(abs(tx), 0.02)*step(base, p.y)*step(p.y, top));
    }
    col = mix(col, vec3(0.04,0.08,0.05), tree*0.9);
    // canvas / silk weave & age
    float weave = 0.5+0.5*sin(uv.x*uRes.x*1.2)*sin(uv.y*uRes.y*1.2);
    col *= 0.93 + 0.06*weave;
    col = mix(col, col*vec3(1.0,0.93,0.80), 0.25); // aged varnish
    col *= 0.9 + 0.1*smoothstep(0.0,0.15, min(min(uv.x,1.0-uv.x)*0.5, min(uv.y,1.0-uv.y)));
    h = 0.5 + weave*0.2 + 0.2*fbm(p*80.0,2);
    r = 0.55; ao = 1.0;
  }`,
  // Brass patina: colour variation + roughness; tileable.
  brass: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 per = vec2(4.0);
    float n = pfbm(uv*per, per, 6);
    float n2 = pfbm(uv*per*4.0+3.0, per*4.0, 4);
    float tarnish = smoothstep(0.1, 0.55, n);
    col = mix(vec3(1.0), vec3(0.62,0.52,0.40), tarnish*0.6);
    col *= 0.95 + 0.08*n2;
    float scratch = 1.0 - smoothstep(0.0,0.02, abs(pnoise(vec2(uv.x*80.0, uv.y*3.0), vec2(80.0,3.0))));
    h = 0.5 + n2*0.05;
    r = 0.22 + tarnish*0.25 + 0.06*n2 + scratch*0.05;
    ao = 1.0;
  }`,
  // Granite / garden stone
  stone: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 per = vec2(4.0);
    float n = pfbm(uv*per, per, 7);
    float speck = step(0.78, hash12(floor(uv*512.0)));
    col = mix(vec3(0.32,0.31,0.29), vec3(0.50,0.49,0.46), smoothstep(-0.4,0.5,n));
    col = mix(col, vec3(0.12), speck*0.5);
    float lichen = smoothstep(0.25,0.5, pfbm(uv*per*2.0+7.0, per*2.0, 5));
    col = mix(col, vec3(0.32,0.36,0.22), lichen*0.5);
    h = 0.5 + n*0.5; r = 0.85; ao = 1.0;
  }`,
  // Moss & fallen leaves garden ground
  moss: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec2 per = vec2(6.0);
    float n = pfbm(uv*per, per, 7);
    col = mix(vec3(0.04,0.08,0.02), vec3(0.16,0.24,0.06), smoothstep(-0.4,0.6,n));
    vec3 v = pvoronoi(uv*vec2(60.0), vec2(60.0));
    float leaf = step(v.x, 0.18) * step(0.72, v.z);
    vec3 lc = mix(vec3(0.55,0.08,0.03), vec3(0.75,0.35,0.05), fract(v.z*13.0));
    col = mix(col, lc, leaf);
    h = 0.5 + n*0.3 + leaf*0.1; r = 0.9; ao = 1.0;
  }`,
  // Raked white gravel
  gravel: /* glsl */ `
  void surface(vec2 uv, out vec3 col, out float h, out float r, out float ao){
    vec3 v = pvoronoi(uv*vec2(140.0), vec2(140.0));
    float pebble = 1.0 - smoothstep(0.25, 0.45, v.x);
    float rake = 0.5+0.5*sin(uv.y*6.2831*40.0);
    col = mix(vec3(0.42,0.41,0.38), vec3(0.72,0.70,0.66), v.z*0.6+0.4) * (0.7+0.3*pebble);
    h = pebble*0.4 + rake*0.6; r = 0.9; ao = 0.7+0.3*pebble;
  }`,
};

export class ProcTex {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene.add(this.quad);
    this.cache = new Map();
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
  }

  _material(name) {
    if (this.cache.has(name)) return this.cache.get(name);
    const m = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.0,1.0); }',
      fragmentShader: COMMON + SURFACES[name] + MAIN,
      uniforms: {
        uRes: { value: new THREE.Vector2() }, uMode: { value: 0 }, uNormalStrength: { value: 4 },
        uMetal: { value: 0 }, uInput: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uSeed: { value: 0 },
      },
      depthTest: false, depthWrite: false,
    });
    this.cache.set(name, m);
    return m;
  }

  _bakeOne(mat, w, h, mode) {
    const r = this.renderer;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false });
    mat.uniforms.uMode.value = mode;
    mat.uniforms.uRes.value.set(w, h);
    this.quad.material = mat;
    const prev = r.getRenderTarget();
    r.setRenderTarget(rt);
    r.render(this.scene, this.cam);
    const buf = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    r.setRenderTarget(prev);
    rt.dispose();
    const t = new THREE.DataTexture(buf, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = this.maxAniso;
    t.flipY = false;
    t.needsUpdate = true;
    if (mode === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** returns {map, normalMap, armMap} */
  bake(name, { w = 1024, h = w, normalStrength = 4, metal = 0, input = null, size = [1, 1], seed = 0, maps = ['map', 'normalMap', 'armMap'] } = {}) {
    const m = this._material(name);
    m.uniforms.uNormalStrength.value = normalStrength;
    m.uniforms.uMetal.value = metal;
    m.uniforms.uInput.value = input;
    m.uniforms.uSize.value.set(size[0], size[1]);
    m.uniforms.uSeed.value = seed;
    const out = {};
    if (maps.includes('map')) out.map = this._bakeOne(m, w, h, 0);
    if (maps.includes('normalMap')) out.normalMap = this._bakeOne(m, w, h, 1);
    if (maps.includes('armMap')) out.armMap = this._bakeOne(m, w, h, 2);
    return out;
  }
}

// ---- Canvas textures for foliage (alpha cut-outs) ----
export function leafTexture(kind = 'maple', size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.clearRect(0, 0, size, size);
  const s = size;
  if (kind === 'maple') {
    // palmate 7-lobed Japanese maple leaf; drawn white (tinted by instance colour)
    g.translate(s / 2, s * 0.62);
    g.fillStyle = '#fff';
    g.beginPath();
    const lobes = 7;
    for (let i = 0; i <= lobes * 2; i++) {
      const a = -Math.PI / 2 + (i / (lobes * 2) - 0.5) * Math.PI * 1.55;
      const isTip = i % 2 === 0;
      const len = isTip ? s * (0.42 - 0.12 * Math.abs(i / (lobes * 2) - 0.5) * 2) : s * 0.12;
      const x = Math.cos(a) * len, y = Math.sin(a) * len;
      if (i === 0) g.moveTo(x, y); else g.quadraticCurveTo(Math.cos(a - 0.12) * len * 0.75, Math.sin(a - 0.12) * len * 0.75, x, y);
    }
    g.closePath();
    g.fill();
    // veins (darker)
    g.strokeStyle = 'rgba(120,120,120,0.5)';
    g.lineWidth = s * 0.008;
    for (let i = 0; i < lobes; i++) {
      const a = -Math.PI / 2 + ((i * 2) / (lobes * 2) - 0.5) * Math.PI * 1.55;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * s * 0.32, Math.sin(a) * s * 0.32); g.stroke();
    }
    g.strokeStyle = 'rgba(90,90,90,0.9)'; g.lineWidth = s * 0.012;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, s * 0.3); g.stroke();
  } else if (kind === 'pine') {
    // tuft of needles radiating from a point near bottom
    g.translate(s / 2, s * 0.55);
    for (let i = 0; i < 140; i++) {
      const a = Math.random() * Math.PI * 2;
      const len = s * (0.25 + Math.random() * 0.2);
      const shade = 180 + Math.random() * 75;
      g.strokeStyle = `rgba(${shade},${shade},${shade},1)`;
      g.lineWidth = s * 0.008;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len, Math.sin(a) * len * 0.75); g.stroke();
    }
  } else {
    // small oval leaves cluster (azalea / box)
    for (let i = 0; i < 26; i++) {
      const x = s * (0.15 + Math.random() * 0.7), y = s * (0.15 + Math.random() * 0.7);
      const a = Math.random() * Math.PI;
      const shade = 170 + Math.random() * 85;
      g.save(); g.translate(x, y); g.rotate(a);
      g.fillStyle = `rgb(${shade},${shade},${shade})`;
      g.beginPath(); g.ellipse(0, 0, s * 0.09, s * 0.04, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
