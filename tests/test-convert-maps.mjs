// Map / GIS and 3D-model conversion checks: KML/KMZ <-> GPX/CSV and
// OBJ -> binary STL. Pure JavaScript, so every check runs — nothing
// here is skipped. Exits non-zero if any check fails.
//
//   node tests/test-convert-maps.mjs
import JSZip from 'jszip';

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

let maps;
try {
  maps = await import('../server/converters/maps.js');
} catch (err) {
  console.log(`FAIL  maps module could not load: ${err.message}`);
  process.exit(1);
}

async function convert(buffer, from, to) {
  return maps.convertFile({ buffer, fromExt: from, toExt: to });
}

// --- fixtures, built in-memory ---

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark>
      <name>Home &amp; Away</name>
      <Point><coordinates>77.1025,28.7041,0</coordinates></Point>
    </Placemark>
    <Placemark>
      <name>Morning Walk</name>
      <LineString><coordinates>77.1,28.7 77.11,28.71 77.12,28.7</coordinates></LineString>
    </Placemark>
  </Document>
</kml>`;

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="28.7041" lon="77.1025"><name>Home</name></wpt>
  <trk>
    <name>Evening Run</name>
    <trkseg>
      <trkpt lat="28.7" lon="77.1" />
      <trkpt lat="28.71" lon="77.11" />
    </trkseg>
  </trk>
</gpx>`;

// A cube: 8 vertices, 6 quad faces -> 12 triangles in the STL.
const CUBE_OBJ = `# cube
v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
v 0 0 1
v 1 0 1
v 1 1 1
v 0 1 1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 2 6 7 3
f 3 7 8 4
f 5 1 4 8
`;

// --- SUPPORTED list sanity ---
check('supported: kml->gpx listed', maps.SUPPORTED.some((p) => p.from === 'kml' && p.to === 'gpx'), true);
check('supported: kml->csv listed', maps.SUPPORTED.some((p) => p.from === 'kml' && p.to === 'csv'), true);
check('supported: kmz->gpx listed', maps.SUPPORTED.some((p) => p.from === 'kmz' && p.to === 'gpx'), true);
check('supported: kmz->csv listed', maps.SUPPORTED.some((p) => p.from === 'kmz' && p.to === 'csv'), true);
check('supported: gpx->kml listed', maps.SUPPORTED.some((p) => p.from === 'gpx' && p.to === 'kml'), true);
check('supported: gpx->csv listed', maps.SUPPORTED.some((p) => p.from === 'gpx' && p.to === 'csv'), true);
check('supported: obj->stl listed', maps.SUPPORTED.some((p) => p.from === 'obj' && p.to === 'stl'), true);
check('supported: no fbx pair', maps.SUPPORTED.some((p) => p.from === 'fbx' || p.to === 'fbx'), false);
check('supported: no kml->pdf pair', maps.SUPPORTED.some((p) => p.from === 'kml' && p.to === 'pdf'), false);
check('supported: no obj->pdf pair', maps.SUPPORTED.some((p) => p.from === 'obj' && p.to === 'pdf'), false);

// --- KML -> GPX ---
let out = await convert(Buffer.from(KML, 'utf8'), 'kml', 'gpx');
const gpxText = out.buffer.toString('utf8');
check('kml->gpx: mime', out.mime, 'application/gpx+xml');
check('kml->gpx: filename', out.filename, 'converted.gpx');
check('kml->gpx: waypoint present', gpxText.includes('<wpt lat="28.7041" lon="77.1025">'), true);
check('kml->gpx: name unescaped', gpxText.includes('<name>Home &amp; Away</name>'), true);
check('kml->gpx: track present', gpxText.includes('<trk>'), true);
check('kml->gpx: track has 3 points', (gpxText.match(/<trkpt /g) || []).length, 3);
check('kml->gpx: track point coords', gpxText.includes('<trkpt lat="28.71" lon="77.11"'), true);

// --- KML -> CSV ---
out = await convert(Buffer.from(KML, 'utf8'), 'kml', 'csv');
const csvText = out.buffer.toString('utf8');
check('kml->csv: mime', out.mime, 'text/csv');
check('kml->csv: header', csvText.split('\n')[0], 'name,type,latitude,longitude');
check('kml->csv: waypoint row', csvText.includes('Home & Away,waypoint,28.7041,77.1025'), true);
check('kml->csv: 1 + 3 data rows', csvText.trim().split('\n').length, 5);
check('kml->csv: track rows', csvText.includes('Morning Walk,track,28.71,77.11'), true);

// --- KMZ -> GPX / CSV (zip built in-memory) ---
const zip = new JSZip();
zip.file('doc.kml', KML);
const kmz = await zip.generateAsync({ type: 'nodebuffer' });
out = await convert(kmz, 'kmz', 'gpx');
check('kmz->gpx: waypoint present', out.buffer.toString('utf8').includes('<wpt lat="28.7041" lon="77.1025">'), true);
out = await convert(kmz, 'kmz', 'csv');
check('kmz->csv: header', out.buffer.toString('utf8').split('\n')[0], 'name,type,latitude,longitude');
const emptyZip = new JSZip();
emptyZip.file('readme.txt', 'no kml here');
const badKmz = await emptyZip.generateAsync({ type: 'nodebuffer' });
let threw = null;
try {
  await convert(badKmz, 'kmz', 'gpx');
} catch (err) {
  threw = err;
}
check('kmz without kml throws', threw instanceof Error, true);

// --- GPX -> KML ---
out = await convert(Buffer.from(GPX, 'utf8'), 'gpx', 'kml');
const kmlText = out.buffer.toString('utf8');
check('gpx->kml: mime', out.mime, 'application/vnd.google-earth.kml+xml');
check('gpx->kml: waypoint placemark', kmlText.includes('<coordinates>77.1025,28.7041</coordinates>'), true);
check('gpx->kml: track linestring', kmlText.includes('<coordinates>77.1,28.7 77.11,28.71</coordinates>'), true);
check('gpx->kml: track name kept', kmlText.includes('<name>Evening Run</name>'), true);

// --- GPX -> CSV ---
out = await convert(Buffer.from(GPX, 'utf8'), 'gpx', 'csv');
const gpxCsv = out.buffer.toString('utf8');
check('gpx->csv: waypoint row', gpxCsv.includes('Home,waypoint,28.7041,77.1025'), true);
check('gpx->csv: track rows', gpxCsv.includes('Evening Run,track,28.71,77.11'), true);

// --- round-trip: KML -> GPX -> KML keeps the point ---
const roundTrip = await convert(
  (await convert(Buffer.from(KML, 'utf8'), 'kml', 'gpx')).buffer,
  'gpx',
  'kml',
);
check('round-trip: point survives', roundTrip.buffer.toString('utf8').includes('<coordinates>77.1025,28.7041</coordinates>'), true);

// --- OBJ -> binary STL ---
out = await convert(Buffer.from(CUBE_OBJ, 'utf8'), 'obj', 'stl');
check('obj->stl: mime', out.mime, 'model/stl');
check('obj->stl: filename', out.filename, 'converted.stl');
check('obj->stl: 84-byte header + 12 triangles', out.buffer.length, 84 + 12 * 50);
check('obj->stl: triangle count field', out.buffer.readUInt32LE(80), 12);
check('obj->stl: header text', out.buffer.subarray(0, 8).toString('ascii'), 'Binary S');
// First triangle of the bottom face (z=0), wound counter-clockwise
// viewed from above: normal should point up (0,0,+1).
const nz = out.buffer.readFloatLE(84 + 8);
check('obj->stl: first triangle normal z is +1', nz, 1);
// Quad faces were fan-triangulated: 6 quads -> 12 triangles, not 6.
check('obj->stl: quads triangulated', out.buffer.readUInt32LE(80) > 6, true);

// OBJ with slash-style indices (v/vt/vn) parses too.
const slashed = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1/1/1 2/2/2 3/3/3\n';
out = await convert(Buffer.from(slashed, 'utf8'), 'obj', 'stl');
check('obj->stl: slash indices work', out.buffer.readUInt32LE(80), 1);

// --- errors ---
threw = null;
try {
  await convert(Buffer.from('<kml></kml>', 'utf8'), 'kml', 'gpx');
} catch (err) {
  threw = err;
}
check('errors: kml with no placemarks throws', threw instanceof Error, true);
threw = null;
try {
  await convert(Buffer.from('not xml at all', 'utf8'), 'gpx', 'kml');
} catch (err) {
  threw = err;
}
check('errors: garbage gpx throws', threw instanceof Error, true);
threw = null;
try {
  await convert(Buffer.from('# nothing here\n', 'utf8'), 'obj', 'stl');
} catch (err) {
  threw = err;
}
check('errors: obj with no faces throws', threw instanceof Error, true);
threw = null;
try {
  await convert(Buffer.from(KML, 'utf8'), 'kml', 'pdf');
} catch (err) {
  threw = err;
}
check('errors: kml->pdf rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(Buffer.from(CUBE_OBJ, 'utf8'), 'obj', 'kml');
} catch (err) {
  threw = err;
}
check('errors: obj->kml rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(Buffer.alloc(0), 'kml', 'gpx');
} catch (err) {
  threw = err;
}
check('errors: empty buffer rejected', threw instanceof Error, true);

console.log(`\nMaps: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
