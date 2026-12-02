# Facturas de prueba para "Del QR al SiRADIG"

Todas son **inventadas** y lo dicen arriba de cada página ("COMPROBANTE DE EJEMPLO PARA PRUEBAS"). La 01 usa los datos del ejemplo de la especificación oficial de ARCA (CUIT 30000000007), y su QR da exactamente la misma URL que el documento.

Se generan con `python3 test/make_facturas.py` y se controlan con `python3 test/check_facturas.py`. Los datos que tiene que leer cada una están en `expected.json`.

| Archivo | Qué prueba |
|---|---|
| 01_ejemplo_oficial_arca.pdf | El ejemplo de la especificación: Factura A en dólares, dominio viejo afip.gob.ar, QR más denso (hay que reintentar con más resolución). |
| 02_medica_factura_c_sep.pdf | Factura C de una médica. |
| 03 y 04 psicologa (sep y oct) | El mismo CUIT en dos meses: agrupar por profesional y por mes. |
| 05_odontologo_factura_b.pdf | Factura B, punto de venta 4, importe con centavos. |
| 06_alquiler_factura_c.pdf | Alquiler de vivienda (otra deducción). |
| 07_nota_credito_psicologa.pdf | Nota de crédito C: resta. |
| 08_ticket_sin_qr.pdf | Sin QR: la herramienta tiene que pedir los datos a mano. |
| 09_qr_que_no_es_factura.pdf | Un QR que no es de ARCA: avisar y no sumarlo. |
| 10_foto_psicologa_oct.jpg | La misma factura que la 04, como foto torcida y algo borrosa: tiene que dar los mismos datos (y no contarse dos veces). |
| 11_captura_odontologo.png | Captura de pantalla de la 05. |

## Dónde conseguir facturas reales

No uses facturas de otras personas publicadas en internet: tienen datos privados.

- **Tu mail:** buscá "factura" o "comprobante" con PDF adjunto. Médicos, psicólogos, odontólogos, la prepaga y la inmobiliaria suelen mandarlas así.
- **Mercado Libre:** en Mis compras, "Ver factura". Toda factura electrónica trae el QR, aunque no sea de una deducción: sirve para probar la lectura.
- **Servicios** (luz, gas, internet, celular): las facturas en PDF traen el QR.
- **Papel:** sacales una foto con el celular a las facturas de médicos o del alquiler. Es el caso más real.
- **ARCA, Mis Comprobantes, Recibidos:** no da los PDF, pero sirve para comparar lo que lee la herramienta con lo que ARCA tiene registrado.

Con 5 a 10 alcanza: por lo menos una en papel (foto), una en PDF y una de alquiler.
