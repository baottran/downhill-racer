# Turns the original scans in assets-src/ (see ASSETS.md) into the small files the game loads.
#   python3 tools/pack-scans.py && node tools/pack-props.ts
# <name>-c.webp: colour divided by its own average, stored as sqrt(ratio / 4), so the game sets the tint and the scan adds only variation.
# <name>-s.webp: red/green = normal (OpenGL), blue = height.
import json, math, os, struct
from PIL import Image, ImageChops, ImageEnhance
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); SRC = os.path.join(ROOT, 'assets-src'); OUT = os.path.join(ROOT, 'public', 'scans'); S = 1024
os.makedirs(OUT, exist_ok=True)
acg = lambda n: [f'{n}/x/{n}_2K-JPG_{m}.jpg' for m in ('Color', 'NormalGL', 'AmbientOcclusion', 'Displacement')]
ph = lambda n, h=True: [f'{n}/Diffuse.jpg', f'{n}/nor_gl.jpg', f'{n}/arm.jpg', f'{n}/Displacement.jpg' if h else None]
# name: files, how much of the colour to keep, contrast
SCANS = {'rock': (acg('Rock026'), 0.5, 1.0), 'dark': (ph('lichen_rock'), 0.45, 0.8), 'snow': (acg('Snow006'), 0.3, 1.0), 'crust': (ph('snow_03'), 0.5, 1.0),
         'asphalt': (ph('asphalt_02'), 0.4, 1.0), 'gravel': (ph('gravel_floor_02'), 0.5, 1.0), 'cloth': (ph('cotton_jersey', False), 0.0, 1.0)}
lin = [((v / 255 + 0.055) / 1.055) ** 2.4 if v > 10 else v / 255 / 12.92 for v in range(256)]
load = lambda p: Image.open(os.path.join(SRC, p)).convert('RGB').resize((S, S), Image.LANCZOS)
total = 0
for name, ((c, n, a, h), keep, contrast) in SCANS.items():
    col = ImageEnhance.Color(load(c)).enhance(keep); ao = load(a).split()[0].point([int(255 * (0.35 + 0.65 * v / 255)) for v in range(256)])
    bands = []
    for b in col.split():
        b = ImageChops.multiply(b, ao); hist = b.histogram(); mean = sum(lin[i] * k for i, k in enumerate(hist)) / (S * S)
        bands.append(b.point([min(255, round(255 * math.sqrt((lin[v] / mean) ** contrast / 4))) for v in range(256)]))
    height = load(h).split()[0] if h else load(c).split()[0]
    lo, hi = [next(i for i, _ in it if _) for it in ((lambda q: (((i, v > S * S * 0.002) for i, v in enumerate(q)), ((i, v > S * S * 0.002) for i, v in reversed(list(enumerate(q))))))(height.histogram()))]
    height = height.point([max(0, min(255, round((v - lo) / max(1, hi - lo) * 255))) for v in range(256)])
    r, g, _ = load(n).split()
    for tag, im, q in (('c', Image.merge('RGB', bands), 84), ('s', Image.merge('RGB', (r, g, height)), 86)):
        p = os.path.join(OUT, f'{name}-{tag}.webp'); im.save(p, quality=q, method=6); total += os.path.getsize(p)
print(f'scans: {len(SCANS) * 2} files, {total / 1e6:.1f} MB')

# Plants: read each clump, colour every vertex from the photo, and list its blades. tools/pack-props.ts thins them.
COMP = {5121: 'B', 5123: 'H', 5125: 'I', 5126: 'f'}; WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}
out = {}
for f in ('grass_medium_02', 'shrub_02'):
    g = json.load(open(f'{SRC}/{f}/{f}.gltf')); data = open(f'{SRC}/{f}/{f}.bin', 'rb').read()
    pic = Image.open(f'{SRC}/{f}/textures/{f}_diff_2k.jpg').convert('RGB').resize((512, 512), Image.BOX); px = pic.load()
    def read(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; w = WIDE[a['type']]; c = COMP[a['componentType']]; size = struct.calcsize(c) * w
        at = v.get('byteOffset', 0) + a.get('byteOffset', 0); step = v.get('byteStride', size)
        return [struct.unpack_from('<' + c * w, data, at + k * step) for k in range(a['count'])]
    for node in g['nodes']:
        if 'mesh' not in node: continue
        p = g['meshes'][node['mesh']]['primitives'][0]; pos = read(p['attributes']['POSITION']); uv = read(p['attributes']['TEXCOORD_0']); q = node.get('rotation', [0, 0, 0, 1])
        def turn(v):
            x, y, z, w = q; tx, ty, tz = 2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])
            return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]
        col = [[round(lin[c], 4) for c in px[min(511, max(0, int(u % 1 * 512))), min(511, max(0, int(v % 1 * 512)))]] for u, v in uv]
        out[node['name']] = {'pos': [turn(v) for v in pos], 'col': col, 'idx': [i[0] for i in read(p['indices'])]}
json.dump(out, open(f'{SRC}/plants.json', 'w'))
print('plants:', {k: len(v['idx']) // 3 for k, v in out.items()})
