# Usage: python3 test/make_ciudad.py test/layouts/tarjeta_ciudad.pdf
# Invented statement in the shape of a Banco Ciudad Mastercard summary (positions copied, every name and amount made up)
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(595, 842))
def t(x, y, s, size=7, right=False):
    c.setFont('Helvetica', size)
    (c.drawRightString if right else c.drawString)(x, y, s)
t(19, 700, 'Banco Ciudad de Buenos Aires - MASTERCARD - datos de prueba', 8)
t(322, 666, 'CIERRE ACTUAL: 19 Nov 26'); t(90, 666, 'NOMBRE EJEMPLO')
for x, s in [(323, 'VENCIMIENTO'), (382, 'SALDO $'), (419, 'SALDO U$S'), (462, 'PAGO MIN.$'), (505, 'PAGO MIN.U$S')]: t(x, 655, s)
t(347, 644, '03 Dic 26 845.230,40'); t(444, 644, '0,00', right=True); t(498, 644, '412.000,00', right=True); t(526, 644, '-,--')
t(19, 577, 'VTO. ANTERIOR'); t(152, 577, 'SALDO ANTERIOR'); t(223, 577, '$'); t(314, 577, 'U$S'); t(416, 577, 'PROXIMO CIERRE')
t(106, 575, '05 Nov 26'); t(305, 575, '1532870,15', right=True); t(385, 575, '0,00', right=True); t(507, 575, '23 Dic 26')
t(19, 566, 'CIERRE ANTERIOR'); t(153, 566, 'PAGO MIN. ANT.'); t(224, 566, '$'); t(108, 564, '22 Oct 26'); t(305, 564, '600100,00', right=True)
for x, s in [(68, 'FECHA'), (100, 'COMPROBANTE'), (180, 'DETALLE DE TRANSACCION'), (429, 'PESOS'), (494, 'DOLARES')]: t(x, 512, s)
y = 498
def row(date, ref, desc, ars, cuota=None, usd=None):
    global y
    if date: t(71, y, date)
    if ref: t(124, y, ref)
    t(168, y, desc)
    if cuota: t(284, y, 'Cuota'); t(313, y, cuota)
    if ars: t(457, y, ars, right=True)
    if usd: t(530, y, usd, right=True)
    y -= 7
row(None, None, 'SALDO ANTERIOR', '1.532.870,15', usd='0,00')
row('05.11.26', None, 'SU PAGO EN PESOS', '1.532.870,15-'); t(534, y + 7, '_')
movs = [('12.06.26', '100231*', 'COMERCIO EJEMPLO UNO', '40.000,00', '06/06'), ('20.07.26', '100232*', 'COMERCIO EJEMPLO DOS', '25.500,50', '04/06'),
        ('30.09.26', '100233*', 'COMERCIO EJEMPLO TRES', '60.000,00', '02/03'), ('31.10.26', None, 'MERPAGO*EJEMPLO', '12.345,67', None),
        ('02.11.26', None, 'PEDIDOSYA*EJEMPLO', '98.765,43', None), ('13.11.26', '100234*', 'SUPERMERCADO EJEMPLO', '600.000,00', None)]
tot = 0
for d, ref, desc, a, cu in movs:
    row(d, ref, desc, a, cu); tot += float(a.replace('.', '').replace(',', '.'))
tax = 8618.80
clos = round(1532870.15 - 1532870.15 + tot + 315 + 1500, 2)
fmt = lambda v: f"{v:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')
y -= 3; t(168, y, 'TOTAL CONSUMOS DEL PERIODO'); t(457, y, fmt(tot), right=True); t(530, y, '0,00', right=True); y -= 7
row('19.11.26', None, 'DB IVA $ 21% 1.500,00', '315,00'); row('19.11.26', None, 'COM.ADM.Y LIQ.DE CUENTA', '1.500,00')
y -= 7; t(305, y, 'SALDO ACTUAL'); t(457, y, fmt(clos), right=True); t(530, y, '0,00', right=True)
y -= 7; t(305, y, 'PAGO MINIMO'); t(457, y, '412.000,00', right=True)
c.showPage(); c.save(); print('closing', fmt(clos))
