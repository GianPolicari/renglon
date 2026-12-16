#!/usr/bin/env python3
"""Browser-tab icons and the link-preview images (og:image).

  python3 tools/make_images.py

Writes public/favicon.svg, public/favicon.ico (16+32+48), public/apple-touch-icon.png (180), public/og.png (1200x630,
the converter) and one preview per page that people share on their own: public/og/<name>.png (percepciones, the refund
guide, SiRADIG and every bank page). They use the site's own fonts and colours (site.css), rendered with Chromium so
they match the page. tools/build_pages.py points each page to its image (og_for()).
"""
import base64, io, os, pathlib, sys
from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_pages import BANKS, og_name   # noqa: E402  (the same list the pages are built from)

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'public'
# site.css :root
PAPER, SURFACE, INK, MUTED, LINE = '#f7f6f2', '#ffffff', '#1e2430', '#5a6271', '#e4e1da'
TOOLS = {'resumen': ('#2d6350', '#e4f0e8'), 'perc': ('#4b4691', '#eceaf8'), 'siradig': ('#2b5c82', '#e1edf6')}

# The logo of the header (site.css .logo .mark): a dark rounded square with three ruled lines, a "renglón" being a ruled line.
FAVICON = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" rx="16" fill="{INK}"/>
<path d="M16 21h32M16 32h22M16 43h26" stroke="{PAPER}" stroke-width="5" stroke-linecap="round"/>
</svg>
'''

def font(name):  # inlined: a page set from a string may not load file:// fonts
    return 'data:font/woff2;base64,' + base64.b64encode((ROOT / 'assets' / 'fonts' / name).read_bytes()).decode()

CSS = f'''@font-face{{font-family:Fraunces;src:url({font('fraunces-latin-opsz-wght.woff2')}) format("woff2");font-weight:500 600}}
@font-face{{font-family:Figtree;src:url({font('figtree-latin-wght.woff2')}) format("woff2");font-weight:400 700}}
html,body{{margin:0}}
body{{width:1200px;height:630px;background:{PAPER};color:{INK};font-family:Figtree;display:flex;box-sizing:border-box;padding:64px 72px;gap:56px;font-variant-numeric:tabular-nums}}
.l{{flex:1;display:flex;flex-direction:column;min-width:0}}
.brand{{display:flex;align-items:center;gap:16px;font:600 38px/1 Fraunces}}
.brand svg{{width:56px;height:56px}}
.tag{{align-self:flex-start;margin-top:40px;font-size:22px;font-weight:600;padding:8px 18px;border-radius:999px;background:var(--soft);color:var(--acc)}}
h1{{font:600 var(--h1,64px)/1.06 Fraunces;letter-spacing:-.015em;margin:22px 0 20px}}
p{{font-size:28px;line-height:1.35;margin:0 0 24px;color:{MUTED}}}
.u{{margin-top:auto;font-size:24px;font-weight:600;color:var(--acc)}}
.card{{width:440px;align-self:center;background:{SURFACE};border-radius:24px;padding:28px 30px;box-shadow:0 2px 4px rgba(30,36,48,.06),0 30px 60px -24px rgba(30,36,48,.35);border:1px solid {LINE}}}
.pill{{display:inline-block;font-size:19px;font-weight:600;padding:6px 14px;border-radius:999px;background:var(--soft);color:var(--acc);margin-bottom:14px}}
.r{{display:grid;grid-template-columns:64px 1fr auto;gap:12px;padding:12px 0;font-size:19px;border-bottom:1px solid {LINE}}}
.r:last-child{{border-bottom:0}}
.r b{{font-weight:600}}
.hi{{background:var(--soft);margin:0 -14px;padding:12px 14px;border-radius:10px;border-bottom-color:transparent}}
.lab{{font-size:19px;color:{MUTED}}}
.big{{font:600 56px/1.1 Fraunces;margin:6px 0 18px;color:var(--acc)}}
.m{{display:flex;justify-content:space-between;font-size:20px;padding:9px 0;border-bottom:1px solid {LINE}}}
.m:last-child{{border-bottom:0}}
.st{{display:flex;gap:16px;align-items:flex-start;padding:12px 0;font-size:21px;line-height:1.3}}
.st i{{flex:0 0 40px;height:40px;border-radius:999px;background:var(--soft);color:var(--acc);font:600 22px/40px Fraunces;text-align:center;font-style:normal}}
'''

SHEET = [('03/10', 'Transferencia recibida', '150.000,00'), ('05/10', 'Supermercado', '−42.318,50'), ('09/10', 'Pago de tarjeta', '−96.020,00'),
         ('12/10', 'Débito automático luz', '−18.744,10'), ('15/10', 'Rendimiento', '3.212,77')]
VISUALS = {
    'sheet': '<span class="pill">✓ Los saldos cierran</span>' + ''.join(
        f'<div class="r{" hi" if i == 2 else ""}"><span>{d}</span><span>{t}</span><b>{m}</b></div>' for i, (d, t, m) in enumerate(SHEET)),
    'perc': '<div class="lab">Neto para pedir la devolución</div><div class="big">$ 87.540</div>' + ''.join(
        f'<div class="m"><span>{m}</span><b>$ {v}</b></div>' for m, v in [('Marzo', '21.300'), ('Julio', '38.940'), ('Septiembre', '12.180'), ('Noviembre', '15.120')]),
    'steps': ''.join(f'<div class="st"><i>{i}</i><span>{t}</span></div>' for i, t in enumerate(
        ['Sumá las percepciones de tus resúmenes', 'Compará con "Mis Retenciones" en ARCA', 'Pedí la devolución desde el 1 de enero'], 1)),
    'facturas': '<span class="pill">Deducciones 2026</span>' + ''.join(
        f'<div class="r"><span>{d}</span><span>{t}</span><b>{m}</b></div>' for d, t, m in [('04/10', 'Psicóloga', '45.000,00'), ('10/10', 'Alquiler', '650.000,00'), ('22/10', 'Médico clínico', '38.000,00')]),
}

def og_html(tool, tag, title, sub, visual, h1=64):
    acc, soft = TOOLS[tool]
    return f'''<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head>
<body style="--acc:{acc};--soft:{soft};--h1:{h1}px"><div class="l">
<div class="brand">{FAVICON}Renglón</div>
<span class="tag">{tag}</span>
<h1>{title}</h1><p>{sub}</p>
<div class="u">renglon.com.ar</div></div>
<div class="card">{VISUALS[visual]}</div></body></html>'''

def images():
    """(file under public/, html) for every preview"""
    out = [('og.png', og_html('resumen', 'Gratis y sin subir el archivo', 'Tu resumen del banco o de la tarjeta, en Excel',
                              'Un movimiento por fila, con los saldos controlados.', 'sheet')),
           (f'og/{og_name("percepciones")}.png', og_html('perc', 'Desde el 1 de enero', '¿Cuánto te cobraron de percepciones del dólar tarjeta?',
                              'Sumá tus resúmenes y pedí la devolución del 30% a ARCA. Gratis.', 'perc', 52)),
           (f'og/{og_name("percepciones/devolucion")}.png', og_html('perc', 'Guía paso a paso', 'Cómo pedir la devolución del 30% del dólar tarjeta',
                              'Quién puede, qué necesitás y los errores comunes.', 'steps', 58)),
           (f'og/{og_name("siradig")}.png', og_html('siradig', 'Enero de 2027', 'Del QR de tus facturas al SiRADIG',
                              'Médicos, psicólogos y alquiler, sin tipear CUIT ni importes.', 'facturas'))]
    for b in BANKS:
        noun = f'la tarjeta {b["name"]}' if b.get('card') else b['name']
        title = f'Resumen de {noun} a Excel'
        out.append((f'og/{og_name("bancos/" + b["slug"])}.png', og_html('resumen', 'Gratis y sin subir el archivo', title,
                    'Un movimiento por fila, con los saldos controlados.', 'sheet', 64 if len(title) < 34 else 56)))
    return out

def main():
    (ROOT / 'favicon.svg').write_text(FAVICON)
    (ROOT / 'og').mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(**({'executable_path': os.environ['CHROMIUM']} if os.environ.get('CHROMIUM') else {}))
        pg = b.new_page(viewport={'width': 1200, 'height': 630})
        for name, doc in images():
            pg.set_content(doc, wait_until='networkidle')
            pg.evaluate('document.fonts.ready')
            Image.open(io.BytesIO(pg.screenshot())).convert('RGB').save(ROOT / name, optimize=True)
        icons = {}
        for size in (180, 48, 32, 16):
            pg.set_viewport_size({'width': size, 'height': size})
            pg.set_content(f'<style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>{FAVICON}')
            icons[size] = Image.open(io.BytesIO(pg.screenshot(omit_background=True))).convert('RGBA')
        b.close()
    # the touch icon sits on iOS home screens, which round the corners themselves: fill the square
    touch = Image.new('RGBA', (180, 180), INK); touch.alpha_composite(icons[180])
    touch.convert('RGB').save(ROOT / 'apple-touch-icon.png', optimize=True)
    icons[48].save(ROOT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=[icons[32], icons[16]])
    for name, _ in images()[:4] + [('favicon.svg', ''), ('favicon.ico', ''), ('apple-touch-icon.png', '')]:
        print(name, (ROOT / name).stat().st_size, 'bytes')
    print(len(images()), 'previews')


if __name__ == '__main__':
    main()
