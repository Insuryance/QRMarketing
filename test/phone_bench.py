"""Simulate pointing a phone at the whole logo, filling part of the camera frame.

    python3 test/phone_bench.py <folder> <links.json> [wechat model folder]

Unlike scan_bench.py, small codes get no help here: a logo is always seen at the same width.
Forgiving readers: ZXing, ZBar, jsQR and, when its models are given, WeChat's phone scanner.
Strict readers: @paulmillr/qr, OpenCV's two detectors and, when installed, BoofCV (pip install
pyboof, needs Java). Judge a design by the strict ones: codes that only passed the forgiving
readers did not scan on a real phone.
"""
import json, pathlib, shutil, subprocess, sys, tempfile
import cv2, numpy as np, zxingcpp
from pyzbar import pyzbar
try:
    import pyboof
    boof = pyboof.FactoryFiducial(np.uint8).qrcode()
except Exception:
    boof = None
classic, aruco = cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco()

def strict_reads(g, want, tmp):
    out = {}
    for name, d in (('opencv', classic), ('aruco', aruco)):
        try: out[name] = d.detectAndDecode(g)[0].lower() == want
        except cv2.error: out[name] = False
    if boof:
        cv2.imwrite(str(tmp / 'b.png'), g)
        boof.detect(pyboof.load_single_band(str(tmp / 'b.png'), np.uint8))
        out['boof'] = want in [d.message.lower() for d in boof.detections]
    return out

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
# Harder ones: tiny in the frame, steeply turned, soft focus, near dark.
SHOTS += [(330, .7, .02, 4, .9), (380, .9, .05, -10, .8), (520, 1.5, .04, 25, .4),
          (750, 2.4, .08, -20, .5), (1000, 3, .03, 8, .35), (600, 1, .12, 10, .7)]

def main(folder, links, models=None):
    links, wc = json.load(open(links)), None
    if models:
        m = pathlib.Path(models)
        wc = cv2.wechat_qrcode_WeChatQRCode(*[str(m / n) for n in ('detect.prototxt', 'detect.caffemodel', 'sr.prototxt', 'sr.caffemodel')])
    tmp = pathlib.Path(tempfile.mkdtemp())
    frames, keys, rows = [], [], {}
    for f in sorted(pathlib.Path(folder).glob('*.png')):
        want = links.get(f.stem); want = want[0] if isinstance(want, list) else want
        if not want: continue
        want = want.lower()  # host names may travel in capitals
        r = rows[f.stem] = dict(zxing=0, zbar=0, wechat=0, jsqr=0, strict=0, opencv=0, aruco=0, **({'boof': 0} if boof else {}))
        for i, shot in enumerate(SHOTS):
            im = frame(f, *shot, i)
            # Readers see brightness, as a phone does. (Handing ZBar a colour-swapped image
            # once made blue logos look pale and hid what was really wrong.)
            g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
            r['zxing'] += want in [q.text.lower() for q in zxingcpp.read_barcodes(im)]
            r['zbar'] += want in [q.data.decode(errors='replace').lower() for q in pyzbar.decode(g, symbols=[pyzbar.ZBarSymbol.QRCODE])]
            r['wechat'] += bool(wc) and want in [t.lower() for t in wc.detectAndDecode(im)[0]]
            for k, hit in strict_reads(g, want, tmp).items(): r[k] += hit
            g.tofile(tmp / f'{len(frames)}.raw')
            frames.append(dict(i=len(frames), w=g.shape[1], h=g.shape[0])); keys.append((f.stem, want))
    (tmp / 'm.json').write_text(json.dumps(frames))
    subprocess.run(['node', str(pathlib.Path(__file__).with_name('readers.mjs')), str(tmp)], check=True)
    for (name, want), (a, b) in zip(keys, json.loads((tmp / 'o.json').read_text())):
        rows[name]['jsqr'] += (a or '').lower() == want
        rows[name]['strict'] += (b or '').lower() == want
    shutil.rmtree(tmp)
    for name, r in rows.items():
        hard = [r[k] for k in ('strict', 'opencv', 'aruco', 'boof') if k in r]
        print(f'{name:26}', '  '.join(f'{k} {v:2}' for k, v in r.items()), f'  strict {sum(hard)} of {len(SHOTS) * len(hard)}  all {sum(r.values())} of {len(SHOTS) * len(r)}')
    return rows

if __name__ == '__main__':
    main(*sys.argv[1:4])
