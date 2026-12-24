// Map / GIS and 3D-model conversions for YourTool Phase 4.
//
// All of these are pure JavaScript — no CLI, no native dependency:
//   - KML / KMZ <-> GPX / CSV: placemarks (name + coordinates) are
//     parsed out of the XML and re-emitted. KMZ is a zip containing a
//     KML file (jszip). Points become GPX waypoints / KML Point
//     placemarks; lines and polygons become GPX tracks / KML
//     LineStrings. CSV is one row per point: name,type,latitude,
//     longitude.
//   - OBJ -> STL: OBJ vertices and faces are parsed, quads/ngons are
//     fan-triangulated, and a binary STL is written (84-byte header,
//     50 bytes per triangle).
//
// What does NOT work, and why:
//   - FBX -> STL: FBX is a proprietary binary format (Autodesk); no
//     free parser exists in this stack. Not attempted.
//   - KML -> PDF / OBJ -> PDF: no sensible free path (a map or a 3D
//     model does not turn into a meaningful PDF page). Not offered.
//   - DWG: proprietary AutoCAD format; conversion needs paid ODA
//     libraries. Not attempted (see also design.js).
//
// NOTE for the coordinator: `jszip` is already a project dependency.
import JSZip from 'jszip';

function pair(from, to) {
  return { from, to, mime: MIME[to] };
}

const MIME = {
  gpx: 'application/gpx+xml',
  csv: 'text/csv',
  kml: 'application/vnd.google-earth.kml+xml',
  stl: 'model/stl',
};

export const SUPPORTED = [
  pair('kml', 'gpx'),
  pair('kml', 'csv'),
  pair('kmz', 'gpx'),
  pair('kmz', 'csv'),
  pair('gpx', 'kml'),
  pair('gpx', 'csv'),
  pair('obj', 'stl'),
];

const SUPPORTED_SET = new Set(SUPPORTED.map((p) => `${p.from}>${p.to}`));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '')
    .trim();
}

function safeFilename(toExt) {
  return `converted.${toExt}`;
}

function escapeXml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeXml(text) {
  return String(text ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function csvCell(value) {
  const text = String(value ?? '');
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

// --- shared geometry model ---
//
// A feature is { name, type: 'point' | 'line', points: [{ lat, lon }] }.
// Everything converts through this shape, so KML/GPX/CSV stay in sync.

// "lon,lat[,alt] lon,lat ..." -> [{ lat, lon }]. Throws on bad numbers.
function parseCoordinates(text) {
  const points = [];
  for (const token of String(text || '').trim().split(/\s+/)) {
    if (!token) continue;
    const [lon, lat] = token.split(',').map(Number);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      throw new Error('Invalid coordinates in this file');
    }
    points.push({ lat, lon });
  }
  return points;
}

// All <coordinates>...</coordinates> blocks inside `xml`, each tagged
// with the geometry element that wraps it ('Point', 'LineString',
// 'LinearRing', or null).
function coordinatesBlocks(xml) {
  const blocks = [];
  const re = /<(Point|LineString|LinearRing|MultiGeometry)[\s>]|<(coordinates)>([\s\S]*?)<\/coordinates>/gi;
  let current = null;
  let match;
  while ((match = re.exec(xml)) !== null) {
    if (match[1]) current = match[1];
    else if (match[2]) {
      blocks.push({ type: current, text: match[3] });
      current = null;
    }
  }
  return blocks;
}

function parseKml(xml) {
  const text = String(xml || '');
  const features = [];
  const placemarkRe = /<Placemark[\s>]([\s\S]*?)<\/Placemark>/gi;
  let match;
  while ((match = placemarkRe.exec(text)) !== null) {
    const body = match[1];
    const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(body);
    const name = nameMatch ? unescapeXml(nameMatch[1].trim()) : '';
    for (const block of coordinatesBlocks(body)) {
      const points = parseCoordinates(block.text);
      if (!points.length) continue;
      if (block.type === 'Point') {
        features.push({ name, type: 'point', points: points.slice(0, 1) });
      } else {
        // LineString, LinearRing (polygon outline), or untagged.
        features.push({ name, type: 'line', points });
      }
    }
  }
  if (!features.length) throw new Error('No placemarks with coordinates found in this KML file');
  return features;
}

function parseGpx(xml) {
  const text = String(xml || '');
  const features = [];
  const wptRe =
    /<wpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>([\s\S]*?)<\/wpt>|<wpt\s+lon="([^"]+)"\s+lat="([^"]+)"[^>]*>([\s\S]*?)<\/wpt>/gi;
  let match;
  while ((match = wptRe.exec(text)) !== null) {
    const lat = Number(match[1] ?? match[5]);
    const lon = Number(match[2] ?? match[4]);
    const body = match[3] ?? match[6] ?? '';
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error('Invalid coordinates in this file');
    }
    const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(body);
    features.push({
      name: nameMatch ? unescapeXml(nameMatch[1].trim()) : '',
      type: 'point',
      points: [{ lat, lon }],
    });
  }
  const trackRe = /<(trk|rte)[\s>]([\s\S]*?)<\/\1>/gi;
  while ((match = trackRe.exec(text)) !== null) {
    const body = match[2];
    const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(body);
    const points = [];
    const ptRe = /<(trkpt|rtept)\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*\/?>|<(trkpt|rtept)\s+lon="([^"]+)"\s+lat="([^"]+)"[^>]*\/?>/gi;
    let pt;
    while ((pt = ptRe.exec(body)) !== null) {
      const lat = Number(pt[2] ?? pt[6]);
      const lon = Number(pt[3] ?? pt[5]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        throw new Error('Invalid coordinates in this file');
      }
      points.push({ lat, lon });
    }
    if (points.length) {
      features.push({
        name: nameMatch ? unescapeXml(nameMatch[1].trim()) : '',
        type: 'line',
        points,
      });
    }
  }
  if (!features.length) throw new Error('No waypoints or tracks found in this GPX file');
  return features;
}

function featuresToGpx(features) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="YourTool" xmlns="http://www.topografix.com/GPX/1/1">',
  ];
  for (const feature of features) {
    if (feature.type === 'point') {
      const [point] = feature.points;
      lines.push(`  <wpt lat="${point.lat}" lon="${point.lon}">`);
      if (feature.name) lines.push(`    <name>${escapeXml(feature.name)}</name>`);
      lines.push('  </wpt>');
    } else {
      lines.push('  <trk>');
      if (feature.name) lines.push(`    <name>${escapeXml(feature.name)}</name>`);
      lines.push('    <trkseg>');
      for (const point of feature.points) {
        lines.push(`      <trkpt lat="${point.lat}" lon="${point.lon}" />`);
      }
      lines.push('    </trkseg>');
      lines.push('  </trk>');
    }
  }
  lines.push('</gpx>');
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

function featuresToKml(features) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
  ];
  for (const feature of features) {
    lines.push('    <Placemark>');
    if (feature.name) lines.push(`      <name>${escapeXml(feature.name)}</name>`);
    if (feature.type === 'point') {
      const [point] = feature.points;
      lines.push('      <Point>');
      lines.push(`        <coordinates>${point.lon},${point.lat}</coordinates>`);
      lines.push('      </Point>');
    } else {
      lines.push('      <LineString>');
      lines.push(
        `        <coordinates>${feature.points.map((p) => `${p.lon},${p.lat}`).join(' ')}</coordinates>`,
      );
      lines.push('      </LineString>');
    }
    lines.push('    </Placemark>');
  }
  lines.push('  </Document>');
  lines.push('</kml>');
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

function featuresToCsv(features) {
  const rows = ['name,type,latitude,longitude'];
  for (const feature of features) {
    for (const point of feature.points) {
      rows.push(
        [
          csvCell(feature.name),
          csvCell(feature.type === 'point' ? 'waypoint' : 'track'),
          String(point.lat),
          String(point.lon),
        ].join(','),
      );
    }
  }
  return Buffer.from(`${rows.join('\n')}\n`, 'utf8');
}

async function kmzToKmlText(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Could not read this KMZ file');
  }
  const entries = Object.keys(zip.files).filter(
    (name) => name.toLowerCase().endsWith('.kml') && !zip.files[name].dir,
  );
  if (!entries.length) throw new Error('No KML file found inside this KMZ file');
  entries.sort((a, b) => (a.toLowerCase() === 'doc.kml' ? -1 : b.toLowerCase() === 'doc.kml' ? 1 : a.localeCompare(b)));
  return zip.files[entries[0]].async('string');
}

// --- OBJ -> binary STL ---

function parseObj(text) {
  const vertices = [];
  const faces = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      const vertex = parts.slice(1, 4).map(Number);
      if (vertex.some((n) => !Number.isFinite(n))) {
        throw new Error('Invalid vertex in this OBJ file');
      }
      vertices.push(vertex);
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const indices = parts.slice(1).map((token) => {
        const raw = Number(token.split('/')[0]);
        if (!Number.isInteger(raw) || raw === 0) {
          throw new Error('Invalid face in this OBJ file');
        }
        // OBJ indices are 1-based; negative ones count back from the
        // most recent vertex.
        const index = raw > 0 ? raw - 1 : vertices.length + raw;
        if (index < 0 || index >= vertices.length) {
          throw new Error('Face references a missing vertex in this OBJ file');
        }
        return index;
      });
      // Fan triangulation: (0,1,2), (0,2,3), ...
      for (let i = 1; i < indices.length - 1; i += 1) {
        faces.push([indices[0], indices[i], indices[i + 1]]);
      }
    }
  }
  if (!faces.length) throw new Error('No faces found in this OBJ file');
  return { vertices, faces };
}

function objToStl(buffer) {
  const { vertices, faces } = parseObj(buffer.toString('utf8'));
  const out = Buffer.alloc(84 + faces.length * 50);
  out.write('Binary STL from YourTool', 0, 'ascii');
  out.writeUInt32LE(faces.length, 80);
  let offset = 84;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  for (const [ia, ib, ic] of faces) {
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const normal = cross(sub(b, a), sub(c, a));
    const length = Math.hypot(...normal);
    const unit = length > 0 ? normal.map((n) => n / length) : [0, 0, 0];
    for (const n of unit) {
      out.writeFloatLE(n, offset);
      offset += 4;
    }
    for (const vertex of [a, b, c]) {
      for (const n of vertex) {
        out.writeFloatLE(n, offset);
        offset += 4;
      }
    }
    out.writeUInt16LE(0, offset);
    offset += 2;
  }
  return out;
}

// --- entry point ---

export async function convertFile({ buffer, fromExt, toExt }) {
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  if (!SUPPORTED_SET.has(`${from}>${to}`)) {
    throw new Error('Unsupported conversion');
  }
  let out;
  if (from === 'kml' || from === 'kmz') {
    const kmlText = from === 'kmz' ? await kmzToKmlText(buffer) : buffer.toString('utf8');
    const features = parseKml(kmlText);
    out = to === 'gpx' ? featuresToGpx(features) : featuresToCsv(features);
  } else if (from === 'gpx') {
    const features = parseGpx(buffer.toString('utf8'));
    out = to === 'kml' ? featuresToKml(features) : featuresToCsv(features);
  } else if (from === 'obj') {
    out = objToStl(buffer);
  }
  if (!out || out.length === 0) throw new Error('Conversion produced no output');
  return { buffer: Buffer.from(out), filename: safeFilename(to), mime: MIME[to] };
}
