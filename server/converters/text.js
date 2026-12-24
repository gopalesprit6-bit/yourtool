// Subtitle conversions for YourTool Phase 4. Pure JS — no external
// tools, no temp files.
//
// Internal model: an array of cues { startMs, endMs, text } where text
// may contain newlines for multi-line cues.
//
// Formats:
//   - SRT: numbered blocks, "HH:MM:SS,mmm --> HH:MM:SS,mmm".
//   - VTT: "WEBVTT" header, "HH:MM:SS.mmm --> HH:MM:SS.mmm".
//   - ASS: the [Events] Dialogue lines only. Timings and text survive;
//     styles, positions, colours and effects are dropped — an ASS file
//     written back gets one plain Default style. Override tags
//     ({...}) are stripped from the text on read, and "\N" becomes a
//     newline.
//   - TXT: plain timed lines, "HH:MM:SS,mmm --> HH:MM:SS,mmm" followed
//     by the cue text. No timings can be recovered from a TXT file, so
//     txt is output-only.
//   - DOCX: one cue per block (timestamp line, then the text), built
//     with the project's `docx` package.
import { Document, Packer, Paragraph, TextRun } from 'docx';

const MIME = {
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  ass: 'text/x-ssa',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const INPUTS = ['srt', 'vtt', 'ass'];
const OUTPUTS = ['srt', 'vtt', 'ass', 'txt', 'docx'];

export const SUPPORTED = INPUTS.flatMap((from) =>
  OUTPUTS.filter((to) => to !== from).map((from2) => ({
    from,
    to: from2,
    mime: MIME[from2],
  })),
);

const SUPPORTED_SET = new Set(SUPPORTED.map((p) => `${p.from}>${p.to}`));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '')
    .trim();
}

// --- time helpers (milliseconds) ---

function parseTime(value) {
  // Accepts HH:MM:SS,mmm / HH:MM:SS.mmm / MM:SS,mmm / MM:SS.mmm.
  const m = String(value || '')
    .trim()
    .match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return null;
  const hours = Number(m[1] || 0);
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const ms = Number((m[4] + '000').slice(0, 3));
  if (minutes > 59 || seconds > 59) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
}

function formatSrtTime(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const millis = Math.max(0, ms % 1000);
  const h = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${h}:${m}:${s},${String(millis).padStart(3, '0')}`;
}

function formatVttTime(ms) {
  return formatSrtTime(ms).replace(',', '.');
}

function formatAssTime(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const centis = Math.floor((Math.max(0, ms) % 1000) / 10);
  const h = Math.floor(totalSeconds / 3600);
  const m = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${h}:${m}:${s}.${String(centis).padStart(2, '0')}`;
}

// --- parsers: each returns [{ startMs, endMs, text }] ---

function parseSrt(source) {
  const cues = [];
  const blocks = String(source).replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    if (!lines.length) continue;
    // First line may be a cue number; the timing line is the first one
    // containing '-->'.
    const timeIndex = lines.findIndex((line) => line.includes('-->'));
    if (timeIndex < 0) continue;
    const [startRaw, endRaw] = lines[timeIndex].split('-->').map((part) => part.trim());
    const startMs = parseTime(startRaw);
    const endMs = parseTime((endRaw || '').split(/\s+/)[0]);
    if (startMs === null || endMs === null) continue;
    const text = lines
      .slice(timeIndex + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (text) cues.push({ startMs, endMs, text });
  }
  return cues;
}

function parseVtt(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  let i = 0;
  // Skip the WEBVTT header and any NOTE/STYLE/REGION blocks up to the
  // first cue.
  while (i < lines.length && !lines[i].includes('-->')) i += 1;
  while (i < lines.length) {
    const timeLine = lines[i];
    if (!timeLine.includes('-->')) {
      i += 1;
      continue;
    }
    const [startRaw, endRaw] = timeLine.split('-->').map((part) => part.trim());
    const startMs = parseTime(startRaw);
    const endMs = parseTime((endRaw || '').split(/\s+/)[0]);
    i += 1;
    const textLines = [];
    while (i < lines.length && lines[i].trim() !== '') {
      textLines.push(lines[i]);
      i += 1;
    }
    if (startMs !== null && endMs !== null) {
      const text = textLines
        .join('\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .trim();
      if (text) cues.push({ startMs, endMs, text });
    }
    while (i < lines.length && lines[i].trim() === '') i += 1;
  }
  return cues;
}

function parseAss(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  let inEvents = false;
  let format = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('[')) {
      inEvents = line.toLowerCase() === '[events]';
      continue;
    }
    if (!inEvents) continue;
    if (/^format:/i.test(line)) {
      format = line
        .slice('Format:'.length)
        .split(',')
        .map((field) => field.trim().toLowerCase());
      continue;
    }
    if (/^dialogue:/i.test(line)) {
      const rest = line.slice('Dialogue:'.length);
      // Text is always the last field and may itself contain commas,
      // so split into at most format.length parts.
      const fields = format || [
        'layer',
        'start',
        'end',
        'style',
        'name',
        'marginl',
        'marginr',
        'marginv',
        'effect',
        'text',
      ];
      const parts = splitLimited(rest, ',', fields.length);
      const get = (name) => {
        const index = fields.indexOf(name);
        return index >= 0 ? (parts[index] ?? '').trim() : '';
      };
      const startMs = parseTime(assTimeToSrt(get('start')));
      const endMs = parseTime(assTimeToSrt(get('end')));
      if (startMs === null || endMs === null) continue;
      const text = get('text')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\h/g, ' ')
        .trim();
      if (text) cues.push({ startMs, endMs, text });
    }
  }
  return cues;
}

// ASS times look like "0:00:01.00" (H:MM:SS.cc); parseTime wants
// HH:MM:SS,mmm, so normalise first.
function assTimeToSrt(value) {
  const m = String(value || '')
    .trim()
    .match(/^(\d+):(\d{2}):(\d{2})\.(\d{1,2})$/);
  if (!m) return value;
  const h = String(Number(m[1])).padStart(2, '0');
  return `${h}:${m[2]}:${m[3]},${m[4]}0`;
}

function splitLimited(value, delimiter, limit) {
  const parts = [];
  let rest = value;
  for (let i = 0; i < limit - 1; i += 1) {
    const index = rest.indexOf(delimiter);
    if (index < 0) break;
    parts.push(rest.slice(0, index));
    rest = rest.slice(index + 1);
  }
  parts.push(rest);
  return parts;
}

// --- formatters ---

function formatSrt(cues) {
  return (
    cues
      .map(
        (cue, i) =>
          `${i + 1}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${cue.text}`,
      )
      .join('\n\n') + (cues.length ? '\n' : '')
  );
}

function formatVtt(cues) {
  const body = cues
    .map(
      (cue) =>
        `${formatVttTime(cue.startMs)} --> ${formatVttTime(cue.endMs)}\n${cue.text}`,
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}${cues.length ? '\n' : ''}`;
}

function formatAss(cues) {
  const header = [
    '[Script Info]',
    'Title: Converted by YourTool',
    'ScriptType: v4.00+',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ].join('\n');
  const dialogue = cues.map(
    (cue) =>
      `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},Default,,0,0,0,,${cue.text.replace(/\n/g, '\\N')}`,
  );
  return `${header}\n${dialogue.join('\n')}${cues.length ? '\n' : ''}`;
}

function formatTxt(cues) {
  return (
    cues
      .map((cue) => `${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${cue.text}`)
      .join('\n\n') + (cues.length ? '\n' : '')
  );
}

async function formatDocx(cues) {
  const children = [];
  cues.forEach((cue, index) => {
    if (index > 0) children.push(new Paragraph({ children: [new TextRun('')] }));
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}`,
            bold: true,
          }),
        ],
      }),
    );
    for (const line of cue.text.split('\n')) {
      children.push(new Paragraph({ children: [new TextRun(line)] }));
    }
  });
  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun('No subtitles found.')] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

const PARSERS = { srt: parseSrt, vtt: parseVtt, ass: parseAss };

export async function convertFile({ buffer, fromExt, toExt, workdir }) {
  void workdir; // Subtitle conversion is pure text; no temp files needed.
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  if (!SUPPORTED_SET.has(`${from}>${to}`)) {
    throw new Error('Unsupported conversion');
  }
  const source = buffer.toString('utf8');
  const cues = PARSERS[from](source);
  if (!cues.length) {
    throw new Error('No subtitles found in this file');
  }
  let out;
  if (to === 'srt') out = Buffer.from(formatSrt(cues), 'utf8');
  else if (to === 'vtt') out = Buffer.from(formatVtt(cues), 'utf8');
  else if (to === 'ass') out = Buffer.from(formatAss(cues), 'utf8');
  else if (to === 'txt') out = Buffer.from(formatTxt(cues), 'utf8');
  else if (to === 'docx') out = Buffer.from(await formatDocx(cues));
  else throw new Error('Unsupported conversion');
  return { buffer: out, filename: `converted.${to}`, mime: MIME[to] };
}
