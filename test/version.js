// The telemetry version (VERSION in public/telemetry.js) tells apart the events of each parser. It went stale once, so
// this test remembers the parser file each version was recorded with and fails when they change without a new version.
//   node version.js            check
//   node version.js --update   after bumping VERSION: record the files for the new version
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), LOCK = path.join(__dirname, 'version.lock.json');
const FILES = ['public/resumen.js'];   // the parser: what decides how a statement is read (page texts in app.js change too often)
const version = (fs.readFileSync(path.join(ROOT, 'public/telemetry.js'), 'utf8').match(/const VERSION = '([^']+)'/) || [])[1];
const now = Object.fromEntries(FILES.map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)]));
const lock = fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, 'utf8')) : null;
const changed = lock ? FILES.filter(f => lock.files[f] !== now[f]) : FILES;

if (process.argv.includes('--update')) {
  if (lock && lock.version === version && changed.length) {
    console.log(`FAIL ${changed.join(', ')} changed but VERSION is still ${version}: bump it in public/telemetry.js first.`);
    process.exit(1);
  }
  fs.writeFileSync(LOCK, JSON.stringify({ version, files: now }, null, 2) + '\n');
  console.log(`ok   recorded ${FILES.join(', ')} for version ${version}`);
  process.exit(0);
}
if (!version) { console.log('FAIL no VERSION in public/telemetry.js'); process.exit(1); }
if (!changed.length && lock.version === version) { console.log(`ok   telemetry version ${version} matches the parser files`); process.exit(0); }
if (lock && lock.version === version) console.log(`FAIL ${changed.join(', ')} changed but the telemetry VERSION is still ${version}: bump it in public/telemetry.js, then run node version.js --update`);
else console.log(`FAIL VERSION is ${version} but test/version.lock.json was recorded for ${lock ? lock.version : 'nothing'}: run node version.js --update`);
process.exit(1);
