# Renglón

Conversor gratis de resúmenes bancarios y de tarjeta argentinos (PDF) a Excel o CSV: [renglon.com.ar](https://renglon.com.ar).
El PDF se lee en tu navegador y nunca se sube a ningún servidor.

El código está publicado para que puedas revisar qué hace con tu archivo. No es de código abierto: ver [Licencia](#licencia).

## Qué sale de tu navegador

- **El PDF, nunca.** Se abre con [PDF.js](https://mozilla.github.io/pdf.js/) dentro de la página (`public/app.js`) y se interpreta en `public/resumen.js`.
- **Contadores anónimos de uso** (`public/telemetry.js` → `/api/event`): qué pantalla se abrió, qué banco se detectó, cuántas páginas y filas, si el saldo cerró y, si no pudo leer nada, en qué paso falló (sin texto, sin títulos de columnas, sin fechas). Nunca nombres, CUIT, números de cuenta, descripciones ni importes. El servidor (`src/worker.js`) solo acepta esos campos, de listas cerradas.
- **El diseño de un resumen que no se pudo leer**, solo si apretás "Mandar el diseño" (`/api/layout`), y antes podés ver exactamente qué se manda: las palabras de los títulos de las columnas (de una lista fija; cualquier otra palabra se cambia por T y cada número por 9) y, de cada fila, solo el tipo de dato y su posición (fecha, importe, texto), nunca los valores.

## Cómo comprobarlo sin leer el código

1. Abrí [renglon.com.ar](https://renglon.com.ar) y esperá unos segundos a que cargue.
2. Cortá internet (modo avión o desenchufá el cable).
3. Convertí un resumen: funciona igual, porque todo pasa en tu navegador.

Además, la página le prohíbe al navegador conectarse a otros sitios (`Content-Security-Policy: connect-src 'self'` en `public/_headers` y `src/worker.js`).

## Estructura

- `public/resumen.js`: el lector del resumen (encabezados de columnas, fechas, importes argentinos, control de saldos).
- `public/app.js`: la página del conversor. `public/xlsx-lite.js`: el escritor de .xlsx.
- `src/worker.js`: Cloudflare Worker para `/api/*` (contadores anónimos en D1 y el panel de uso) y las direcciones:
  `renglon.com.ar` (el sitio, cuenta el uso), `admin.renglon.com.ar` (panel) y `test.renglon.com.ar` (copia que no guarda nada).
- `tools/build_pages.py`: arma las páginas HTML. `tools/make_samples.py`: resúmenes de ejemplo inventados.
- Pruebas: `cd test && npm install && node run.js && node layouts.js && node percepciones.js && node otros_bancos.js && node emisores.js && node pendientes.js && node saldos_cuenta.js && node largos.js && node regresiones.js && node exportar.js && node app_exportar.js && node worker.js && node version.js`. `test/worker.js` prueba qué guarda el servidor (solo campos de listas cerradas, nada en la copia de prueba), que el diseño de cada resumen de prueba se acepta sin palabras ni números del resumen, y que las páginas que sirve el worker tienen los mismos encabezados de seguridad que las estáticas. `test/version.js` falla si cambia `public/resumen.js` (el lector) sin subir `VERSION` en `public/telemetry.js` (después de subirla: `node version.js --update`).  `test/app_exportar.js` corre la página (`public/app.js`) en Node con resúmenes inventados y revisa lo que se baja: la suma de percepciones de varios resúmenes con el mismo nombre de archivo, y el .xlsx y el .csv de un resumen. `test/exportar.js` prueba el .xlsx y el .csv: fechas de Excel sin correrse de día, importes como números, totales con su valor, texto que empieza como fórmula y cuotas o números de comprobante que tienen que quedar como texto. `test/largos.js` arma 200 resúmenes largos inventados (tarjetas y cuentas, hasta 12 páginas) con los títulos repetidos o no en cada página, el membrete del banco y los límites arriba, líneas de "Saldo a transportar" y un recuadro de vencimiento y saldos arriba de la tabla, y controla que no se pierda ni se invente ningún movimiento. `test/regresiones.js` junta resúmenes inventados que una versión anterior leía bien y que un cambio posterior rompió, para que no vuelvan a romperse. `test/pendientes.js` prueba dos tablas lado a lado (pesos y dólares) que siguen en la página siguiente, una devolución con fecha anterior a su percepción en el mismo resumen, y la lectura de un resumen que es una imagen (las palabras que leyó el reconocimiento de caracteres, guardadas en `test/ocr/`). `test/emisores.js` arma en memoria resúmenes de tarjeta inventados con la forma de cada emisor (Visa de Prisma, Mastercard de Fiserv, Santander, American Express, Naranja X, Brubank y Mercado Pago con pesos y dólares en una sola columna) y los lee con un pago en dólares, con una compra devuelta sin número de cupón y con los saldos impresos también arriba de la tabla (el recuadro de Ciudad y First Data con el saldo anterior sin separador de miles, una línea con $ y U$S, los dólares primero, una grilla de saldos). `test/make_ciudad.py` arma `test/layouts/tarjeta_ciudad.pdf`, un resumen inventado con la forma de la Mastercard de Banco Ciudad (recuadro de saldos arriba y saldo anterior sin separador de miles). `test/saldos_cuenta.js` hace lo mismo con cuentas bancarias: saldos arriba en una línea o en una grilla, números sin separador de miles, signo al final, saldo anterior negativo o en cero y una cuenta en dólares. `test/make_layouts.py` arma resúmenes inventados con el diseño de otros bancos: cuentas (Nación, Comafi, Santander, Macro, Patagonia, Hipotecario, billetera en dólares) y tarjetas (Santander, Visa y Mastercard procesadas por Prisma y Fiserv, American Express, una sola columna en pesos). `test/percepciones.js` controla cómo se reconocen y suman las percepciones del dólar tarjeta (RG 5617, RG 4815, devoluciones, IVA RG 4240). `test/otros_bancos.js` prueba percepciones escritas como las imprimen otros bancos (otras abreviaturas, líneas de crédito de Naranja X, impuestos sin fecha después del total o arriba de una página, importe en la línea de abajo y la fecha de cierre de un resumen que cruza el año) y los avisos de percepciones sin devolver después de un pago en dólares y de percepciones repetidas entre dos resúmenes, con líneas inventadas. `test/make_banks.py` suma más formas tomadas de las notas por banco de [extractos-ar-claude-plugin](https://github.com/javiergradiche/extractos-ar-claude-plugin) (MIT, Javier Gradiche): Galicia Plus y HSBC (números con punto decimal), BBVA, Macro y Comafi con varias cuentas en un mismo resumen, Hipotecario del más nuevo al más viejo y con saldo solo al cierre del día, Santander con una columna por tipo de cuenta o con pesos y dólares en el mismo resumen, y Mercado Pago en dólares. De ahí se tomó solo la forma (títulos de columnas, formato de fechas y números); los datos son inventados. `test/external/` tiene ejemplos inventados de otros proyectos, con su licencia.

## Licencia

Copyright © 2026 Gianfranco Policari. Todos los derechos reservados.

Podés leer este código para entender o auditar cómo funciona Renglón. No está permitido copiarlo, modificarlo, redistribuirlo ni usarlo en otros productos o servicios sin permiso por escrito. Ver [LICENSE](LICENSE).

PDF.js (`public/vendor/pdfjs`, Apache 2.0) y las tipografías (`public/assets/fonts`, SIL Open Font License) tienen sus propias licencias, incluidas junto a cada uno.
