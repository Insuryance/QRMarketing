"""Simulate pointing a phone at the whole logo, filling part of the camera frame.

    python3 test/phone_bench.py <folder> <links.json> [wechat model folder]

Unlike scan_bench.py, small codes get no help here: a logo is always seen at the same width.
Uses ZXing, ZBar and, when its models are given, WeChat's phone scanner.
"""
import json, pathlib, sys
import cv2, numpy as np, zxingcpp
from pyzbar import pyzbar

def frame(path, width, blur, tilt, turn, light, seed):
    im = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if im.ndim == 2: im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    k = width / max(im.shape[:2])
    im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA).astype(np.float32)
    a = im[..., 3:] / 255 if im.shape[2] == 4 else 1.0
    im = im[..., :3] * a + 255 * (1 - a)
    b = int(width * .2)
    im = cv2.copyMakeBorder(im, b, b, b, b, cv2.BORDER_CONSTANT, value=(255,) * 3)
    h, w = im.shape[:2]
    s = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    d = np.float32([[w * tilt, h * tilt * .5], [w * (1 - tilt * .4), 0], [w, h], [0, h * (1 - tilt * .3)]])
    M = cv2.getPerspectiveTransform(s, d)
    R = np.vstack([cv2.getRotationMatrix2D((w / 2, h / 2), turn, .95), [0, 0, 1]])
    im = cv2.warpPerspective(im, R @ M, (w, h), borderValue=(255,) * 3)
    im = cv2.GaussianBlur(im, (0, 0), blur)
    im = im * light * np.linspace(.8, 1, w)[None, :, None] + 12
    im += np.random.default_rng(seed).normal(0, 4, im.shape)
    im = np.clip(im, 0, 255).astype(np.uint8)
    return cv2.imdecode(cv2.imencode('.jpg', im, [1, 85])[1], 1)

SHOTS = [(w, bl, t, r, l) for w in (450, 650, 900, 1300) for bl, t, r, l in
         ((.8, .02, 3, .95), (1.2, .06, -8, .8), (1.7, .1, 14, .65))]

def main(folder, links, models=None):
    links = json.load(open(links))
    wc = None
    if models:
        m = pathlib.Path(models)
        wc = cv2.wechat_qrcode_WeChatQRCode(*[str(m / n) for n in ('detect.prototxt', 'detect.caffemodel', 'sr.prototxt', 'sr.caffemodel')])
    rows, total = {}, {}
    for f in sorted(pathlib.Path(folder).glob('*.png')):
        want = links.get(f.stem); want = want[0] if isinstance(want, list) else want
        if not want: continue
        want = want.lower()  # host names may travel in capitals
        res = {'zxing': [], 'zbar': [], 'wechat': []}
        for i, shot in enumerate(SHOTS):
            im = frame(f, *shot, i)
            res['zxing'].append(want in [r.text.lower() for r in zxingcpp.read_barcodes(im)])
            res['zbar'].append(want in [r.data.decode(errors='replace').lower() for r in pyzbar.decode(im, symbols=[pyzbar.ZBarSymbol.QRCODE])])
            res['wechat'].append(bool(wc) and want in [t.lower() for t in wc.detectAndDecode(im)[0]])
        rows[f.stem] = res
        print(f"{f.stem:26} " + '   '.join(f"{k} {sum(v):2}" for k, v in res.items()) + f"   of {len(SHOTS)}   by width " +
              ' '.join(str(sum(sum(v[i * 3:i * 3 + 3]) for v in res.values())) for i in range(4)))
        for k, v in res.items(): total[k] = total.get(k, 0) + sum(v)
    print('total', total, 'of', len(rows) * len(SHOTS))
    return rows

if __name__ == '__main__':
    main(*sys.argv[1:4])
