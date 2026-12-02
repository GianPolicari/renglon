# Made-up electronic invoices with the ARCA QR, to build and test "Del QR al SiRADIG".
# QR format from ARCA's specification (https://www.afip.gob.ar/fe/qr/documentos/QRespecificaciones.pdf):
#   https://www.arca.gob.ar/fe/qr/?p=<JSON in Base64>   (older invoices: www.afip.gob.ar)
# Every CUIT, name, amount and CAE here is invented (except 01, which is the specification's own example).
# Usage: python3 test/make_facturas.py  ->  test/siradig/*.pdf|png|jpg + expected.json
import base64, json, os, pathlib, random, subprocess
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.graphics.barcode import qr
from reportlab.graphics.shapes import Drawing
from reportlab.graphics import renderPDF

OUT = pathlib.Path(__file__).resolve().parent / 'siradig'
W, H = A4
TIPOS = {1: 'FACTURA A', 6: 'FACTURA B', 11: 'FACTURA C', 13: 'NOTA DE CRÉDITO C'}

def cuit(prefix, dni):
    """valid check digit for an invented CUIT"""
    base = f'{prefix}{dni:08d}'
    s = sum(int(d) * w for d, w in zip(base, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]))
    v = 11 - s % 11
    v = 0 if v == 11 else (9 if v == 10 else v)
    return int(base + str(v))

def qr_url(data, domain='www.arca.gob.ar'):
    raw = json.dumps(data, separators=(',', ':'))
    return f'https://{domain}/fe/qr/?p=' + base64.b64encode(raw.encode()).decode()

def invoice(path, *, emisor, nombre, concepto, data, domain='www.arca.gob.ar', with_qr=True, qr_text=None):
    c = canvas.Canvas(str(path), pagesize=A4)
    c.setFont('Helvetica-Bold', 9); c.setFillGray(0.45)
    c.drawString(40, H - 30, 'COMPROBANTE DE EJEMPLO PARA PRUEBAS - DATOS INVENTADOS')
    c.setFillGray(0)
    c.rect(40, H - 150, W - 80, 105)
    c.setFont('Helvetica-Bold', 16); c.drawString(55, H - 75, nombre)
    c.setFont('Helvetica', 9)
    c.drawString(55, H - 92, f'CUIT: {str(emisor)[:2]}-{str(emisor)[2:10]}-{str(emisor)[10]}')
    c.drawString(55, H - 106, 'Domicilio: Calle Inventada 123, Ciudad Ejemplo')
    c.drawString(55, H - 120, 'Responsable Monotributo' if data['tipoCmp'] in (11, 13) else 'IVA Responsable Inscripto')
    c.setFont('Helvetica-Bold', 14); c.drawRightString(W - 55, H - 75, TIPOS.get(data['tipoCmp'], 'COMPROBANTE'))
    c.setFont('Helvetica', 9)
    c.drawRightString(W - 55, H - 92, f"Punto de venta: {data['ptoVta']:05d}   Comp. Nro: {data['nroCmp']:08d}")
    y, m, d = data['fecha'].split('-')
    c.drawRightString(W - 55, H - 106, f'Fecha de emisión: {d}/{m}/{y}')
    c.drawString(55, H - 175, 'Cliente: PERSONA DE EJEMPLO' + (f"   Doc.: {data['nroDocRec']}" if data.get('nroDocRec') else '   Consumidor final'))
    c.setFont('Helvetica-Bold', 9); c.drawString(55, H - 210, 'Concepto'); c.drawRightString(W - 55, H - 210, 'Importe')
    c.setFont('Helvetica', 9); c.drawString(55, H - 228, concepto)
    money = f"{data['importe']:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')
    cur = 'U$S' if data['moneda'] == 'DOL' else '$'
    c.drawRightString(W - 55, H - 228, f'{cur} {money}')
    c.setFont('Helvetica-Bold', 11); c.drawRightString(W - 55, H - 270, f'Importe total: {cur} {money}')
    c.setFont('Helvetica', 9)
    c.drawRightString(W - 55, 95, f"CAE N°: {data['codAut']}")
    c.drawRightString(W - 55, 81, 'Fecha de Vto. de CAE: 31/12/2026')
    if with_qr:
        text = qr_text or qr_url(data, domain)
        w = qr.QrCodeWidget(text); b = w.getBounds(); size = 110
        dr = Drawing(size, size, transform=[size / (b[2] - b[0]), 0, 0, size / (b[3] - b[1]), 0, 0]); dr.add(w)
        renderPDF.draw(dr, c, 45, 45)
        c.drawString(165, 95, 'Comprobante autorizado')
    c.save()

def png(pdf, out, dpi=110):
    subprocess.run(['pdftoppm', '-r', str(dpi), '-png', '-singlefile', str(pdf), str(out.with_suffix(''))], check=True)

def main():
    OUT.mkdir(exist_ok=True)
    rnd = random.Random(7)
    cae = lambda: rnd.randint(10**13, 10**14 - 1)
    yo = cuit('20', 30111222)                        # the employee who deducts
    medica, psico, odonto = cuit('27', 28333444), cuit('27', 31555666), cuit('20', 25666777)
    duenia = cuit('27', 22777888)
    expected = {}
    def add(name, emisor, nombre, concepto, data, deducción, **kw):
        invoice(OUT / name, emisor=emisor, nombre=nombre, concepto=concepto, data=data, **kw)
        expected[name] = {'qr': kw.get('with_qr', True) and not kw.get('qr_text'), 'deduccion': deducción, **({} if not kw.get('with_qr', True) or kw.get('qr_text') else {'datos': data})}
    # 01: the specification's own example (Factura A in dollars; old afip.gob.ar domain)
    spec = {'ver': 1, 'fecha': '2020-10-13', 'cuit': 30000000007, 'ptoVta': 10, 'tipoCmp': 1, 'nroCmp': 94, 'importe': 12100, 'moneda': 'DOL', 'ctz': 65,
            'tipoDocRec': 80, 'nroDocRec': 20000000001, 'tipoCodAut': 'E', 'codAut': 70417054367476}
    add('01_ejemplo_oficial_arca.pdf', 30000000007, 'EJEMPLO DE LA ESPECIFICACION DE ARCA', 'Servicios (ejemplo del documento oficial)', spec, None, domain='www.afip.gob.ar')
    f = lambda fecha, emisor, tipo, nro, importe, pv=2: {'ver': 1, 'fecha': fecha, 'cuit': emisor, 'ptoVta': pv, 'tipoCmp': tipo, 'nroCmp': nro, 'importe': importe,
                                                       'moneda': 'PES', 'ctz': 1, 'tipoDocRec': 80, 'nroDocRec': yo, 'tipoCodAut': 'E', 'codAut': cae()}
    add('02_medica_factura_c_sep.pdf', medica, 'DRA. MEDICA DE EJEMPLO', 'Consulta médica - clínica médica', f('2026-09-05', medica, 11, 341, 45000), 'medico')
    add('03_psicologa_factura_c_sep.pdf', psico, 'LIC. PSICOLOGA DE EJEMPLO', 'Sesiones de psicoterapia - septiembre', f('2026-09-30', psico, 11, 1201, 120000), 'medico')
    add('04_psicologa_factura_c_oct.pdf', psico, 'LIC. PSICOLOGA DE EJEMPLO', 'Sesiones de psicoterapia - octubre', f('2026-10-31', psico, 11, 1215, 150000), 'medico')
    add('05_odontologo_factura_b.pdf', odonto, 'CONSULTORIO ODONTOLOGICO EJEMPLO', 'Tratamiento de conducto', f('2026-10-14', odonto, 6, 88, 210000.5, pv=4), 'medico')
    add('06_alquiler_factura_c.pdf', duenia, 'PROPIETARIA DE EJEMPLO', 'Alquiler de vivienda - octubre 2026', f('2026-10-01', duenia, 11, 10, 650000), 'alquiler')
    add('07_nota_credito_psicologa.pdf', psico, 'LIC. PSICOLOGA DE EJEMPLO', 'Anula sesión no realizada', f('2026-10-31', psico, 13, 22, 30000), 'medico')
    # 08: a ticket with no QR: the tool has to ask for the data by hand
    add('08_ticket_sin_qr.pdf', medica, 'FARMACIA DE EJEMPLO', 'Ticket de controlador fiscal', f('2026-10-20', medica, 11, 999, 18000), None, with_qr=False)
    # 09: a QR that is not an ARCA invoice
    add('09_qr_que_no_es_factura.pdf', psico, 'CONSULTORIO DE EJEMPLO', 'QR de un link cualquiera', f('2026-10-21', psico, 11, 1, 1), None, qr_text='https://ejemplo.com/turnos')
    # 10: the same psychologist invoice, as a phone photo: tilted, soft, JPEG
    png(OUT / '04_psicologa_factura_c_oct.pdf', OUT / '_tmp', 220)   # about what a phone photo of an A4 page gives
    from PIL import Image, ImageFilter
    im = Image.open(OUT / '_tmp.png').convert('RGB').rotate(4, expand=True, fillcolor=(205, 200, 190)).filter(ImageFilter.GaussianBlur(0.6))
    im.save(OUT / '10_foto_psicologa_oct.jpg', quality=75); os.remove(OUT / '_tmp.png')
    expected['10_foto_psicologa_oct.jpg'] = dict(expected['04_psicologa_factura_c_oct.pdf'])
    # 11: a screenshot (PNG) of the dentist invoice
    png(OUT / '05_odontologo_factura_b.pdf', OUT / '11_captura_odontologo', 90)
    expected['11_captura_odontologo.png'] = dict(expected['05_odontologo_factura_b.pdf'])
    (OUT / 'expected.json').write_text(json.dumps(expected, indent=1, ensure_ascii=False))
    print(len(expected), 'files in', OUT)

if __name__ == '__main__':
    main()
