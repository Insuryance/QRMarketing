"""Scan every PNG in a folder with three independent decoders under print/phone conditions.

    pip install opencv-python-headless zxing-cpp pyzbar numpy
    python3 test/scan_bench.py samples/out [links.json]

links.json maps file name to the expected link, or to [link, modules across the logo]. With the
second form, images are scaled so every code is seen at the same dot size; the default is https://example.com/<name>.
"""
import json, pathlib, sys
import cv2, numpy as np, zxingcpp
try:
    from pyzbar import pyzbar
except ImportError:
    pyzbar = None

SCALE = {}

def page(p, size, bg=255):
    size = round(size * SCALE.get(p.stem, 1))
    im = cv2.imread(str(p), cv2.IMREAD_UNCHANGED)
    if im.ndim == 2:
        im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    k = size / max(im.shape[:2])
    im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA).astype(np.float32)
    a = im[..., 3:] / 255 if im.shape[2] == 4 else 1.0
    im = im[..., :3] * a + bg * (1 - a)
    b = int(size * .15)
    return cv2.copyMakeBorder(im, b, b, b, b, cv2.BORDER_CONSTANT, value=(bg,) * 3)

def warp(im, amt):
    h, w = im.shape[:2]
    s = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    d = np.float32([[w * amt, h * amt * .6], [w * (1 - amt * .3), 0], [w, h], [0, h * (1 - amt * .5)]])
    return cv2.warpPerspective(im, cv2.getPerspectiveTransform(s, d), (w, h), borderValue=(255,) * 3)

def rot(im, deg):
    h, w = im.shape[:2]
    return cv2.warpAffine(im, cv2.getRotationMatrix2D((w / 2, h / 2), deg, .85), (w, h), borderValue=(255,) * 3)

def shade(im):
    h, w = im.shape[:2]
    return im * (np.linspace(.35, 1, w)[None, :, None] * np.linspace(1, .75, h)[:, None, None])

def noise(im, s):
    return im + np.random.default_rng(1).normal(0, s, im.shape)

def jpg(im, q):
    return cv2.imdecode(cv2.imencode('.jpg', np.clip(im, 0, 255).astype(np.uint8), [1, q])[1], 1)

CASES = {
    'large 1000px': lambda p: page(p, 1000),
    'medium 500px': lambda p: page(p, 500),
    'small 260px': lambda p: page(p, 260),
    'tiny 200px': lambda p: page(p, 200),
    'soft focus': lambda p: cv2.GaussianBlur(page(p, 600), (0, 0), 2.6),
    'bad focus': lambda p: cv2.GaussianBlur(page(p, 600), (0, 0), 4),
    'angled': lambda p: warp(page(p, 700), .16),
    'steep angle': lambda p: warp(page(p, 700), .28),
    'rotated 25': lambda p: rot(page(p, 700), 25),
    'uneven light': lambda p: shade(page(p, 600)),
    'dim + grain': lambda p: noise(page(p, 600) * .35, 9),
    'WhatsApp jpeg': lambda p: jpg(page(p, 420), 35),
    'dark page': lambda p: page(p, 600, 20),
}

def decoders(im):
    im = np.clip(im, 0, 255).astype(np.uint8)
    out = {'zxing': [r.text for r in zxingcpp.read_barcodes(im)]}
    if pyzbar:
        out['zbar'] = [r.data.decode(errors='replace') for r in pyzbar.decode(im, symbols=[pyzbar.ZBarSymbol.QRCODE])]
    try:
        out['opencv'] = [cv2.QRCodeDetector().detectAndDecode(im)[0]]
    except cv2.error:
        out['opencv'] = []
    return out

if __name__ == '__main__':
    files = sorted(pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'samples/out').glob('*.png'))
    print(f"{'':16}" + ''.join(f'{f.stem[:11]:>12}' for f in files) + '   (z zxing, b zbar, o opencv)')
    links = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
    for k, v in links.items():
        if isinstance(v, list):
            links[k], SCALE[k] = v[0], max(1, v[1] / 62)
    hit = n = wrong = 0
    per = {}
    each = {}
    for name, fn in CASES.items():
        row = ''
        for f in files:
            want = links.get(f.stem, f'https://example.com/{f.stem}')
            cell = ''
            for d, texts in decoders(fn(f)).items():
                texts = [t.lower() for t in texts]
                ok = want.lower() in texts
                wrong += any(t and t != want.lower() for t in texts)
                each.setdefault(d, []).append(ok)
                cell += {'zxing': 'z', 'zbar': 'b', 'opencv': 'o'}[d] if ok else '.'
            hit += cell.strip('.') != ''
            n += 1
            per.setdefault(f.stem, []).append(cell.strip('.') != '')
            row += f'{cell:>12}'
        print(f'{name:16}{row}')
    print(f'\nread by at least one decoder: {hit}/{n}   wrong reads: {wrong}')
    print('   '.join(f'{d} {sum(v)}/{len(v)}' for d, v in each.items()))
    weak = {k: f'{sum(v)}/{len(v)}' for k, v in per.items() if not all(v)}
    if weak:
        print('missed at least one:', '  '.join(f'{k} {v}' for k, v in weak.items()))
