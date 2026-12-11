# Downloads CC0 glTF models from Poly Haven (https://polyhaven.com, license CC0 1.0).
# usage: python3 scripts/fetch_models.py   -> public/models/<id>/<id>.gltf (+ .bin, textures)
import json, os, sys, urllib.request

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'models')
UA = {'User-Agent': 'asset-fetch/1.0'}
# id -> texture resolution
MODELS = {
    # furniture (lobby lounge, guest room)
    'ArmChair_01': '2k', 'Sofa_01': '2k', 'GreenChair_01': '2k', 'sofa_03': '2k',
    'ClassicNightstand_01': '1k', 'ClassicConsole_01': '1k', 'round_wooden_table_01': '1k',
    'side_table_tall_01': '1k', 'vintage_grandfather_clock_01': '1k', 'mantel_clock_01': '1k',
    # props
    'fancy_picture_frame_01': '2k', 'vintage_suitcase': '1k', 'tea_set_01': '1k',
    'potted_plant_01': '1k', 'potted_plant_02': '1k', 'brass_vase_01': '1k',
    # coast & bluff
    'coastal_cliff_01': '2k', 'coastal_cliff_02': '2k', 'coastal_cliff_04': '2k', 'coast_rocks_01': '2k',
    'coast_land_rocks_02': '2k', 'rock_moss_set_01': '1k',
}

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()

for mid, res in MODELS.items():
    d = os.path.join(OUT, mid)
    if os.path.exists(os.path.join(d, mid + '.gltf')):
        continue
    files = json.loads(get(f'https://api.polyhaven.com/files/{mid}'))
    if 'gltf' not in files:
        print('skip (no gltf)', mid); continue
    g = files['gltf'].get(res) or files['gltf'][sorted(files['gltf'].keys())[0]]
    g = g['gltf']
    os.makedirs(d, exist_ok=True)
    for rel, info in g.get('include', {}).items():
        p = os.path.join(d, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'wb').write(get(info['url']))
    open(os.path.join(d, mid + '.gltf'), 'wb').write(get(g['url']))
    print('ok', mid, res, flush=True)
print('done')
