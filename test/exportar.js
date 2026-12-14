// The .xlsx and .csv writers (public/xlsx-lite.js), with made-up rows: dates, amounts, totals and text that must stay text.
const X = require('../public/xlsx-lite.js');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };
// the files of a stored (uncompressed) zip, by name
function unzip(buf) {
  const out = {}, dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let o = 0; dv.getUint32(o, true) === 0x04034b50;) {
    const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true);
    const name = Buffer.from(buf.subarray(o + 30, o + 30 + nl)).toString();
    const data = buf.subarray(o + 30 + nl + xl, o + 30 + nl + xl + size);
    ok(X.crc32(data) === dv.getUint32(o + 14, true), 'crc of ' + name);
    out[name] = Buffer.from(data).toString(); o += 30 + nl + xl + size;
  }
  return out;
}
const rows = [['Fecha', 'Descripción', 'Cuota', 'Pesos'],
  [{ date: '2026-12-31' }, '=HYPERLINK("http://x")', '02/06', { money: 1234.5 }],
  [{ date: '2027-01-01' }, 'A & B <c> "d"\u0007', '', { money: -0.1 }],
  ['', 'Total', '', { f: 'SUBTOTAL(9,D2:D3)', v: 1234.4, s: 'totalMoney' }]];
const f = unzip(X.buildBook([{ name: 'Movimientos', rows, filter: 'A1:D3', freeze: 1, headRow: 1 }]));
const sh = f['xl/worksheets/sheet1.xml'];
ok(sh.includes('<c r="A2" s="1"><v>46387</v></c>'), 'a date is an Excel day number (31/12/2026 is 46387): ' + sh.match(/<c r="A2"[^/]*\/c>/));
ok(sh.includes('<c r="A3" s="1"><v>46388</v></c>'), '1/1/2027 is 46388, no day lost to the time zone');
ok(sh.includes('<c r="D2" s="2"><v>1234.5</v></c>') && sh.includes('<v>-0.1</v>'), 'amounts are numbers');
ok(sh.includes('<f>SUBTOTAL(9,D2:D3)</f><v>1234.4</v>'), 'a total carries its value for viewers that do not calculate');
ok(sh.includes('t="inlineStr"') && sh.includes('=HYPERLINK(&quot;http://x&quot;)') && !/<f>HYPERLINK/.test(sh), 'text that looks like a formula stays text');
ok(sh.includes('A &amp; B &lt;c&gt; &quot;d&quot;</t>'), 'text is escaped and characters XML does not allow are dropped');
ok(f['xl/workbook.xml'].includes("'Movimientos'!$A$1:$D$3"), 'the filter range');

const csv = X.csv(rows.slice(0, 3).concat([['', 'línea; con "comillas"\nde dos renglones', '', { money: 1500 }], ['', '+54 11 5555', '000123', { money: null }],
  ['', '-ANULACION', '4507990012345678', ''], ['', '@SUMA', '12-06', '']]));
const lines = csv.split('\r\n');
ok(csv.charCodeAt(0) === 0xfeff, 'utf-8 mark for Excel');
ok(lines[0] === '﻿Fecha;Descripción;Cuota;Pesos', 'heading ' + lines[0]);
ok(lines[1] === `31/12/2026;"'=HYPERLINK(""http://x"")";"=""02/06""";1234,50`, 'formula neutralised, cuota kept as text, decimal comma: ' + lines[1]);
ok(lines[2] === '01/01/2027;A & B <c> "d"\u0007;;-0,10'.replace('A & B <c> "d"\u0007', '"A & B <c> ""d""\u0007"'), 'quotes doubled: ' + lines[2]);
ok(lines[3] === ';"línea; con ""comillas""\nde dos renglones";;1500,00', 'separator and new line inside a quoted field: ' + JSON.stringify(lines[3]));
ok(lines[4] === `;'+54 11 5555;"=""000123""";`, 'leading zeros kept: ' + lines[4]);
ok(lines[5] === `;'-ANULACION;"=""4507990012345678""";`, 'a long number keeps every digit: ' + lines[5]);
ok(lines[6] === `;'@SUMA;"=""12-06""";`, 'a date-like reference stays text: ' + lines[6]);
ok(csv.endsWith('\r\n'), 'ends with a line break');
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
