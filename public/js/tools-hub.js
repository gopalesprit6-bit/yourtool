// Tools Hub: original client-side tools. Everything runs locally in the
// browser — no file or text is sent anywhere.
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, text) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  if (text != null) n.textContent = text;
  return n;
};
const download = (blob, name) => {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
const copyBtn = (getText) => el('button', {
  class: 'primary', type: 'button',
  onclick: async (e) => { await navigator.clipboard.writeText(getText()); e.target.textContent = 'Copied ✓'; setTimeout(() => e.target.textContent = 'Copy', 1500); },
}, 'Copy');

// ---------- shared image helper (compress / convert / resize) ----------
function imageTool(body, mode) {
  const file = el('input', { type: 'file', accept: 'image/*' });
  const quality = el('input', { type: 'range', min: '10', max: '100', value: '80' });
  const format = el('select', {}, '');
  for (const [v, t] of [['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']]) format.append(el('option', { value: v }, t));
  const width = el('input', { type: 'number', placeholder: 'New width (px)' });
  const out = el('output', {}, 'Pick an image to begin.');
  const img = el('img', { class: 'preview', alt: '' });
  const run = el('button', { class: 'primary', type: 'button' }, mode === 'resize' ? 'Resize & download' : mode === 'convert' ? 'Convert & download' : 'Compress & download');
  body.append(el('label', {}, 'Image'), file);
  if (mode !== 'resize') body.append(el('label', {}, mode === 'convert' ? 'Convert to' : 'Output format'), format);
  if (mode === 'compress') body.append(el('label', {}, 'Quality'), quality);
  if (mode === 'resize') body.append(el('label', {}, 'Width (height scales automatically)'), width);
  body.append(run, out, img);
  run.onclick = async () => {
    const f = file.files[0];
    if (!f) { out.textContent = 'Please pick an image first.'; return; }
    const bmp = await createImageBitmap(f);
    let w = bmp.width, h = bmp.height;
    if (mode === 'resize') {
      const nw = parseInt(width.value, 10);
      if (!nw || nw < 1) { out.textContent = 'Enter a width in pixels.'; return; }
      h = Math.round(h * nw / w); w = nw;
    }
    const canvas = el('canvas', { width: w, height: h });
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
    const type = mode === 'resize' ? (f.type === 'image/png' ? 'image/png' : 'image/jpeg') : format.value;
    const q = mode === 'compress' ? quality.value / 100 : 0.92;
    canvas.toBlob((blob) => {
      if (!blob) { out.textContent = 'Could not process that image.'; return; }
      const ext = type.split('/')[1].replace('jpeg', 'jpg');
      download(blob, f.name.replace(/\.[^.]+$/, '') + '-' + mode + '.' + ext);
      out.textContent = `Done: ${w}×${h}px, ${(f.size / 1024).toFixed(1)} KB → ${(blob.size / 1024).toFixed(1)} KB`;
      img.src = URL.createObjectURL(blob);
    }, type, q);
  };
}

// ---------- tool definitions ----------
const TOOLS = [
  { id: 'image-compress', cat: 'Images', name: 'Image Compressor', desc: 'Shrink JPG/PNG/WebP images with a quality slider.', run: (b) => imageTool(b, 'compress') },
  { id: 'image-convert', cat: 'Images', name: 'Image Converter', desc: 'Convert between JPG, PNG and WebP.', run: (b) => imageTool(b, 'convert') },
  { id: 'image-resize', cat: 'Images', name: 'Image Resizer', desc: 'Resize an image to any width, keeping proportions.', run: (b) => imageTool(b, 'resize') },
  { id: 'color-picker', cat: 'Images', name: 'Color Picker & Converter', desc: 'Pick a color and get HEX, RGB and HSL values.', run: (b) => {
      const c = el('input', { type: 'color', value: '#0f5257' });
      const out = el('output');
      const show = () => {
        const hex = c.value, r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), bl = parseInt(hex.slice(5, 7), 16);
        const mx = Math.max(r, g, bl) / 255, mn = Math.min(r, g, bl) / 255, l = (mx + mn) / 2;
        out.textContent = `HEX ${hex.toUpperCase()}\nRGB rgb(${r}, ${g}, ${bl})\nHSL lightness ${(l * 100).toFixed(0)}%`;
      };
      c.oninput = show; b.append(c, out, copyBtn(() => out.textContent)); show();
    } },
  { id: 'password', cat: 'Security', name: 'Password Generator', desc: 'Strong random passwords, generated on your device.', run: (b) => {
      const len = el('input', { type: 'number', value: '16', min: '6', max: '64' });
      const out = el('output');
      const gen = () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*';
        const buf = new Uint32Array(Math.max(6, Math.min(64, +len.value || 16)));
        crypto.getRandomValues(buf);
        out.textContent = [...buf].map((n) => chars[n % chars.length]).join('');
      };
      b.append(el('label', {}, 'Length'), len, el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate'), out, copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'word-counter', cat: 'Text', name: 'Word Counter', desc: 'Words, characters, sentences and reading time.', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'Paste or type your text…' });
      const out = el('output');
      t.oninput = () => {
        const words = (t.value.match(/\S+/g) || []).length;
        out.textContent = `Words: ${words}\nCharacters: ${t.value.length} (without spaces: ${t.value.replace(/\s/g, '').length})\nSentences: ${(t.value.match(/[.!?]+/g) || []).length}\nReading time: ~${Math.max(1, Math.round(words / 200))} min`;
      };
      b.append(t, out); t.oninput();
    } },
  { id: 'case-converter', cat: 'Text', name: 'Text Case Converter', desc: 'UPPER, lower, Title, Sentence and slug case.', run: (b) => {
      const t = el('textarea', { rows: '5', placeholder: 'Type something…' });
      const out = el('output');
      const modes = {
        UPPER: (s) => s.toUpperCase(), lower: (s) => s.toLowerCase(),
        Title: (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
        Sentence: (s) => s.toLowerCase().replace(/(^\s*\w|[.!?]\s*\w)/g, (c) => c.toUpperCase()),
        'slug-case': (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      };
      const row = el('div', { class: 'row' });
      for (const [name, fn] of Object.entries(modes)) row.append(el('button', { type: 'button', onclick: () => out.textContent = fn(t.value) }, name));
      b.append(t, row, out, copyBtn(() => out.textContent));
    } },
  { id: 'lorem', cat: 'Text', name: 'Lorem Ipsum Generator', desc: 'Placeholder paragraphs for designs and drafts.', run: (b) => {
      const n = el('input', { type: 'number', value: '3', min: '1', max: '20' });
      const out = el('output');
      const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam'.split(' ');
      const gen = () => {
        const paras = [];
        for (let p = 0; p < (+n.value || 1); p++) {
          const sents = [];
          for (let s = 0; s < 4; s++) {
            const len = 6 + Math.floor(Math.random() * 8);
            const sent = Array.from({ length: len }, () => words[Math.floor(Math.random() * words.length)]).join(' ');
            sents.push(sent[0].toUpperCase() + sent.slice(1) + '.');
          }
          paras.push(sents.join(' '));
        }
        out.textContent = paras.join('\n\n');
      };
      b.append(el('label', {}, 'Paragraphs'), n, el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate'), out, copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'json', cat: 'Developer', name: 'JSON Formatter', desc: 'Format, minify and validate JSON.', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: '{"hello":"world"}' });
      const out = el('output');
      const parse = () => JSON.parse(t.value);
      b.append(t,
        el('button', { class: 'primary', type: 'button', onclick: () => { try { out.textContent = JSON.stringify(parse(), null, 2); } catch (e) { out.textContent = 'Invalid JSON: ' + e.message; } } }, 'Format'),
        el('button', { type: 'button', onclick: () => { try { out.textContent = JSON.stringify(parse()); } catch (e) { out.textContent = 'Invalid JSON: ' + e.message; } } }, 'Minify'),
        out, copyBtn(() => out.textContent));
    } },
  { id: 'base64', cat: 'Developer', name: 'Base64 Encode / Decode', desc: 'Encode text to Base64 and decode it back.', run: (b) => {
      const t = el('textarea', { rows: '5', placeholder: 'Text or Base64…' });
      const out = el('output');
      b.append(t,
        el('button', { class: 'primary', type: 'button', onclick: () => out.textContent = btoa(unescape(encodeURIComponent(t.value))) }, 'Encode'),
        el('button', { type: 'button', onclick: () => { try { out.textContent = decodeURIComponent(escape(atob(t.value.trim()))); } catch { out.textContent = 'That is not valid Base64.'; } } }, 'Decode'),
        out, copyBtn(() => out.textContent));
    } },
  { id: 'url-codec', cat: 'Developer', name: 'URL Encode / Decode', desc: 'Percent-encode and decode URLs and query strings.', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'https://example.com/?q=hello world' });
      const out = el('output');
      b.append(t,
        el('button', { class: 'primary', type: 'button', onclick: () => out.textContent = encodeURIComponent(t.value) }, 'Encode'),
        el('button', { type: 'button', onclick: () => { try { out.textContent = decodeURIComponent(t.value); } catch { out.textContent = 'Could not decode that.'; } } }, 'Decode'),
        out, copyBtn(() => out.textContent));
    } },
  { id: 'unit', cat: 'Calculators', name: 'Unit Converter', desc: 'Length, weight and temperature conversions.', run: (b) => {
      const val = el('input', { type: 'number', value: '1' });
      const from = el('select'); const to = el('select');
      const units = { km: 1000, m: 1, cm: 0.01, mile: 1609.34, yard: 0.9144, foot: 0.3048, inch: 0.0254, kg: 1000, gram: 1, pound: 453.59 };
      for (const u of Object.keys(units)) { from.append(el('option', { value: u }, u)); to.append(el('option', { value: u }, u)); }
      from.value = 'km'; to.value = 'mile';
      const out = el('output');
      const calc = () => { out.textContent = `${val.value} ${from.value} = ${((+val.value || 0) * units[from.value] / units[to.value]).toPrecision(6).replace(/\.?0+$/, '')} ${to.value}`; };
      for (const n of [val, from, to]) n.oninput = calc;
      const row = el('div', { class: 'row' }); row.append(val, from, to);
      b.append(row, out); calc();
    } },
  { id: 'percentage', cat: 'Calculators', name: 'Percentage Calculator', desc: 'Percent of a number, increase and decrease.', run: (b) => {
      const p = el('input', { type: 'number', value: '18' });
      const n = el('input', { type: 'number', value: '1000' });
      const out = el('output');
      const calc = () => { const pv = +p.value || 0, nv = +n.value || 0; out.textContent = `${pv}% of ${nv} = ${nv * pv / 100}\n${nv} + ${pv}% = ${nv * (1 + pv / 100)}\n${nv} − ${pv}% = ${nv * (1 - pv / 100)}`; };
      p.oninput = n.oninput = calc;
      const row = el('div', { class: 'row' }); row.append(p, n);
      b.append(el('label', {}, 'Percent %'), el('label', {}, 'of number'), row, out); calc();
    } },
  { id: 'emi', cat: 'Calculators', name: 'EMI Calculator', desc: 'Monthly loan instalment, interest and total payable.', run: (b) => {
      const amt = el('input', { type: 'number', value: '500000' });
      const rate = el('input', { type: 'number', value: '9', step: '0.1' });
      const years = el('input', { type: 'number', value: '5' });
      const out = el('output');
      const calc = () => {
        const P = +amt.value || 0, r = (+rate.value || 0) / 1200, n = (+years.value || 0) * 12;
        if (!P || !n) { out.textContent = 'Enter loan amount and tenure.'; return; }
        const emi = r ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n;
        out.textContent = `EMI: ₹${emi.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} / month\nTotal interest: ₹${Math.round(emi * n - P).toLocaleString('en-IN')}\nTotal payable: ₹${Math.round(emi * n).toLocaleString('en-IN')}`;
      };
      for (const i of [amt, rate, years]) i.oninput = calc;
      b.append(el('label', {}, 'Loan amount (₹)'), amt, el('label', {}, 'Interest rate (% per year)'), rate, el('label', {}, 'Tenure (years)'), years, out);
      calc();
    } },
  { id: 'age', cat: 'Calculators', name: 'Age Calculator', desc: 'Exact age in years, months and days.', run: (b) => {
      const dob = el('input', { type: 'date' });
      const out = el('output', {}, 'Pick your date of birth.');
      dob.onchange = () => {
        const d = new Date(dob.value), now = new Date();
        if (isNaN(d)) return;
        let y = now.getFullYear() - d.getFullYear(), m = now.getMonth() - d.getMonth(), day = now.getDate() - d.getDate();
        if (day < 0) { m--; day += new Date(now.getFullYear(), now.getMonth(), 0).getDate(); }
        if (m < 0) { y--; m += 12; }
        out.textContent = `Age: ${y} years, ${m} months, ${day} days\nTotal days lived: ${Math.floor((now - d) / 86400000).toLocaleString('en-IN')}`;
      };
      b.append(dob, out);
    } },
  { id: 'yt-title', cat: 'Creator', name: 'YouTube Title Counter', desc: 'Check title length against YouTube limits as you type.', run: (b) => {
      const t = el('input', { type: 'text', placeholder: 'Your video title…' });
      const out = el('output');
      t.oninput = () => {
        const n = t.value.length;
        out.textContent = `${n} / 100 characters${n > 100 ? ' — too long, YouTube will reject it' : n > 70 ? ' — may be cut off in search results' : ' — good length'}\nWords: ${(t.value.match(/\S+/g) || []).length}`;
      };
      b.append(t, out); t.oninput();
    } },
  { id: 'hashtag', cat: 'Creator', name: 'Hashtag Generator', desc: 'Turn keywords into clean hashtags for posts and Shorts.', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'english song, sad song, love song…' });
      const out = el('output');
      const gen = () => {
        const tags = [...new Set(t.value.split(/[,\n]/).map((s) => s.trim().toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+(.)/g, (_, c) => c.toUpperCase()).replace(/\s/g, '')).filter(Boolean))];
        out.textContent = tags.map((x) => '#' + x).join(' ') || 'Type some keywords first.';
      };
      t.oninput = gen;
      b.append(t, out, copyBtn(() => out.textContent));
    } },
  { id: 'invoice', cat: 'Business', name: 'Invoice Generator', desc: 'Make a simple invoice and print or save it as PDF.', run: (b) => {
      const from = el('input', { placeholder: 'Your name / business' });
      const to = el('input', { placeholder: 'Client name' });
      const item = el('input', { placeholder: 'Item / service' });
      const amount = el('input', { type: 'number', placeholder: 'Amount (₹)' });
      const preview = el('div', { id: 'invoice-print', class: 'out' });
      const render = () => {
        preview.textContent = '';
        preview.append(el('h3', {}, 'INVOICE'), el('p', {}, 'From: ' + (from.value || '—')),
          el('p', {}, 'To: ' + (to.value || '—')), el('p', {}, 'Date: ' + new Date().toLocaleDateString('en-IN')),
          el('p', {}, `${item.value || 'Service'} — ₹${(+amount.value || 0).toLocaleString('en-IN')}`),
          el('p', {}, 'Total due: ₹' + (+amount.value || 0).toLocaleString('en-IN')));
      };
      for (const i of [from, to, item, amount]) i.oninput = render;
      b.append(el('label', {}, 'From'), from, el('label', {}, 'To'), to, el('label', {}, 'Item'), item,
        el('label', {}, 'Amount'), amount, preview,
        el('button', { class: 'primary', type: 'button', onclick: () => window.print() }, 'Print / Save as PDF'));
      render();
    } },
];

const PDF_TOOLS = [
  ['Merge PDF', 'Combine several PDFs into one file.', 'tools/merge.html'],
  ['Split PDF', 'Pull pages out into separate files.', 'tools/split.html'],
  ['Compress PDF', 'Make a PDF smaller to share or send.', 'tools/compress.html'],
  ['Rotate PDF', 'Turn pages 90°, 180° or 270°.', 'tools/rotate.html'],
  ['JPG to PDF', 'Turn images into a PDF document.', 'tools/jpg-to-pdf.html'],
  ['PDF to JPG', 'Turn every page into a JPG image.', 'tools/pdf-to-jpg.html'],
  ['Watermark PDF', 'Stamp text across every page.', 'tools/watermark.html'],
  ['Page Numbers', 'Number every page, top to bottom.', 'tools/page-numbers.html'],
  ['Protect PDF', 'Add a password to a PDF.', 'tools/protect.html'],
  ['Unlock PDF', 'Remove a PDF password you know.', 'tools/unlock.html'],
  ['Extract Pages', 'Save selected pages as a new PDF.', 'tools/extract.html'],
  ['Reorder PDF', 'Rearrange pages in any order.', 'tools/reorder.html'],
];

// ---------- page slugs (each tool also has its own page) ----------
const SLUGS = {
  'image-compress': 'image-compressor', 'image-convert': 'image-converter',
  'image-resize': 'image-resizer', 'color-picker': 'color-picker',
  'password': 'password-generator', 'word-counter': 'word-counter',
  'case-converter': 'text-case-converter', 'lorem': 'lorem-ipsum-generator',
  'json': 'json-formatter', 'base64': 'base64-encode-decode',
  'url-codec': 'url-encode-decode', 'unit': 'unit-converter',
  'percentage': 'percentage-calculator', 'emi': 'emi-calculator',
  'age': 'age-calculator', 'yt-title': 'youtube-title-counter',
  'hashtag': 'hashtag-generator', 'invoice': 'invoice-generator',
};

// ---------- single tool page mode (tools/<slug>.html) ----------
const pageToolId = document.body.dataset.tool;
if (pageToolId) {
  const tool = TOOLS.find((t) => t.id === pageToolId);
  const body = $('#panel-body');
  if (tool && body) tool.run(body);
}

// ---------- hub rendering: search + categories ----------
const grid = $('#tool-grid'), pdfGrid = $('#pdf-grid'), catsBox = $('#hub-cats');
const search = $('#hub-search'), empty = $('#hub-empty');
if (grid && pdfGrid && catsBox && search) {
  let activeCat = 'All';
  const cats = ['All', ...new Set(TOOLS.map((t) => t.cat))];
  const render = () => {
    const q = search.value.trim().toLowerCase();
    grid.textContent = '';
    const shown = TOOLS.filter((t) =>
      (activeCat === 'All' || t.cat === activeCat) &&
      (!q || (t.name + ' ' + t.desc + ' ' + t.cat).toLowerCase().includes(q)));
    for (const t of shown) {
      const card = el('a', { class: 'hub-card', href: 'tools/' + SLUGS[t.id] + '.html' });
      card.append(el('span', { class: 'cat' }, t.cat), el('h3', {}, t.name), el('p', {}, t.desc));
      grid.append(card);
    }
    if (empty) empty.hidden = shown.length > 0;
  };
  for (const c of cats) {
    const btn = el('button', { type: 'button', role: 'tab', 'aria-selected': String(c === 'All') }, c);
    btn.onclick = () => { activeCat = c; for (const x of catsBox.children) x.setAttribute('aria-selected', String(x === btn)); render(); };
    catsBox.append(btn);
  }
  for (const [name, desc, href] of PDF_TOOLS) {
    const card = el('a', { class: 'hub-card', href });
    card.append(el('span', { class: 'cat' }, 'PDF'), el('h3', {}, name), el('p', {}, desc));
    pdfGrid.append(card);
  }
  search.addEventListener('input', render);
  render();
}
