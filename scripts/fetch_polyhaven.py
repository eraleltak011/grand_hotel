# Downloads CC0 textures/HDRI from Poly Haven (https://polyhaven.com, license CC0)
import json, urllib.request, os, sys
OUT = os.path.join(os.path.dirname(__file__), '..', 'public')
TEX = {
  'black_walnut_veneer_01': '2k', 'american_walnut_veneer': '2k', 'lacquered_cherry_wood': '2k',
  'dark_wood': '2k', 'marble_01': '2k', 'plastered_wall_04': '2k', 'floral_jacquard': '2k',
  'quatrefoil_jacquard_fabric': '1k', 'dirty_carpet': '1k', 'brown_leather': '1k',
}
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "texture-fetch/1.0"})
    with urllib.request.urlopen(req) as r: return r.read()
for name, res in TEX.items():
    files = json.loads(get(f'https://api.polyhaven.com/files/{name}'))
    for key, short in MAPS.items():
        if key not in files: print('missing', name, key); continue
        url = files[key][res]['jpg']['url']
        dst = os.path.join(OUT, 'tex', f'{name}_{short}.jpg')
        if not os.path.exists(dst):
            open(dst, 'wb').write(get(url)); print('ok', dst)
for name in ['autumn_forest_04', 'chinese_garden']:
    files = json.loads(get(f'https://api.polyhaven.com/files/{name}'))
    url = files['hdri']['2k']['hdr']['url']
    dst = os.path.join(OUT, 'hdri', f'{name}_2k.hdr')
    if not os.path.exists(dst): open(dst, 'wb').write(get(url)); print('ok', dst)
