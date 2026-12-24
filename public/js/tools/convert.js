// Converter category page: one page serves all ten converter
// families (?cat=<slug>). It asks the server what each family can do
// (GET /api/convert/supported) and builds the form from that, so the
// page never offers a conversion the server cannot do.
//
// The drop zones here are wired by hand, not with setupDropZone:
// converter files are not PDFs or images, and the limit is 100 MB,
// not the 50 MB that helper enforces.
import {
  applyBrand,
  downloadBlob,
  formatBytes,
  reportEvent,
  setStatus,
  showToast,
  showUpgradePrompt,
} from '../common.js';
import { t, englishReady } from '../i18n.js';

const MAX_BYTES = 100 * 1024 * 1024; // 100 MB, same as the server limit

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const params = new URLSearchParams(window.location.search);
// A deep link (/pdf-to-word) carries the task in data attributes the
// server baked into the page; the same pair also works as a query
// (?cat=convert-documents&from=pdf&to=docx). The query form is the
// fallback — deep links win when both are present.
const deep = document.body.dataset;
const slug = deep.deepCat || params.get('cat') || '';
const deepFrom = (deep.deepFrom || params.get('from') || '').toLowerCase();
const deepTo = (deep.deepTo || params.get('to') || '').toLowerCase();
const deepMode = deep.deepMode || '';
const deepFormat = deep.deepFormat || '';
const deepTitle = deep.deepTitle || '';
const deepDesc = deep.deepDesc || '';
// The target a deep link asked for. Applied once a file is picked
// (the options only exist then) and then forgotten, so a later file
// of another type is not forced into the old target.
let pendingTarget = deepTo;

// Display names for the pair heading on deep links and ?from=&to=
// URLs (mirrors server/convert-urls.js — keep the two in step).
const EXT_NAME = {
  pdf: 'PDF', docx: 'Word', doc: 'Word', odt: 'ODT', rtf: 'RTF',
  txt: 'Text', html: 'HTML', md: 'Markdown', eml: 'Email',
  pptx: 'PowerPoint', xls: 'Excel', xlsx: 'Excel', csv: 'CSV',
  json: 'JSON', xml: 'XML', sql: 'SQL', epub: 'EPUB', jpg: 'JPG',
  jpeg: 'JPG', png: 'PNG', webp: 'WebP', tiff: 'TIFF', bmp: 'BMP',
  gif: 'GIF', heic: 'HEIC', mp4: 'MP4', mkv: 'MKV', avi: 'AVI',
  mov: 'MOV', wmv: 'WMV', webm: 'WebM', mp3: 'MP3', wav: 'WAV',
  aac: 'AAC', flac: 'FLAC', ogg: 'OGG', m4a: 'M4A', zip: 'ZIP',
  '7z': '7Z', tar: 'TAR', gz: 'TAR.GZ', rar: 'RAR', psd: 'PSD',
  svg: 'SVG', ai: 'AI', kml: 'KML', kmz: 'KMZ', gpx: 'GPX',
  obj: 'OBJ', stl: 'STL', srt: 'SRT', vtt: 'VTT', ass: 'ASS',
  ttf: 'TTF', otf: 'OTF', woff: 'WOFF', woff2: 'WOFF2',
};

function pairLabel(from, to) {
  return `${EXT_NAME[from] || from.toUpperCase()} to ${EXT_NAME[to] || to.toUpperCase()}`;
}
let family = null;
let mode = 'convert';

// --- tiny drop-zone wiring (same look as the other tool pages) ---

function wireZone(zoneId, inputId, { multiple = false, onPick } = {}) {
  const zone = document.getElementById(zoneId);
  const input = document.getElementById(inputId);
  const list = zone.querySelector('.file-list');
  let files = [];

  function render() {
    list.innerHTML = '';
    files.forEach((file, index) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `${file.name} (${formatBytes(file.size)})`;
      item.appendChild(label);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = t('common.remove');
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        files.splice(index, 1);
        render();
        onPick(files);
      });
      item.append(remove);
      list.appendChild(item);
    });
  }

  function add(picked) {
    const fresh = [];
    for (const file of picked) {
      if (file.size > MAX_BYTES) {
        showToast(`"${file.name}" is over the 100 MB limit.`, 'error');
        continue;
      }
      fresh.push(file);
    }
    files = multiple ? [...files, ...fresh] : fresh.slice(0, 1);
    render();
    onPick(files);
  }

  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    add(input.files);
    input.value = '';
  });
  for (const eventName of ['dragenter', 'dragover']) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.add('dragging');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.remove('dragging');
    });
  }
  zone.addEventListener('drop', (event) => add(event.dataTransfer.files));

  return {
    getFiles: () => [...files],
    clear() {
      files = [];
      render();
      onPick(files);
    },
  };
}

// --- per-mode state ---

const convertPicker = wireZone('drop-zone', 'file-input', { onPick: onConvertPick });
const compressPicker = wireZone('drop-zone-compress', 'file-input-compress', {
  onPick: () => syncRun(),
});
const createPicker = wireZone('drop-zone-create', 'file-input-create', {
  multiple: true,
  onPick: () => syncRun(),
});
const extractPicker = wireZone('drop-zone-extract', 'file-input-extract', {
  onPick: () => syncRun(),
});
const speechPicker = wireZone('drop-zone-speech', 'file-input-speech', {
  onPick: () => syncRun(),
});

const targetSelect = document.getElementById('target-select');
const qualityInput = document.getElementById('quality-input');
const maxWidthInput = document.getElementById('max-width-input');
const maxHeightInput = document.getElementById('max-height-input');
const archiveFormat = document.getElementById('archive-format');
const speechFormat = document.getElementById('speech-format');
const speechResult = document.getElementById('speech-result');
const transcriptText = document.getElementById('transcript-text');
const transcriptDownloadBtn = document.getElementById('transcript-download-btn');

let lastTranscript = '';
let lastTranscriptName = 'transcript.txt';
let pendingConvertFiles = [];

function extOf(name) {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot < 0 ? '' : lower.slice(dot + 1);
}

function targetsFor(ext) {
  if (!family) return [];
  // Most likely target first (a photo usually becomes a JPG, a
  // document a PDF, a subtitle a VTT), then the rest alphabetically —
  // plain alphabetical order would offer BMP first for a PNG.
  const PREFERRED = [
    'pdf', 'jpg', 'png', 'vtt', 'webm', 'mp4', 'mp3', 'docx', 'pptx', 'txt',
    'gpx', 'csv', 'zip', '7z', 'xlsx', 'epub', 'html', 'stl', 'woff2', 'gif',
  ];
  const rank = (target) => {
    const index = PREFERRED.indexOf(target);
    return index < 0 ? PREFERRED.length : index;
  };
  const seen = new Set();
  return family.pairs
    .filter((pair) => pair.from === ext && !seen.has(pair.to) && seen.add(pair.to))
    .map((pair) => pair.to)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function onConvertPick(files) {
  // The file can arrive before the family list loads (the browser
  // test sets the file immediately); stash it and apply once the
  // family is known.
  pendingConvertFiles = files;
  applyConvertFile();
}

function applyConvertFile() {
  const files = pendingConvertFiles;
  if (!family) return;
  if (files.length !== 1) {
    targetSelect.innerHTML = '';
    syncRun();
    return;
  }
  const ext = extOf(files[0].name);
  const targets = targetsFor(ext);
  // A deep link asked for one target in particular — take it when
  // the file can go there, and forget it afterwards.
  const previous = pendingTarget || targetSelect.value;
  pendingTarget = '';
  targetSelect.innerHTML = '';
  if (!targets.length) {
    setStatus(statusEl, `".${ext}" files can't be converted here.`, 'error');
    syncRun();
    return;
  }
  for (const target of targets) {
    const option = document.createElement('option');
    option.value = target;
    option.textContent = `.${target}`;
    targetSelect.appendChild(option);
  }
  // Keep the old choice when it is still valid; otherwise take the
  // first target, so the Convert button works straight after picking.
  targetSelect.value = targets.includes(previous) ? previous : targets[0];
  setStatus(statusEl, '');
  syncRun();
}

targetSelect.addEventListener('change', syncRun);

function currentFiles() {
  if (mode === 'convert') return convertPicker.getFiles();
  if (mode === 'compress') return compressPicker.getFiles();
  if (mode === 'create') return createPicker.getFiles();
  if (mode === 'extract') return extractPicker.getFiles();
  if (mode === 'speech') return speechPicker.getFiles();
  return [];
}

function syncRun() {
  if (!family || family.enabled === false) {
    runBtn.disabled = true;
    return;
  }
  if (mode === 'convert') {
    runBtn.disabled =
      convertPicker.getFiles().length !== 1 || !targetSelect.value;
  } else if (mode === 'create') {
    runBtn.disabled = createPicker.getFiles().length < 1;
  } else {
    runBtn.disabled = currentFiles().length !== 1;
  }
}

const RUN_LABELS = {
  convert: 'conv.run',
  compress: 'conv.modeCompress',
  create: 'conv.runCreate',
  extract: 'conv.runExtract',
  speech: 'conv.runSpeech',
};

const MODE_LABELS = {
  convert: 'conv.modeConvert',
  compress: 'conv.modeCompress',
  create: 'conv.modeCreate',
  extract: 'conv.modeExtract',
  speech: 'conv.modeSpeech',
};

// Family slug -> i18n family key (convert-documents -> documents,
// speech-to-text -> speech), so the family name and description
// follow the page language.
function famKey(slug) {
  return slug === 'speech-to-text' ? 'speech' : slug.replace(/^convert-/, '');
}

function setMode(next) {
  mode = next;
  for (const m of ['convert', 'compress', 'create', 'extract', 'speech']) {
    document.getElementById(`mode-${m}`).hidden = m !== mode;
  }
  document.querySelectorAll('#mode-buttons button').forEach((button) => {
    button.disabled = button.dataset.mode === mode;
  });
  runBtn.textContent = t(RUN_LABELS[mode] || 'conv.run');
  speechResult.hidden = true;
  setStatus(statusEl, '');
  syncRun();
}

// Re-labels the mode buttons and the run button when the language
// changes (this module loads before /js/site.js finishes the
// language load, so the first labels are English until then).
function relabelModes() {
  document.querySelectorAll('#mode-buttons button').forEach((button) => {
    button.textContent = t(MODE_LABELS[button.dataset.mode] || 'conv.modeConvert');
  });
  runBtn.textContent = t(RUN_LABELS[mode] || 'conv.run');
}

// Visible list of everything this family can do, grouped by input
// format — so the pairs are findable without uploading a file first.
// Every target is a link to its own deep URL, so a pair found by
// browsing opens with that pair already selected. The archive and
// speech modes get plain-language lines instead. Re-rendered on
// language change, like the mode labels above: the first render can
// happen before the language strings have loaded.
function renderPairsList(family) {
  const pairsSection = document.getElementById('pairs-list');
  const pairsUl = document.getElementById('pairs-ul');
  const byFrom = new Map();
  for (const pair of family.pairs) {
    if (!byFrom.has(pair.from)) byFrom.set(pair.from, []);
    byFrom.get(pair.from).push(pair);
  }
  const items = [];
  for (const [from, pairs] of byFrom) {
    const item = document.createElement('li');
    item.append(`.${from} → `);
    pairs.forEach((pair, index) => {
      if (index > 0) item.append(', ');
      const link = document.createElement('a');
      link.href =
        pair.url || `/tools/convert.html?cat=${family.slug}&from=${pair.from}&to=${pair.to}`;
      link.textContent = `.${pair.to}`;
      item.appendChild(link);
    });
    items.push(item);
  }
  if (family.modes.includes('create')) {
    const item = document.createElement('li');
    item.append(t('conv.anyFiles'));
    const link = document.createElement('a');
    link.href = '/files-to-zip';
    link.textContent = '.zip, .7z, .tar, .tar.gz';
    item.appendChild(link);
    item.append(t('conv.packNote'));
    items.push(item);
  }
  if (family.modes.includes('extract')) {
    const item = document.createElement('li');
    item.textContent = '.zip, .7z, .tar, .tar.gz, .rar → extracted files (as a .zip)';
    items.push(item);
  }
  if (family.modes.includes('speech')) {
    const item = document.createElement('li');
    item.textContent = t('conv.pairSpeech');
    items.push(item);
  }
  if (items.length) {
    pairsUl.innerHTML = '';
    for (const item of items) pairsUl.appendChild(item);
    pairsSection.hidden = false;
  }
}

// --- running a conversion ---

function filenameFrom(res, fallback) {
  const header = res.headers.get('Content-Disposition') || '';
  const match = /filename="([^"]+)"/.exec(header) || /filename=([^;]+)/.exec(header);
  return (match && match[1]) || fallback;
}

async function postConvert(url, form) {
  const res = await fetch(url, { method: 'POST', body: form });
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    showUpgradePrompt({
      allowed: false,
      upgrade: body.upgrade || 'signup',
      limit: body.limit,
      message: body.error,
    });
    throw new Error(body.error || 'Daily limit reached for this tool');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Conversion failed');
  }
  return res;
}

async function downloadResult(res, fallbackName) {
  const blob = await res.blob();
  downloadBlob(blob, filenameFrom(res, fallbackName));
}

runBtn.addEventListener('click', async () => {
  if (!family) return;
  const files = currentFiles();
  if (!files.length) return;
  runBtn.disabled = true;
  try {
    if (mode === 'convert') {
      const file = files[0];
      setStatus(statusEl, `Converting ${file.name} to .${targetSelect.value}…`);
      const form = new FormData();
      form.append('file', file);
      form.append('to', targetSelect.value);
      const res = await postConvert('/api/convert', form);
      await downloadResult(res, `converted.${targetSelect.value}`);
      setStatus(statusEl, 'Done — your file is downloading.', 'ok');
    } else if (mode === 'compress') {
      const file = files[0];
      setStatus(statusEl, `Compressing ${file.name}…`);
      const form = new FormData();
      form.append('file', file);
      if (family.slug === 'convert-images') {
        form.append('quality', qualityInput.value || '80');
        if (maxWidthInput.value) form.append('maxWidth', maxWidthInput.value);
        if (maxHeightInput.value) form.append('maxHeight', maxHeightInput.value);
      }
      const url =
        family.slug === 'convert-images'
          ? '/api/convert/compress-image'
          : '/api/convert/compress-video';
      const res = await postConvert(url, form);
      await downloadResult(res, file.name);
      setStatus(statusEl, 'Done — your file is downloading.', 'ok');
    } else if (mode === 'create') {
      setStatus(statusEl, `Packing ${files.length} files…`);
      const form = new FormData();
      for (const file of files) form.append('files', file);
      form.append('format', archiveFormat.value);
      const res = await postConvert('/api/convert/archive', form);
      await downloadResult(res, `archive.${archiveFormat.value}`);
      setStatus(statusEl, 'Done — your archive is downloading.', 'ok');
    } else if (mode === 'extract') {
      const file = files[0];
      setStatus(statusEl, `Opening ${file.name}…`);
      const form = new FormData();
      form.append('file', file);
      const res = await postConvert('/api/convert/extract', form);
      await downloadResult(res, 'extracted.zip');
      setStatus(statusEl, 'Done — the contents are downloading as a zip.', 'ok');
    } else if (mode === 'speech') {
      const file = files[0];
      const format = speechFormat.value;
      setStatus(statusEl, `Transcribing ${file.name}… this can take a few minutes.`);
      const form = new FormData();
      form.append('file', file);
      form.append('format', format);
      const res = await postConvert('/api/convert/speech', form);
      if (format === 'json') {
        const body = await res.json();
        lastTranscript = body.text || '';
        lastTranscriptName = file.name.replace(/\.[^.]+$/, '') + '.txt';
        transcriptText.textContent = lastTranscript || t('conv.noSpeech');
        speechResult.hidden = false;
        setStatus(statusEl, 'Done — transcript below.', 'ok');
      } else {
        await downloadResult(
          res,
          format === 'docx' ? 'transcript.docx' : 'transcript.txt',
        );
        setStatus(statusEl, 'Done — your transcript is downloading.', 'ok');
      }
    }
    reportEvent(family.slug, true);
  } catch (err) {
    // A failed fetch throws TypeError ("Failed to fetch") — that is
    // the network being down, not a conversion error, so say so.
    setStatus(statusEl, err instanceof TypeError ? t('common.offline') : err.message, 'error');
    reportEvent(family.slug, false);
  } finally {
    syncRun();
  }
});

transcriptDownloadBtn.addEventListener('click', () => {
  downloadBlob(new Blob([lastTranscript], { type: 'text/plain' }), lastTranscriptName);
});

// --- loading the family ---

async function init() {
  // Wait for the English strings before rendering any translated
  // text: this module runs before site.js finishes loading them, and
  // rendering first flashes raw keys (conv.anyFiles) in the pairs
  // list. The 3 s cap keeps the page usable if the language files
  // never arrive.
  await Promise.race([
    englishReady,
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  let families = [];
  try {
    const res = await fetch('/api/convert/supported');
    families = (await res.json()).families || [];
  } catch {
    setStatus(statusEl, t('conv.loadError'), 'error');
    return;
  }
  family = families.find((item) => item.slug === slug);
  if (!family) {
    setStatus(statusEl, t('conv.unknownHub'), 'error');
    document.getElementById('family-name').textContent = t('conv.unknown');
    return;
  }
  // A deep link names the task itself ("PDF to Word Converter")
  // instead of the family — heading, description and title all say
  // the task, whether the pair came from the server or the query.
  const pairTitle = deepTitle || (deepFrom && deepTo ? `${pairLabel(deepFrom, deepTo)} Converter` : '');
  if (pairTitle) {
    document.getElementById('family-name').textContent = pairTitle;
    document.getElementById('family-desc').textContent =
      deepDesc || `Convert .${deepFrom} to .${deepTo} — upload your file and download the result.`;
    document.title = `${pairTitle} — Free Online | ${document.title.split('—').pop().trim()}`;
  } else {
    // The family name/description follow the page language; a deep
    // link's pair title stays as the task name (format names).
    const key = famKey(family.slug);
    const applyFamilyHeading = () => {
      document.getElementById('family-name').textContent = t(`fam.${key}.title`);
      document.getElementById('family-desc').textContent = t(`fam.${key}.desc`);
      document.title = `${t(`fam.${key}.title`)} — ${document.title.split('—').pop().trim()}`;
    };
    applyFamilyHeading();
    document.addEventListener('yourtool:language', applyFamilyHeading);
  }
  const noteEl = document.getElementById('family-note');
  if (family.note) {
    noteEl.textContent = family.note;
    noteEl.hidden = false;
  }
  const inputExts = [...new Set(family.pairs.map((pair) => pair.from))];
  const accept = inputExts.map((ext) => `.${ext}`).join(',');
  document.getElementById('file-input').accept = accept;
  document.getElementById('file-input-compress').accept = accept;
  document.getElementById('file-input-create').accept = '';
  document.getElementById('file-input-extract').accept = '.zip,.7z,.tar,.gz,.rar';
  document.getElementById('file-input-speech').accept =
    '.mp3,.wav,.aac,.flac,.ogg,.m4a,.mp4,.mov,.mkv,.webm,.avi,.wmv';
  document.getElementById('convert-hint').textContent =
    `Accepted: ${inputExts.map((ext) => `.${ext}`).join(', ')} · up to 100 MB · converted on our server`;
  // A deep link is about one input format — say so, and only accept it.
  if (deepFrom && family.modes.includes('convert')) {
    document.getElementById('file-input').accept = `.${deepFrom}`;
    document.getElementById('convert-hint').textContent =
      `Upload a .${deepFrom} file — it will convert to .${deepTo} · up to 100 MB`;
  }

  if (family.slug === 'convert-images') {
    document.getElementById('quality-row').hidden = false;
    document.getElementById('size-row').hidden = false;
  }

  renderPairsList(family);
  document.addEventListener('yourtool:language', () => renderPairsList(family));

  const modeRow = document.getElementById('mode-row');
  const modeButtons = document.getElementById('mode-buttons');
  if (family.modes.length > 1) {
    modeRow.hidden = false;
    for (const m of family.modes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-secondary';
      button.dataset.mode = m;
      button.textContent = t(MODE_LABELS[m] || 'conv.modeConvert');
      button.addEventListener('click', () => setMode(m));
      modeButtons.appendChild(button);
    }
  }
  document.addEventListener('yourtool:language', relabelModes);
  if (family.enabled === false) {
    setStatus(statusEl, 'This tool is currently disabled.', 'error');
  }
  setMode(family.modes[0]);
  // A deep link can open a mode other than the first: Files to ZIP
  // opens Create with ZIP picked; an audio-to-text link opens
  // Transcribe with the transcript format picked.
  if (deepMode === 'create' && family.modes.includes('create')) {
    if (deepFormat) archiveFormat.value = deepFormat;
    setMode('create');
  } else if (deepMode === 'speech' && family.modes.includes('speech')) {
    if (
      deepFormat &&
      [...speechFormat.options].some((option) => option.value === deepFormat)
    ) {
      speechFormat.value = deepFormat;
    }
    setMode('speech');
  }
  applyConvertFile();
}

init();
applyBrand();
