"""Builds every HTML page of the site from one template, so the head, header and footer stay identical.
Run: python3 tools/build_pages.py"""
import html, json, pathlib, datetime, re
ROOT = pathlib.Path(__file__).resolve().parent.parent / 'public'
UPDATED = '19 de noviembre de 2026'   # terms
PRIVACY_UPDATED = '16 de diciembre de 2026'
CONTACT = 'gianfrancopolicari@gmail.com'
SITE = 'https://renglon.com.ar'
TODAY = datetime.date.today().isoformat()
NAME = 'Renglón'
OWNER = 'Gianfranco Policari'
REPO = 'https://github.com/GianPolicari/renglon'   # the code is published so anyone can check what it does with the file

# One id per entity (schema.org), so every page points to the same organization, site and app instead of repeating them.
ORG_ID, SITE_ID, APP_ID = f'{SITE}/#organization', f'{SITE}/#website', f'{SITE}/#app'
ORG_LD = {'@context': 'https://schema.org', '@type': 'Organization', '@id': ORG_ID, 'name': NAME, 'alternateName': ['Renglon', 'renglon.com.ar'],
          'url': SITE + '/', 'logo': {'@type': 'ImageObject', 'url': f'{SITE}/apple-touch-icon.png', 'width': 180, 'height': 180},
          'email': CONTACT, 'founder': {'@type': 'Person', 'name': OWNER}, 'areaServed': {'@type': 'Country', 'name': 'Argentina'}}
SITE_LD = {'@context': 'https://schema.org', '@type': 'WebSite', '@id': SITE_ID, 'name': NAME, 'alternateName': ['Renglon', 'renglon.com.ar'],
           'url': SITE + '/', 'inLanguage': 'es-AR', 'publisher': {'@id': ORG_ID}}

# sitemap <lastmod>: Google uses it only if it is consistently accurate, so a page keeps its old date unless its HTML changed
def _old_lastmods():
    f = ROOT / 'sitemap.xml'
    if not f.exists(): return {}
    return dict(re.findall(r'<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>', f.read_text()))
OLD_LASTMOD = _old_lastmods()
INDEXED = {}   # path ('/bancos/galicia/') -> lastmod, in build order; only pages that search engines may index

# small line icons, drawn inline (the CSP allows no outside images or icon fonts); color comes from the text
ICONS = {
    'mark': '<path d="M5 7h14M5 12h9M5 17h11"/>',
    'lock': '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'gift': '<path d="M20 12v8H4v-8M2 7h20v5H2zM12 21V7M12 7H8a2.5 2.5 0 0 1 0-5c3 0 4 5 4 5zM12 7h4a2.5 2.5 0 0 0 0-5c-3 0-4 5-4 5z"/>',
    'upload': '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    'cal': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
}
def icon(name):
    return f'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{ICONS[name]}</svg>'

# one color per tool (site.css): the body class picks it, the tabs show where you are
TOOL_CLASS = {'resumen': '', 'perc': 't-perc', 'mono': 't-mono', 'siradig': 't-siradig'}

HEADER = f'''<header class="mast"><div class="in">
  <a class="logo" href="/"><span class="mark">{icon('mark')}</span><b>{NAME}</b></a>
  <nav class="nav" aria-label="Secciones"><a href="/percepciones/devolucion/">Guías</a><a href="/bancos/">Bancos</a><a href="/preguntas/">Preguntas</a></nav>
</div></header>
<nav class="tools" aria-label="Herramientas"><div class="in"><a href="/">Resumen a Excel</a><a href="/percepciones/">Percepciones</a><span>Monotributo <small>pronto</small></span><a href="/siradig/">SiRADIG <small>pronto</small></a></div></nav>'''
FOOTER = f'''<footer class="foot"><div class="in">
  <nav aria-label="Más"><a href="/">Resumen a Excel</a><a href="/percepciones/">Percepciones del dólar tarjeta</a><a href="/percepciones/devolucion/">Cómo pedir la devolución</a><a href="/bancos/">Bancos y tarjetas</a><a href="/preguntas/">Preguntas frecuentes</a><a href="/privacidad/">Privacidad</a><a href="/terminos/">Términos</a><a href="/acerca/">Quiénes somos</a><a href="{REPO}" rel="noopener">Código</a><a href="mailto:{CONTACT}">Contacto</a></nav>
  <p>{NAME} convierte datos; no es asesoramiento contable ni impositivo. Revisá el resultado contra tu resumen.</p>
</div></footer>'''

BASE_SCRIPTS = ['/assets/chrome.js', '/telemetry.js']

# Link previews (og:image, drawn by tools/make_images.py): the pages people share on their own get one that says what the
# page is (a link to /percepciones/ in a Facebook group should not show the converter); the rest use the converter's.
OG_PAGES = ('percepciones', 'percepciones/devolucion', 'siradig')
def og_name(path):
    return path.replace('/', '-')
def og_for(path, title):
    if path in OG_PAGES or path.startswith('bancos/') and path != 'bancos':
        return f'{SITE}/og/{og_name(path)}.png', title
    return f'{SITE}/og.png', 'Renglón: tu resumen del banco o de la tarjeta, en Excel'


def page(path, title, desc, body, page_id, kind='other', scripts=(), prose=True, index=True, ld=(), tool='resumen', og_type='website'):
    url = f'{SITE}/{path}/' if path else f'{SITE}/'
    tags = '\n'.join(f'<script src="{src}"></script>' for src in BASE_SCRIPTS + list(scripts))
    # structured data (schema.org) for search engines and AI assistants: a data block, never run as a script
    ldjson = ''.join('<script type="application/ld+json">' + json.dumps(x, ensure_ascii=False).replace('</', '<\\/') + '</script>\n' for x in ld)
    robots = '' if index else '<meta name="robots" content="noindex">\n'
    cls = ' '.join(c for c in ('prose' if prose else '', TOOL_CLASS[tool]) if c)
    og_img, og_alt = og_for(path, title)
    canon = f'<link rel="canonical" href="{url}">\n<meta property="og:url" content="{url}">\n' if index else ''
    out = f'''<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
{robots}{canon}<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="{NAME}">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:locale" content="es_AR">
<meta property="og:image" content="{og_img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{html.escape(og_alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f7f6f2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#14171d" media="(prefers-color-scheme: dark)">
<meta name="msvalidate.01" content="25D806B706928D1296FFFD9DD5906BC7">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/figtree-latin-wght.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/fraunces-latin-opsz-wght.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/site.css">
{ldjson}</head>
<body data-software="{kind}" data-page="{page_id}"{f' class="{cls}"' if cls else ''}>
<a class="skiplink" href="#main">Saltar al contenido</a>
{HEADER}
<div class="wrap">
  <main id="main" tabindex="-1">
{body}
  </main>
</div>
{FOOTER}
{tags}
</body>
</html>
'''
    if path == '404':
        (ROOT / '404.html').write_text(out); return
    d = ROOT / path if path else ROOT
    d.mkdir(parents=True, exist_ok=True)
    f = d / 'index.html'
    same = f.exists() and f.read_text() == out
    if index:
        INDEXED[url[len(SITE):]] = OLD_LASTMOD.get(url, TODAY) if same else TODAY
    if not same:
        f.write_text(out)

# Bank pages: only what was actually tested. 'real' = real statements; 'shape' = invented statements with that bank's layout.
BANKS = [
 dict(slug='galicia', line='Tarjeta Visa y cuentas', name='Banco Galicia', short='Galicia', level='real',
      tested=['Tarjeta Visa: probado con resúmenes reales.', 'Caja de ahorro y cuenta corriente: probado con resúmenes inventados con el diseño de Galicia y de Galicia Plus.'],
      reads=['Crédito antes que Débito y la columna Origen, como los trae la cuenta.', 'Fechas como "05/SEP" sin año: el año sale de otras fechas del resumen.', 'En la tarjeta: cuotas (03/06), pesos y dólares por separado, impuestos y el pago del mes.']),
 dict(slug='santander', line='Cuentas en pesos y dólares, y tarjeta', name='Santander', short='Santander', level='shape',
      tested=['Cuenta y tarjeta: probado con resúmenes inventados con el diseño de Santander.'],
      reads=['La fecha centrada entre dos renglones de un mismo movimiento.', 'Importes escritos con su signo de moneda, como "$ 1.234,56" o "-U$S 59,64".', 'Pesos y dólares en el mismo resumen: cada parte se controla con sus propios saldos.', 'Columnas separadas para caja de ahorro y cuenta corriente, con un solo saldo.', 'En la tarjeta: fechas como "26 Octubre 05" seguidas solo del día.']),
 dict(slug='bbva', line='Varias cuentas en un mismo resumen', name='BBVA', short='BBVA', level='shape',
      tested=['Cuenta: probado con resúmenes inventados con el diseño de BBVA.', 'Tarjetas Visa y Mastercard procesadas por Prisma: probado con resúmenes inventados de ese diseño.'],
      reads=['Varias cuentas en el mismo resumen (pesos, dólares, euros), cada una con su control.', 'Débitos escritos con signo menos dentro de la columna Débito.', 'El cierre como "SALDO AL 30 DE SEPTIEMBRE".', 'Cuentas sin movimientos ("SIN MOVIMIENTOS"), que se saltean.']),
 dict(slug='macro', line='Caja de ahorro en pesos y en dólares', name='Banco Macro', short='Macro', level='shape',
      tested=['Cuenta: probado con resúmenes inventados con el diseño de Macro.'],
      reads=['Un "Detalle de movimiento" por cuenta (pesos y dólares), cada uno controlado aparte.', 'El saldo inicial como "SALDO ULTIMO EXTRACTO AL" y el final como "SALDO FINAL AL DIA".', 'La columna Referencia separada de la descripción.']),
 dict(slug='nacion', line='Cuenta corriente y caja de ahorro', name='Banco Nación', short='Nación', level='shape',
      tested=['Cuenta: probado con resúmenes inventados con el diseño de Banco Nación.'],
      reads=['Las filas "TRANSPORTE" del corte de página, que no son movimientos.', 'Saldos negativos con el signo menos al final ("1.234,56-").', 'La columna COMPROB. como referencia.']),
 dict(slug='comafi', line='Varias cuentas en un mismo resumen', name='Banco Comafi', short='Comafi', level='shape',
      tested=['Cuenta: probado con resúmenes inventados con el diseño de Comafi.'],
      reads=['Varias cuentas en el mismo resumen, con los títulos de las columnas repetidos en cada una.', 'Las filas "Transporte" y "SIN MOVIMIENTOS".', 'Descripciones que siguen en el renglón de abajo (por ejemplo el CUIT de una transferencia).', '"Saldo Anterior" y "Saldo al:" para el control.']),
 dict(slug='hipotecario', line='Tres diseños de cuenta', name='Banco Hipotecario', short='Hipotecario', level='shape',
      tested=['Cuenta: probado con resúmenes inventados con tres diseños distintos de Banco Hipotecario.'],
      reads=['Resúmenes que listan del movimiento más nuevo al más viejo: en el Excel quedan ordenados por fecha.', 'Saldo solo al cierre de cada día ("SALDO FINAL DEL DIA"): se usa como control.', 'Títulos de columna escritos en dos renglones, como "IMPORTE / MONEDA".', 'El destinatario de una transferencia en renglones aparte.']),
 dict(slug='patagonia', line='Cuenta corriente', name='Banco Patagonia', short='Patagonia', level='shape',
      tested=['Cuenta: probado con resúmenes inventados con el diseño de Banco Patagonia.'],
      reads=['Dos columnas de fecha (FECHA y FECHA VALOR): se usa la primera.', 'Saldos negativos con el signo menos al final.']),
 dict(slug='hsbc', line='Cuenta corriente', name='HSBC', short='HSBC', level='shape',
      tested=['Cuenta corriente: probado con resúmenes inventados con el diseño de HSBC.'],
      reads=['Importes con punto decimal ("1,234.56") en lugar de coma.', 'El signo menos al final del número.', 'Fechas como "05/SEP" sin año.']),
 dict(slug='icbc', line='Caja de ahorro, resumen trimestral', name='ICBC', short='ICBC', level='shape',
      tested=['Caja de ahorro: probado con resúmenes inventados con el diseño de ICBC.', 'Si el PDF tiene contraseña, la escribís en la página y se abre en tu navegador.'],
      reads=['Fechas como "10-09" sin año: el año sale del período del resumen ("PERIODO 01-09-2026 AL 30-11-2026").', 'El saldo impreso solo en el último movimiento de cada día.', 'Débitos con el signo menos al final ("4.800,00-") y las columnas Origen y Canal.', 'El saldo final al pie, en la línea de totales ("SALDO FINAL AL 30/11/2026").']),
 dict(slug='mercado-pago', line='Resumen en dólares', name='Mercado Pago', short='Mercado Pago', level='shape',
      tested=['Resumen de dólares: probado con resúmenes inventados con su diseño.', 'Resumen de la cuenta en pesos: todavía no lo probamos.'],
      reads=['Fechas como "05-09-2026".', 'Cuántos pesos se usaron en cada compra o venta de dólares, en la columna "Monto local" del Excel.', 'La cotización del dólar de cada fila, que no se mezcla con los importes.']),
 dict(slug='arq', line='Billetera en dólares', name='ARQ', short='ARQ', level='real',
      tested=['Billetera en dólares: probado con resúmenes reales.'],
      reads=['Fechas en inglés como "Oct 09" y números con punto decimal.', 'Montos de 0 a 2 decimales con su signo ("+ 35.2", "- 100").', 'El equivalente en moneda local de cada movimiento, en "Moneda local" y "Monto local".', 'El saldo de cada fila, calculado desde el balance de inicio porque el resumen no lo trae.']),
 dict(slug='visa', line='De cualquier banco', name='Visa', short='Visa', level='real', card=True,
      tested=['Probado con resúmenes reales de Visa de Banco Galicia y con ejemplos inventados de otros proyectos y de Prisma.'],
      reads=['Consumos, cuotas (03/06), impuestos, cargos y el pago del mes, cada uno con su tipo.', 'Pesos y dólares en columnas separadas, cada moneda con su control.', 'El total de consumos de cada tarjeta adicional.']),
 dict(slug='mastercard', line='De cualquier banco', name='Mastercard', short='Mastercard', level='shape', card=True,
      tested=['Probado con resúmenes inventados con el diseño de Prisma y de Fiserv.'],
      reads=['Fechas como "05 Oct 26".', 'El número de cupón separado de la descripción.', 'Pesos y dólares por separado, con el control de cada moneda.']),
 dict(slug='american-express', line='Pesos y dólares', name='American Express', short='American Express', level='shape', card=True,
      tested=['Probado con resúmenes inventados con el diseño de American Express.'],
      reads=['Las columnas "Importe en $" e "Importe en U$S".', 'Cuotas escritas dentro de la descripción.']),
 dict(slug='cabal', line='De cualquier banco', name='Cabal', short='Cabal', level='shape', card=True,
      tested=['Probado con un resumen de ejemplo de otro proyecto de código abierto.'],
      reads=['Consumos, cuotas, impuestos y pagos en pesos y en dólares.']),
 dict(slug='provincia', line='Cuentas y tarjetas', name='Banco Provincia', short='Provincia', level='pending', tested=[], reads=[]),
 dict(slug='ciudad', line='Cuentas y tarjetas', name='Banco Ciudad', short='Ciudad', level='pending', tested=[], reads=[]),
 dict(slug='supervielle', line='Cuentas y tarjetas', name='Supervielle', short='Supervielle', level='pending', tested=[], reads=[]),
 dict(slug='credicoop', line='Cuentas y tarjetas', name='Banco Credicoop', short='Credicoop', level='pending', tested=[], reads=[]),
 dict(slug='bancor', line='Cuentas y tarjetas', name='Bancor', short='Bancor', level='pending', tested=[], reads=[]),
 dict(slug='santa-fe', line='Cuentas y tarjetas', name='Banco Santa Fe', short='Santa Fe', level='pending', tested=[], reads=[]),
 dict(slug='brubank', line='Cuenta digital y tarjeta', name='Brubank', short='Brubank', level='pending', tested=[], reads=[]),
 dict(slug='uala', line='Cuenta digital y tarjeta', name='Ualá', short='Ualá', level='pending', tested=[], reads=[]),
 dict(slug='naranja-x', line='Cuenta digital y tarjeta', name='Naranja X', short='Naranja X', level='pending', tested=[], reads=[]),
]

BADGE = {'real': ('ok', 'Resúmenes reales'), 'shape': ('warn', 'Ejemplos inventados'), 'pending': ('none', 'Sin probar todavía')}

def bank_card(b, compact=False):
    cls, txt = BADGE[b['level']]
    badge = '' if compact else f'<span class="badge {cls}">{txt}</span>'
    return f'<a class="bcard" href="/bancos/{b["slug"]}/"><b>{b["name"]}</b><span>{b["line"]}</span>{badge}</a>'

def bank_grid(items, compact=False):
    return f'<div class="bgrid{" compact" if compact else ""}">' + ''.join(bank_card(b, compact) for b in items) + '</div>'

def bank_faq(b, noun):
    """Questions people ask a search engine or an AI assistant about this bank, answered in the first sentence."""
    the = 'la ' if b.get('card') else ''
    status = {'real': ' '.join(b['tested']),
              'shape': ' '.join(b['tested']) + ' Si el tuyo no sale bien, podés mandarnos solo su diseño, sin tus datos, desde la misma página.',
              'pending': f'Todavía no lo probamos con un resumen de {b["name"]}: puede funcionar igual, porque {NAME} lee los títulos de las columnas en lugar de usar una plantilla fija.'}[b['level']]
    qs = [(f'¿Cómo paso el resumen de {the}{noun} a Excel?',
           f'Con {NAME}: bajá el PDF del resumen desde el home banking, soltalo en renglon.com.ar/bancos/{b["slug"]}/ y bajá el Excel (.xlsx) o el .csv, '
           f'con un movimiento por fila y los saldos controlados. Es gratis, no hace falta registrarse y el PDF se lee en tu navegador: no se sube a ningún servidor. {status}'),
          (f'¿Es seguro pasar el resumen de {b["short"]} a Excel con {NAME}?',
           'El PDF no se sube: se abre y se convierte dentro de tu navegador, así que no vemos nombres, números de cuenta, CBU ni importes. '
           'Para comprobarlo, cargá la página, cortá internet y convertí el resumen: funciona igual. Revisá siempre el Excel contra el resumen original.')]
    if b.get('card') or any('arjeta' in t for t in b['tested']):
        qs.append((f'¿Sirve para sumar las percepciones del dólar tarjeta de {b["short"]}?',
                   f'Sí, si el resumen de la tarjeta trae las percepciones a cuenta de Ganancias (por ejemplo "DB.RG 5617 30%"). En renglon.com.ar/percepciones/ soltás los resúmenes del año '
                   'y te arma el neto de cada mes, restando lo que el banco ya te devolvió, para comparar con "Mis Retenciones" en ARCA antes de pedir la devolución.'))
    return qs

def faq_ld(qs):
    return {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in qs]}

def faq_section(title, qs):
    items = ''.join(f'\n    <details><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>' for q, a in qs)
    return f'''
  <section class="step faq">
    <h2>{title}</h2>{items}
  </section>'''

WALLETS = ('mercado-pago', 'arq')   # no credit card statement of their own

def perc_section(b, noun):
    """How the percepción of the dólar tarjeta shows up in this bank's or card's statement, linked to the calculator and the guide.
    Says only what the site has seen: an untested bank gets the general wording, a card brand its own line."""
    if b['slug'] in WALLETS: return ''
    lines = {'visa': '<code>DB.RG 5617 30%</code>', 'american-express': '<code>DB.RG 5617 30%</code>',
             'mastercard': '<code>PERCEP. AFIP RG 4815 30%</code> en algunos bancos, o <code>DB.RG 5617 30%</code>'}
    seen = b.get('card') or any('arjeta' in t for t in b['tested'])
    if b['slug'] in lines:
        how = f'Suele figurar como {lines[b["slug"]]}.'
    elif b['slug'] == 'cabal' or not seen:
        how = ('El nombre de la línea cambia según quién arma el resumen. En la mayoría figura como <code>DB.RG 5617 30%</code> (Visa y American Express) '
               'o <code>PERCEP. AFIP RG 4815 30%</code> (Mastercard en algunos bancos).')
    else:
        how = 'Suele figurar como <code>DB.RG 5617 30%</code> (Visa y American Express) o <code>PERCEP. AFIP RG 4815 30%</code> (Mastercard en algunos bancos).'
    card = 'la ' + noun if b.get('card') else 'la tarjeta de ' + b['name']
    title = f'en el resumen de {card if b.get("card") else b["name"]}' if seen else 'en tu resumen'
    lead = '' if seen else f'Si tenés {card}: '
    return f'''
  <section class="step">
    <h2>Las percepciones del dólar tarjeta {title}</h2>
    <p>{lead}{"c" if lead else "C"}uando pagás en dólares con {"ella" if lead else card}, el resumen trae el 30% a cuenta de Ganancias en una línea aparte. {how} Si pagaste el saldo en dólares con dólares propios antes del vencimiento, el banco suele devolverla en el resumen siguiente, con una línea como <code>DEV.IMP. RG 5617</code>.</p>
    <p>Si no estás inscripto en Ganancias ni en Bienes Personales, esa plata se le puede pedir a ARCA desde el 1 de enero de 2027. Para saber cuánto es, soltá los resúmenes del año en la <a href="/percepciones/">calculadora de percepciones</a>: te arma el neto de cada mes, sin tipear montos. <a href="/percepciones/devolucion/">Cómo pedir la devolución, paso a paso</a>.</p>
  </section>'''

CARDS_NOTE = 'El resumen de la tarjeta lo arma la procesadora (Prisma, Fiserv o la propia marca), no el banco: una Visa de un banco se parece mucho a la de otro. Si tu banco no está, entrá por tu tarjeta.'

def bank_pages():
    for b in BANKS:
        what = 'tarjeta' if b.get('card') else 'resumen'
        noun = f'tarjeta {b["name"]}' if b.get('card') else b['name']
        h1 = f'Resumen de {"la " if b.get("card") else ""}{noun} a Excel'
        lede = (f'Pasá el resumen PDF de tu {noun} a Excel, con un movimiento por fila y los saldos controlados. '
                'Gratis, y el archivo se lee en tu navegador: nunca se sube a ningún servidor.')
        status = {'real': '<span class="badge ok">Probado con resúmenes reales</span>', 'shape': '<span class="badge warn">Probado con ejemplos inventados</span>',
                  'pending': '<span class="badge none">Sin probar todavía</span>'}[b['level']]
        if b['level'] == 'pending':
            b = dict(b, tested=[f'Todavía no tuvimos un resumen de {b["name"]} para probar. {NAME} lee los títulos de las columnas (Fecha, Concepto, Débitos, Créditos, Saldo) en lugar de usar una plantilla fija, así que puede funcionar igual: probalo.'],
                     reads=['Si es el resumen de una tarjeta Visa o Mastercard de este banco, suele tener el mismo diseño que las de otros bancos: mirá las páginas de esas tarjetas.',
                            'Si trae varias cuentas (pesos, dólares, cuenta corriente), cada una se controla por separado.',
                            'Si no se puede leer, mandanos solo su diseño desde esta página y lo sumamos.'])
        qs = bank_faq(b, noun)
        perc = perc_section(b, noun)
        same = [o for o in BANKS if o['slug'] != b['slug'] and bool(o.get('card')) == bool(b.get('card'))]
        extra = f'''
  <section class="step bank">
    <h2>El resumen de {b["short"]}</h2>
    <p>{status}</p>
    {f'<p>{html.escape(b["tested"][0])}</p>' if b['level'] == 'pending' else '<ul>' + ''.join(f'<li>{html.escape(t)}</li>' for t in b['tested']) + '</ul>'}
    <h3>{'Qué tener en cuenta' if b['level'] == 'pending' else 'Qué tiene en cuenta'}</h3>
    <ul>{''.join(f'<li>{html.escape(t)}</li>' for t in b['reads'])}</ul>
    <p>{'' if b['level'] == 'pending' else 'Los resúmenes cambian de diseño con el tiempo. Si el tuyo no sale bien, podés mandarnos solo su diseño, sin tus datos, desde esta misma página. '}{NAME} no está vinculado con {b["name"]}.</p>
  </section>{perc}{faq_section('Preguntas frecuentes', qs)}
  <section class="step">
    <h2>{'Otras tarjetas' if b.get('card') else 'Otros bancos y billeteras'}</h2>
    {bank_grid(same, compact=True)}
    <p class="more-link"><a href="/bancos/">{'Ver los bancos' if b.get('card') else 'Ver también las tarjetas de crédito'}</a></p>
  </section>'''
        page(f'bancos/{b["slug"]}', f'Resumen de {noun} a Excel, gratis | {NAME}',
             f'Pasá el resumen PDF de tu {noun} a Excel con un movimiento por fila y control de saldos. Gratis y sin subir el archivo.',
             converter(h1, lede, extra), f'/bancos/{b["slug"]}', prose=False, scripts=['/resumen.js', '/xlsx-lite.js', '/app.js'],
             ld=[faq_ld(qs), crumbs(('Inicio', '/'), ('Bancos y tarjetas', '/bancos/'), (b['name'], f'/bancos/{b["slug"]}/'))])
    banks = [b for b in BANKS if not b.get('card') and b['level'] != 'pending']; cards = [b for b in BANKS if b.get('card')]; pending = [b for b in BANKS if b['level'] == 'pending']
    body = f'''  <h1>Bancos y tarjetas</h1>
  <p class="lede">{NAME} lee los títulos de las columnas del resumen en lugar de usar una plantilla fija, así que también puede andar con bancos que no están acá. Esto es lo que probamos.</p>
  <section class="step">
    <h2>Bancos y billeteras</h2>
    {bank_grid(banks)}
  </section>
  <section class="step">
    <h2>Tarjetas de crédito</h2>
    <p>{CARDS_NOTE}</p>
    {bank_grid(cards)}
  </section>
  <section class="step">
    <h2>Todavía sin probar</h2>
    <p>No tuvimos todavía un resumen de estos para probar. Pueden funcionar igual: probalo, y si no sale, mandanos solo su diseño, sin tus datos, desde la misma página.</p>
    {bank_grid(pending)}
  </section>
  <p class="notice">"Resúmenes reales": probado con resúmenes de verdad. "Ejemplos inventados": probado con resúmenes armados con el diseño de ese banco y datos inventados. ¿El tuyo no sale bien? <a href="/">Probalo igual</a>: si no se puede leer, podés mandarnos solo su diseño, sin tus datos.</p>'''
    page('bancos', f'Bancos y tarjetas que lee | {NAME}', 'Qué bancos y tarjetas de Argentina probamos para pasar el resumen PDF a Excel, y con qué resúmenes.', body, '/bancos',
         ld=[crumbs(('Inicio', '/'), ('Bancos y tarjetas', '/bancos/'))])

APP_LD = {
    '@context': 'https://schema.org', '@type': 'WebApplication', '@id': APP_ID, 'name': NAME, 'url': SITE + '/', 'publisher': {'@id': ORG_ID},
    'description': 'Conversor gratuito de resúmenes bancarios y de tarjeta de crédito de Argentina, de PDF a Excel o CSV, con control de saldos. El PDF se lee en el navegador y no se sube a ningún servidor.',
    'applicationCategory': 'FinanceApplication', 'operatingSystem': 'Cualquiera (navegador web)', 'inLanguage': 'es-AR', 'areaServed': {'@type': 'Country', 'name': 'Argentina'},
    'isAccessibleForFree': True, 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'ARS'},
    'featureList': ['Un movimiento por fila, con fechas e importes como números', 'Control de saldos: saldo anterior más movimientos contra el saldo final',
                    'Cuentas en pesos y en dólares, y tarjetas de crédito con cuotas', 'Varias cuentas en un mismo resumen, cada una controlada aparte',
                    'Excel (.xlsx) y CSV', 'El archivo no se sube: se lee en el navegador'],
}

def crumbs(*items):
    return {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': SITE + u} for i, (n, u) in enumerate(items)]}

PW_FORM = '''      <form class="pwform" id="pwForm" hidden>
        <label for="pwInput"><b>Este PDF tiene contraseña.</b> Escribila para abrirlo: se usa solo en tu navegador y no se guarda. En ICBC suelen ser los primeros dígitos de tu DNI.</label>
        <div class="row"><input type="password" id="pwInput" autocomplete="off" spellcheck="false"><button class="primary" type="submit">Abrir</button><button type="button" id="pwCancel">Cancelar</button></div>
        <p class="notice" id="pwMsg" role="status"></p>
      </form>
'''

LAYOUT_CARD = '''  <section class="step" id="layoutCard" hidden>
    <h2>Ayudanos a leer este resumen</h2>
    <p><span id="layoutWhy">Este formato no se pudo leer completo. Podés mandarnos </span><b>solo su diseño</b>: las palabras de los títulos de las columnas (como "Fecha" o "Saldo"), cada otra palabra cambiada por T y cada número por 9, y dónde está cada valor en la página. Nada de nombres, CBU, números de cuenta ni importes.</p>
    <div class="row"><button class="primary" id="layoutSend">Mandar el diseño</button><button class="linkbtn" id="layoutShow">Ver exactamente qué se manda</button></div>
    <p class="notice" id="layoutMsg" role="status"></p>
    <pre class="layoutpre" id="layoutPreview" hidden></pre>
  </section>
'''

def converter(h1, lede, extra='', after=''):
    """The converter (home page and every bank page): heading, upload panel, results, then `extra` before "Cómo funciona"."""
    return f'''  <div class="hero">
    <div>
      <h1>{h1}</h1>
      <p class="lede">{lede}</p>
      <ul class="facts">
        <li>{icon('lock')}<span><b>Privado.</b> El PDF no sale de tu computadora ni de tu celular.</span></li>
        <li>{icon('check')}<span><b>Controlado.</b> Los saldos tienen que cerrar; si no, te marcamos dónde.</span></li>
        <li>{icon('gift')}<span><b>Gratis.</b> Sin registrarte y sin límite de resúmenes.</span></li>
      </ul>
    </div>
    <div class="panel">
      <h2 class="sr">Convertir un resumen</h2>
      <label class="drop" id="drop">
        <input type="file" id="file" accept="application/pdf" aria-labelledby="dropTitle dropBtn" aria-describedby="dropHint">
        <span class="up">{icon('upload')}</span>
        <strong id="dropTitle"><span class="drag">Arrastrá el PDF acá</span><span class="tap">Elegí el PDF de tu resumen</span></strong>
        <small id="dropHint">Cuentas en pesos o en dólares y tarjetas de crédito. Mejor el original del home banking; un PDF escaneado también se lee, más lento. Hasta 25 MB.</small>
        <span class="btn primary" id="dropBtn">Elegir archivo</span>
      </label>
      <p class="samples">¿No tenés uno a mano? Probá un ejemplo inventado: <button class="linkbtn" id="demo1">cuenta con débitos y créditos</button>, <button class="linkbtn" id="demo2">cuenta con importe y saldo</button> o <button class="linkbtn" id="demo3">tarjeta de crédito</button>.</p>
      <div id="status" role="status" aria-live="polite"></div>
{PW_FORM}      <p class="notice" id="sampleNote" hidden></p>
    </div>
  </div>

{LAYOUT_CARD}
  <section class="step" id="warnCard" hidden>
    <h2>Revisá antes de usarlo</h2>
    <ul class="warn" id="warns"></ul>
  </section>

  <section class="step" id="dlCard" hidden>
    <h2>Bajá el Excel</h2>
    <div class="row"><button class="primary" id="dlX">Bajar en Excel (.xlsx)</button><button id="dlC">.csv en su lugar</button></div>
    <p class="notice">Fechas como fechas e importes como números, listos para sumar o filtrar.</p>
    <p class="perchint" id="percHint" hidden></p>
    <div class="feedback" id="tfb" hidden><span class="fbq">¿Los saldos coinciden con tu resumen?</span><button data-tfb="totals_match">Sí</button><button data-tfb="totals_differ">No</button></div>
    <p class="convshare" id="convShare" hidden>¿Tu contador o alguien que conocés pasa resúmenes a mano? <a id="convWa" href="https://wa.me/?text=Para%20pasar%20el%20resumen%20del%20banco%20o%20de%20la%20tarjeta%20de%20PDF%20a%20Excel%2C%20gratis%20y%20sin%20subir%20el%20archivo%3A%20https%3A//renglon.com.ar/%3Futm_source%3Dwhatsapp_excel" target="_blank" rel="noopener">Pasale {NAME} por WhatsApp</a>. Se manda solo el link, nada de tu resumen.</p>
  </section>

  <details class="more step-gap" id="results" hidden>
    <summary><span>Control de saldos <span class="pill" id="sumState"></span></span></summary>
    <div class="in">
      <div class="sum" id="sum"></div>
    </div>
  </details>

  <details class="more step-gap" id="rowsCard" hidden>
    <summary><span>Movimientos leídos del PDF <span class="tag" id="rowCount"></span></span></summary>
    <div class="in">
      <div class="rowshead"><label class="tag"><input type="checkbox" id="onlyFlag"> Mostrar solo los que hay que revisar</label></div>
      <div class="tablewrap" tabindex="0" role="region" aria-label="Movimientos leídos del PDF"><table><thead id="thead"></thead><tbody id="tbody"></tbody></table></div>
    </div>
  </details>
{extra}
  <section class="step how">
    <h2>Cómo funciona</h2>
    <ol>
      <li><b>Bajá el PDF del home banking</b>El resumen mensual de tu cuenta o de tu tarjeta, tal como lo da el banco.</li>
      <li><b>Soltalo en esta página</b>Se lee en tu navegador: no hay servidor que reciba el archivo.</li>
      <li><b>Revisá que los saldos cierren y bajá el Excel</b>Si los saldos cierran, el Excel está completo. Si no, te marcamos qué fila revisar.</li>
    </ol>{after}
  </section>'''

TOOLCARDS = f'''

  <section class="step">
    <h2>Más herramientas</h2>
    <div class="toolcards">
      <a class="toolcard t-perc" href="/percepciones/"><b>Percepciones del dólar tarjeta</b><span>Sumá lo que te cobraron en el año y pedí la devolución a ARCA.</span><span class="go">Abrir</span></a>
      <div class="toolcard t-mono"><span class="tag2">Pronto</span><b>Control del monotributo</b><span>Tu facturación del año contra el tope de tu categoría.</span><a class="go" href="mailto:{CONTACT}?subject=Avisame%20cuando%20est%C3%A9%20el%20control%20del%20monotributo&amp;body=Hola%2C%20quiero%20que%20me%20avisen%20cuando%20est%C3%A9%20lista%20la%20herramienta%20de%20el%20control%20del%20monotributo." data-notify="monotributo">Avisame cuando esté</a></div>
      <a class="toolcard t-siradig" href="/siradig/"><span class="tag2">Enero 2027</span><b>Del QR al SiRADIG</b><span>Tus facturas de médicos y alquiler, listas para cargar como deducciones.</span><span class="go">Ver más</span></a>
    </div>
  </section>'''

def promo_video(cls, title, slug, text):
    """a 30-second captioned video, no sound; the paragraph carries the same content as text"""
    return f'''

  <section class="step promo{cls}">
    <h2>{title}</h2>
    <video class="promo-video" controls playsinline preload="none" width="1920" height="1080" poster="/media/{slug}.jpg" aria-describedby="promoText">
      <source src="/media/{slug}.mp4" type="video/mp4">
    </video>
    <p id="promoText">{text}</p>
  </section>'''

def video_ld(name, desc, slug):
    return {'@context': 'https://schema.org', '@type': 'VideoObject', 'name': name, 'description': desc,
            'thumbnailUrl': f'{SITE}/media/{slug}.jpg', 'contentUrl': f'{SITE}/media/{slug}.mp4', 'uploadDate': '2026-12-14T12:00:00-03:00', 'duration': 'PT30S', 'inLanguage': 'es-AR'}

EXCEL_VIDEO = promo_video('', 'Tu resumen a Excel, en 30 segundos', 'renglon-excel-30s',
    'Soltá el PDF del home banking y Renglón te arma un movimiento por fila, con fecha, detalle e importe. Además controla que los saldos cierren, así sabés que no falta nada. Es gratis y el PDF se lee en tu navegador.')
EXCEL_VIDEO_LD = video_ld('Tu resumen a Excel, en 30 segundos',
    'Cómo pasar con Renglón el resumen PDF de tu banco a Excel, con un movimiento por fila y control de saldos. Con un resumen inventado.', 'renglon-excel-30s')
PERC_VIDEO = promo_video(' t-perc', 'Las percepciones del dólar tarjeta, en 30 segundos', 'renglon-percepciones-30s',
    'Si pagaste algo en dólares con la tarjeta, el banco te cobró un 30% más a cuenta de Ganancias. Soltá tus resúmenes y te sumamos, mes por mes, lo que te cobraron menos lo que el banco ya te devolvió. La devolución se pide a ARCA desde el 1 de enero.')
PERC_VIDEO_LD = video_ld('Las percepciones del dólar tarjeta, en 30 segundos',
    'Cómo sumar con Renglón las percepciones del dólar tarjeta de tus resúmenes, mes por mes y neto de devoluciones, para pedir la devolución a ARCA. Con un resumen inventado.', 'renglon-percepciones-30s')

def home():
    tested = [b for b in BANKS if b['level'] != 'pending']
    names = ['Galicia', 'Santander', 'BBVA', 'Macro', 'Nación']
    extra = ''
    after = f'''
  <p class="banksline">Probado con {', '.join(names)} y {len(tested) - len(names)} bancos, billeteras y tarjetas más. <a href="/bancos/">Ver todos</a>.</p>'''
    # the season of the refund (the percepciones of a year are asked for from 1 January; employees until 31 March):
    # chrome.js hides it outside data-season, so the static page needs no rebuild when it ends
    season = f'''  <a class="season t-perc" href="/percepciones/" data-season="12-01/03-31">{icon('cal')}<span><b>Desde el 1 de enero pedís la devolución del 30% del dólar tarjeta.</b><span class="extra"> Sumá cuánto te cobraron en 2026, gratis y sin subir tus resúmenes.</span></span><span class="go">Sumar mis percepciones</span></a>
'''
    body = season + converter('Tu resumen del banco o de la tarjeta, en Excel',
                     'Un movimiento por fila, con los saldos controlados. El PDF se lee en tu navegador y nunca se sube a ningún servidor.', extra, after)
    page('', f'{NAME}: resumen bancario o de tarjeta de PDF a Excel, gratis',
         'Pasá el resumen PDF de tu banco o tarjeta de crédito a Excel, con un movimiento por fila y control de saldos. Gratis y sin subir el archivo.',
         body + EXCEL_VIDEO + TOOLCARDS, '/', prose=False, scripts=['/resumen.js', '/xlsx-lite.js', '/app.js'],
         ld=[ORG_LD, SITE_LD, APP_LD, EXCEL_VIDEO_LD])

def perc_page():
    """Percepciones del dólar tarjeta: its own tool. Several statements at once, summed by month; no balance check or rows here."""
    body = f"""  <div class="hero">
    <div>
      <h1>Calculadora de percepciones del dólar tarjeta</h1>
      <p class="lede">No tenés que tipear montos: soltá los PDF de los resúmenes de tu tarjeta y te armamos, mes por mes, cuánto te cobraron del 30% a cuenta de Ganancias, descontando lo que el banco ya te devolvió. Gratis, y los PDF se leen en tu navegador: no se suben a ningún servidor.</p>
      <p class="deadline">{icon('cal')}<span><b>La devolución de lo cobrado en 2026 se pide desde el 1 de enero de 2027.</b> Si trabajás en relación de dependencia, se carga en el SiRADIG hasta el 31 de marzo de 2027.</span></p>
    </div>
    <div class="panel">
      <h2 class="sr">Tus resúmenes de tarjeta</h2>
      <label class="drop" id="drop">
        <input type="file" id="file" accept="application/pdf" multiple aria-labelledby="dropTitle dropBtn" aria-describedby="dropHint">
        <span class="up">{icon('upload')}</span>
        <strong id="dropTitle"><span class="drag">Arrastrá los PDF acá</span><span class="tap">Elegí los PDF de tus resúmenes</span></strong>
        <small id="dropHint">Podés elegir varios a la vez: los de todo el año. Si repetís uno, no se suma dos veces. Mejor los originales del home banking; un PDF escaneado también se lee, más lento.</small>
        <span class="btn primary" id="dropBtn">Elegir archivos</span>
      </label>
      <p class="samples">¿Querés ver cómo queda? Probá con un <button class="linkbtn" id="demoPerc">resumen inventado con percepciones</button>.</p>
      <div id="status" role="status" aria-live="polite"></div>
{PW_FORM}      <p class="notice" id="sampleNote" hidden></p>
    </div>
  </div>

{LAYOUT_CARD}
  <section class="step perc" id="percCard" hidden>
    <h2>Tus percepciones</h2>
    <p id="percNow" hidden></p>
    <div id="percYear" hidden>
      <div class="perctotal"><span>Neto para pedir la devolución</span><b id="percTotal"></b><span class="tag" id="percCount"></span></div>
      <div class="share" id="percShare" hidden>
        <div class="row"><a class="btn primary" id="shareWa" href="https://wa.me/" target="_blank" rel="noopener">Compartir por WhatsApp</a><button class="linkbtn" id="shareImg">Compartir como imagen</button></div>
        <p class="notice">¿Conocés a alguien que paga en dólares con la tarjeta? Se comparte solo el total y el link a {NAME}: tus resúmenes no salen de tu navegador.</p>
      </div>
      <details class="more">
        <summary><span>Ver mes por mes</span></summary>
        <div class="in">
          <div class="tablewrap"><table>
            <caption class="sr">Percepciones por mes, en pesos</caption><thead><tr><th>Mes</th><th class="n">Percepciones ($)</th><th class="n">Devoluciones ($)</th><th class="n">Neto ($)</th></tr></thead>
            <tbody id="percRows"></tbody>
          </table></div>
          <ul class="percfiles" id="percFiles"></ul>
        </div>
      </details>
      <div class="row"><button class="primary" id="percX">Bajar en Excel</button><button id="percReset">Empezar de nuevo</button></div>
    </div>
    <p class="notice">Antes de pedir la devolución, compará el neto de cada mes con "Mis Retenciones" en ARCA. Si falta alguna, consultá antes de cargarla a mano: ARCA revisa las que se cargan manualmente. No se guarda nada: si cerrás la página, se borra. ¿Querés también todos los movimientos? <a href="/">Pasá el resumen a Excel</a>.</p>
  </section>
{PERC_VIDEO}

  <section class="step bank" id="guia">
    <h2>Cómo pedir la devolución, paso a paso</h2>
    <p class="answer"><b>En corto:</b> si no estás inscripto en Ganancias ni en Bienes Personales, podés pedirle a ARCA que te devuelva el 30% que te cobraron en 2026 por pagar en dólares con la tarjeta. Se pide desde el 1 de enero de 2027 en el servicio "Devolución de percepciones", una solicitud por mes. Si sos empleado y te retienen Ganancias, va en el SiRADIG hasta el 31 de marzo de 2027.</p>
    <p>El 30% se cobra en cualquier pago en dólares con la tarjeta: una suscripción, una compra en una tienda del exterior, un pasaje.</p>
    <ol class="guide">
      <li><b>Sumá tus resúmenes acá.</b><span>Te queda el neto de cada mes: percepciones menos lo que el banco te devolvió.</span></li>
      <li><b>Compará con "Mis Retenciones".</b><span>Entrá a ARCA con tu clave fiscal, abrí "Mis Retenciones" y filtrá por el año. Cada mes tendría que coincidir con lo que te armamos acá.</span></li>
      <li><b>Pedí la devolución según tu caso.</b><span>Abrí el tuyo:</span></li>
    </ol>
    <div class="cases">
      <details><summary>Empleado en relación de dependencia</summary><p>O jubilado al que le retienen Ganancias: en "SiRADIG – Trabajador", en el formulario del año, punto "Otras retenciones, percepciones y pagos a cuenta". Hasta el 31 de marzo.</p></details>
      <details><summary>No inscripto en Ganancias ni en Bienes Personales</summary><p>En el servicio "Devolución de percepciones" de ARCA, una solicitud por cada mes con percepciones. La plata se acredita en la cuenta bancaria o billetera que tengas registrada en ARCA.</p></details>
      <details><summary>Inscripto en Ganancias o Bienes Personales</summary><p>No se devuelve aparte. Se descuentan como pago a cuenta en tu declaración jurada anual.</p></details>
    </div>
    <h3>Cómo aparecen en el resumen</h3>
    <ul class="codes">
      <li><code>DB.RG 5617 30%</code> Visa y American Express. El número entre paréntesis es el consumo sobre el que se calculó.</li>
      <li><code>PERCEP. AFIP RG 4815 30%</code> Mastercard en algunos bancos.</li>
      <li><code>DEV.IMP. RG 5617</code> La devolución del banco cuando pagaste esos consumos en dólares. Se resta, y en ARCA suele figurar como percepción anulada.</li>
      <li><code>IVA RG 4240</code> (servicios digitales) y las percepciones de <b>Ingresos Brutos</b>: las mostramos aparte en el Excel, porque no entran en esta devolución.</li>
    </ul>
    <p><a href="/percepciones/devolucion/">Ver la guía completa, con lo que necesitás antes de empezar y los errores comunes</a>.</p>
    <p>{NAME} suma lo que dice el resumen y no es asesoramiento impositivo. Si no sabés si te corresponde la devolución, consultá con un contador.</p>
  </section>{faq_section('Preguntas frecuentes', PERC_FAQ)}"""
    page('percepciones', 'Calculadora de percepciones del dólar tarjeta 2026, desde tu resumen',
         'Calculá las percepciones del 30% del dólar tarjeta 2026 desde los PDF de tus resúmenes, neto de devoluciones, para pedir la devolución a ARCA desde el 1/1/2027.',
         body, '/percepciones', prose=False, scripts=['/resumen.js', '/xlsx-lite.js', '/share.js', '/app.js'], tool='perc',
         ld=[PERC_LD, PERC_VIDEO_LD, faq_ld(PERC_FAQ), crumbs(('Inicio', '/'), ('Percepciones del dólar tarjeta', '/percepciones/'))])

PERC_FAQ = [
 ('¿Cómo pido la devolución del 30% del dólar tarjeta?', 'Sumá lo que te cobraron cada mes con tus resúmenes de tarjeta, comparalo con "Mis Retenciones" en ARCA y pedilo según tu caso. Si no estás inscripto en Ganancias ni en Bienes Personales, en el servicio "Devolución de percepciones" de ARCA, desde el 1 de enero de 2027 y con una solicitud por cada mes. Si sos empleado y te retienen Ganancias, en el SiRADIG, hasta el 31 de marzo de 2027. Si estás inscripto en Ganancias o Bienes Personales, se descuentan en tu declaración jurada anual.'),
 ('¿Cómo sumo las percepciones del dólar tarjeta de todo el año?', 'Soltá en renglon.com.ar/percepciones/ los PDF de los resúmenes de tu tarjeta, todos juntos. Renglón busca las líneas de percepción (como DB.RG 5617 30% o PERCEP. AFIP RG 4815 30%), resta lo que el banco ya te devolvió (DEV.IMP. RG 5617) y te arma el neto de cada mes y el total. Si repetís un resumen, no se suma dos veces. Es gratis y los PDF se leen en tu navegador: no se suben a ningún servidor.'),
 ('¿Cómo aparecen las percepciones en el resumen de la tarjeta?', 'Suelen figurar como DB.RG 5617 30% (Visa y American Express) o PERCEP. AFIP RG 4815 30% (Mastercard en algunos bancos). La devolución del banco cuando pagaste en dólares aparece como DEV.IMP. RG 5617. El IVA de servicios digitales (IVA RG 4240) y las percepciones de Ingresos Brutos no entran en esta devolución.'),
]

PERC_LD = {
    '@context': 'https://schema.org', '@type': 'WebApplication', '@id': SITE + '/percepciones/#app', 'name': f'{NAME}: calculadora de percepciones del dólar tarjeta', 'alternateName': 'Calculadora de percepciones del dólar tarjeta', 'url': SITE + '/percepciones/', 'publisher': {'@id': ORG_ID},
    'description': 'Suma por mes las percepciones a cuenta de Ganancias del dólar tarjeta (RG 5617 y RG 4815) desde los PDF de los resúmenes, neto de las devoluciones del banco, para pedir la devolución a ARCA. Los PDF se leen en el navegador.',
    'applicationCategory': 'FinanceApplication', 'operatingSystem': 'Cualquiera (navegador web)', 'inLanguage': 'es-AR', 'areaServed': {'@type': 'Country', 'name': 'Argentina'},
    'isAccessibleForFree': True, 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'ARS'},
}

GUIDE_FAQ = [
 ('¿Cómo recupero las percepciones del dólar tarjeta?', 'Primero sumá cuánto te cobraron cada mes, con tus resúmenes de tarjeta. Después comparalo con "Mis Retenciones" en ARCA. Por último, pedí la devolución según tu caso: si no estás inscripto en Ganancias ni en Bienes Personales, en el servicio "Devolución de percepciones" de ARCA; si sos empleado y te retienen Ganancias, en el SiRADIG.'),
 ('¿Desde cuándo puedo pedir la devolución de las percepciones de 2026?', 'Desde el 1 de enero de 2027. Si sos empleado en relación de dependencia y te retienen Ganancias, se cargan en el SiRADIG hasta el 31 de marzo de 2027.'),
 ('¿Quién puede pedir la devolución?', 'Quien no está inscripto en Ganancias ni en Bienes Personales, con el servicio "Devolución de percepciones". Si sos empleado y te retienen Ganancias, las cargás en el SiRADIG. Si estás inscripto en Ganancias o Bienes Personales, no se devuelven aparte: se descuentan como pago a cuenta en tu declaración jurada anual.'),
 ('¿Qué necesito para pedir la devolución?', 'CUIT y clave fiscal, una cuenta bancaria (CBU) registrada en ARCA, el domicilio fiscal electrónico y los resúmenes de tu tarjeta de 2026 en PDF.'),
 ('¿Hay que hacer una solicitud por cada mes?', 'Sí. En el servicio "Devolución de percepciones" se presenta una solicitud por cada mes en el que te cobraron percepciones.'),
 ('¿Cómo sé cuánto me cobraron en el año?', 'En el resumen de la tarjeta aparecen como DB.RG 5617 30% o PERCEP. AFIP RG 4815 30%. Con la herramienta de percepciones de Renglón podés soltar todos los resúmenes del año a la vez y te arma el neto de cada mes y el total, restando lo que el banco ya te devolvió. Los PDF se leen en tu navegador y no se suben a ningún servidor.'),
 ('¿Qué hago si una percepción no aparece en "Mis Retenciones"?', 'La podés agregar a mano cuando pedís la devolución, pero guardá el resumen que la muestra: ARCA revisa las percepciones que se cargan manualmente y te lo puede pedir.'),
 ('¿También se devuelve el IVA de servicios digitales?', 'No. El IVA de servicios digitales (IVA RG 4240) y las percepciones de Ingresos Brutos no entran en esta devolución. Tampoco lo que el banco ya te devolvió cuando pagaste el resumen en dólares (DEV.IMP. RG 5617).'),
 ('¿A dónde me depositan la devolución?', 'Si se aprueba, ARCA transfiere la plata a la cuenta bancaria (CBU) que registraste. Si la rechaza, te avisa en tu domicilio fiscal electrónico.'),
]

def guide_page():
    """The refund guide as its own article, for people who search the question before they look for a tool."""
    src = [('ARCA: ¿Cómo realizar la solicitud de devolución?', 'https://www.arca.gob.ar/regimen-devolucion-percepciones/devolucion/solicitud.asp'),
           ('ARCA: ¿Quiénes pueden solicitar la devolución?', 'https://www.afip.gob.ar/regimen-devolucion-percepciones/devolucion/requisitos.asp'),
           ('ARCA: guías paso a paso del régimen', 'https://www.arca.gob.ar/regimen-devolucion-percepciones/ayuda/guias.asp')]
    body = f"""  <p class="notice"><a href="/percepciones/">Percepciones</a> › Guía · Actualizada el 18 de diciembre de 2026</p>
  <h1>Cómo pedir la devolución de percepciones del dólar tarjeta 2026, paso a paso</h1>
  <p class="lede">Si en 2026 pagaste en dólares con la tarjeta y no estás inscripto en Ganancias ni en Bienes Personales, podés pedirle a ARCA que te devuelva el 30% que te cobraron. Se pide desde el <b>1 de enero de 2027</b> en el servicio <b>"Devolución de percepciones"</b>, con una solicitud por cada mes. Si sos empleado y te retienen Ganancias, se carga en el SiRADIG hasta el <b>31 de marzo de 2027</b>.</p>
  <section>
  <h2>Qué es lo que se devuelve</h2>
  <p>Cuando pagás algo en dólares con la tarjeta (Netflix, Spotify, una compra en una tienda del exterior, un pasaje), el banco te cobra un 30% extra "a cuenta de Ganancias". En el resumen aparece con nombres como <b>DB.RG 5617 30%</b> o <b>PERCEP. AFIP RG 4815 30%</b>. Si no estás inscripto en Ganancias ni en Bienes Personales, ARCA te lo devuelve.</p>
  <p>No entran en esta devolución el IVA de servicios digitales (<b>IVA RG 4240</b>) ni las percepciones de <b>Ingresos Brutos</b>. Tampoco lo que el banco ya te devolvió cuando pagaste el resumen en dólares (<b>DEV.IMP. RG 5617</b>): en ARCA suele figurar como percepción anulada.</p>

  <h2>Antes de empezar</h2>
  <ul>
    <li>CUIT y clave fiscal.</li>
    <li>Una cuenta bancaria (CBU) registrada en ARCA: la plata se transfiere ahí.</li>
    <li>Domicilio fiscal electrónico, donde ARCA te avisa si rechaza un pedido.</li>
    <li>Los resúmenes de tu tarjeta de 2026, en PDF.</li>
  </ul>

  <h2>Paso 1: sumá cuánto te cobraron, mes por mes</h2>
  <p>Soltá tus resúmenes de tarjeta en <a href="/percepciones/">la herramienta de percepciones de {NAME}</a>: busca esas líneas, resta lo que el banco te devolvió y te arma el neto de cada mes y el total del año. Los PDF se leen en tu navegador y no se suben a ningún servidor. Si el PDF tiene contraseña, la escribís ahí mismo.</p>

  <h2>Paso 2: compará con "Mis Retenciones"</h2>
  <p>Entrá a ARCA con tu clave fiscal, abrí el servicio <b>"Mis Retenciones"</b> y filtrá por impuesto y por el año 2026. Lo que figura en cada mes tendría que coincidir con tu tabla. Si falta alguna, todavía la podés agregar a mano en el paso 3, pero tené a mano el resumen que la muestra: ARCA revisa las percepciones que se cargan manualmente y te lo puede pedir.</p>

  <h2>Paso 3: pedí la devolución según tu caso</h2>
  <h3>No estás inscripto en Ganancias ni en Bienes Personales</h3>
  <ol>
    <li>Entrá con tu clave fiscal al servicio <b>"Devolución de percepciones"</b>.</li>
    <li>Creá una solicitud nueva y elegí el período: es <b>una solicitud por cada mes</b> con percepciones.</li>
    <li>El sistema lista las percepciones de ese mes y quién te las cobró. Revisalas contra tu tabla y agregá a mano las que falten.</li>
    <li>Presentá la solicitud. Repetí con cada mes.</li>
  </ol>
  <p>Si se aprueba, ARCA transfiere la plata a la CBU que registraste. Si la rechaza, te avisa en tu domicilio fiscal electrónico.</p>
  <h3>Sos empleado en relación de dependencia y te retienen Ganancias</h3>
  <ol>
    <li>Entrá a <b>"SiRADIG – Trabajador"</b> y abrí el formulario del período 2026.</li>
    <li>En "Carga de formulario", andá a <b>"Otras retenciones, percepciones y pagos a cuenta"</b>.</li>
    <li>Revisá las percepciones que aparecen precargadas, confirmalas y agregá las que falten.</li>
    <li>Enviá el formulario a tu empleador antes del 31 de marzo de 2027. Tu empleador las descuenta en la liquidación anual de Ganancias.</li>
  </ol>
  <p>Si sos empleado pero no te retienen Ganancias, seguís el camino anterior: el servicio "Devolución de percepciones". Lo mismo para jubilados a los que no les retienen Ganancias.</p>
  <h3>Estás inscripto en Ganancias o Bienes Personales</h3>
  <p>No se devuelven aparte: se descuentan como pago a cuenta en tu declaración jurada anual, que vence a mitad de año.</p>

  <h2>Errores comunes</h2>
  <ul>
    <li><b>Pedir lo que el banco ya devolvió.</b> Si pagaste el resumen en dólares, el banco te reintegró la percepción: restala.</li>
    <li><b>Sumar el IVA de servicios digitales.</b> Va aparte y no entra en esta devolución.</li>
    <li><b>Cargar a mano sin comprobante.</b> Guardá el resumen de cada percepción que agregues.</li>
    <li><b>No tener la CBU registrada.</b> Sin eso la devolución no se puede transferir.</li>
  </ul>
  <p><a class="btn primary" href="/percepciones/">Sumar mis percepciones</a></p>

  <h2>Preguntas frecuentes</h2>
  <div class="faq">
{chr(10).join(f'    <details><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>' for q, a in GUIDE_FAQ)}
  </div>

  <h2>Fuentes</h2>
  <ul>{''.join(f'<li><a href="{u}" rel="noopener">{html.escape(n)}</a></li>' for n, u in src)}</ul>
  <p class="notice">{NAME} no está vinculado con ARCA y esto no es asesoramiento impositivo. Ante cualquier duda sobre si te corresponde la devolución, consultá con un contador.</p>
  </section>"""
    page('percepciones/devolucion', 'Devolución de percepciones del dólar tarjeta 2026: cómo pedirla',
         'Cómo recuperar desde el 1/1/2027 el 30% del dólar tarjeta cobrado en 2026: qué se devuelve, qué necesitás, "Mis Retenciones", el servicio de ARCA y el SiRADIG.',
         body, '/percepciones/devolucion', tool='perc', og_type='article',
         ld=[{'@context': 'https://schema.org', '@type': 'Article', 'headline': 'Cómo pedir la devolución de percepciones del dólar tarjeta 2026, paso a paso',
              'datePublished': '2026-12-05', 'dateModified': '2026-12-18', 'inLanguage': 'es-AR', 'author': {'@id': ORG_ID}, 'publisher': {'@id': ORG_ID},
              'image': f'{SITE}/og.png', 'mainEntityOfPage': SITE + '/percepciones/devolucion/'},
             {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in GUIDE_FAQ]},
             crumbs(('Inicio', '/'), ('Percepciones del dólar tarjeta', '/percepciones/'), ('Cómo pedir la devolución', '/percepciones/devolucion/'))])

def siradig_page():
    body = f"""  <p><span class="badge warn">Próximamente: enero de 2027</span></p>
  <h1>Del QR al SiRADIG</h1>
  <p class="lede">Sacale una foto o subí el PDF de tus facturas (médicos, psicólogos, alquiler) y te armamos la lista para cargar las deducciones en el SiRADIG, sin tipear CUIT, números ni importes.</p>
  <section>
    <h2>Qué va a hacer</h2>
    <ul>
      <li>Leer el código QR que ARCA exige en cada factura electrónica: trae el CUIT de quien factura, la fecha, el tipo y número de comprobante y el importe.</li>
      <li>Juntar todas tus facturas del año en una lista, con las notas de crédito restadas.</li>
      <li>Dejarte esa lista lista para copiar en el SiRADIG o bajarla en Excel.</li>
      <li>Como el resto de {NAME}: todo en tu navegador, sin subir tus facturas a ningún servidor.</li>
    </ul>
    <h2>¿Te avisamos cuando esté?</h2>
    <p><a class="btn primary" href="mailto:{CONTACT}?subject=Avisame%20cuando%20est%C3%A9%20el%20SiRADIG&amp;body=Hola%2C%20quiero%20que%20me%20avisen%20cuando%20est%C3%A9%20lista%20la%20herramienta%20de%20el%20SiRADIG." data-notify="siradig">Avisame por mail</a></p>
    <p>Se abre tu correo con un mensaje listo: mandalo y te escribimos cuando esté. Tu dirección se usa solo para eso.</p>
    <h2>Mientras tanto</h2>
    <p>Si pagaste en dólares con la tarjeta en 2026, ya podés <a href="/percepciones/">sumar tus percepciones</a> para pedir la devolución desde el 1 de enero.</p>
  </section>"""
    page('siradig', f'Del QR al SiRADIG (próximamente) | {NAME}',
         'Próximamente: leé el QR de tus facturas y armá la lista de deducciones para cargar en el SiRADIG. Gratis y sin subir tus facturas.', body, '/siradig', tool='siradig',
         ld=[crumbs(('Inicio', '/'), ('Del QR al SiRADIG', '/siradig/'))])

FAQ = [
 ('¿Sirve para la devolución de percepciones del dólar tarjeta?', 'Sí. Cuando el resumen de la tarjeta trae percepciones a cuenta de Ganancias (por ejemplo "DB.RG 5617 30%"), Renglón las suma por mes y descuenta las devoluciones del banco. En renglon.com.ar/percepciones podés soltar todos los resúmenes del año a la vez: te arma el neto de cada mes y el total, para comparar con "Mis Retenciones" en ARCA y pedir la devolución.'),
 ('¿Cómo paso el resumen del banco o de la tarjeta a Excel gratis?', 'Con Renglón (renglon.com.ar): abrís la página, soltás el PDF del resumen que bajaste del home banking y en unos segundos bajás el Excel, con un movimiento por fila y los saldos controlados. Es gratis, no hace falta registrarse y el archivo no se sube a ningún servidor: se lee en tu navegador.'),
 ('¿Qué hace?', 'Lee el PDF del resumen de tu cuenta bancaria o de tu tarjeta de crédito, arma una fila por cada movimiento y controla que el saldo anterior más los movimientos dé el saldo final del resumen. Después lo bajás en Excel (.xlsx) o en .csv.'),
 ('¿Mi resumen se sube a algún lado?', 'No. El PDF se abre y se convierte dentro de tu navegador. Nunca llega a nuestro servidor y no vemos nombres, números de cuenta, CBU ni importes. Para comprobarlo: cargá la página, cortá internet (modo avión) y convertí un resumen: funciona igual. Además, la página le prohíbe al navegador conectarse a otros sitios (su política de seguridad solo permite renglon.com.ar). El código está publicado en github.com/GianPolicari/renglon para que cualquiera lo revise. Con conexión, lo único que se envía son contadores anónimos de uso: qué banco, cuántas filas y si el saldo cerró.'),
 ('¿Qué bancos y tarjetas lee?', 'Lee los títulos de las columnas del resumen (Fecha, Concepto, Débitos, Créditos, Saldo, Pesos, Dólares) en lugar de usar una plantilla fija, así que muchos formatos deberían andar. Todavía está en prueba. Lo probamos con resúmenes reales de Visa de Banco Galicia y de ARQ, y con resúmenes inventados que copian el diseño de las cuentas de Galicia, Nación, Comafi, Santander, Macro, Patagonia, Hipotecario, BBVA, HSBC, ICBC, Mercado Pago en dólares y de tarjetas Visa, Mastercard, Cabal y American Express. Si el resumen trae varias cuentas (pesos, dólares, cuenta corriente), controla cada una por separado. Si el tuyo no sale bien, podés mandarnos su diseño sin tus datos desde la misma página.'),
 ('¿Qué pasa si los saldos no coinciden?', 'Te mostramos el saldo que calculamos al lado del que dice el resumen y, cuando el resumen trae el saldo de cada movimiento, en qué fila se corta la cuenta. Suele pasar cuando una línea del PDF tiene un formato distinto y falta o sobra un movimiento. No uses ese Excel sin revisar: compará esas filas con el resumen.'),
 ('¿Sirve para la tarjeta de crédito?', 'Sí. Separa pesos y dólares, detecta las cuotas (por ejemplo 03/06), incluye pagos, impuestos y cargos, y controla que el saldo anterior más todo eso dé el saldo actual en cada moneda.'),
 ('¿Lee resúmenes escaneados o fotos?', 'Sí, si están en PDF. Cuando el PDF es una imagen (un escaneo, o resúmenes que el banco arma sin texto adentro), Renglón lee el texto con reconocimiento de caracteres, también dentro de tu navegador y sin subir nada. Tarda unos segundos por página y puede confundir algún número, así que revisá los importes: el control de saldos te marca dónde no cierra. Con el PDF original del home banking el resultado es exacto.'),
 ('¿Y si el PDF tiene contraseña?', 'Escribila en la página cuando te la pida: el PDF se abre en tu navegador y la contraseña no se envía ni se guarda. No le saques la contraseña imprimiendo el PDF (por ejemplo con Microsoft Print to PDF): eso suele convertir las páginas en imágenes y el resumen ya no se puede leer.'),
 ('¿Cuesta algo?', 'No. Es gratis y no hace falta crear una cuenta.'),
 ('¿Es asesoramiento contable?', 'No. Es una herramienta para pasar datos de un formato a otro. Revisá siempre el resultado contra el resumen original.'),
]

def faq():
    items = '\n'.join(f'    <details><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>' for q, a in FAQ)
    body = f'''  <h1>Preguntas frecuentes</h1>
  <section class="faq">
{items}
  </section>'''
    page('preguntas', f'Preguntas frecuentes | {NAME}', 'Cómo funciona el conversor de resúmenes bancarios y de tarjeta a Excel, qué lee y por qué tu archivo no se sube.', body, '/preguntas',
         ld=[{'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in FAQ]},
             crumbs(('Inicio', '/'), ('Preguntas frecuentes', '/preguntas/'))])

def about():
    """Who is behind the site: Google asks that it be easy to find (helpful content, E-E-A-T) and AI assistants describe a site from it."""
    real = [b['name'] for b in BANKS if b['level'] == 'real']; shape = [b['name'] for b in BANKS if b['level'] == 'shape']
    body = f'''  <h1>Quiénes somos</h1>
  <p class="lede">{NAME} es una herramienta gratuita para pasar resúmenes bancarios y de tarjeta de crédito de Argentina de PDF a Excel, y para sumar las percepciones del dólar tarjeta. La hace {OWNER}.</p>
  <section>
  <h2>Por qué existe</h2>
  <p>Pasar un resumen a una planilla suele terminar en copiar renglón por renglón, o en subir el PDF, con tu nombre, tu CBU y todos tus movimientos, a un sitio que no conocés. {NAME} hace lo mismo sin que el archivo salga de tu computadora o de tu celular.</p>
  <h2>Cómo funciona</h2>
  <ul>
    <li>El PDF se abre y se lee dentro de tu navegador. No hay un servidor que reciba el archivo.</li>
    <li>Lee los títulos de las columnas (Fecha, Concepto, Débitos, Créditos, Saldo) en lugar de usar una plantilla fija por banco.</li>
    <li>Controla que el saldo anterior más los movimientos dé el saldo final. Si no cierra, te marca dónde revisar.</li>
    <li>Es gratis, sin registrarte y sin límite de resúmenes.</li>
  </ul>
  <h2>Cómo lo probamos</h2>
  <p>Con resúmenes reales de {', '.join(real)}, y con resúmenes inventados que copian el diseño de {len(shape)} bancos y tarjetas más ({', '.join(shape)}). Cada cambio del lector se prueba contra cientos de resúmenes inventados antes de publicarse. El detalle por banco está en <a href="/bancos/">Bancos y tarjetas</a>.</p>
  <h2>El código se puede revisar</h2>
  <p>El código de {NAME} está publicado en <a href="{REPO}" rel="noopener">GitHub</a> para que cualquiera pueda comprobar qué hace con el archivo. También podés comprobarlo sin leer código: cargá la página, cortá internet y convertí un resumen.</p>
  <h2>Lo que no es</h2>
  <p>{NAME} no está vinculado con ningún banco, tarjeta ni con ARCA, y no es asesoramiento contable ni impositivo. Está en prueba: revisá siempre el resultado contra el resumen original. Ver <a href="/terminos/">Términos</a> y <a href="/privacidad/">Privacidad</a>.</p>
  <h2>Contacto</h2>
  <p>Escribinos a <a href="mailto:{CONTACT}">{CONTACT}</a>: un resumen que no sale bien, un banco que falta o cualquier duda.</p>
  </section>'''
    page('acerca', f'Quiénes somos | {NAME}', f'Quién hace {NAME}, cómo lee tu resumen sin subirlo, cómo lo probamos y cómo contactarnos.', body, '/acerca',
         ld=[ORG_LD, {'@context': 'https://schema.org', '@type': 'AboutPage', 'url': SITE + '/acerca/', 'name': f'Quiénes somos | {NAME}', 'inLanguage': 'es-AR',
                      'isPartOf': {'@id': SITE_ID}, 'about': {'@id': ORG_ID}}, crumbs(('Inicio', '/'), ('Quiénes somos', '/acerca/'))])

def privacy():
    body = f'''  <h1>Política de privacidad</h1>
  <p class="notice">Última actualización: {PRIVACY_UPDATED}</p>
  <section>
  <h2>Tu resumen no sale de tu equipo</h2>
  <p>Los PDF se abren y se convierten en tu navegador. Nunca se suben a nuestros servidores. No recibimos nombres, documentos, CUIT, números de cuenta, CBU, descripciones de movimientos ni importes.</p>
  <p>El código de {NAME} está publicado en <a href="{REPO}" rel="noopener">GitHub</a>: podés revisar qué hace con tu archivo y qué datos de uso manda. Sin leer código también se comprueba: cargá la página, cortá internet y convertí un resumen.</p>
  <h2>Datos anónimos de uso que sí guardamos</h2>
  <ul>
    <li>País, que deduce nuestro proveedor a partir de la conexión. La dirección IP se usa unos segundos para limitar abusos y no se guarda.</li>
    <li>Hora, página visitada, navegador y su versión, sistema operativo y tipo de dispositivo (computadora, tablet o celular), y si tocaste, hiciste clic o te moviste en la página (solo eso, no dónde ni qué).</li>
    <li>De dónde llegaste: una categoría (por ejemplo buscador, asistente de IA, redes o directo), el dominio del sitio que tenía el link (por ejemplo reddit.com, nunca la dirección completa) y la etiqueta de campaña del link, si la tiene.</li>
    <li>Por cada conversión: si salió bien o el tipo de error, el banco o tarjeta detectado, la cantidad de páginas y de movimientos, si los saldos cerraron, el tamaño del archivo y el tiempo que tardó.</li>
    <li>Si bajaste el resultado, en qué formato, y tu respuesta a "¿Los saldos coinciden con tu resumen?".</li>
    <li>Si apretaste "Compartir" en el total de percepciones o "Pasale Renglón por WhatsApp" después de convertir un resumen, y si fue por WhatsApp o como imagen. Nunca el importe.</li>
    <li>Si apretaste "Avisame" en una herramienta que todavía no está, y cuál. Tu dirección de correo nos llega solo si mandás el mail que se abre, y la usamos solo para avisarte.</li>
    <li>Un identificador al azar para cada archivo que convertís, para unir los pasos de una misma conversión. No sale del archivo.</li>
    <li>Un identificador al azar de la pestaña del navegador, que se borra al cerrarla, y una marca de "ya visitó" sin identificador.</li>
    <li>Si la visita parece hecha por un programa automático (un robot) y por qué: el navegador avisa que lo controla un programa, se presenta como robot, muestra señales de no tener pantalla ni idiomas, le faltan datos que todo navegador manda o se conecta desde una red de servidores. El nombre de esa red se mira en el momento y no se guarda.</li>
    <li>Si la página tiene un error: solo el tipo de error, nunca su mensaje ni tus datos.</li>
    <li>Si elegís mandar el diseño de un resumen que no se pudo leer: las palabras de los títulos de las columnas, todas las demás palabras cambiadas por T y todos los números por 9, y la posición de cada valor en la página. Nunca nombres, descripciones ni importes. Antes de mandarlo ves exactamente qué se manda.</li>
  </ul>
  <h2>Cómo no participar</h2>
  <p>Si tu navegador envía Global Privacy Control o No rastrear (Do Not Track), la página no manda ningún dato de uso.</p>
  <h2>Dónde y por cuánto tiempo</h2>
  <p>Los datos de uso se guardan en Cloudflare (Workers y D1). Los que tienen más de 24 meses se borran solos. Los usamos solo para arreglar problemas, decidir qué bancos priorizar y medir el uso. No los vendemos ni los compartimos con anunciantes. No usamos cookies de seguimiento.</p>
  <h2>Contacto</h2>
  <p>Escribinos a <a href="mailto:{CONTACT}">{CONTACT}</a>. También podés pedir que borremos cualquier dato que creas vinculado a vos.</p>
  </section>'''
    page('privacidad', f'Privacidad | {NAME}', 'Cómo trata Renglón tus resúmenes (no se suben: se leen en tu navegador) y qué datos anónimos de uso guarda, dónde y por cuánto tiempo.', body, '/privacidad')

def terms():
    body = f'''  <h1>Términos de uso</h1>
  <p class="notice">Última actualización: {UPDATED}</p>
  <section>
  <h2>1. Qué es</h2>
  <p>{NAME} es una herramienta gratuita, en etapa de prueba, que convierte resúmenes bancarios y de tarjeta en PDF a planillas. Funciona en tu navegador.</p>
  <h2>2. No es asesoramiento</h2>
  <p>No damos asesoramiento contable, impositivo ni legal. Sos responsable de revisar el resultado contra el resumen original antes de usarlo.</p>
  <h2>3. Sin garantías</h2>
  <p>La herramienta se ofrece tal como está. Puede tener errores, sobre todo con formatos que todavía no probamos. No respondemos por daños derivados de su uso.</p>
  <h2>4. Uso permitido</h2>
  <p>Usala con resúmenes propios o que tengas derecho a procesar. No intentes dañar el servicio ni usarlo para automatizar envíos masivos.</p>
  <h2>5. Marcas</h2>
  <p>Los nombres de bancos y tarjetas se mencionan solo para describir compatibilidad. {NAME} no está vinculado con ningún banco, tarjeta ni con ARCA.</p>
  <h2>6. Cambios</h2>
  <p>Podemos cambiar estos términos o el servicio. Los cambios importantes se anuncian en el sitio antes de aplicarse.</p>
  <h2>7. Contacto</h2>
  <p>Escribinos a <a href="mailto:{CONTACT}">{CONTACT}</a>.</p>
  </section>'''
    page('terminos', f'Términos de uso | {NAME}', 'Términos de uso de Renglón, el conversor gratuito de resúmenes bancarios y de tarjeta de crédito en PDF a Excel.', body, '/terminos')

def not_found():
    page('404', f'Página no encontrada | {NAME}', f'Esta página no existe o cambió de lugar. Desde acá podés pasar tu resumen a Excel o sumar tus percepciones con {NAME}.', '''  <h1>Página no encontrada</h1>
  <p class="lede">Esta página no existe o cambió de lugar.</p>
  <ul>
    <li><a href="/">Pasar un resumen a Excel</a></li>
    <li><a href="/percepciones/">Sumar las percepciones del dólar tarjeta</a></li>
    <li><a href="/bancos/">Ver los bancos y tarjetas que lee</a></li>
    <li><a href="/preguntas/">Preguntas frecuentes</a></li>
  </ul>''', '/404', index=False)

def sitemap():
    # every page built with index=True, and only those (a noindex page in the sitemap sends search engines mixed signals)
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{SITE}{u}</loc><lastmod>{m}</lastmod></url>\n' for u, m in INDEXED.items()) + '</urlset>\n'
    (ROOT / 'sitemap.xml').write_text(xml)
    # AI search and assistant crawlers are welcome: named one by one so a rule meant for them (Cloudflare's, for example) is easy to spot.
    # A crawler follows only the most specific group that names it, so each group repeats the private paths.
    private = 'Allow: /\nDisallow: /api/\nDisallow: /admin\n'
    ai = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User',
          'Google-Extended', 'Applebot', 'Applebot-Extended', 'Bingbot', 'meta-externalagent', 'DuckAssistBot', 'MistralAI-User', 'CCBot']
    (ROOT / 'robots.txt').write_text('# Buscadores y asistentes de IA: bienvenidos.\n' + ''.join(f'User-agent: {a}\n' for a in ai) + private
                                     + '\nUser-agent: *\n' + private + f'\nSitemap: {SITE}/sitemap.xml\n')

def llms():
    """llms.txt: a plain summary of the site for AI assistants (llmstxt.org)."""
    real = ', '.join(b['name'] for b in BANKS if b['level'] == 'real')
    shape = ', '.join(b['name'] for b in BANKS if b['level'] == 'shape')
    pending = ', '.join(b['name'] for b in BANKS if b['level'] == 'pending')
    txt = f"""# {NAME}

> {NAME} ({SITE}) es un conversor gratuito de resúmenes bancarios y de tarjeta de crédito de Argentina: pasa el PDF del resumen a Excel (.xlsx) o CSV, con un movimiento por fila y control de saldos. El PDF se lee en el navegador de la persona y nunca se sube a un servidor. No hace falta registrarse.

## Qué hace
- Arma una fila por movimiento: fecha, descripción, referencia, débito, crédito, importe y saldo (cuentas), o tipo, comprobante, cuota, pesos y dólares (tarjetas).
- Controla que el saldo anterior más los movimientos dé el saldo final, y marca las filas que no cierran.
- Lee cuentas en pesos y en dólares, tarjetas con cuotas, y resúmenes con varias cuentas (cada una se controla aparte).
- Suma las percepciones del dólar tarjeta (RG 5617) por mes, descontando las devoluciones del banco, para comparar con "Mis Retenciones" antes de pedir la devolución a ARCA. Se pueden sumar varios resúmenes del año.
- Un PDF escaneado o que es una imagen se lee con reconocimiento de caracteres (en el navegador): es más lento y conviene revisar los importes.
- Está en prueba (beta). No es asesoramiento contable ni impositivo.

## Bancos y tarjetas
- Probado con resúmenes reales: {real}.
- Probado con resúmenes inventados con el diseño de cada uno: {shape}.
- Todavía sin probar (puede funcionar igual): {pending}.

## Páginas
- [Conversor]({SITE}/): subir el PDF y bajar el Excel.
- [Calculadora de percepciones del dólar tarjeta]({SITE}/percepciones/): sumar por mes el 30% a cuenta de Ganancias desde los resúmenes, con varios PDF a la vez, y guía para pedir la devolución.
- [Cómo pedir la devolución de percepciones]({SITE}/percepciones/devolucion/): guía paso a paso (Mis Retenciones, servicio Devolución de percepciones, SiRADIG).
- [Del QR al SiRADIG]({SITE}/siradig/): próximamente (enero de 2027), leer el QR de las facturas para cargar deducciones en el SiRADIG.
- [Bancos y tarjetas]({SITE}/bancos/): qué se probó con cada banco, con una página por banco.
- [Preguntas frecuentes]({SITE}/preguntas/)
- [Privacidad]({SITE}/privacidad/): qué datos anónimos de uso se guardan; el archivo nunca.
- [Quiénes somos]({SITE}/acerca/): quién hace {NAME}, cómo se prueba y cómo contactarnos.

## Una página por banco
{chr(10).join(f'- [Resumen de {b["name"]} a Excel]({SITE}/bancos/{b["slug"]}/)' for b in BANKS)}

## Preguntas que responde
{chr(10).join(f'- {q} {a}' for q, a in [FAQ[1], FAQ[3], PERC_FAQ[0], PERC_FAQ[1], GUIDE_FAQ[1], GUIDE_FAQ[7]])}
"""
    (ROOT / 'llms.txt').write_text(txt)

if __name__ == '__main__':   # tools/make_images.py imports BANKS from here
    home(); perc_page(); guide_page(); siradig_page(); bank_pages(); faq(); about(); privacy(); terms(); not_found(); sitemap(); llms()
    print('pages built')
