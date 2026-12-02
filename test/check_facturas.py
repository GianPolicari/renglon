# Reads the QR of every test invoice in test/siradig (OpenCV) and compares it with expected.json.
# Usage: python3 test/make_facturas.py && python3 test/check_facturas.py
import base64, json, pathlib, subprocess, sys, urllib.parse
import cv2
D = pathlib.Path(__file__).resolve().parent / 'siradig'; exp = json.loads((D / 'expected.json').read_text())
SPEC_URL = ('https://www.afip.gob.ar/fe/qr/?p=eyJ2ZXIiOjEsImZlY2hhIjoiMjAyMC0xMC0xMyIsImN1aXQiOjMwMDAwMDAwMDA3LCJwdG9WdGEiOjEwLCJ0aXBvQ21wIjoxLCJucm9DbXAiO'
            'jk0LCJpbXBvcnRlIjoxMjEwMCwibW9uZWRhIjoiRE9MIiwiY3R6Ijo2NSwidGlwb0RvY1JlYyI6ODAsIm5yb0RvY1JlYyI6MjAwMDAwMDAwMDEsInRpcG9Db2RBdXQiOiJFIiwiY29kQXV0Ijo3MDQxNzA1NDM2NzQ3Nn0=')
(D.parent / 'out').mkdir(exist_ok=True)
det = cv2.QRCodeDetector(); fails = 0
for name, e in exp.items():
    f = D / name
    # like the tool will: try a normal resolution first, then a finer one
    text = ''
    for dpi in (150, 300):
        if f.suffix == '.pdf':
            subprocess.run(['pdftoppm', '-r', str(dpi), '-png', '-singlefile', str(f), str(D.parent / 'out' / 'page')], check=True); img = cv2.imread(str(D.parent / 'out' / 'page.png'))
        else:
            img = cv2.imread(str(f)); img = img if dpi == 150 else cv2.resize(img, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
        text, pts, _ = det.detectAndDecode(img)
        if text: break
    ok = True; note = ''
    if not e['qr']:
        note = f'expected no ARCA QR; read: {text[:40]!r}'
        ok = not text.startswith(('https://www.arca.gob.ar/fe/qr/', 'https://www.afip.gob.ar/fe/qr/'))
    else:
        if not text: ok, note = False, 'QR not read'
        else:
            p = urllib.parse.parse_qs(urllib.parse.urlparse(text).query)['p'][0]
            data = json.loads(base64.b64decode(p)); ok = data == e['datos']
            note = f"cuit {data['cuit']} tipo {data['tipoCmp']} nro {data['nroCmp']} importe {data['importe']} {data['fecha']}"
            if name.startswith('01_'): ok = ok and text == SPEC_URL; note += ' | same URL as the specification: ' + str(text == SPEC_URL)
    fails += not ok
    print(('ok  ' if ok else 'FAIL'), name, '|', note)
print('all passed' if not fails else f'{fails} FAILED')
