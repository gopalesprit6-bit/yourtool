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
  ['Compress PDF to 100 KB', 'Shrink a PDF under 100 KB for forms.', 'tools/compress-pdf-to-100kb.html'],
  ['Compress PDF to 200 KB', 'Shrink a PDF under 200 KB for forms.', 'tools/compress-pdf-to-200kb.html'],
  ['Compress PDF to 500 KB', 'Shrink a PDF under 500 KB to upload.', 'tools/compress-pdf-to-500kb.html'],
  ['Compress PDF to 1 MB', 'Shrink a PDF under 1 MB for email.', 'tools/compress-pdf-to-1mb.html'],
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

// ---------- batch 2 tools ----------
const num = (v, d = 0) => { const n = parseFloat(v); return isNaN(n) ? d : n; };
const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
function calcTool(b, fields, calc) {
  const inputs = {};
  for (const [key, label, val, step] of fields) {
    inputs[key] = el('input', { type: 'number', value: val, step: step || 'any' });
    b.append(el('label', {}, label), inputs[key]);
  }
  const out = el('output'); b.append(out);
  const run = () => { try { out.textContent = calc(Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, num(i.value)]))); } catch (e) { out.textContent = e.message; } };
  for (const i of Object.values(inputs)) i.oninput = run;
  run();
}
function textTool(b, placeholder, btnLabel, fn) {
  const t = el('textarea', { rows: '8', placeholder });
  const out = el('output');
  b.append(t, el('button', { class: 'primary', type: 'button', onclick: () => { try { out.textContent = fn(t.value); } catch (e) { out.textContent = e.message; } } }, btnLabel), out, copyBtn(() => out.textContent));
  return t;
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = res; s.onerror = () => rej(new Error('Could not load the library. Check your connection and try again.'));
    document.head.append(s);
  });
}
const BATCH2 = [
  { id: 'png-to-pdf', cat: 'PDF', name: 'PNG to PDF', desc: 'Turn PNG images into a PDF document.', page: 'png-to-pdf', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/png', multiple: '' });
      const out = el('output', {}, 'Pick one or more PNG images.');
      b.append(el('label', {}, 'PNG images'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!f.files.length) { out.textContent = 'Please pick at least one PNG.'; return; }
        out.textContent = 'Building your PDF…';
        try {
          const { jpgToPdf } = await import('./pdf-ops.js');
          const imgs = [];
          for (const file of f.files) imgs.push(new Uint8Array(await file.arrayBuffer()));
          download(new Blob([await jpgToPdf(imgs)], { type: 'application/pdf' }), 'images.pdf');
          out.textContent = 'Done — your PDF has downloaded.';
        } catch (e) { out.textContent = 'Could not build the PDF. The library may not have loaded — check your connection.'; }
      } }, 'Convert & download'), out);
    } },
  { id: 'passport-photo', cat: 'Images', name: 'Passport Photo Maker', desc: 'Crop a photo to passport size (35×45 mm) for forms.', page: 'passport-photo-maker', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const out = el('output', {}, 'Pick a clear front-facing photo.');
      const img = el('img', { class: 'preview', alt: '' });
      b.append(el('label', {}, 'Photo'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
        const file = f.files[0]; if (!file) { out.textContent = 'Please pick a photo first.'; return; }
        const bmp = await createImageBitmap(file);
        const target = 35 / 45; let w = bmp.width, h = bmp.height;
        if (w / h > target) w = Math.round(h * target); else h = Math.round(w / target);
        const x = Math.round((bmp.width - w) / 2), y = Math.max(0, Math.round((bmp.height - h) / 4));
        const canvas = el('canvas', { width: 413, height: 531 });
        canvas.getContext('2d').drawImage(bmp, x, y, w, h, 0, 0, 413, 531);
        canvas.toBlob((blob) => { download(blob, 'passport-photo.jpg'); img.src = URL.createObjectURL(blob); out.textContent = 'Done: 413×531 px (35×45 mm at 300 dpi). Check the crop before submitting.'; }, 'image/jpeg', 0.92);
      } }, 'Make passport photo'), out, img);
    } },
  { id: 'signature-resizer', cat: 'Images', name: 'Signature Resizer', desc: 'Resize a signature scan to form limits like 20 KB.', page: 'signature-resizer', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const kb = el('input', { type: 'number', value: '20', min: '5', max: '500' });
      const out = el('output', {}, 'Pick your signature image.');
      b.append(el('label', {}, 'Signature image'), f, el('label', {}, 'Maximum size (KB)'), kb,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const file = f.files[0]; if (!file) { out.textContent = 'Please pick an image first.'; return; }
          const bmp = await createImageBitmap(file);
          const limit = Math.max(5, num(kb.value, 20)) * 1024;
          let scale = Math.min(1, 600 / bmp.width), blob = null;
          for (let i = 0; i < 12; i++) {
            const canvas = el('canvas', { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
            const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
            blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85 - i * 0.05));
            if (blob.size <= limit) break;
            scale *= 0.8;
          }
          download(blob, 'signature.jpg');
          out.textContent = `Done: ${(blob.size / 1024).toFixed(1)} KB (limit ${kb.value} KB).`;
        } }, 'Resize & download'), out);
    } },
  { id: 'cgpa', cat: 'Education', name: 'CGPA Calculator', desc: 'Semester-wise SGPA and CGPA on your grading scale, plus CGPA to percentage.', page: 'cgpa-calculator', run: (b) => {
      const out = el('output', {}, 'Set up your scale, add semesters and subjects, then calculate.');
      const semBox = el('div');
      const addSemester = () => {
        if (semBox.children.length >= 12) { out.textContent = 'You can add up to 12 semesters.'; return; }
        const sem = el('div', { class: 'gs-semester' });
        const title = el('h3', {}, 'Semester ' + (semBox.children.length + 1));
        const subjects = gsSubjectList(3);
        const del = el('button', { type: 'button' }, 'Remove semester');
        del.onclick = () => { sem.remove(); [...semBox.children].forEach((x, i) => x.querySelector('h3').textContent = 'Semester ' + (i + 1)); };
        sem.append(title, el('p', {}, 'For each subject enter credits (1–5) and marks, a letter grade, or grade points.'), subjects, del);
        sem._read = () => subjects._read();
        semBox.append(sem);
      };
      addSemester();
      const addSem = el('button', { type: 'button', onclick: addSemester }, 'Add semester (up to 12)');
      const prevCredits = el('input', { type: 'number', min: '0', step: 'any', placeholder: 'e.g. 120' });
      const prevCgpa = el('input', { type: 'number', min: '0', step: 'any', placeholder: 'e.g. 8.40' });
      const calc = el('button', { class: 'primary', type: 'button', onclick: () => {
        const lines = [], errors = [];
        let totalCredits = 0, totalPoints = 0;
        [...semBox.children].forEach((sem, i) => {
          const { subjects, errors: errs } = sem._read();
          errors.push(...errs.map((e) => 'Semester ' + (i + 1) + ' — ' + e));
          if (!subjects.length) return;
          const w = gsWeighted(subjects);
          lines.push('Semester ' + (i + 1) + ' SGPA: ' + w.value.toFixed(2) + '  (' + w.credits + ' credits)');
          subjects.forEach((x) => lines.push('  ' + gsSubjectLine(x)));
          totalCredits += w.credits; totalPoints += w.credits * w.value;
        });
        const pc = num(prevCredits.value, 0), pg = num(prevCgpa.value, NaN);
        if ((pc > 0) !== (pg >= 0)) errors.push('Previous credits and previous CGPA must be entered together, or both left blank.');
        else if (pc > 0) {
          if (pg > gsMaxPoints()) errors.push('Previous CGPA cannot exceed ' + gsMaxPoints() + ' on the selected scale.');
          else { totalCredits += pc; totalPoints += pc * pg; lines.push('Previous record: CGPA ' + pg.toFixed(2) + ' over ' + pc + ' credits'); }
        }
        if (errors.length) { out.textContent = errors.join('\n'); return; }
        if (!totalCredits) { out.textContent = 'Add at least one subject with credits.'; return; }
        out.textContent = lines.join('\n') + '\n\nCGPA: ' + (totalPoints / totalCredits).toFixed(2) +
          ' out of ' + gsMaxPoints() + '  (credit-weighted over ' + totalCredits + ' credits)';
      } }, 'Calculate SGPA & CGPA');
      const quick = el('input', { type: 'number', step: 'any', value: '8.5' });
      const quickOut = el('output');
      const quickRun = () => {
        const v = num(quick.value, NaN), max = gsMaxPoints();
        quickOut.textContent = !(v >= 0 && v <= max) ? 'Enter a CGPA between 0 and ' + max + ' on the selected scale.'
          : max === 10 ? 'Percentage (CGPA × 9.5): ' + (v * 9.5).toFixed(2) + '%\nPercentage (CGPA × 10): ' + (v * 10).toFixed(2) + '%\nNote: many universities use ×9.5 — check yours.'
          : 'Your CGPA is ' + v.toFixed(2) + ' out of ' + max + ' (' + (v / max * 100).toFixed(1) + '% of the scale maximum). Percentage conversion depends on your institution.';
      };
      quick.oninput = quickRun;
      b.append(gsSetupUI(quickRun), el('h3', {}, 'Step 2 — Add semesters and subjects'), semBox, addSem,
        el('h3', {}, 'Previous record (optional)'),
        el('p', {}, 'Already have a CGPA from earlier semesters? Enter both values and they are combined credit-weighted with the semesters above.'),
        el('label', {}, 'Previous credits'), prevCredits, el('label', {}, 'Previous CGPA'), prevCgpa,
        calc, out, el('h3', {}, 'Quick check: CGPA to percentage'),
        el('label', {}, 'CGPA'), quick, quickOut);
      quickRun();
    } },
  { id: 'gst', cat: 'Calculators', name: 'GST Calculator', desc: 'Add or remove GST at any rate, with CGST/SGST split.', page: 'gst-calculator', run: (b) => calcTool(b,
      [['amt', 'Amount (₹)', '1000'], ['rate', 'GST rate (%)', '18']],
      (v) => { const gst = v.amt * v.rate / 100; const base = v.amt / (1 + v.rate / 100);
        return `Adding GST: ${inr(v.amt)} + ${inr(gst)} = ${inr(v.amt + gst)} (CGST ${inr(gst / 2)} + SGST ${inr(gst / 2)})\nRemoving GST: ${inr(v.amt)} includes ${inr(v.amt - base)} GST; base price ${inr(base)}`; }) },
  { id: 'sip', cat: 'Calculators', name: 'SIP Calculator', desc: 'Monthly investment growth with expected returns.', page: 'sip-calculator', run: (b) => calcTool(b,
      [['m', 'Monthly investment (₹)', '5000'], ['r', 'Expected return (% per year)', '12'], ['y', 'Years', '10']],
      (v) => { const i = v.r / 1200, n = v.y * 12; const fv = i ? v.m * ((Math.pow(1 + i, n) - 1) / i) * (1 + i) : v.m * n;
        return `You invest: ${inr(v.m * n)}\nEstimated value: ${inr(fv)}\nEstimated gain: ${inr(fv - v.m * n)}\nReturns are not guaranteed.`; }) },
  { id: 'bmi', cat: 'Calculators', name: 'BMI Calculator', desc: 'Body mass index from height and weight.', page: 'bmi-calculator', run: (b) => calcTool(b,
      [['h', 'Height (cm)', '170'], ['w', 'Weight (kg)', '65']],
      (v) => { if (!v.h) return 'Enter your height.'; const bmi = v.w / Math.pow(v.h / 100, 2);
        const cat = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal range' : bmi < 30 ? 'Overweight' : 'Obese range';
        return `BMI: ${bmi.toFixed(1)} (${cat})\nBMI is a rough guide, not medical advice.`; }) },
  { id: 'discount', cat: 'Calculators', name: 'Discount Calculator', desc: 'Sale price and savings from a discount percent.', page: 'discount-calculator', run: (b) => calcTool(b,
      [['p', 'Original price (₹)', '1999'], ['d', 'Discount (%)', '40']],
      (v) => `You save: ${inr(v.p * v.d / 100)}\nYou pay: ${inr(v.p * (1 - v.d / 100))}`) },
  { id: 'fd', cat: 'Calculators', name: 'FD Calculator', desc: 'Fixed deposit maturity value and interest.', page: 'fd-calculator', run: (b) => calcTool(b,
      [['p', 'Deposit (₹)', '100000'], ['r', 'Interest rate (% per year)', '7'], ['y', 'Years', '5']],
      (v) => { const a = v.p * Math.pow(1 + v.r / 400, 4 * v.y);
        return `Maturity value: ${inr(a)}\nInterest earned: ${inr(a - v.p)}\nAssumes quarterly compounding, before tax.`; }) },
  { id: 'date-diff', cat: 'Calculators', name: 'Date Difference Calculator', desc: 'Days, weeks and years between two dates.', page: 'date-difference-calculator', run: (b) => {
      const a = el('input', { type: 'date' }), c = el('input', { type: 'date' });
      const out = el('output', {}, 'Pick both dates.');
      const calc = () => { const d1 = new Date(a.value), d2 = new Date(c.value);
        if (isNaN(d1) || isNaN(d2)) return;
        const days = Math.round(Math.abs(d2 - d1) / 86400000);
        out.textContent = `${days.toLocaleString('en-IN')} days\n${(days / 7).toFixed(1)} weeks\n${(days / 365.25).toFixed(2)} years`; };
      a.onchange = c.onchange = calc;
      b.append(el('label', {}, 'From'), a, el('label', {}, 'To'), c, out);
    } },
  { id: 'qr-generator', cat: 'Creator', name: 'QR Code Generator', desc: 'Make a QR code for a link, text or UPI ID.', page: 'qr-code-generator', run: (b) => {
      const t = el('input', { type: 'text', placeholder: 'https://example.com or any text' });
      const out = el('output', {}, 'Type something, then generate.');
      const img = el('img', { class: 'preview', alt: 'QR code' });
      b.append(t, el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!t.value.trim()) { out.textContent = 'Type a link or text first.'; return; }
        try {
          if (!window.QRCode) await loadScript('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/build/qrcode.min.js');
          img.src = await window.QRCode.toDataURL(t.value.trim(), { width: 512, margin: 2 });
          out.textContent = 'Done — right-click or long-press the QR code to save it.';
        } catch (e) { out.textContent = e.message; }
      } }, 'Generate QR code'), out, img);
    } },
  { id: 'qr-scanner', cat: 'Creator', name: 'QR Code Scanner', desc: 'Read a QR code from an image, no app needed.', page: 'qr-code-scanner', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const out = el('output', {}, 'Pick an image containing a QR code.');
      b.append(el('label', {}, 'QR image'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
        const file = f.files[0]; if (!file) { out.textContent = 'Please pick an image first.'; return; }
        try {
          if (!window.jsQR) await loadScript('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js');
          const bmp = await createImageBitmap(file);
          const canvas = el('canvas', { width: bmp.width, height: bmp.height });
          const ctx = canvas.getContext('2d'); ctx.drawImage(bmp, 0, 0);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = window.jsQR(data.data, data.width, data.height);
          out.textContent = code ? code.data : 'No QR code found in that image. Try a clearer, straighter photo.';
        } catch (e) { out.textContent = e.message; }
      } }, 'Scan'), out, copyBtn(() => out.textContent));
    } },
  { id: 'ocr', cat: 'Images', name: 'Image to Text (OCR)', desc: 'Extract text from a photo or screenshot.', page: 'image-to-text-ocr', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const out = el('output', {}, 'Pick an image with clear printed text. First run downloads the OCR engine, so it takes a little longer.');
      b.append(el('label', {}, 'Image'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
        const file = f.files[0]; if (!file) { out.textContent = 'Please pick an image first.'; return; }
        out.textContent = 'Reading text… this can take 10–30 seconds.';
        try {
          if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
          const { data } = await window.Tesseract.recognize(file, 'eng');
          out.textContent = data.text.trim() || 'No readable text found. Try a sharper image with printed (not handwritten) text.';
        } catch (e) { out.textContent = 'OCR failed: ' + e.message; }
      } }, 'Extract text'), out, copyBtn(() => out.textContent));
    } },
  { id: 'dup-lines', cat: 'Text', name: 'Remove Duplicate Lines', desc: 'Keep each line once, in original order.', page: 'remove-duplicate-lines', run: (b) => textTool(b, 'Paste lines here…', 'Remove duplicates',
      (s) => [...new Set(s.split('\n'))].join('\n')) },
  { id: 'sort-lines', cat: 'Text', name: 'Sort Lines', desc: 'Sort lines A to Z or Z to A.', page: 'sort-lines', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'One item per line…' });
      const out = el('output');
      b.append(t,
        el('button', { class: 'primary', type: 'button', onclick: () => out.textContent = t.value.split('\n').filter(Boolean).sort((x, y) => x.localeCompare(y)).join('\n') }, 'Sort A–Z'),
        el('button', { type: 'button', onclick: () => out.textContent = t.value.split('\n').filter(Boolean).sort((x, y) => y.localeCompare(x)).join('\n') }, 'Sort Z–A'),
        out, copyBtn(() => out.textContent));
    } },
  { id: 'find-replace', cat: 'Text', name: 'Find and Replace', desc: 'Replace every occurrence of a word or phrase.', page: 'find-and-replace', run: (b) => {
      const t = el('textarea', { rows: '6', placeholder: 'Your text…' });
      const find = el('input', { placeholder: 'Find' }), rep = el('input', { placeholder: 'Replace with' });
      const out = el('output');
      b.append(t, find, rep, el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!find.value) { out.textContent = 'Type what to find.'; return; }
        const parts = t.value.split(find.value);
        out.textContent = parts.join(rep.value) + `\n\n(${parts.length - 1} replacement${parts.length === 2 ? '' : 's'})`;
      } }, 'Replace all'), out, copyBtn(() => out.textContent.replace(/\n\n\(\d+ replacements?\)$/, '')));
    } },
  { id: 'char-counter', cat: 'Text', name: 'Character Counter', desc: 'Characters, words, lines and bytes as you type.', page: 'character-counter', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'Type or paste text…' });
      const out = el('output');
      t.oninput = () => { out.textContent = `Characters: ${t.value.length}\nWithout spaces: ${t.value.replace(/\s/g, '').length}\nWords: ${(t.value.match(/\S+/g) || []).length}\nLines: ${t.value ? t.value.split('\n').length : 0}\nBytes (UTF-8): ${new Blob([t.value]).size}`; };
      b.append(t, out); t.oninput();
    } },
  { id: 'extra-spaces', cat: 'Text', name: 'Remove Extra Spaces', desc: 'Clean double spaces and blank lines from text.', page: 'remove-extra-spaces', run: (b) => textTool(b, 'Paste messy text…', 'Clean spaces',
      (s) => s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').split('\n').map((l) => l.trim()).join('\n').trim()) },
  { id: 'hash', cat: 'Developer', name: 'Hash Generator', desc: 'SHA-1, SHA-256 and SHA-512 hashes of any text.', page: 'hash-generator', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'Text to hash…' });
      const out = el('output');
      b.append(t, el('button', { class: 'primary', type: 'button', onclick: async () => {
        const data = new TextEncoder().encode(t.value); const lines = [];
        for (const algo of ['SHA-1', 'SHA-256', 'SHA-512']) {
          const buf = await crypto.subtle.digest(algo, data);
          lines.push(algo + ': ' + [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join(''));
        }
        out.textContent = lines.join('\n');
      } }, 'Generate hashes'), out, copyBtn(() => out.textContent));
    } },
  { id: 'uuid', cat: 'Developer', name: 'UUID Generator', desc: 'Random version-4 UUIDs, one or many.', page: 'uuid-generator', run: (b) => {
      const n = el('input', { type: 'number', value: '5', min: '1', max: '100' });
      const out = el('output');
      const gen = () => { out.textContent = Array.from({ length: Math.max(1, Math.min(100, num(n.value, 1))) }, () => crypto.randomUUID()).join('\n'); };
      b.append(el('label', {}, 'How many'), n, el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate'), out, copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'jwt', cat: 'Developer', name: 'JWT Decoder', desc: 'Read the header and payload of a JSON Web Token.', page: 'jwt-decoder', run: (b) => textTool(b, 'Paste a JWT (header.payload.signature)…', 'Decode', (s) => {
      const parts = s.trim().split('.');
      if (parts.length < 2) throw new Error('That does not look like a JWT.');
      const dec = (p) => JSON.stringify(JSON.parse(decodeURIComponent(escape(atob(p.replace(/-/g, '+').replace(/_/g, '/'))))), null, 2);
      return 'Header:\n' + dec(parts[0]) + '\n\nPayload:\n' + dec(parts[1]) + '\n\nDecoding does not verify the signature.';
    }) },
  { id: 'regex', cat: 'Developer', name: 'Regex Tester', desc: 'Test a regular expression against sample text.', page: 'regex-tester', run: (b) => {
      const pat = el('input', { placeholder: 'Pattern, e.g. \\d+' });
      const flags = el('input', { placeholder: 'Flags', value: 'g' });
      const t = el('textarea', { rows: '5', placeholder: 'Sample text…' });
      const out = el('output');
      b.append(el('label', {}, 'Pattern'), pat, el('label', {}, 'Flags'), flags, t,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          try {
            const re = new RegExp(pat.value, flags.value.includes('g') ? flags.value : flags.value + 'g');
            const m = [...t.value.matchAll(re)];
            out.textContent = m.length ? m.length + ' match(es):\n' + m.map((x) => x[0]).join('\n') : 'No matches.';
          } catch (e) { out.textContent = 'Invalid regex: ' + e.message; }
        } }, 'Test'), out);
    } },
  { id: 'markdown', cat: 'Developer', name: 'Markdown to HTML', desc: 'Convert basic Markdown to clean HTML.', page: 'markdown-to-html', run: (b) => textTool(b, '# Heading\n\nSome **bold** text and a [link](https://example.com).', 'Convert', (s) => {
      const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const inline = (x) => esc(x)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
      return s.split(/\n{2,}/).map((block) => {
        const h = block.match(/^(#{1,6})\s+(.*)$/s);
        if (h) return `<h${h[1].length}>${inline(h[2].trim())}</h${h[1].length}>`;
        if (/^[-*]\s/m.test(block)) return '<ul>\n' + block.split('\n').filter(Boolean).map((l) => '<li>' + inline(l.replace(/^[-*]\s+/, '')) + '</li>').join('\n') + '\n</ul>';
        return '<p>' + inline(block.replace(/\n/g, ' ')) + '</p>';
      }).join('\n');
    }) },
  { id: 'csv-json', cat: 'Developer', name: 'CSV to JSON', desc: 'Turn CSV rows into a JSON array.', page: 'csv-to-json', run: (b) => textTool(b, 'name,age\nAsha,21\nRavi,23', 'Convert', (s) => {
      const rows = s.trim().split('\n').map((l) => l.split(',').map((c) => c.trim()));
      if (rows.length < 2) throw new Error('Add a header row and at least one data row.');
      const head = rows[0];
      return JSON.stringify(rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))), null, 2);
    }) },
  { id: 'json-csv', cat: 'Developer', name: 'JSON to CSV', desc: 'Turn a JSON array of objects into CSV.', page: 'json-to-csv', run: (b) => textTool(b, '[{"name":"Asha","age":21}]', 'Convert', (s) => {
      const arr = JSON.parse(s);
      if (!Array.isArray(arr) || !arr.length) throw new Error('Paste a JSON array with at least one object.');
      const head = [...new Set(arr.flatMap((o) => Object.keys(o)))];
      const cell = (v) => { const x = v == null ? '' : String(v); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
      return [head.join(','), ...arr.map((o) => head.map((h) => cell(o[h])).join(','))].join('\n');
    }) },
  { id: 'zip', cat: 'Files', name: 'ZIP Creator', desc: 'Pack several files into one ZIP, in your browser.', page: 'zip-creator', run: (b) => {
      const f = el('input', { type: 'file', multiple: '' });
      const out = el('output', {}, 'Pick the files to pack.');
      b.append(el('label', {}, 'Files'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!f.files.length) { out.textContent = 'Please pick at least one file.'; return; }
        out.textContent = 'Packing…';
        try {
          if (!window.JSZip) await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
          const zip = new window.JSZip();
          for (const file of f.files) zip.file(file.name, file);
          download(await zip.generateAsync({ type: 'blob' }), 'yourtool-files.zip');
          out.textContent = `Done — ${f.files.length} file(s) packed. Nothing was uploaded.`;
        } catch (e) { out.textContent = e.message; }
      } }, 'Create ZIP'), out);
    } },
];
TOOLS.push(...BATCH2);
for (const t of BATCH2) SLUGS[t.id] = t.page;
// ---------- shared grade-system setup ----------
// One setup, chosen before calculating, shared by the CGPA, GPA, grade,
// percentage-to-CGPA, gradebook and student-dashboard tools. The choice
// (including any custom scale) is stored in this browser only.
const GS_KEY = 'yourtool_grade_system';
const GS_PRESETS = {
  standard: { label: 'Standard 10-point (O = 10)', grades: [
    ['O', 10, 90, 'Outstanding'], ['A+', 9, 80, 'Excellent'], ['A', 8, 70, 'Very good'],
    ['B+', 7, 60, 'Good'], ['B', 6, 50, 'Above average'], ['C', 5, 45, 'Average'],
    ['P', 4, 40, 'Pass'], ['F', 0, 0, 'Fail']] },
  institutional: { label: 'Institutional 10-point (A+ = 10)', grades: [
    ['A+', 10, 90, 'Outstanding'], ['A', 9, 80, 'Excellent'], ['B+', 8, 70, 'Very good'],
    ['B', 7, 60, 'Good'], ['C+', 6, 50, 'Average'], ['C', 5, 45, 'Below average'],
    ['D', 4, 40, 'Marginal'], ['F', 0, 0, 'Fail (E / F / I / X = 0)']] },
  us4: { label: 'US 4.0 (A = 4)', grades: [
    ['A', 4, 90, 'Excellent'], ['B', 3, 80, 'Good'], ['C', 2, 70, 'Average'],
    ['D', 1, 60, 'Below average'], ['F', 0, 0, 'Fail']] },
  percentage: { label: 'Percentage-based (points = % ÷ 10)', grades: [] },
  custom: { label: 'Custom scale', grades: [] },
};
const GS_DEFAULT_CUSTOM = GS_PRESETS.standard.grades.map(([name, points, min, description]) =>
  ({ name, points, min, description }));
function gsLoad() {
  try {
    const s = JSON.parse(localStorage.getItem(GS_KEY) || 'null');
    if (s && GS_PRESETS[s.preset]) return { preset: s.preset, custom: Array.isArray(s.custom) && s.custom.length ? s.custom : GS_DEFAULT_CUSTOM };
  } catch {}
  return { preset: 'standard', custom: GS_DEFAULT_CUSTOM };
}
function gsSave(state) { try { localStorage.setItem(GS_KEY, JSON.stringify(state)); } catch {} }
// Current scale as [{name, points, min, description}] sorted by marks band.
function gsGrades(state) {
  const s = state || gsLoad();
  const raw = s.preset === 'custom' ? s.custom
    : GS_PRESETS[s.preset].grades.map(([name, points, min, description]) => ({ name, points, min, description }));
  return [...raw].sort((a, b) => b.min - a.min);
}
function gsMaxPoints(state) {
  const s = state || gsLoad();
  if (s.preset === 'percentage') return 10;
  return Math.max(...gsGrades(s).map((g) => g.points), 0);
}
// Marks percentage -> {name, points, description} on the selected scale.
function gsForMarks(pct, state) {
  const s = state || gsLoad();
  const p = Math.max(0, Math.min(100, pct));
  if (s.preset === 'percentage') return { name: p.toFixed(1) + '%', points: p / 10, description: 'Percentage-based' };
  return gsGrades(s).find((g) => p >= g.min) || { name: 'F', points: 0, description: 'Fail' };
}
// Letter grade -> scale entry, or null if it is not on the selected scale.
function gsByName(name, state) {
  const s = state || gsLoad();
  const key = String(name || '').trim().toUpperCase();
  if (s.preset === 'institutional' && ['E', 'I', 'X'].includes(key)) return { name: key, points: 0, min: 0, description: 'Fail' };
  return gsGrades(s).find((g) => g.name.toUpperCase() === key) || null;
}
function gsValidateCustom(rows) {
  const names = new Set(), bounds = new Set();
  for (const r of rows) {
    if (!r.name) return 'Every grade needs a name.';
    if (names.has(r.name.toUpperCase())) return 'Grade names must be unique: ' + r.name;
    names.add(r.name.toUpperCase());
    if (!(r.points >= 0 && r.points <= 10)) return 'Points for ' + r.name + ' must be between 0 and 10.';
    if (!(r.min >= 0 && r.min <= 100)) return 'Minimum marks for ' + r.name + ' must be between 0 and 100.';
    if (bounds.has(r.min)) return 'Marks boundaries must be unique: ' + r.min + '% is used twice.';
    bounds.add(r.min);
  }
  if (!bounds.has(0)) return 'Add a grade starting at 0% so every mark has a grade.';
  return '';
}
// Setup-first panel: pick a preset or edit a custom scale, then calculate.
function gsSetupUI(onChange) {
  const state = gsLoad();
  const box = el('div', { class: 'gs-setup' });
  const sel = el('select', { 'aria-label': 'Grading scale' });
  for (const [key, p] of Object.entries(GS_PRESETS)) sel.append(el('option', { value: key }, p.label));
  sel.value = state.preset;
  const bands = el('div', { class: 'gs-bands' });
  const editor = el('div', { class: 'gs-editor' });
  const msg = el('p', { class: 'gs-msg', role: 'status' });
  const renderBands = () => {
    bands.textContent = '';
    if (state.preset === 'percentage') {
      bands.append(el('p', {}, 'No letter bands: grade points are your percentage divided by 10 (82% = 8.20 points).'));
      return;
    }
    const table = el('table', { class: 'gs-table' });
    const head = el('tr');
    for (const h of ['Grade', 'Points', 'Marks from', 'Description']) head.append(el('th', {}, h));
    table.append(head);
    for (const g of gsGrades(state)) {
      const tr = el('tr');
      tr.append(el('td', {}, g.name), el('td', {}, String(g.points)),
        el('td', {}, g.min + '%'), el('td', {}, g.description || ''));
      table.append(tr);
    }
    bands.append(table);
  };
  const renderEditor = () => {
    editor.textContent = '';
    if (state.preset !== 'custom') return;
    editor.append(el('p', {}, 'Edit your scale — grade name, points (0–10) and minimum marks (0–100). Names and boundaries must be unique, and one grade must start at 0%. Saved in this browser only.'));
    const rowsBox = el('div');
    const addRow = (g) => {
      const row = el('div', { class: 'row gs-row' });
      const name = el('input', { placeholder: 'Grade (e.g. A+)', value: g.name, 'aria-label': 'Grade name' });
      const points = el('input', { type: 'number', step: 'any', min: '0', max: '10', value: g.points, 'aria-label': 'Grade points' });
      const min = el('input', { type: 'number', step: 'any', min: '0', max: '100', value: g.min, 'aria-label': 'Minimum marks percent' });
      const desc = el('input', { placeholder: 'Description (optional)', value: g.description || '', 'aria-label': 'Description' });
      const del = el('button', { type: 'button' }, 'Remove');
      del.onclick = () => { row.remove(); };
      row.append(name, points, min, desc, del);
      row._read = () => ({ name: name.value.trim(), points: num(points.value, NaN), min: num(min.value, NaN), description: desc.value.trim() });
      rowsBox.append(row);
    };
    state.custom.forEach(addRow);
    const add = el('button', { type: 'button' }, 'Add grade');
    add.onclick = () => addRow({ name: '', points: 0, min: 0, description: '' });
    const save = el('button', { class: 'primary', type: 'button' }, 'Save custom scale');
    save.onclick = () => {
      const rows = [...rowsBox.children].map((r) => r._read());
      const err = gsValidateCustom(rows);
      if (err) { msg.textContent = err; return; }
      state.custom = rows; gsSave(state); msg.textContent = 'Custom scale saved in this browser.';
      renderBands(); if (onChange) onChange(state);
    };
    editor.append(rowsBox, add, save);
  };
  sel.onchange = () => {
    state.preset = sel.value; gsSave(state);
    msg.textContent = 'Grading scale saved — it is shared by the education tools on this device.';
    renderBands(); renderEditor(); if (onChange) onChange(state);
  };
  box.append(el('h3', {}, 'Step 1 — Set up your grading scale'),
    el('p', {}, 'Choose the scale your institution uses before calculating. Your choice is saved in this browser and shared across the CGPA, GPA, grade, gradebook and dashboard tools.'),
    el('label', {}, 'Grading scale'), sel, bands, editor, msg);
  renderBands(); renderEditor();
  box._state = () => state;
  return box;
}
// Marks entry: "82/100", or weighted components "18/20/30, 72/100/70"
// (obtained / maximum / weight %). Weights may add up to at most 100.
function gsParseMarks(text) {
  const parts = String(text || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { error: 'Enter marks like 82/100, or components like 18/20/30, 72/100/70.' };
  let weighted = 0, weightSum = 0;
  for (const part of parts) {
    const [obtained, maximum, weight] = part.split('/').map((v) => num(v, NaN));
    if (!(maximum > 0) || !(obtained >= 0)) return { error: 'Check "' + part + '" — use obtained/maximum, for example 82/100.' };
    if (obtained > maximum) return { error: 'Obtained marks cannot exceed maximum marks in "' + part + '".' };
    const w = parts.length === 1 && weight === undefined ? 100 : weight;
    if (!(w > 0)) return { error: 'Each component needs a weight, for example 18/20/30 (obtained/maximum/weight %).' };
    weighted += (obtained / maximum) * w; weightSum += w;
  }
  if (weightSum > 100.0001) return { error: 'Component weights add up to ' + weightSum + '% — they must total 100% or less.' };
  return { pct: weighted / weightSum * 100, weightSum };
}
// One subject row: name, credits (1–5) and marks / letter grade / points.
function gsSubjectRow() {
  const row = el('div', { class: 'gs-subject' });
  const name = el('input', { placeholder: 'Subject name', 'aria-label': 'Subject name' });
  const credits = el('input', { type: 'number', min: '1', max: '5', step: 'any', value: '4', 'aria-label': 'Credits (1 to 5)' });
  const mode = el('select', { 'aria-label': 'Entry mode' });
  for (const [v, t] of [['marks', 'Marks'], ['letter', 'Letter grade'], ['points', 'Grade points']]) mode.append(el('option', { value: v }, t));
  const value = el('input', { placeholder: '82/100 or 18/20/30, 72/100/70', 'aria-label': 'Marks, letter grade or grade points' });
  const letter = el('select', { 'aria-label': 'Letter grade', hidden: '' });
  const fillLetters = () => {
    letter.textContent = '';
    for (const g of gsGrades()) letter.append(el('option', { value: g.name }, g.name + ' (' + g.points + ' pts)'));
    if (gsLoad().preset === 'institutional') for (const x of ['E', 'I', 'X']) letter.append(el('option', { value: x }, x + ' (0 pts)'));
    if (gsLoad().preset === 'percentage') letter.append(el('option', { value: '' }, 'Not used — enter marks %'));
  };
  fillLetters();
  const syncMode = () => {
    const isLetter = mode.value === 'letter';
    letter.hidden = !isLetter; value.hidden = isLetter;
    value.placeholder = mode.value === 'points' ? 'Grade points, e.g. 8.5' : '82/100 or 18/20/30, 72/100/70';
    if (isLetter) fillLetters();
  };
  mode.onchange = syncMode;
  const del = el('button', { type: 'button' }, 'Remove subject');
  del.onclick = () => row.remove();
  const top = el('div', { class: 'row' }); top.append(name, credits);
  const bottom = el('div', { class: 'row' }); bottom.append(mode, value, letter, del);
  row.append(top, bottom);
  row._read = () => {
    const cr = num(credits.value, NaN);
    const label = name.value.trim() || 'Subject';
    if (!(cr >= 1 && cr <= 5)) return { error: label + ': credits must be between 1 and 5.' };
    if (mode.value === 'letter') {
      const g = gsByName(letter.value);
      if (!g) return { error: label + ': "' + letter.value + '" is not a grade on the selected scale.' };
      return { name: label, credits: cr, points: g.points, grade: g.name };
    }
    if (mode.value === 'points') {
      const p = num(value.value, NaN), max = gsMaxPoints();
      if (!(p >= 0 && p <= max)) return { error: label + ': grade points must be between 0 and ' + max + ' on the selected scale.' };
      return { name: label, credits: cr, points: p, grade: '' };
    }
    const m = gsParseMarks(value.value);
    if (m.error) return { error: label + ': ' + m.error };
    const g = gsForMarks(m.pct);
    return { name: label, credits: cr, points: g.points, grade: g.name, pct: m.pct, weightSum: m.weightSum };
  };
  return row;
}
function gsSubjectList(initial) {
  const box = el('div');
  const rows = el('div');
  for (let i = 0; i < (initial || 3); i++) rows.append(gsSubjectRow());
  const add = el('button', { type: 'button' }, 'Add subject');
  add.onclick = () => rows.append(gsSubjectRow());
  box.append(rows, add);
  box._read = () => {
    const subjects = [], errors = [];
    for (const r of rows.children) { const s = r._read(); if (s.error) errors.push(s.error); else subjects.push(s); }
    return { subjects, errors };
  };
  return box;
}
const gsWeighted = (subjects) => {
  const credits = subjects.reduce((s, x) => s + x.credits, 0);
  return { credits, value: credits ? subjects.reduce((s, x) => s + x.credits * x.points, 0) / credits : null };
};
const gsSubjectLine = (s) => s.name + ': ' + (s.pct != null ? s.pct.toFixed(1) + '% → ' : '') +
  (s.grade ? 'grade ' + s.grade + ', ' : '') + s.points.toFixed(2) + ' points × ' + s.credits + ' credits' +
  (s.weightSum != null && s.weightSum < 100 ? ' (components total ' + s.weightSum + '% weight, normalised)' : '');


// ---------- education / gradebook tools ----------
const EDU = [
  { id: 'gpa', cat: 'Education', name: 'GPA Calculator', desc: 'Semester GPA from marks, letter grades or grade points and credits, on your grading scale.', page: 'gpa-calculator', run: (b) => {
      const subjects = gsSubjectList(4);
      const out = el('output', {}, 'Set up your scale, enter subjects, then calculate.');
      b.append(gsSetupUI(), el('h3', {}, 'Step 2 — Subjects this semester'),
        el('p', {}, 'For each subject enter credits (1–5) and marks (82/100, or weighted components like 18/20/30, 72/100/70), a letter grade from your scale, or grade points directly.'),
        subjects,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const { subjects: list, errors } = subjects._read();
          if (errors.length) { out.textContent = errors.join('\n'); return; }
          if (!list.length) { out.textContent = 'Add at least one subject.'; return; }
          const w = gsWeighted(list);
          out.textContent = list.map(gsSubjectLine).join('\n') +
            '\n\nSemester GPA: ' + w.value.toFixed(2) + ' out of ' + gsMaxPoints() + '  (credit-weighted, ' + w.credits + ' credits)';
        } }, 'Calculate GPA'), out);
    } },
  { id: 'grade-calc', cat: 'Education', name: 'Grade Calculator', desc: 'Final marks, letter grade and grade points from weighted components, on your grading scale.', page: 'grade-calculator', run: (b) => {
      const t = el('textarea', { rows: '6', placeholder: 'One component per line: obtained, maximum, weight %\n18, 20, 30\n72, 100, 70' });
      const out = el('output', {}, 'Set up your scale, enter components, then calculate.');
      b.append(gsSetupUI(), el('h3', {}, 'Step 2 — Assessment components'),
        el('label', {}, 'Obtained, maximum and weight per component (weights total 100% or less)'), t,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const parts = [];
          for (const line of t.value.split('\n')) {
            const [scored, total, weight] = line.split(/[,\s]+/).filter(Boolean).map(Number);
            if (line.trim()) parts.push(scored + '/' + total + '/' + weight);
          }
          const m = gsParseMarks(parts.join(', '));
          if (m.error) { out.textContent = m.error.replace('Enter marks like 82/100, or components like 18/20/30, 72/100/70.', 'Enter lines like: 18, 20, 30'); return; }
          const g = gsForMarks(m.pct);
          const next = gsGrades().filter((x) => x.min > m.pct).sort((a, b2) => a.min - b2.min)[0];
          out.textContent = 'Final score: ' + m.pct.toFixed(2) + '%' +
            (m.weightSum < 100 ? '  (components total ' + m.weightSum + '% weight, normalised — the rest is not counted yet)' : '') +
            '\nGrade: ' + g.name + (g.description ? ' (' + g.description + ')' : '') +
            '\nGrade points: ' + g.points.toFixed(2) + ' out of ' + gsMaxPoints() +
            (next ? '\nNext grade ' + next.name + ' starts at ' + next.min + '% — ' + (next.min - m.pct).toFixed(2) + ' percentage points away.' : '');
        } }, 'Calculate grade'), out);
    } },
  { id: 'pct-to-cgpa', cat: 'Education', name: 'Percentage to CGPA', desc: 'Convert percentage marks to grade and CGPA using your grading scale bands.', page: 'percentage-to-cgpa', run: (b) => {
      const input = el('input', { type: 'number', step: 'any', min: '0', max: '100', value: '80' });
      const out = el('output');
      const run = () => {
        const v = num(input.value, NaN);
        if (!(v >= 0 && v <= 100)) { out.textContent = 'Enter a percentage between 0 and 100.'; return; }
        const g = gsForMarks(v), max = gsMaxPoints();
        const band = gsGrades().find((x) => x.name === g.name);
        out.textContent = v.toFixed(2) + '% falls in the ' + g.name + ' band' +
          (band ? ' (marks from ' + band.min + '%)' : '') + (g.description ? ' — ' + g.description : '') +
          '\nGrade points / CGPA on your scale: ' + g.points.toFixed(2) + ' out of ' + max +
          '\n\nFor comparison only: percentage ÷ 9.5 = ' + Math.min(10, v / 9.5).toFixed(2) +
          ', percentage ÷ 10 = ' + (v / 10).toFixed(2) + '.' +
          '\nNote: a single percentage converts to one grade band, so the band result is the right figure for one subject. A real CGPA is the credit-weighted average of grade points across subjects and semesters — use the CGPA Calculator for that. The ÷9.5 shortcut is only an estimate some universities use.';
      };
      input.oninput = run;
      b.append(gsSetupUI(run), el('h3', {}, 'Step 2 — Your percentage'),
        el('label', {}, 'Percentage (%)'), input, out);
      run();
    } },
  { id: 'marks-pct', cat: 'Education', name: 'Marks Percentage Calculator', desc: 'Percentage from obtained and total marks.', page: 'marks-percentage-calculator', run: (b) => {
      const t = el('textarea', { rows: '6', placeholder: 'One subject per line: obtained, total\n85, 100\n42, 50' });
      const out = el('output');
      b.append(el('label', {}, 'Obtained and total marks per subject'), t,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          let got = 0, tot = 0;
          for (const line of t.value.split('\n')) { const [g, m] = line.split(/[,\s]+/).map(Number); if (m > 0) { got += g; tot += m; } }
          out.textContent = tot ? `Total: ${got} / ${tot}\nPercentage: ${(got / tot * 100).toFixed(2)}%` : 'Enter lines like: 85, 100';
        } }, 'Calculate percentage'), out);
    } },
  { id: 'attendance', cat: 'Education', name: 'Attendance Calculator', desc: 'Classes needed to reach 75% attendance.', page: 'attendance-calculator', run: (b) => calcTool(b,
      [['att', 'Classes attended', '30'], ['tot', 'Classes held so far', '45'], ['target', 'Target attendance (%)', '75']],
      (v) => { if (!v.tot) return 'Enter classes held.';
        const cur = v.att / v.tot * 100, t = v.target / 100;
        if (cur >= v.target) { const canMiss = Math.floor(v.att / t - v.tot);
          return `Current attendance: ${cur.toFixed(1)}% — above target.\nYou can miss ${Math.max(0, canMiss)} more class(es) and stay at or above ${v.target}%.`; }
        const need = Math.ceil((t * v.tot - v.att) / (1 - t));
        return `Current attendance: ${cur.toFixed(1)}% — below ${v.target}%.\nAttend the next ${need} class(es) in a row to reach ${v.target}%.`; }) },
  { id: 'gradebook', cat: 'Education', name: 'Gradebook — Class Marks Tracker', desc: 'Track student marks, grades and credit-weighted averages on your grading scale. Export CSV or print.', page: 'gradebook', run: (b) => {
      const KEY = 'yourtool_gradebook';
      let rows = [];
      try { rows = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { rows = []; }
      const name = el('input', { placeholder: 'Student name' });
      const subject = el('input', { placeholder: 'Subject' });
      const marks = el('input', { type: 'number', placeholder: 'Marks obtained' });
      const total = el('input', { type: 'number', placeholder: 'Total marks', value: '100' });
      const credits = el('input', { type: 'number', min: '1', max: '5', step: 'any', value: '1', placeholder: 'Credits (1–5)' });
      const out = el('output');
      const list = el('div', { class: 'out' });
      const save = () => localStorage.setItem(KEY, JSON.stringify(rows));
      const render = () => {
        list.textContent = '';
        if (!rows.length) { list.append(el('p', {}, 'No entries yet. Add a student above — data stays in this browser only.')); return; }
        const byStudent = {};
        rows.forEach((r, i) => {
          (byStudent[r.name] = byStudent[r.name] || []).push(r);
          const pctMarks = r.marks / r.total * 100, g = gsForMarks(pctMarks);
          const line = el('p', {}, `${r.name} — ${r.subject}: ${r.marks}/${r.total} (${pctMarks.toFixed(1)}%) · grade ${g.name} · ${g.points.toFixed(2)} pts · ${r.credits || 1} credit(s) `);
          line.append(el('button', { type: 'button', onclick: () => { rows.splice(i, 1); save(); render(); } }, 'Delete'));
          list.append(line);
        });
        for (const [student, entries] of Object.entries(byStudent)) {
          const got = entries.reduce((s, r) => s + r.marks, 0), tot = entries.reduce((s, r) => s + r.total, 0);
          const w = gsWeighted(entries.map((r) => ({ credits: r.credits || 1, points: gsForMarks(r.marks / r.total * 100).points })));
          list.append(el('p', {}, `${student}: overall ${got}/${tot} = ${(got / tot * 100).toFixed(2)}% · credit-weighted average ${w.value.toFixed(2)} out of ${gsMaxPoints()} points (${w.credits} credits) across ${entries.length} subject(s)`));
        }
      };
      b.append(gsSetupUI(render), el('h3', {}, 'Step 2 — Add marks'),
        el('label', {}, 'Student'), name, el('label', {}, 'Subject'), subject,
        el('label', {}, 'Marks obtained'), marks, el('label', {}, 'Total marks'), total,
        el('label', {}, 'Credits (1–5)'), credits,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!name.value.trim() || !subject.value.trim() || !(num(total.value) > 0)) { out.textContent = 'Fill student, subject and total marks.'; return; }
          if (!(num(credits.value) >= 1 && num(credits.value) <= 5)) { out.textContent = 'Credits must be between 1 and 5.'; return; }
          if (num(marks.value) > num(total.value)) { out.textContent = 'Marks obtained cannot exceed total marks.'; return; }
          rows.push({ name: name.value.trim(), subject: subject.value.trim(), marks: num(marks.value), total: num(total.value), credits: num(credits.value) });
          save(); render(); out.textContent = 'Added. Saved on this device only.';
        } }, 'Add entry'),
        el('button', { type: 'button', onclick: () => {
          const csv = 'Student,Subject,Marks,Total,Percent,Grade,Grade points,Credits\n' + rows.map((r) => { const g = gsForMarks(r.marks / r.total * 100); return [r.name, r.subject, r.marks, r.total, (r.marks / r.total * 100).toFixed(2), g.name, g.points.toFixed(2), r.credits || 1].join(','); }).join('\n');
          download(new Blob([csv], { type: 'text/csv' }), 'gradebook.csv');
        } }, 'Export CSV'),
        el('button', { type: 'button', onclick: () => window.print() }, 'Print'),
        out, list);
      render();
    } },
  { id: 'student-dashboard', cat: 'Education', name: 'Student Dashboard', desc: 'Import marks and attendance, see percentages, 75% warnings and scale-based grade points. No login, data stays on your device.', page: 'student-dashboard', run: (b) => {
      const KEY = 'yourtool_student_dashboard';
      let rows = [];
      try { rows = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { rows = []; }
      const out = el('output');
      const board = el('div', { class: 'out' });
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch {} };
      const pct = (a, t) => t > 0 ? a / t * 100 : null;
      const bar = (label, value, warn) => {
        const wrap = el('div', { style: 'margin:.45rem 0' });
        wrap.append(el('div', { style: 'display:flex;justify-content:space-between;gap:1rem;font-size:.92rem' },
          ''));
        wrap.firstChild.append(el('span', {}, label), el('strong', {}, value == null ? '—' : value.toFixed(1) + '%'));
        const track = el('div', { style: 'height:10px;border-radius:6px;background:rgba(127,127,127,.25);overflow:hidden;margin-top:.2rem' });
        track.append(el('div', { style: 'height:100%;border-radius:6px;width:' + Math.max(0, Math.min(100, value || 0)) + '%;background:' + (warn ? '#c0392b' : '#0f766e') }));
        wrap.append(track);
        return wrap;
      };
      const render = () => {
        board.textContent = '';
        if (!rows.length) {
          board.append(el('p', {}, 'No data yet. Import a CSV or Excel file downloaded from your university portal, paste a table, add subjects manually, or load the sample to see how it looks. Nothing is uploaded and no login is needed.'));
          return;
        }
        const got = rows.reduce((s, r) => s + (r.marks || 0), 0);
        const tot = rows.reduce((s, r) => s + (r.total || 0), 0);
        const att = rows.reduce((s, r) => s + (r.attended || 0), 0);
        const held = rows.reduce((s, r) => s + (r.held || 0), 0);
        const overall = pct(got, tot), attPct = pct(att, held);
        const summary = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:.7rem;margin:.6rem 0' });
        const card = (label, value, sub) => {
          const c = el('div', { style: 'border:1px solid rgba(127,127,127,.35);border-radius:12px;padding:.8rem' });
          c.append(el('div', { style: 'font-size:.8rem;opacity:.75;text-transform:uppercase;letter-spacing:.05em' }, label),
            el('div', { style: 'font-size:1.5rem;font-weight:700;margin:.15rem 0' }, value),
            el('div', { style: 'font-size:.85rem;opacity:.8' }, sub));
          return c;
        };
        const graded = rows.filter((r) => pct(r.marks, r.total) != null);
        const anyCredits = graded.some((r) => r.credits > 0);
        const wAvg = graded.length ? gsWeighted(graded.map((r) => ({
          credits: anyCredits ? (r.credits || 0) : 1,
          points: gsForMarks(pct(r.marks, r.total)).points }))) : null;
        summary.append(
          card('Overall marks', overall == null ? '—' : overall.toFixed(2) + '%', got + ' / ' + tot + ' marks'),
          card('Grade points (scale-based)', !wAvg || wAvg.value == null ? '—' : wAvg.value.toFixed(2) + ' / ' + gsMaxPoints(),
            anyCredits ? 'Credit-weighted on your selected grading scale (' + wAvg.credits + ' credits)'
              : 'Equal weight per subject on your selected grading scale — add credits for a credit-weighted result'),
          card('Attendance', attPct == null ? '—' : attPct.toFixed(1) + '%', held ? att + ' / ' + held + ' classes' : 'No attendance data'),
          card('Subjects', String(rows.length), rows.filter((r) => pct(r.attended, r.held) != null && pct(r.attended, r.held) < 75).length + ' below 75% attendance'));
        board.append(summary);
        rows.forEach((r, i) => {
          const mp = pct(r.marks, r.total), ap = pct(r.attended, r.held);
          const box = el('div', { style: 'border:1px solid rgba(127,127,127,.35);border-radius:12px;padding:.8rem;margin:.6rem 0' });
          const head = el('div', { style: 'display:flex;justify-content:space-between;gap:1rem;align-items:center' });
          head.append(el('strong', {}, r.subject + (mp != null ? ' — grade ' + gsForMarks(mp).name + ' · ' + gsForMarks(mp).points.toFixed(2) + ' pts' + (r.credits ? ' · ' + r.credits + ' credits' : '') : '')),
            el('button', { type: 'button', onclick: () => { rows.splice(i, 1); save(); render(); } }, 'Delete'));
          box.append(head);
          if (mp != null) box.append(bar('Marks ' + r.marks + '/' + r.total, mp, mp < 40));
          if (ap != null) {
            box.append(bar('Attendance ' + r.attended + '/' + r.held, ap, ap < 75));
            if (ap < 75) {
              const need = Math.ceil((0.75 * r.held - r.attended) / 0.25);
              box.append(el('p', { style: 'color:#c0392b;font-weight:600;margin:.3rem 0 0' },
                'Below 75% — attend the next ' + need + ' class(es) in a row to reach 75%.'));
            } else {
              const canMiss = Math.floor(r.attended / 0.75 - r.held);
              box.append(el('p', { style: 'margin:.3rem 0 0;opacity:.85' },
                'Safe — you can miss ' + Math.max(0, canMiss) + ' more class(es) and stay at or above 75%.'));
            }
          }
          board.append(box);
        });
      };
      const cleanNum = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; };
      const addRows = (list, source) => {
        const good = list.filter((r) => r.subject && (r.total > 0 || r.held > 0));
        if (!good.length) { out.textContent = 'Could not read any subject rows from that ' + source + '. Check the format below and try again.'; return; }
        rows = rows.concat(good); save(); render();
        out.textContent = 'Imported ' + good.length + ' subject(s) from ' + source + '. Saved on this device only — nothing was uploaded.';
      };
      const parseTable = (grid) => {
        const rowsIn = grid.filter((r) => r && r.some((c) => String(c == null ? '' : c).trim() !== ''));
        if (!rowsIn.length) return [];
        const head = rowsIn[0].map((c) => String(c == null ? '' : c).toLowerCase());
        const find = (words) => head.findIndex((h) => words.some((w) => h.includes(w)));
        const idx = {
          subject: find(['subject', 'course', 'paper', 'name']),
          marks: find(['marks obtained', 'obtained', 'scored', 'marks', 'score']),
          total: find(['total marks', 'maximum', 'max marks', 'out of', 'total']),
          attended: find(['attended', 'present']),
          held: find(['held', 'conducted', 'total classes', 'classes']),
          credits: find(['credit']),
        };
        const hasHeader = idx.subject >= 0 || idx.marks >= 0 || idx.attended >= 0;
        const body = hasHeader ? rowsIn.slice(1) : rowsIn;
        const pick = (r, key, pos) => cleanNum(r[hasHeader && idx[key] >= 0 ? idx[key] : pos]);
        return body.map((r) => ({
          subject: String(r[hasHeader && idx.subject >= 0 ? idx.subject : 0] == null ? '' : r[hasHeader && idx.subject >= 0 ? idx.subject : 0]).trim(),
          marks: pick(r, 'marks', 1), total: pick(r, 'total', 2),
          attended: pick(r, 'attended', 3), held: pick(r, 'held', 4), credits: pick(r, 'credits', 5),
        }));
      };
      const parseText = (text) => text.trim().split(/\r?\n/).map((line) =>
        line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim().replace(/^"|"$/g, '')));
      const file = el('input', { type: 'file', accept: '.csv,.xlsx,.xls,.tsv,.txt' });
      file.addEventListener('change', async () => {
        const f = file.files[0]; if (!f) return;
        try {
          if (/\.xlsx?$/i.test(f.name)) {
            out.textContent = 'Reading Excel file on your device…';
            if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
            const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            addRows(parseTable(window.XLSX.utils.sheet_to_json(sheet, { header: 1 })), 'Excel file');
          } else {
            addRows(parseTable(parseText(await f.text())), 'file');
          }
        } catch (e) { out.textContent = 'Could not read that file: ' + e.message; }
        file.value = '';
      });
      const paste = el('textarea', { rows: '5', placeholder: 'Paste a table here, one subject per line:\nSubject, Marks, Total, Attended, Held\nMathematics, 82, 100, 34, 40\nPhysics, 41, 50, 28, 40' });
      const subject = el('input', { placeholder: 'Subject name' });
      const marks = el('input', { type: 'number', placeholder: 'Marks obtained' });
      const total = el('input', { type: 'number', placeholder: 'Total marks', value: '100' });
      const attended = el('input', { type: 'number', placeholder: 'Classes attended' });
      const held = el('input', { type: 'number', placeholder: 'Classes held' });
      const creditsIn = el('input', { type: 'number', min: '0', max: '5', step: 'any', placeholder: 'Credits (1–5, optional)' });
      b.append(gsSetupUI(render),
        el('p', {}, 'Works for any university or school. Download your marks or attendance file from your portal and import it here — no UID, no password, no account. Your data never leaves this device.'),
        el('label', {}, 'Import CSV or Excel file from your portal'), file,
        el('label', {}, 'Or paste a table'), paste,
        el('button', { class: 'primary', type: 'button', onclick: () => addRows(parseTable(parseText(paste.value)), 'pasted table') }, 'Import pasted table'),
        el('h3', {}, 'Add a subject manually'),
        el('label', {}, 'Subject'), subject,
        el('label', {}, 'Marks obtained'), marks,
        el('label', {}, 'Total marks'), total,
        el('label', {}, 'Classes attended'), attended,
        el('label', {}, 'Classes held'), held,
        el('label', {}, 'Credits (optional, for credit-weighted grade points)'), creditsIn,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!subject.value.trim() || !(num(total.value) > 0 || num(held.value) > 0)) { out.textContent = 'Enter a subject and total marks or classes held.'; return; }
          rows.push({ subject: subject.value.trim(), marks: num(marks.value), total: num(total.value), attended: num(attended.value), held: num(held.value), credits: Math.max(0, Math.min(5, num(creditsIn.value))) });
          save(); render(); out.textContent = 'Added. Saved on this device only.';
        } }, 'Add subject'),
        el('button', { type: 'button', onclick: () => {
          rows = [
            { subject: 'Mathematics', marks: 82, total: 100, attended: 34, held: 40, credits: 4 },
            { subject: 'Physics', marks: 41, total: 50, attended: 28, held: 40, credits: 3 },
            { subject: 'Programming', marks: 91, total: 100, attended: 38, held: 42, credits: 4 },
          ];
          save(); render(); out.textContent = 'Sample data loaded. Delete it or clear all when you add your own.';
        } }, 'Load sample'),
        el('button', { type: 'button', onclick: () => {
          const csv = 'Subject,Marks,Total,Marks %,Grade,Grade points,Credits,Attended,Held,Attendance %\n' + rows.map((r) => {
            const mp2 = pct(r.marks, r.total), g = mp2 == null ? null : gsForMarks(mp2);
            return [r.subject, r.marks, r.total, mp2 == null ? '' : mp2.toFixed(2), g ? g.name : '', g ? g.points.toFixed(2) : '', r.credits || '',
             r.attended, r.held, pct(r.attended, r.held) == null ? '' : pct(r.attended, r.held).toFixed(2)].join(','); }).join('\n');
          download(new Blob([csv], { type: 'text/csv' }), 'student-dashboard.csv');
        } }, 'Export CSV'),
        el('button', { type: 'button', onclick: () => window.print() }, 'Print'),
        el('button', { type: 'button', onclick: () => { rows = []; save(); render(); out.textContent = 'All dashboard data cleared from this device.'; } }, 'Clear all'),
        out, board);
      render();
    } },
  { id: 'pomodoro', cat: 'Education', name: 'Pomodoro Study Timer', desc: '25-minute focus sessions with short breaks.', page: 'pomodoro-timer', run: (b) => {
      const mins = el('input', { type: 'number', value: '25', min: '1', max: '120' });
      const out = el('output', {}, 'Set your focus time and start.');
      let timer = null, left = 0;
      const show = () => { out.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' remaining'; };
      b.append(el('label', {}, 'Focus minutes'), mins,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          clearInterval(timer); left = Math.max(1, num(mins.value, 25)) * 60; show();
          timer = setInterval(() => { left--; if (left <= 0) { clearInterval(timer); out.textContent = 'Time up — take a 5-minute break.'; try { new AudioContext().createOscillator().start(); } catch {} } else show(); }, 1000);
        } }, 'Start'),
        el('button', { type: 'button', onclick: () => { clearInterval(timer); out.textContent = 'Stopped.'; } }, 'Stop'), out);
    } },
];
TOOLS.push(...EDU);
for (const t of EDU) SLUGS[t.id] = t.page;


// ---------- batch 3 tools ----------
const BATCH3 = [
  { id: 'delete-pdf-pages', cat: 'PDF', name: 'Delete PDF Pages', desc: 'Remove selected pages from a PDF and download the rest.', page: 'delete-pdf-pages', run: (b) => {
      const f = el('input', { type: 'file', accept: '.pdf,application/pdf' });
      const pages = el('input', { placeholder: 'Pages to delete, e.g. 2, 5-7' });
      const out = el('output', {}, 'Pick a PDF, then type the page numbers to remove.');
      b.append(el('label', {}, 'PDF file'), f, el('label', {}, 'Pages to delete'), pages,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const file = f.files[0];
          if (!file) { out.textContent = 'Please pick a PDF first.'; return; }
          out.textContent = 'Working on your PDF…';
          try {
            const { PDFDocument } = await import('https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.esm.js');
            const src = await PDFDocument.load(await file.arrayBuffer());
            const total = src.getPageCount();
            const drop = new Set();
            for (const part of pages.value.split(',')) {
              const m = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
              if (m) { for (let i = +m[1]; i <= +m[2]; i++) drop.add(i); }
              else if (/^\d+$/.test(part.trim())) drop.add(+part.trim());
              else if (part.trim()) throw new Error('Could not understand "' + part.trim() + '". Use numbers and ranges like 2, 5-7.');
            }
            const keep = [];
            for (let i = 1; i <= total; i++) if (!drop.has(i)) keep.push(i - 1);
            if (!drop.size) throw new Error('Type at least one page number to delete.');
            if (!keep.length) throw new Error('That would delete every page — keep at least one.');
            const doc = await PDFDocument.create();
            const copied = await doc.copyPages(src, keep);
            copied.forEach((p) => doc.addPage(p));
            download(new Blob([await doc.save()], { type: 'application/pdf' }), file.name.replace(/\.pdf$/i, '') + '-trimmed.pdf');
            out.textContent = `Done — removed ${total - keep.length} of ${total} pages. The new PDF has downloaded.`;
          } catch (e) { out.textContent = 'Could not process that PDF: ' + e.message; }
        } }, 'Delete pages & download'), out);
    } },
  { id: 'pdf-metadata', cat: 'PDF', name: 'PDF Metadata Editor', desc: 'View and edit a PDF title, author, subject and keywords.', page: 'pdf-metadata-editor', run: (b) => {
      const f = el('input', { type: 'file', accept: '.pdf,application/pdf' });
      const fields = {};
      const out = el('output', {}, 'Pick a PDF to see its metadata.');
      let doc = null, fileName = 'document.pdf';
      b.append(el('label', {}, 'PDF file'), f);
      for (const [key, label] of [['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'], ['keywords', 'Keywords (comma separated)']]) {
        fields[key] = el('input', { placeholder: label });
        b.append(el('label', {}, label), fields[key]);
      }
      f.addEventListener('change', async () => {
        const file = f.files[0]; if (!file) return;
        fileName = file.name;
        try {
          const { PDFDocument } = await import('https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.esm.js');
          doc = await PDFDocument.load(await file.arrayBuffer());
          fields.title.value = doc.getTitle() || '';
          fields.author.value = doc.getAuthor() || '';
          fields.subject.value = doc.getSubject() || '';
          fields.keywords.value = (doc.getKeywords() || []).join(', ');
          out.textContent = `${file.name}: ${doc.getPageCount()} page(s). Creator: ${doc.getCreator() || '—'} · Producer: ${doc.getProducer() || '—'}. Edit the fields and save.`;
        } catch (e) { doc = null; out.textContent = 'Could not read that PDF: ' + e.message; }
      });
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!doc) { out.textContent = 'Pick a PDF first so its metadata can load.'; return; }
        doc.setTitle(fields.title.value); doc.setAuthor(fields.author.value);
        doc.setSubject(fields.subject.value);
        doc.setKeywords(fields.keywords.value.split(',').map((s) => s.trim()).filter(Boolean));
        download(new Blob([await doc.save()], { type: 'application/pdf' }), fileName.replace(/\.pdf$/i, '') + '-metadata.pdf');
        out.textContent = 'Done — the updated PDF has downloaded. Your original file is unchanged.';
      } }, 'Save metadata & download'), out);
    } },
  { id: 'image-cropper', cat: 'Images', name: 'Image Cropper', desc: 'Crop an image by choosing the area with sliders.', page: 'image-cropper', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const img = el('img', { class: 'preview', alt: '' });
      const out = el('output', {}, 'Pick an image, then set the crop area.');
      const sliders = {};
      let bmp = null;
      for (const [key, label, val] of [['left', 'Left edge %', 10], ['top', 'Top edge %', 10], ['width', 'Width %', 80], ['height', 'Height %', 80]]) {
        sliders[key] = el('input', { type: 'range', min: '0', max: '100', value: String(val) });
        b.append(el('label', {}, label), sliders[key]);
      }
      const show = () => {
        if (!bmp) return;
        const l = +sliders.left.value, t = +sliders.top.value;
        const w = Math.min(+sliders.width.value, 100 - l), h = Math.min(+sliders.height.value, 100 - t);
        out.textContent = `Crop: starts at ${l}%, ${t}% · size ${Math.round(bmp.width * w / 100)}×${Math.round(bmp.height * h / 100)}px of ${bmp.width}×${bmp.height}px`;
      };
      for (const s of Object.values(sliders)) s.oninput = show;
      f.addEventListener('change', async () => {
        if (!f.files[0]) return;
        bmp = await createImageBitmap(f.files[0]);
        img.src = URL.createObjectURL(f.files[0]); show();
      });
      b.append(el('label', {}, 'Image'), f, img,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!bmp) { out.textContent = 'Please pick an image first.'; return; }
          const l = +sliders.left.value, t = +sliders.top.value;
          const w = Math.max(1, Math.round(bmp.width * Math.min(+sliders.width.value, 100 - l) / 100));
          const h = Math.max(1, Math.round(bmp.height * Math.min(+sliders.height.value, 100 - t) / 100));
          const canvas = el('canvas', { width: w, height: h });
          canvas.getContext('2d').drawImage(bmp, bmp.width * l / 100, bmp.height * t / 100, w, h, 0, 0, w, h);
          canvas.toBlob((blob) => { download(blob, 'cropped.png'); out.textContent = `Done — cropped to ${w}×${h}px and downloaded as PNG.`; }, 'image/png');
        } }, 'Crop & download'), out);
    } },
  { id: 'image-rotate-flip', cat: 'Images', name: 'Rotate & Flip Image', desc: 'Rotate an image 90° or flip it horizontally or vertically.', page: 'image-rotate-flip', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const img = el('img', { class: 'preview', alt: '' });
      const out = el('output', {}, 'Pick an image to rotate or flip.');
      let bmp = null, angle = 0, flipH = 1, flipV = 1;
      const render = () => {
        if (!bmp) return;
        const swap = angle % 180 !== 0;
        const canvas = el('canvas', { width: swap ? bmp.height : bmp.width, height: swap ? bmp.width : bmp.height });
        const ctx = canvas.getContext('2d');
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(angle * Math.PI / 180); ctx.scale(flipH, flipV);
        ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
        img.src = canvas.toDataURL('image/png');
        out.textContent = `Rotation ${angle}°${flipH < 0 ? ' · flipped horizontally' : ''}${flipV < 0 ? ' · flipped vertically' : ''} · ${canvas.width}×${canvas.height}px`;
        return canvas;
      };
      f.addEventListener('change', async () => { if (f.files[0]) { bmp = await createImageBitmap(f.files[0]); angle = 0; flipH = 1; flipV = 1; render(); } });
      const row = el('div', { class: 'row' });
      for (const [label, fn] of [['Rotate left', () => angle = (angle + 270) % 360], ['Rotate right', () => angle = (angle + 90) % 360],
        ['Flip horizontal', () => flipH *= -1], ['Flip vertical', () => flipV *= -1], ['Reset', () => { angle = 0; flipH = 1; flipV = 1; }]]) {
        row.append(el('button', { type: 'button', onclick: () => { if (bmp) { fn(); render(); } } }, label));
      }
      b.append(el('label', {}, 'Image'), f, row, img,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!bmp) { out.textContent = 'Please pick an image first.'; return; }
          render().toBlob((blob) => download(blob, 'rotated.png'), 'image/png');
        } }, 'Download PNG'), out);
    } },
  { id: 'image-filters', cat: 'Images', name: 'Image Filters', desc: 'Grayscale, sepia, brightness, contrast and blur filters.', page: 'image-filters', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const img = el('img', { class: 'preview', alt: '' });
      const out = el('output', {}, 'Pick an image, then move the sliders.');
      let bmp = null;
      const sliders = {};
      for (const [key, label, min, max, val] of [['brightness', 'Brightness %', 0, 200, 100], ['contrast', 'Contrast %', 0, 200, 100],
        ['saturate', 'Saturation %', 0, 200, 100], ['grayscale', 'Grayscale %', 0, 100, 0], ['sepia', 'Sepia %', 0, 100, 0], ['blur', 'Blur (px)', 0, 10, 0]]) {
        sliders[key] = el('input', { type: 'range', min: String(min), max: String(max), value: String(val) });
        b.append(el('label', {}, label), sliders[key]);
      }
      const render = () => {
        if (!bmp) return null;
        const canvas = el('canvas', { width: bmp.width, height: bmp.height });
        const ctx = canvas.getContext('2d');
        ctx.filter = `brightness(${sliders.brightness.value}%) contrast(${sliders.contrast.value}%) saturate(${sliders.saturate.value}%) grayscale(${sliders.grayscale.value}%) sepia(${sliders.sepia.value}%) blur(${sliders.blur.value}px)`;
        ctx.drawImage(bmp, 0, 0);
        img.src = canvas.toDataURL('image/png');
        return canvas;
      };
      for (const s of Object.values(sliders)) s.oninput = render;
      f.addEventListener('change', async () => { if (f.files[0]) { bmp = await createImageBitmap(f.files[0]); render(); out.textContent = 'Adjust the sliders, then download.'; } });
      b.append(el('label', {}, 'Image'), f, img,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!bmp) { out.textContent = 'Please pick an image first.'; return; }
          render().toBlob((blob) => { download(blob, 'filtered.png'); out.textContent = 'Done — filtered image downloaded as PNG.'; }, 'image/png');
        } }, 'Download PNG'), out);
    } },
  { id: 'favicon-generator', cat: 'Images', name: 'Favicon Generator', desc: 'Make favicon PNGs and a .ico from an image or a letter.', page: 'favicon-generator', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const letter = el('input', { maxlength: '2', placeholder: 'Or type 1–2 letters, e.g. Y' });
      const color = el('input', { type: 'color', value: '#0f5257' });
      const out = el('output', {}, 'Pick a square image, or type a letter and pick a colour.');
      let bmp = null;
      f.addEventListener('change', async () => { if (f.files[0]) { bmp = await createImageBitmap(f.files[0]); out.textContent = 'Image ready — choose a size to download.'; } });
      const makePng = (size) => new Promise((res) => {
        const canvas = el('canvas', { width: size, height: size });
        const ctx = canvas.getContext('2d');
        if (bmp) {
          const side = Math.min(bmp.width, bmp.height);
          ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
        } else {
          ctx.fillStyle = color.value; ctx.fillRect(0, 0, size, size);
          ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `bold ${Math.round(size * 0.55)}px system-ui, sans-serif`;
          ctx.fillText((letter.value.trim() || 'Y').toUpperCase(), size / 2, size / 2 + size * 0.03);
        }
        canvas.toBlob(res, 'image/png');
      });
      const row = el('div', { class: 'row' });
      for (const size of [16, 32, 48, 180, 512]) {
        row.append(el('button', { type: 'button', onclick: async () => {
          download(await makePng(size), `favicon-${size}x${size}.png`);
          out.textContent = `Downloaded favicon-${size}x${size}.png`;
        } }, size + '×' + size + ' PNG'));
      }
      b.append(el('label', {}, 'Image (square works best)'), f, el('label', {}, 'Letter'), letter,
        el('label', {}, 'Background colour'), color, row,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const png = new Uint8Array(await (await makePng(32)).arrayBuffer());
          const ico = new Uint8Array(22 + png.length);
          const view = new DataView(ico.buffer);
          view.setUint16(2, 1, true); view.setUint16(4, 1, true);
          ico[6] = 32; ico[7] = 32; view.setUint16(10, 1, true); view.setUint16(12, 32, true);
          view.setUint32(14, png.length, true); view.setUint32(18, 22, true);
          ico.set(png, 22);
          download(new Blob([ico], { type: 'image/x-icon' }), 'favicon.ico');
          out.textContent = 'Downloaded favicon.ico (32×32). Put it in your site root or link it in your HTML head.';
        } }, 'Download favicon.ico'), out);
    } },
  { id: 'meme-generator', cat: 'Creator', name: 'Meme Generator', desc: 'Add bold top and bottom text to any image.', page: 'meme-generator', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const top = el('input', { placeholder: 'Top text' });
      const bottom = el('input', { placeholder: 'Bottom text' });
      const size = el('input', { type: 'range', min: '4', max: '14', value: '8' });
      const img = el('img', { class: 'preview', alt: '' });
      const out = el('output', {}, 'Pick an image and type your caption.');
      let bmp = null;
      const render = () => {
        if (!bmp) return null;
        const canvas = el('canvas', { width: bmp.width, height: bmp.height });
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        const px = Math.round(bmp.width * (+size.value) / 100);
        ctx.font = `bold ${px}px Impact, "Arial Black", sans-serif`;
        ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#000000'; ctx.lineWidth = Math.max(2, px / 12);
        const draw = (text, y) => { const t = text.toUpperCase(); ctx.strokeText(t, bmp.width / 2, y); ctx.fillText(t, bmp.width / 2, y); };
        if (top.value.trim()) draw(top.value, px * 1.1);
        if (bottom.value.trim()) draw(bottom.value, bmp.height - px * 0.35);
        img.src = canvas.toDataURL('image/png');
        return canvas;
      };
      for (const i of [top, bottom, size]) i.oninput = render;
      f.addEventListener('change', async () => { if (f.files[0]) { bmp = await createImageBitmap(f.files[0]); render(); } });
      b.append(el('label', {}, 'Image'), f, el('label', {}, 'Top text'), top, el('label', {}, 'Bottom text'), bottom,
        el('label', {}, 'Text size'), size, img,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!bmp) { out.textContent = 'Please pick an image first.'; return; }
          render().toBlob((blob) => { download(blob, 'meme.png'); out.textContent = 'Done — meme downloaded as PNG.'; }, 'image/png');
        } }, 'Download meme'), out);
    } },
  { id: 'css-minifier', cat: 'Developer', name: 'CSS Minifier', desc: 'Remove comments and extra spaces from CSS.', page: 'css-minifier', run: (b) => {
      textTool(b, 'Paste your CSS here…', 'Minify CSS', (s) => {
        if (!s.trim()) throw new Error('Paste some CSS first.');
        const out = s.replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\s+/g, ' ')
          .replace(/\s*([{}:;,>+~])\s*/g, '$1')
          .replace(/;}/g, '}').trim();
        return out + `\n\n/* ${s.length} → ${out.length} characters (${Math.round((1 - out.length / s.length) * 100)}% smaller) */`;
      });
    } },
  { id: 'html-minifier', cat: 'Developer', name: 'HTML Minifier', desc: 'Shrink HTML by removing comments and extra whitespace.', page: 'html-minifier', run: (b) => {
      textTool(b, 'Paste your HTML here…', 'Minify HTML', (s) => {
        if (!s.trim()) throw new Error('Paste some HTML first.');
        const keep = [];
        let out = s.replace(/<(pre|textarea|script|style)[\s\S]*?<\/\1>/gi, (m) => { keep.push(m); return '\u0000' + (keep.length - 1) + '\u0000'; });
        out = out.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
        out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
        return out + `\n<!-- ${s.length} → ${out.length} characters (${Math.round((1 - out.length / s.length) * 100)}% smaller) -->`;
      });
    } },
  { id: 'sql-formatter', cat: 'Developer', name: 'SQL Formatter', desc: 'Format a SQL query with keywords on their own lines.', page: 'sql-formatter', run: (b) => {
      textTool(b, 'select id,name from users where age>18 order by name', 'Format SQL', (s) => {
        if (!s.trim()) throw new Error('Paste a SQL query first.');
        let out = ' ' + s.replace(/\s+/g, ' ').trim() + ' ';
        for (const kw of ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'HAVING', 'ORDER BY', 'LIMIT', 'OFFSET', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'JOIN', 'UNION ALL', 'UNION']) {
          out = out.replace(new RegExp('\\s' + kw.replace(/ /g, '\\s+') + '\\s', 'gi'), '\n' + kw + ' ');
        }
        out = out.replace(/\s+(AND|OR|ON)\s+/gi, (_, k) => '\n  ' + k.toUpperCase() + ' ');
        return out.trim().replace(/,\s*/g, ',\n  ');
      });
    } },
  { id: 'xml-formatter', cat: 'Developer', name: 'XML Formatter', desc: 'Pretty-print and check XML with proper indentation.', page: 'xml-formatter', run: (b) => {
      textTool(b, '<note><to>Asha</to><body>Hello</body></note>', 'Format XML', (s) => {
        if (!s.trim()) throw new Error('Paste some XML first.');
        const doc = new DOMParser().parseFromString(s, 'text/xml');
        if (!doc.documentElement || doc.querySelector('parsererror')) throw new Error('That XML is not well-formed. Check for unclosed tags.');
        const lines = [];
        const walk = (node, depth) => {
          const pad = '  '.repeat(depth);
          if (node.nodeType === 3) { const t = node.textContent.trim(); if (t) lines.push(pad + t); return; }
          if (node.nodeType !== 1) return;
          const attrs = [...node.attributes].map((a) => ` ${a.name}="${a.value}"`).join('');
          const kids = [...node.childNodes].filter((c) => c.nodeType === 1 || c.textContent.trim());
          if (!kids.length) { lines.push(`${pad}<${node.tagName}${attrs} />`); return; }
          if (kids.length === 1 && kids[0].nodeType === 3) { lines.push(`${pad}<${node.tagName}${attrs}>${kids[0].textContent.trim()}</${node.tagName}>`); return; }
          lines.push(`${pad}<${node.tagName}${attrs}>`);
          kids.forEach((c) => walk(c, depth + 1));
          lines.push(`${pad}</${node.tagName}>`);
        };
        walk(doc.documentElement, 0);
        return lines.join('\n');
      });
    } },
  { id: 'json-to-yaml', cat: 'Developer', name: 'JSON to YAML Converter', desc: 'Convert JSON into clean, readable YAML.', page: 'json-to-yaml', run: (b) => {
      textTool(b, '{"name":"YourTool","free":true,"tools":["merge","split"]}', 'Convert to YAML', (s) => {
        let data;
        try { data = JSON.parse(s); } catch (e) { throw new Error('That is not valid JSON: ' + e.message); }
        const scalar = (v) => v === null ? 'null' : typeof v === 'string'
          ? (/[:#\-?\[\]{}&*!|>'"%@`,]/.test(v) || v.trim() !== v || v === '' ? JSON.stringify(v) : v) : String(v);
        const emit = (v, indent) => {
          const pad = '  '.repeat(indent);
          if (Array.isArray(v)) {
            if (!v.length) return pad + '[]';
            return v.map((item) => (item && typeof item === 'object')
              ? pad + '-\n' + emit(item, indent + 1)
              : pad + '- ' + scalar(item)).join('\n');
          }
          if (v && typeof v === 'object') {
            const keys = Object.keys(v);
            if (!keys.length) return pad + '{}';
            return keys.map((k) => (v[k] && typeof v[k] === 'object' && Object.keys(v[k]).length)
              ? pad + k + ':\n' + emit(v[k], indent + 1)
              : pad + k + ': ' + (Array.isArray(v[k]) ? '[]' : v[k] && typeof v[k] === 'object' ? '{}' : scalar(v[k]))).join('\n');
          }
          return pad + scalar(v);
        };
        return emit(data, 0);
      });
    } },
  { id: 'yaml-to-json', cat: 'Developer', name: 'YAML to JSON Converter', desc: 'Convert simple YAML maps and lists into JSON.', page: 'yaml-to-json', run: (b) => {
      textTool(b, 'name: YourTool\nfree: true\ntools:\n  - merge\n  - split', 'Convert to JSON', (s) => {
        if (!s.trim()) throw new Error('Paste some YAML first.');
        const rows = s.split(/\r?\n/).map((l) => l.replace(/\s+#.*$/, '')).filter((l) => l.trim() && !l.trim().startsWith('#'))
          .map((l) => ({ indent: l.match(/^ */)[0].length, text: l.trim() }));
        let i = 0;
        const scalar = (v) => {
          if (v === 'true') return true; if (v === 'false') return false;
          if (v === 'null' || v === '~' || v === '') return null;
          if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
          if (/^".*"$/.test(v) || /^'.*'$/.test(v)) return v.slice(1, -1);
          if (v.startsWith('[') && v.endsWith(']')) return v.slice(1, -1).split(',').map((x) => scalar(x.trim())).filter((x) => x !== null || v.length > 2);
          return v;
        };
        const parse = (indent) => {
          if (i >= rows.length) return null;
          if (rows[i].text.startsWith('- ')) {
            const arr = [];
            while (i < rows.length && rows[i].indent === indent && rows[i].text.startsWith('- ')) {
              const rest = rows[i].text.slice(2);
              if (/^[^:]+:\s/.test(rest) || /^[^:]+:$/.test(rest)) {
                rows[i] = { indent: indent + 2, text: rest };
                arr.push(parse(indent + 2));
              } else { arr.push(scalar(rest)); i++; }
            }
            return arr;
          }
          const obj = {};
          while (i < rows.length && rows[i].indent === indent && !rows[i].text.startsWith('- ')) {
            const m = rows[i].text.match(/^([^:]+):\s?(.*)$/);
            if (!m) throw new Error('Could not read line: "' + rows[i].text + '". This converter handles simple maps and lists.');
            i++;
            if (m[2] === '' && i < rows.length && rows[i].indent > indent) obj[m[1].trim()] = parse(rows[i].indent);
            else obj[m[1].trim()] = scalar(m[2]);
          }
          return obj;
        };
        return JSON.stringify(parse(rows[0].indent), null, 2);
      });
    } },
  { id: 'diff-checker', cat: 'Developer', name: 'Text Diff Checker', desc: 'Compare two texts line by line and see what changed.', page: 'diff-checker', run: (b) => {
      const a = el('textarea', { rows: '7', placeholder: 'Original text…' });
      const c = el('textarea', { rows: '7', placeholder: 'Changed text…' });
      const out = el('output', {}, 'Paste both versions, then compare.');
      b.append(el('label', {}, 'Original'), a, el('label', {}, 'Changed'), c,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const A = a.value.split('\n'), B = c.value.split('\n');
          if (A.length > 1500 || B.length > 1500) { out.textContent = 'Please keep each side under 1,500 lines.'; return; }
          const dp = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
          for (let x = A.length - 1; x >= 0; x--) for (let y = B.length - 1; y >= 0; y--)
            dp[x][y] = A[x] === B[y] ? dp[x + 1][y + 1] + 1 : Math.max(dp[x + 1][y], dp[x][y + 1]);
          const lines = []; let x = 0, y = 0, added = 0, removed = 0;
          while (x < A.length && y < B.length) {
            if (A[x] === B[y]) { lines.push('  ' + A[x]); x++; y++; }
            else if (dp[x + 1][y] >= dp[x][y + 1]) { lines.push('- ' + A[x]); x++; removed++; }
            else { lines.push('+ ' + B[y]); y++; added++; }
          }
          while (x < A.length) { lines.push('- ' + A[x++]); removed++; }
          while (y < B.length) { lines.push('+ ' + B[y++]); added++; }
          out.textContent = `${added} line(s) added, ${removed} removed\n\n` + lines.join('\n');
        } }, 'Compare'), out, copyBtn(() => out.textContent));
    } },
  { id: 'text-to-speech', cat: 'Text', name: 'Text to Speech', desc: 'Listen to any text read aloud by your browser.', page: 'text-to-speech', run: (b) => {
      const t = el('textarea', { rows: '6', placeholder: 'Type or paste text to hear it read aloud…' });
      const voice = el('select', {});
      const rate = el('input', { type: 'range', min: '50', max: '200', value: '100' });
      const out = el('output', {}, 'Voices come from your device — nothing is sent anywhere.');
      const fillVoices = () => {
        voice.textContent = '';
        for (const v of speechSynthesis.getVoices()) voice.append(el('option', { value: v.name }, `${v.name} (${v.lang})`));
        if (!voice.children.length) voice.append(el('option', { value: '' }, 'Default voice'));
      };
      if ('speechSynthesis' in window) { fillVoices(); speechSynthesis.onvoiceschanged = fillVoices; }
      else out.textContent = 'Sorry, this browser does not support text to speech.';
      b.append(t, el('label', {}, 'Voice'), voice, el('label', {}, 'Speed'), rate,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!t.value.trim()) { out.textContent = 'Type some text first.'; return; }
          speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(t.value);
          u.rate = (+rate.value) / 100;
          const chosen = speechSynthesis.getVoices().find((v) => v.name === voice.value);
          if (chosen) u.voice = chosen;
          speechSynthesis.speak(u);
          out.textContent = 'Reading aloud…';
        } }, 'Speak'),
        el('button', { type: 'button', onclick: () => { speechSynthesis.cancel(); out.textContent = 'Stopped.'; } }, 'Stop'), out);
    } },
  { id: 'speech-to-text', cat: 'Text', name: 'Speech to Text', desc: 'Dictate with your microphone and get typed text.', page: 'speech-to-text', run: (b) => {
      const out = el('output', {}, 'Press Start and speak. Your browser may ask for microphone permission.');
      const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
      let rec = null, finalText = '';
      if (!Rec) out.textContent = 'Sorry, this browser does not support speech recognition. Chrome and Edge on desktop work best.';
      b.append(
        el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!Rec) return;
          rec = new Rec();
          rec.lang = navigator.language || 'en-IN';
          rec.interimResults = true; rec.continuous = true;
          rec.onresult = (e) => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
              if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' ';
              else interim += e.results[i][0].transcript;
            }
            out.textContent = (finalText + interim).trim() || 'Listening…';
          };
          rec.onerror = (e) => { out.textContent = 'Microphone error: ' + e.error + '. Check permission and try again.'; };
          rec.start(); out.textContent = 'Listening… speak now.';
        } }, 'Start dictating'),
        el('button', { type: 'button', onclick: () => { if (rec) rec.stop(); } }, 'Stop'),
        out, copyBtn(() => finalText.trim()));
    } },
  { id: 'typing-speed', cat: 'Education', name: 'Typing Speed Test', desc: 'Measure your typing speed in words per minute.', page: 'typing-speed-test', run: (b) => {
      const prompts = [
        'The quick brown fox jumps over the lazy dog near the river bank.',
        'Practice every day and your typing speed will grow steadily over time.',
        'Good tools save time because they work right where you already are.',
      ];
      let prompt = prompts[Math.floor(Math.random() * prompts.length)];
      const show = el('output', {}, prompt);
      const t = el('textarea', { rows: '4', placeholder: 'Start typing the sentence above…' });
      const out = el('output', {}, 'The timer starts with your first keystroke.');
      let start = null;
      t.oninput = () => {
        if (!start && t.value.length) start = Date.now();
        if (!start) return;
        const mins = (Date.now() - start) / 60000;
        const typed = t.value;
        let correct = 0;
        for (let i = 0; i < typed.length; i++) if (typed[i] === prompt[i]) correct++;
        const wpm = mins > 0 ? Math.round((correct / 5) / mins) : 0;
        const acc = typed.length ? Math.round(correct / typed.length * 100) : 100;
        out.textContent = typed.length >= prompt.length
          ? `Finished! Speed: ${wpm} WPM · Accuracy: ${acc}% · Time: ${Math.round(mins * 60)} seconds`
          : `Speed so far: ${wpm} WPM · Accuracy: ${acc}% · ${typed.length}/${prompt.length} characters`;
      };
      b.append(show, t, out, el('button', { type: 'button', onclick: () => {
        prompt = prompts[Math.floor(Math.random() * prompts.length)];
        show.textContent = prompt; t.value = ''; start = null;
        out.textContent = 'The timer starts with your first keystroke.';
      } }, 'New sentence'));
    } },
  { id: 'compound-interest', cat: 'Calculators', name: 'Compound Interest Calculator', desc: 'Growth of a lump sum with compound interest.', page: 'compound-interest-calculator', run: (b) => {
      calcTool(b, [['p', 'Principal (₹)', 100000], ['r', 'Annual interest rate (%)', 8], ['y', 'Years', 10], ['n', 'Compounding per year (1, 4 or 12)', 1]],
        ({ p, r, y, n }) => {
          if (p <= 0 || y <= 0 || n <= 0) return 'Enter a principal, years and compounding frequency.';
          const amount = p * Math.pow(1 + r / 100 / n, n * y);
          return `Future value: ${inr(amount)}\nInterest earned: ${inr(amount - p)}\nPrincipal: ${inr(p)} over ${y} year(s) at ${r}%`;
        });
    } },
  { id: 'loan-amortization', cat: 'Calculators', name: 'Loan Amortization Calculator', desc: 'EMI plus a year-by-year principal and interest breakup.', page: 'loan-amortization-calculator', run: (b) => {
      calcTool(b, [['p', 'Loan amount (₹)', 500000], ['r', 'Annual interest rate (%)', 9], ['y', 'Tenure (years)', 5]],
        ({ p, r, y }) => {
          if (p <= 0 || y <= 0) return 'Enter a loan amount and tenure.';
          const n = Math.round(y * 12), m = r / 1200;
          const emi = m === 0 ? p / n : p * m * Math.pow(1 + m, n) / (Math.pow(1 + m, n) - 1);
          let bal = p; const rows = [];
          for (let yr = 1; yr <= Math.ceil(n / 12); yr++) {
            let ip = 0, pp = 0;
            for (let k = 0; k < 12 && bal > 0.01; k++) {
              const interest = bal * m, principal = Math.min(bal, emi - interest);
              ip += interest; pp += principal; bal -= principal;
            }
            rows.push(`Year ${yr}: principal ${inr(pp)} · interest ${inr(ip)} · balance ${inr(Math.max(0, bal))}`);
          }
          return `Monthly EMI: ${inr(emi)}\nTotal interest: ${inr(emi * n - p)} · Total payable: ${inr(emi * n)}\n\n` + rows.join('\n');
        });
    } },
  { id: 'income-tax-india', cat: 'Calculators', name: 'Income Tax Calculator (India)', desc: 'Estimate tax under the new and old regimes, FY 2025-26.', page: 'income-tax-calculator', run: (b) => {
      calcTool(b, [['income', 'Gross annual income (₹)', 1200000], ['ded', 'Old-regime deductions: 80C, HRA etc. (₹)', 150000]],
        ({ income, ded }) => {
          if (income <= 0) return 'Enter your gross annual income.';
          const slabTax = (taxable, slabs) => {
            let tax = 0, prev = 0;
            for (const [limit, rate] of slabs) {
              if (taxable > prev) tax += (Math.min(taxable, limit) - prev) * rate;
              prev = limit;
            }
            return tax;
          };
          const newTaxable = Math.max(0, income - 75000);
          let newTax = slabTax(newTaxable, [[400000, 0], [800000, .05], [1200000, .10], [1600000, .15], [2000000, .20], [2400000, .25], [Infinity, .30]]);
          if (newTaxable <= 1200000) newTax = Math.max(0, newTax - Math.min(newTax, 60000));
          newTax *= 1.04;
          const oldTaxable = Math.max(0, income - 50000 - Math.max(0, ded));
          let oldTax = slabTax(oldTaxable, [[250000, 0], [500000, .05], [1000000, .20], [Infinity, .30]]);
          if (oldTaxable <= 500000) oldTax = Math.max(0, oldTax - Math.min(oldTax, 12500));
          oldTax *= 1.04;
          return `New regime: taxable ${inr(newTaxable)} · tax ${inr(newTax)}\nOld regime: taxable ${inr(oldTaxable)} · tax ${inr(oldTax)}\n${newTax <= oldTax ? 'The new regime looks cheaper here.' : 'The old regime looks cheaper here.'}\n\nEstimate for FY 2025-26 including 4% cess and section 87A rebate. Excludes surcharge, special-rate income and marginal relief — confirm on the Income Tax portal before filing.`;
        });
    } },
  { id: 'ppf-calculator', cat: 'Calculators', name: 'PPF Calculator', desc: 'Public Provident Fund maturity and interest estimate.', page: 'ppf-calculator', run: (b) => {
      calcTool(b, [['y', 'Yearly deposit (₹)', 150000], ['years', 'Years (15 minimum, extendable)', 15], ['r', 'Interest rate (%)', 7.1]],
        ({ y, years, r }) => {
          if (y <= 0 || years <= 0) return 'Enter a yearly deposit and number of years.';
          let bal = 0;
          for (let i = 0; i < years; i++) bal = (bal + y) * (1 + r / 100);
          return `Maturity value: ${inr(bal)}\nTotal deposited: ${inr(y * years)}\nInterest earned: ${inr(bal - y * years)}\n\nAssumes one deposit at the start of each year. The PPF rate is set by the government and can change; 7.1% is the recent rate.`;
        });
    } },
  { id: 'hra-calculator', cat: 'Calculators', name: 'HRA Calculator', desc: 'House Rent Allowance exemption under the old regime.', page: 'hra-calculator', run: (b) => {
      calcTool(b, [['basic', 'Basic salary + DA per year (₹)', 600000], ['hra', 'HRA received per year (₹)', 240000], ['rent', 'Rent paid per year (₹)', 300000], ['metro', 'Metro city? (1 = yes, 0 = no)', 1]],
        ({ basic, hra, rent, metro }) => {
          if (basic <= 0) return 'Enter your basic salary.';
          const exempt = Math.max(0, Math.min(hra, rent - 0.10 * basic, (metro ? 0.50 : 0.40) * basic));
          return `HRA exemption: ${inr(exempt)} per year\nTaxable HRA: ${inr(Math.max(0, hra - exempt))}\n\nLeast of: actual HRA ${inr(hra)} · rent minus 10% of basic ${inr(Math.max(0, rent - 0.10 * basic))} · ${metro ? 50 : 40}% of basic ${inr((metro ? 0.50 : 0.40) * basic)}. Old regime only; keep rent receipts and your landlord's PAN if rent exceeds ₹1 lakh a year.`;
        });
    } },
  { id: 'tip-calculator', cat: 'Calculators', name: 'Tip Calculator', desc: 'Split a bill and tip fairly between friends.', page: 'tip-calculator', run: (b) => {
      calcTool(b, [['bill', 'Bill amount (₹)', 1200], ['tip', 'Tip (%)', 10], ['people', 'Number of people', 4]],
        ({ bill, tip, people }) => {
          if (bill <= 0 || people < 1) return 'Enter the bill and number of people.';
          const tipAmt = bill * tip / 100, total = bill + tipAmt;
          return `Tip: ${inr(tipAmt)}\nTotal: ${inr(total)}\nEach person pays: ${inr(total / people)}`;
        });
    } },
  { id: 'percentage-change', cat: 'Calculators', name: 'Percentage Change Calculator', desc: 'Increase or decrease between two values, in percent.', page: 'percentage-change-calculator', run: (b) => {
      calcTool(b, [['from', 'Starting value', 250], ['to', 'New value', 320]],
        ({ from, to }) => {
          if (from === 0) return 'The starting value cannot be zero.';
          const change = (to - from) / Math.abs(from) * 100;
          return `${change >= 0 ? 'Increase' : 'Decrease'} of ${Math.abs(change).toFixed(2)}%\nDifference: ${(to - from).toLocaleString('en-IN')}\nFormula: (new − old) ÷ old × 100`;
        });
    } },
  { id: 'number-to-words', cat: 'Calculators', name: 'Number to Words (Indian System)', desc: 'Write amounts in words with lakh and crore.', page: 'number-to-words', run: (b) => {
      calcTool(b, [['n', 'Number (up to 99 crore)', 1234567]],
        ({ n }) => {
          n = Math.floor(Math.abs(n));
          if (n > 999999999) return 'Please enter a number up to 99,99,99,999.';
          const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
          const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
          const two = (x) => x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
          const three = (x) => (x >= 100 ? ones[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
          if (n === 0) return 'Zero';
          const parts = [];
          const crore = Math.floor(n / 10000000), lakh = Math.floor(n / 100000) % 100, thousand = Math.floor(n / 1000) % 100, rest = n % 1000;
          if (crore) parts.push(two(crore) + ' Crore');
          if (lakh) parts.push(two(lakh) + ' Lakh');
          if (thousand) parts.push(two(thousand) + ' Thousand');
          if (rest) parts.push(three(rest));
          return `${n.toLocaleString('en-IN')} = ${parts.join(' ')}\nFor a cheque: ${parts.join(' ')} Rupees Only`;
        });
    } },
  { id: 'base-converter', cat: 'Developer', name: 'Binary, Hex & Octal Converter', desc: 'Convert numbers between decimal, binary, hex and octal.', page: 'binary-hex-converter', run: (b) => {
      const val = el('input', { placeholder: 'Number, e.g. 255 or FF or 1010' });
      const from = el('select', {});
      for (const [v, t] of [[10, 'Decimal'], [2, 'Binary'], [16, 'Hexadecimal'], [8, 'Octal']]) from.append(el('option', { value: String(v) }, t));
      const out = el('output', {}, 'Type a number and choose its base.');
      const run = () => {
        const raw = val.value.trim().replace(/^0[xbo]/i, '');
        if (!raw) { out.textContent = 'Type a number and choose its base.'; return; }
        const n = parseInt(raw, +from.value);
        if (isNaN(n) || !/^[0-9a-fA-F]+$/.test(raw)) { out.textContent = 'That is not a valid number in the chosen base.'; return; }
        out.textContent = `Decimal: ${n}\nBinary: ${n.toString(2)}\nHexadecimal: ${n.toString(16).toUpperCase()}\nOctal: ${n.toString(8)}`;
      };
      val.oninput = run; from.onchange = run;
      b.append(el('label', {}, 'Number'), val, el('label', {}, 'It is in'), from, out, copyBtn(() => out.textContent));
    } },
  { id: 'px-to-rem', cat: 'Developer', name: 'PX to REM Converter', desc: 'Convert pixels to rem and em for responsive CSS.', page: 'px-to-rem-converter', run: (b) => {
      calcTool(b, [['px', 'Pixels (px)', 24], ['base', 'Root font size (px)', 16]],
        ({ px, base }) => {
          if (base <= 0) return 'Enter your root font size, usually 16.';
          const rem = px / base;
          return `${px}px = ${rem.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}rem\nCSS: font-size: ${rem.toFixed(3)}rem;\nAt a ${base}px root, 1rem = ${base}px.`;
        });
    } },
  { id: 'time-zone-converter', cat: 'Calculators', name: 'Time Zone Converter', desc: 'See one time across India, UK, US and more zones.', page: 'time-zone-converter', run: (b) => {
      const when = el('input', { type: 'datetime-local' });
      const now = new Date();
      when.value = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      const out = el('output');
      const zones = [['Asia/Kolkata', 'India (IST)'], ['Europe/London', 'London'], ['America/New_York', 'New York'], ['America/Chicago', 'Chicago'],
        ['America/Los_Angeles', 'Los Angeles'], ['Asia/Dubai', 'Dubai'], ['Asia/Singapore', 'Singapore'], ['Australia/Sydney', 'Sydney'], ['UTC', 'UTC']];
      const run = () => {
        const d = new Date(when.value);
        if (isNaN(d)) { out.textContent = 'Pick a date and time.'; return; }
        out.textContent = zones.map(([tz, label]) => label + ': ' + new Intl.DateTimeFormat('en-IN',
          { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(d)).join('\n');
      };
      when.oninput = run;
      b.append(el('label', {}, 'Date and time (your local time)'), when, out);
      run();
    } },
  { id: 'random-number', cat: 'Creator', name: 'Random Number Generator', desc: 'Pick random numbers in any range, fairly.', page: 'random-number-generator', run: (b) => {
      const min = el('input', { type: 'number', value: '1' });
      const max = el('input', { type: 'number', value: '100' });
      const count = el('input', { type: 'number', value: '1', min: '1', max: '100' });
      const out = el('output', {}, 'Set a range and generate.');
      b.append(el('label', {}, 'Minimum'), min, el('label', {}, 'Maximum'), max, el('label', {}, 'How many'), count,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const lo = Math.ceil(num(min.value, 1)), hi = Math.floor(num(max.value, 100));
          const n = Math.max(1, Math.min(100, Math.floor(num(count.value, 1))));
          if (hi < lo) { out.textContent = 'Maximum must be at least the minimum.'; return; }
          const range = hi - lo + 1, buf = new Uint32Array(n);
          crypto.getRandomValues(buf);
          out.textContent = [...buf].map((v) => lo + (v % range)).join(', ');
        } }, 'Generate'), out, copyBtn(() => out.textContent));
    } },
  { id: 'stopwatch', cat: 'Education', name: 'Stopwatch', desc: 'Simple stopwatch with lap times.', page: 'stopwatch', run: (b) => {
      const out = el('output', {}, '00:00.0');
      const laps = el('output', {}, '');
      let start = null, elapsed = 0, timer = null, lapCount = 0;
      const fmt = (ms) => {
        const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, t = Math.floor(ms / 100) % 10;
        return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + t;
      };
      const tick = () => { out.textContent = fmt(elapsed + (start ? Date.now() - start : 0)); };
      b.append(out,
        el('button', { class: 'primary', type: 'button', onclick: (e) => {
          if (start) { elapsed += Date.now() - start; start = null; clearInterval(timer); e.target.textContent = 'Start'; }
          else { start = Date.now(); timer = setInterval(tick, 100); e.target.textContent = 'Pause'; }
          tick();
        } }, 'Start'),
        el('button', { type: 'button', onclick: () => {
          if (!start && !elapsed) return;
          lapCount++;
          laps.textContent = `Lap ${lapCount}: ${fmt(elapsed + (start ? Date.now() - start : 0))}\n` + laps.textContent;
        } }, 'Lap'),
        el('button', { type: 'button', onclick: () => {
          start = null; elapsed = 0; lapCount = 0; clearInterval(timer);
          out.textContent = '00:00.0'; laps.textContent = '';
        } }, 'Reset'), laps);
    } },
  { id: 'countdown-timer', cat: 'Education', name: 'Countdown Timer', desc: 'Count down minutes and seconds with a beep at zero.', page: 'countdown-timer', run: (b) => {
      const mins = el('input', { type: 'number', value: '5', min: '0', max: '999' });
      const secs = el('input', { type: 'number', value: '0', min: '0', max: '59' });
      const out = el('output', {}, 'Set a time and start the countdown.');
      let timer = null, left = 0;
      const show = () => { out.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' remaining'; };
      b.append(el('label', {}, 'Minutes'), mins, el('label', {}, 'Seconds'), secs,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          clearInterval(timer);
          left = Math.max(0, Math.floor(num(mins.value)) * 60 + Math.floor(num(secs.value)));
          if (!left) { out.textContent = 'Enter at least one second.'; return; }
          show();
          timer = setInterval(() => {
            left--;
            if (left <= 0) {
              clearInterval(timer); out.textContent = 'Time up!';
              try {
                const ctx = new AudioContext(), osc = ctx.createOscillator();
                osc.frequency.value = 880; osc.connect(ctx.destination);
                osc.start(); osc.stop(ctx.currentTime + 0.6);
              } catch {}
            } else show();
          }, 1000);
        } }, 'Start countdown'),
        el('button', { type: 'button', onclick: () => { clearInterval(timer); out.textContent = 'Stopped.'; } }, 'Stop'), out);
    } },
];
TOOLS.push(...BATCH3);
for (const t of BATCH3) SLUGS[t.id] = t.page;

// ---------- batch 4 tools ----------
function b4Canvas(w, h) { const c = el('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }); c.style.maxWidth = '100%'; c.style.height = 'auto'; c.style.borderRadius = '8px'; c.style.marginTop = '.6rem'; return c; }
function b4Convert(b, accept, mime, ext, label) {
  const f = el('input', { type: 'file', accept });
  const out = el('output', {}, 'Pick an image to convert it to ' + label + '.');
  const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
  b.append(el('label', {}, 'Image file'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
    const file = f.files[0]; if (!file) { out.textContent = 'Please pick an image first.'; return; }
    try {
      const bmp = await createImageBitmap(file);
      const canvas = b4Canvas(bmp.width, bmp.height);
      const ctx = canvas.getContext('2d');
      if (mime === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      ctx.drawImage(bmp, 0, 0);
      canvas.toBlob((blob) => {
        if (!blob) { out.textContent = 'Your browser could not create a ' + label + ' file from that image.'; return; }
        download(blob, file.name.replace(/\.[^.]+$/, '') + '.' + ext);
        img.src = URL.createObjectURL(blob);
        out.textContent = `Done: ${bmp.width}×${bmp.height}px ${label}, ${(blob.size / 1024).toFixed(1)} KB. The file has downloaded.`;
      }, mime, 0.92);
    } catch (e) { out.textContent = 'Could not read that image: ' + e.message; }
  } }, 'Convert to ' + label + ' & download'), out, img);
}
function b4TargetKb(b, targetKb) {
  const f = el('input', { type: 'file', accept: 'image/*' });
  const out = el('output', {}, 'Pick an image and it will be shrunk to under ' + targetKb + ' KB as a JPG.');
  const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
  const blobOf = (canvas, q) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
  b.append(el('label', {}, 'Image file'), f, el('button', { class: 'primary', type: 'button', onclick: async () => {
    const file = f.files[0]; if (!file) { out.textContent = 'Please pick an image first.'; return; }
    out.textContent = 'Shrinking your image…';
    try {
      const bmp = await createImageBitmap(file);
      const limit = targetKb * 1024;
      let scale = 1, best = null;
      for (let attempt = 0; attempt < 8 && !best; attempt++) {
        const canvas = b4Canvas(bmp.width * scale, bmp.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        let lo = 0.05, hi = 0.95, fit = null;
        for (let i = 0; i < 9; i++) {
          const q = (lo + hi) / 2;
          const blob = await blobOf(canvas, q);
          if (!blob) break;
          if (blob.size <= limit) { fit = { blob, w: canvas.width, h: canvas.height, q }; lo = q; } else hi = q;
        }
        if (fit) best = fit; else scale *= 0.7;
      }
      if (!best) { out.textContent = 'That image could not be shrunk under ' + targetKb + ' KB without destroying it. Try cropping it first.'; return; }
      download(best.blob, file.name.replace(/\.[^.]+$/, '') + '-' + targetKb + 'kb.jpg');
      img.src = URL.createObjectURL(best.blob);
      out.textContent = `Done: ${best.w}×${best.h}px JPG, ${(best.blob.size / 1024).toFixed(1)} KB (under ${targetKb} KB). Check the photo is still clear before submitting it.`;
    } catch (e) { out.textContent = 'Could not process that image: ' + e.message; }
  } }, 'Resize to ' + targetKb + ' KB & download'), out, img);
}
function b4Esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function b4Md5(input) {
  const bytes = new TextEncoder().encode(input);
  const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
  const origLen = bytes.length;
  const padded = new Uint8Array((((origLen + 9 + 63) >> 6) << 6));
  padded.set(bytes); padded[origLen] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, (origLen * 8) >>> 0, true);
  dv.setUint32(padded.length - 4, Math.floor(origLen / 536870912), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const rot = (x, c) => (x << c) | (x >>> (32 - c));
  for (let off = 0; off < padded.length; off += 64) {
    const M = Array.from({ length: 16 }, (_, i) => dv.getUint32(off + i * 4, true));
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const tmp = D; D = C; C = B;
      B = (B + rot((A + F + K[i] + M[g]) | 0, S[i])) | 0;
      A = tmp;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  return [a0, b0, c0, d0].map((n) => [0, 8, 16, 24].map((s) => ((n >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}
const BATCH4 = [
  { id: 'jpg-to-png', cat: 'Images', name: 'JPG to PNG Converter', desc: 'Convert a JPG photo to a lossless PNG file.', page: 'jpg-to-png', run: (b) => b4Convert(b, 'image/jpeg,.jpg,.jpeg', 'image/png', 'png', 'PNG') },
  { id: 'png-to-jpg', cat: 'Images', name: 'PNG to JPG Converter', desc: 'Convert PNG to a smaller JPG (white background).', page: 'png-to-jpg', run: (b) => b4Convert(b, 'image/png,.png', 'image/jpeg', 'jpg', 'JPG') },
  { id: 'webp-to-png', cat: 'Images', name: 'WebP to PNG Converter', desc: 'Convert a WebP image to PNG for wider support.', page: 'webp-to-png', run: (b) => b4Convert(b, 'image/webp,.webp', 'image/png', 'png', 'PNG') },
  { id: 'png-to-webp', cat: 'Images', name: 'PNG to WebP Converter', desc: 'Convert PNG to WebP for a much smaller file.', page: 'png-to-webp', run: (b) => b4Convert(b, 'image/png,.png', 'image/webp', 'webp', 'WebP') },
  { id: 'resize-image-to-20kb', cat: 'Images', name: 'Resize Image to 20 KB', desc: 'Shrink a photo or signature under 20 KB for forms.', page: 'resize-image-to-20kb', run: (b) => b4TargetKb(b, 20) },
  { id: 'resize-image-to-50kb', cat: 'Images', name: 'Resize Image to 50 KB', desc: 'Shrink a photo under 50 KB for online forms.', page: 'resize-image-to-50kb', run: (b) => b4TargetKb(b, 50) },
  { id: 'resize-image-to-100kb', cat: 'Images', name: 'Resize Image to 100 KB', desc: 'Shrink a photo under 100 KB for uploads.', page: 'resize-image-to-100kb', run: (b) => b4TargetKb(b, 100) },
  { id: 'add-text-to-image', cat: 'Images', name: 'Add Text to Image', desc: 'Write a caption or name on any photo.', page: 'add-text-to-image', run: (b) => {
      const f = el('input', { type: 'file', accept: 'image/*' });
      const text = el('input', { placeholder: 'Your text', value: 'Your text here' });
      const size = el('input', { type: 'range', min: '2', max: '20', value: '7' });
      const color = el('input', { type: 'color', value: '#ffffff' });
      const pos = el('select', {}, '');
      for (const [v, t] of [['bottom', 'Bottom'], ['center', 'Centre'], ['top', 'Top']]) pos.append(el('option', { value: v }, t));
      const out = el('output', {}, 'Pick an image, type your text, then download.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('label', {}, 'Image'), f, el('label', {}, 'Text'), text, el('label', {}, 'Text size'), size,
        el('label', {}, 'Text colour'), color, el('label', {}, 'Position'), pos,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const file = f.files[0]; if (!file) { out.textContent = 'Please pick an image first.'; return; }
          if (!text.value.trim()) { out.textContent = 'Type some text first.'; return; }
          try {
            const bmp = await createImageBitmap(file);
            const canvas = b4Canvas(bmp.width, bmp.height);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(bmp, 0, 0);
            const px = Math.max(12, Math.round(bmp.width * (+size.value) / 100));
            ctx.font = 'bold ' + px + 'px Arial, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            const y = pos.value === 'top' ? px : pos.value === 'center' ? bmp.height / 2 : bmp.height - px;
            ctx.lineWidth = Math.max(2, px / 8); ctx.strokeStyle = 'rgba(0,0,0,0.75)';
            ctx.strokeText(text.value, bmp.width / 2, y, bmp.width * 0.94);
            ctx.fillStyle = color.value;
            ctx.fillText(text.value, bmp.width / 2, y, bmp.width * 0.94);
            canvas.toBlob((blob) => { download(blob, file.name.replace(/\.[^.]+$/, '') + '-text.png'); img.src = URL.createObjectURL(blob); out.textContent = 'Done — your image with text has downloaded as a PNG.'; }, 'image/png');
          } catch (e) { out.textContent = 'Could not process that image: ' + e.message; }
        } }, 'Add text & download'), out, img);
    } },
  { id: 'youtube-thumbnail-maker', cat: 'Creator', name: 'YouTube Thumbnail Maker', desc: 'Make a 1280×720 thumbnail with big bold title text.', page: 'youtube-thumbnail-maker', run: (b) => {
      const title = el('input', { placeholder: 'Video title', value: 'My New Video' });
      const sub = el('input', { placeholder: 'Subtitle (optional)', value: '' });
      const bg = el('input', { type: 'color', value: '#0f5257' });
      const fg = el('input', { type: 'color', value: '#ffffff' });
      const f = el('input', { type: 'file', accept: 'image/*' });
      const canvas = b4Canvas(1280, 720);
      const out = el('output', {}, 'Type a title — the preview updates as you type. A background photo is optional.');
      const draw = async () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bg.value; ctx.fillRect(0, 0, 1280, 720);
        const file = f.files[0];
        if (file) {
          try {
            const bmp = await createImageBitmap(file);
            const s = Math.max(1280 / bmp.width, 720 / bmp.height);
            ctx.drawImage(bmp, (1280 - bmp.width * s) / 2, (720 - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
            ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, 1280, 720);
          } catch {}
        }
        ctx.fillStyle = fg.value; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const words = (title.value || 'My New Video').split(/\s+/);
        const lines = []; let line = '';
        ctx.font = 'bold 110px Arial, sans-serif';
        for (const w of words) { if (ctx.measureText(line + ' ' + w).width > 1120 && line) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; }
        if (line) lines.push(line);
        const shown = lines.slice(0, 4);
        shown.forEach((l, i) => {
          const y = 360 + (i - (shown.length - 1) / 2) * 125 - (sub.value ? 40 : 0);
          ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(l, 640, y);
          ctx.fillText(l, 640, y);
        });
        if (sub.value) { ctx.font = 'bold 54px Arial, sans-serif'; ctx.fillText(sub.value, 640, 360 + shown.length * 62 + 30); }
      };
      for (const i of [title, sub, bg, fg, f]) i.addEventListener('input', draw);
      f.addEventListener('change', draw);
      b.append(el('label', {}, 'Title'), title, el('label', {}, 'Subtitle'), sub,
        el('label', {}, 'Background colour'), bg, el('label', {}, 'Text colour'), fg,
        el('label', {}, 'Background photo (optional)'), f, canvas,
        el('button', { class: 'primary', type: 'button', onclick: async () => { await draw(); canvas.toBlob((blob) => { download(blob, 'youtube-thumbnail.png'); out.textContent = 'Done — 1280×720 thumbnail downloaded. Upload it in YouTube Studio under Custom thumbnail.'; }, 'image/png'); } }, 'Download thumbnail (1280×720)'), out);
      draw();
    } },
  { id: 'certificate-maker', cat: 'Creator', name: 'Certificate Maker', desc: 'Create a printable certificate with name and course.', page: 'certificate-maker', run: (b) => {
      const name = el('input', { placeholder: 'Recipient name', value: 'Asha Sharma' });
      const course = el('input', { placeholder: 'Achievement / course', value: 'for successfully completing the Web Design course' });
      const issuer = el('input', { placeholder: 'Issued by', value: 'Your Institute' });
      const date = el('input', { type: 'date' });
      const canvas = b4Canvas(1600, 1131);
      const out = el('output', {}, 'Fill the fields — the preview updates as you type.');
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fffdf5'; ctx.fillRect(0, 0, 1600, 1131);
        ctx.strokeStyle = '#0f5257'; ctx.lineWidth = 10; ctx.strokeRect(40, 40, 1520, 1051);
        ctx.lineWidth = 2; ctx.strokeRect(65, 65, 1470, 1001);
        ctx.textAlign = 'center'; ctx.fillStyle = '#0f5257';
        ctx.font = 'bold 84px Georgia, serif'; ctx.fillText('Certificate of Achievement', 800, 240);
        ctx.fillStyle = '#444'; ctx.font = '40px Georgia, serif'; ctx.fillText('This certificate is proudly presented to', 800, 350);
        ctx.fillStyle = '#111'; ctx.font = 'bold 96px Georgia, serif';
        ctx.fillText(name.value || 'Recipient Name', 800, 500, 1400);
        ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(350, 545); ctx.lineTo(1250, 545); ctx.stroke();
        ctx.fillStyle = '#444'; ctx.font = '42px Georgia, serif';
        ctx.fillText(course.value || '', 800, 640, 1350);
        const d = date.value ? new Date(date.value + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
        ctx.font = '38px Georgia, serif';
        ctx.fillText('Date: ' + d, 420, 900);
        ctx.fillText(issuer.value || '', 1180, 900, 600);
        ctx.strokeStyle = '#888'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(950, 855); ctx.lineTo(1410, 855); ctx.stroke();
        ctx.font = '30px Georgia, serif'; ctx.fillStyle = '#666'; ctx.fillText('Signature', 1180, 950);
      };
      for (const i of [name, course, issuer, date]) i.addEventListener('input', draw);
      b.append(el('label', {}, 'Recipient name'), name, el('label', {}, 'Achievement'), course,
        el('label', {}, 'Issued by'), issuer, el('label', {}, 'Date'), date, canvas,
        el('button', { class: 'primary', type: 'button', onclick: () => { draw(); canvas.toBlob((blob) => { download(blob, 'certificate.png'); out.textContent = 'Done — certificate downloaded as a PNG. Print it on A4 landscape for best results.'; }, 'image/png'); } }, 'Download certificate'), out);
      draw();
    } },
  { id: 'emoji-picker', cat: 'Creator', name: 'Emoji Picker & Copier', desc: 'Search emojis and click to copy them anywhere.', page: 'emoji-picker', run: (b) => {
      const EMOJI = [['😀','grinning smile happy'],['😂','laugh joy tears funny'],['🥰','love hearts smile'],['😍','heart eyes love'],['😎','cool sunglasses'],['🤔','thinking hmm'],['😴','sleep tired'],['😭','cry sad tears'],['😡','angry mad'],['🥳','party celebrate'],['👍','thumbs up yes good'],['👎','thumbs down no'],['🙏','pray thanks please namaste'],['👏','clap applause'],['🔥','fire hot trending'],['❤️','red heart love'],['💯','hundred perfect score'],['⭐','star'],['✨','sparkles shine'],['🎉','party popper celebrate'],['🎂','birthday cake'],['🎁','gift present'],['📚','books study'],['✏️','pencil write'],['💻','laptop computer code'],['📱','phone mobile'],['🎵','music note song'],['🎬','movie film clapper'],['⚽','football soccer'],['🏏','cricket bat ball'],['🚀','rocket launch'],['💡','idea bulb'],['✅','check tick done yes'],['❌','cross wrong no'],['⚠️','warning alert'],['📌','pin'],['📍','location pin place'],['🕐','clock time'],['📅','calendar date'],['💰','money bag'],['💸','money flying spend'],['🛒','shopping cart'],['🍕','pizza food'],['☕','coffee tea'],['🌧️','rain weather'],['☀️','sun sunny'],['🌙','moon night'],['🌸','flower blossom'],['🐶','dog puppy'],['🐱','cat kitten'],['🇮🇳','india flag'],['👋','wave hello hi'],['🤝','handshake deal'],['💪','muscle strong'],['🧠','brain mind'],['👀','eyes look'],['🗣️','speaking talk'],['📢','announcement loudspeaker'],['🔔','bell notification'],['🎯','target goal'],['🏆','trophy win'],['🥇','gold medal first'],['📈','chart growth up'],['📉','chart down'],['🔗','link'],['📷','camera photo'],['🎤','microphone sing'],['🎧','headphones music'],['❄️','snow cold'],['🌈','rainbow'],['⚡','lightning fast'],['💤','sleep zzz'],['🤗','hug'],['😇','angel innocent'],['🙈','see no evil monkey'],['💔','broken heart'],['🫶','heart hands love']];
      const search = el('input', { placeholder: 'Search emojis, e.g. love, fire, study' });
      const grid = el('div', { class: 'row' });
      const out = el('output', {}, 'Click any emoji to copy it.');
      const render = () => {
        const q = search.value.trim().toLowerCase();
        grid.textContent = '';
        for (const [e, words] of EMOJI) {
          if (q && !words.includes(q) && e !== q) continue;
          const btn = el('button', { type: 'button', title: words, onclick: async () => {
            try { await navigator.clipboard.writeText(e); out.textContent = 'Copied ' + e + ' — paste it anywhere.'; }
            catch { out.textContent = 'Copy failed in this browser. Long-press the emoji to copy it manually: ' + e; }
          } }, e);
          btn.style.fontSize = '1.6rem'; btn.style.flex = '0 0 auto'; btn.style.minWidth = '3rem';
          grid.append(btn);
        }
        if (!grid.children.length) out.textContent = 'No emoji matches that search. Try a simpler word.';
      };
      search.addEventListener('input', render);
      b.append(el('label', {}, 'Search'), search, grid, out);
      render();
    } },
  { id: 'meta-tag-generator', cat: 'Developer', name: 'Meta Tag Generator', desc: 'Generate title, description, Open Graph and Twitter tags.', page: 'meta-tag-generator', run: (b) => {
      const fields = {};
      const out = el('output');
      for (const [key, label, ph] of [['title', 'Page title', 'My Page — My Site'], ['desc', 'Meta description', 'One or two sentences about the page.'], ['url', 'Page URL', 'https://example.com/page'], ['image', 'Share image URL (optional)', 'https://example.com/cover.jpg'], ['site', 'Site name (optional)', 'My Site']]) {
        fields[key] = el('input', { placeholder: ph });
        b.append(el('label', {}, label), fields[key]);
      }
      const gen = () => {
        const t = b4Esc(fields.title.value || 'My Page'), d = b4Esc(fields.desc.value || ''), u = b4Esc(fields.url.value || ''), im = b4Esc(fields.image.value || ''), s = b4Esc(fields.site.value || '');
        const lines = ['<title>' + t + '</title>', '<meta name="description" content="' + d + '">'];
        if (u) lines.push('<link rel="canonical" href="' + u + '">');
        lines.push('<meta property="og:title" content="' + t + '">', '<meta property="og:description" content="' + d + '">', '<meta property="og:type" content="website">');
        if (u) lines.push('<meta property="og:url" content="' + u + '">');
        if (im) lines.push('<meta property="og:image" content="' + im + '">');
        if (s) lines.push('<meta property="og:site_name" content="' + s + '">');
        lines.push('<meta name="twitter:card" content="' + (im ? 'summary_large_image' : 'summary') + '">', '<meta name="twitter:title" content="' + t + '">', '<meta name="twitter:description" content="' + d + '">');
        if (im) lines.push('<meta name="twitter:image" content="' + im + '">');
        out.textContent = lines.join('\n') + '\n\nPaste these inside the <head> of your page. Keep the description under about 160 characters (yours: ' + fields.desc.value.length + ').';
      };
      for (const i of Object.values(fields)) i.addEventListener('input', gen);
      b.append(out, copyBtn(() => out.textContent.split('\n\nPaste')[0]));
      gen();
    } },
  { id: 'robots-txt-generator', cat: 'Developer', name: 'Robots.txt Generator', desc: 'Build a robots.txt file for your website.', page: 'robots-txt-generator', run: (b) => {
      const agent = el('select', {}, '');
      for (const a of ['* (all search engines)', 'Googlebot', 'Bingbot', 'GPTBot', 'CCBot']) agent.append(el('option', { value: a.split(' ')[0] }, a));
      const disallow = el('textarea', { rows: '4', placeholder: 'Paths to block, one per line\ne.g. /admin/\n/private/' });
      const allow = el('textarea', { rows: '2', placeholder: 'Paths to allow, one per line (optional)' });
      const sitemap = el('input', { placeholder: 'Sitemap URL (optional), e.g. https://example.com/sitemap.xml' });
      const out = el('output');
      const clean = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => s.startsWith('/') ? s : '/' + s);
      const gen = () => {
        const lines = ['User-agent: ' + (agent.value || '*')];
        const dis = clean(disallow.value), al = clean(allow.value);
        if (!dis.length) lines.push('Allow: /');
        for (const p of al) lines.push('Allow: ' + p);
        for (const p of dis) lines.push('Disallow: ' + p);
        if (sitemap.value.trim()) lines.push('', 'Sitemap: ' + sitemap.value.trim());
        out.textContent = lines.join('\n');
      };
      for (const i of [agent, disallow, allow, sitemap]) i.addEventListener('input', gen);
      b.append(el('label', {}, 'Applies to'), agent, el('label', {}, 'Block these paths'), disallow,
        el('label', {}, 'Allow these paths'), allow, el('label', {}, 'Sitemap'), sitemap, out,
        copyBtn(() => out.textContent),
        el('button', { type: 'button', onclick: () => download(new Blob([out.textContent + '\n'], { type: 'text/plain' }), 'robots.txt') }, 'Download robots.txt'));
      gen();
    } },
  { id: 'sitemap-generator', cat: 'Developer', name: 'Sitemap Generator', desc: 'Turn a list of page URLs into a sitemap.xml file.', page: 'sitemap-generator', run: (b) => {
      const urls = el('textarea', { rows: '8', placeholder: 'One full URL per line\nhttps://example.com/\nhttps://example.com/about' });
      const freq = el('select', {}, '');
      for (const f of ['weekly', 'daily', 'monthly', 'yearly', 'always', 'hourly', 'never']) freq.append(el('option', { value: f }, f));
      const out = el('output', {}, 'Paste your page URLs, one per line.');
      let xml = '';
      b.append(el('label', {}, 'Page URLs'), urls, el('label', {}, 'Change frequency'), freq,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const list = [...new Set(urls.value.split('\n').map((s) => s.trim()).filter(Boolean))];
          const valid = list.filter((u) => /^https?:\/\/\S+$/.test(u));
          if (!valid.length) { out.textContent = 'Add at least one full URL starting with https:// — one per line.'; xml = ''; return; }
          const today = new Date().toISOString().slice(0, 10);
          xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            valid.map((u) => '  <url><loc>' + b4Esc(u) + '</loc><lastmod>' + today + '</lastmod><changefreq>' + freq.value + '</changefreq></url>').join('\n') +
            '\n</urlset>\n';
          out.textContent = xml + '\n' + valid.length + ' URL(s) included' + (list.length > valid.length ? '; ' + (list.length - valid.length) + ' line(s) skipped because they were not full URLs.' : '.') + ' Upload the file as sitemap.xml at your site root.';
        } }, 'Generate sitemap'), out, copyBtn(() => xml),
        el('button', { type: 'button', onclick: () => { if (xml) download(new Blob([xml], { type: 'application/xml' }), 'sitemap.xml'); else out.textContent = 'Generate the sitemap first, then download it.'; } }, 'Download sitemap.xml'));
    } },
  { id: 'gradient-generator', cat: 'Developer', name: 'CSS Gradient Generator', desc: 'Pick two colours and copy the CSS gradient code.', page: 'gradient-generator', run: (b) => {
      const c1 = el('input', { type: 'color', value: '#0f5257' });
      const c2 = el('input', { type: 'color', value: '#7fc4c4' });
      const angle = el('input', { type: 'range', min: '0', max: '360', value: '90' });
      const type = el('select', {}, '');
      for (const [v, t] of [['linear', 'Linear'], ['radial', 'Radial']]) type.append(el('option', { value: v }, t));
      const preview = el('div', { class: 'out' }, 'Preview');
      preview.style.height = '120px'; preview.style.color = '#fff'; preview.style.textAlign = 'center';
      const out = el('output');
      const gen = () => {
        const css = type.value !== 'radial'
          ? `background: linear-gradient(${angle.value}deg, ${c1.value}, ${c2.value});`
          : `background: radial-gradient(circle, ${c1.value}, ${c2.value});`;
        preview.style.background = css.replace('background: ', '').replace(';', '');
        out.textContent = css;
      };
      for (const i of [c1, c2, angle, type]) i.addEventListener('input', gen);
      b.append(el('label', {}, 'First colour'), c1, el('label', {}, 'Second colour'), c2,
        el('label', {}, 'Angle (linear only)'), angle, el('label', {}, 'Type'), type, preview, out, copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'box-shadow-generator', cat: 'Developer', name: 'CSS Box Shadow Generator', desc: 'Design a box shadow with sliders and copy the CSS.', page: 'box-shadow-generator', run: (b) => {
      const sliders = {};
      const previewWrap = el('div', { class: 'out' });
      const box = el('div', {}, 'Preview box');
      box.style.cssText = 'width:160px;height:100px;margin:30px auto;background:#fff;color:#111;border-radius:10px;display:flex;align-items:center;justify-content:center';
      previewWrap.append(box);
      const out = el('output');
      for (const [key, label, min, max, val] of [['x', 'Horizontal offset (px)', -50, 50, 0], ['y', 'Vertical offset (px)', -50, 50, 8], ['blur', 'Blur (px)', 0, 80, 24], ['spread', 'Spread (px)', -20, 40, 0], ['opacity', 'Shadow opacity (%)', 0, 100, 25]]) {
        sliders[key] = el('input', { type: 'range', min: String(min), max: String(max), value: String(val) });
        b.append(el('label', {}, label), sliders[key]);
      }
      const color = el('input', { type: 'color', value: '#000000' });
      const inset = el('input', { type: 'checkbox' });
      const gen = () => {
        const hex = color.value, r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), bl = parseInt(hex.slice(5, 7), 16);
        const css = `box-shadow: ${inset.checked ? 'inset ' : ''}${sliders.x.value}px ${sliders.y.value}px ${sliders.blur.value}px ${sliders.spread.value}px rgba(${r}, ${g}, ${bl}, ${(sliders.opacity.value / 100).toFixed(2)});`;
        box.style.boxShadow = css.replace('box-shadow: ', '').replace(';', '');
        out.textContent = css;
      };
      for (const i of [...Object.values(sliders), color, inset]) i.addEventListener('input', gen);
      b.append(el('label', {}, 'Shadow colour'), color, el('label', {}, 'Inset shadow'), inset, previewWrap, out, copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'slug-generator', cat: 'Text', name: 'Slug Generator', desc: 'Turn any title into a clean URL slug.', page: 'slug-generator', run: (b) => {
      const t = el('input', { placeholder: 'Type a title, e.g. My First Blog Post!' });
      const out = el('output', {}, 'Your slug appears here as you type.');
      t.addEventListener('input', () => {
        const slug = t.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
          .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        out.textContent = slug || 'Your slug appears here as you type.';
      });
      b.append(el('label', {}, 'Title'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'reverse-text', cat: 'Text', name: 'Reverse Text Generator', desc: 'Flip text backwards, letter by letter or word by word.', page: 'reverse-text', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'Type something to reverse…' });
      const out = el('output');
      const row = el('div', { class: 'row' });
      row.append(
        el('button', { class: 'primary', type: 'button', onclick: () => out.textContent = [...t.value].reverse().join('') }, 'Reverse letters'),
        el('button', { type: 'button', onclick: () => out.textContent = t.value.trim().split(/\s+/).filter(Boolean).reverse().join(' ') }, 'Reverse words'),
        el('button', { type: 'button', onclick: () => out.textContent = t.value.split('\n').reverse().join('\n') }, 'Reverse lines'));
      b.append(t, row, out, copyBtn(() => out.textContent));
    } },
  { id: 'bold-text-generator', cat: 'Text', name: 'Bold Text Generator', desc: 'Unicode bold, italic and monospace text for social media.', page: 'bold-text-generator', run: (b) => {
      const t = el('textarea', { rows: '3', placeholder: 'Type your text…' });
      const out = el('output', {}, 'Pick a style and copy the result. It works in bios, captions and chats because these are real Unicode characters, not formatting.');
      const map = (s, upper, lower, digit) => [...s].map((ch) => {
        const c = ch.codePointAt(0);
        if (c >= 65 && c <= 90 && upper) return String.fromCodePoint(upper + c - 65);
        if (c >= 97 && c <= 122 && lower) return String.fromCodePoint(lower + c - 97);
        if (c >= 48 && c <= 57 && digit) return String.fromCodePoint(digit + c - 48);
        return ch;
      }).join('');
      const styles = {
        '𝐁𝐨𝐥𝐝': (s) => map(s, 0x1D400, 0x1D41A, 0x1D7CE),
        '𝐼𝑡𝑎𝑙𝑖𝑐': (s) => map(s, 0x1D434, 0x1D44E, 0).replace(/h/g, 'ℎ'),
        '𝑩𝒐𝒍𝒅 𝑰𝒕𝒂𝒍𝒊𝒄': (s) => map(s, 0x1D468, 0x1D482, 0),
        '𝙼𝚘𝚗𝚘𝚜𝚙𝚊𝚌𝚎': (s) => map(s, 0x1D670, 0x1D68A, 0x1D7F6),
        '𝕆𝕦𝕥𝕝𝕚𝕟𝕖': (s) => map(s, 0x1D538, 0x1D552, 0x1D7D8).replace(/R/g, 'ℝ').replace(/Z/g, 'ℤ').replace(/N/g, 'ℕ').replace(/P/g, 'ℙ').replace(/Q/g, 'ℚ').replace(/H/g, 'ℍ').replace(/C/g, 'ℂ'),
      };
      const row = el('div', { class: 'row' });
      for (const [name, fn] of Object.entries(styles)) row.append(el('button', { type: 'button', onclick: () => out.textContent = fn(t.value) || 'Type some text first.' }, name));
      b.append(t, row, out, copyBtn(() => out.textContent));
    } },
  { id: 'word-frequency-counter', cat: 'Text', name: 'Word Frequency Counter', desc: 'See which words appear most often in a text.', page: 'word-frequency-counter', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'Paste your text…' });
      const minLen = el('input', { type: 'number', value: '1', min: '1', max: '10' });
      const out = el('output', {}, 'Paste text and click Count words.');
      b.append(t, el('label', {}, 'Minimum word length'), minLen,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const words = (t.value.toLowerCase().match(/[a-z0-9']+/g) || []).filter((w) => w.length >= (+minLen.value || 1));
          if (!words.length) { out.textContent = 'No words found. Paste some text first.'; return; }
          const counts = new Map();
          for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
          const top = [...counts.entries()].sort((a, b2) => b2[1] - a[1]).slice(0, 50);
          out.textContent = `${words.length} words counted, ${counts.size} unique.\n\n` +
            top.map(([w, n], i) => `${i + 1}. ${w} — ${n} (${(n / words.length * 100).toFixed(1)}%)`).join('\n');
        } }, 'Count words'), out, copyBtn(() => out.textContent));
    } },
  { id: 'duplicate-word-remover', cat: 'Text', name: 'Duplicate Word Remover', desc: 'Remove repeated words, keeping the first occurrence.', page: 'duplicate-word-remover', run: (b) => {
      const t = el('textarea', { rows: '6', placeholder: 'Paste text with repeated words…' });
      const out = el('output');
      b.append(t, el('button', { class: 'primary', type: 'button', onclick: () => {
        const seen = new Set(); let removed = 0;
        const kept = t.value.split(/(\s+)/).filter((tok) => {
          if (!tok.trim()) return true;
          const key = tok.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (!key) return true;
          if (seen.has(key)) { removed++; return false; }
          seen.add(key); return true;
        }).join('').replace(/[ \t]{2,}/g, ' ').replace(/ ([,.!?;:])/g, '$1').trim();
        out.textContent = kept + '\n\n(' + removed + ' duplicate word' + (removed === 1 ? '' : 's') + ' removed)';
      } }, 'Remove duplicates'), out, copyBtn(() => out.textContent.replace(/\n\n\(\d+ duplicate.*\)$/, '')));
    } },
  { id: 'morse-code-translator', cat: 'Text', name: 'Morse Code Translator', desc: 'Translate text to Morse code and back, with sound.', page: 'morse-code-translator', run: (b) => {
      const MAP = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', 0: '-----', '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '@': '.--.-.' };
      const REV = Object.fromEntries(Object.entries(MAP).map(([k, v]) => [v, k]));
      const t = el('textarea', { rows: '4', placeholder: 'Type text, or paste Morse code like ... --- ...' });
      const out = el('output', {}, 'Letters become Morse; Morse becomes letters. Words are separated by / in Morse.');
      const convert = () => {
        const v = t.value.trim(); if (!v) return '';
        if (/^[.\-\/\s]+$/.test(v)) return v.split(/\s*\/\s*|\s{2,}/).map((word) => word.trim().split(/\s+/).map((code) => REV[code] || '�').join('')).join(' ');
        return v.toUpperCase().split(/\s+/).map((word) => [...word].map((ch) => MAP[ch] || '').filter(Boolean).join(' ')).join(' / ');
      };
      const row = el('div', { class: 'row' });
      row.append(el('button', { class: 'primary', type: 'button', onclick: () => out.textContent = convert() || 'Type something first.' }, 'Translate'),
        el('button', { type: 'button', onclick: () => {
          const morse = /^[.\-\/\s]+$/.test(t.value.trim()) ? t.value.trim() : convert();
          if (!morse) { out.textContent = 'Type something first.'; return; }
          try {
            const ctx = new AudioContext(); let at = ctx.currentTime + 0.05;
            for (const ch of morse) {
              if (ch === '.' || ch === '-') {
                const osc = ctx.createOscillator(), gain = ctx.createGain();
                osc.frequency.value = 620; gain.gain.value = 0.15;
                osc.connect(gain); gain.connect(ctx.destination);
                const dur = ch === '.' ? 0.09 : 0.27;
                osc.start(at); osc.stop(at + dur); at += dur + 0.09;
              } else if (ch === ' ') at += 0.12; else if (ch === '/') at += 0.3;
            }
            out.textContent = morse + '\n\nPlaying… listen for the beeps.';
          } catch { out.textContent = morse + '\n\nSound is not available in this browser.'; }
        } }, 'Play sound'));
      b.append(t, row, out, copyBtn(() => out.textContent.split('\n\n')[0]));
    } },
  { id: 'binary-translator', cat: 'Text', name: 'Binary Translator', desc: 'Convert text to binary code and binary back to text.', page: 'binary-translator', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'Type text, or paste binary like 01001000 01101001' });
      const out = el('output', {}, 'Text becomes 8-bit binary; binary becomes text. Emoji and Hindi text work too (UTF-8).');
      const row = el('div', { class: 'row' });
      row.append(el('button', { class: 'primary', type: 'button', onclick: () => {
          if (!t.value) { out.textContent = 'Type some text first.'; return; }
          out.textContent = [...new TextEncoder().encode(t.value)].map((n) => n.toString(2).padStart(8, '0')).join(' ');
        } }, 'Text to binary'),
        el('button', { type: 'button', onclick: () => {
          const bits = t.value.replace(/[^01]/g, '');
          if (!bits || bits.length % 8) { out.textContent = 'Paste binary in groups of 8 bits (spaces are fine). You gave ' + bits.length + ' bits.'; return; }
          const bytes = new Uint8Array(bits.length / 8);
          for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
          out.textContent = new TextDecoder().decode(bytes);
        } }, 'Binary to text'));
      b.append(t, row, out, copyBtn(() => out.textContent));
    } },
  { id: 'md5-generator', cat: 'Security', name: 'MD5 Hash Generator', desc: 'Generate an MD5 hash of any text, on your device.', page: 'md5-generator', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'Type or paste text…' });
      const out = el('output', {}, 'Your MD5 hash appears here as you type.');
      t.addEventListener('input', () => { out.textContent = t.value ? b4Md5(t.value) : 'Your MD5 hash appears here as you type.'; });
      b.append(t, out, copyBtn(() => out.textContent),
        el('p', { class: 'hint' }, 'MD5 is fine for checksums and fingerprints, but it is not safe for storing passwords — use a proper password hash for that.'));
    } },
  { id: 'username-generator', cat: 'Security', name: 'Username Generator', desc: 'Generate username ideas for games and social media.', page: 'username-generator', run: (b) => {
      const base = el('input', { placeholder: 'Your name or keyword (optional), e.g. gopal' });
      const out = el('output');
      const ADJ = ['swift', 'silent', 'brave', 'cosmic', 'royal', 'wild', 'golden', 'midnight', 'electric', 'lucky', 'fearless', 'gentle', 'rapid', 'stellar', 'urban', 'velvet'];
      const NOUN = ['tiger', 'falcon', 'wolf', 'phoenix', 'rider', 'storm', 'shadow', 'comet', 'panther', 'eagle', 'viper', 'legend', 'hunter', 'spark', 'orbit', 'echo'];
      const pick = (arr) => { const buf = new Uint32Array(1); crypto.getRandomValues(buf); return arr[buf[0] % arr.length]; };
      const num2 = () => { const buf = new Uint32Array(1); crypto.getRandomValues(buf); return buf[0] % 900 + 10; };
      const gen = () => {
        const seed = base.value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        const names = new Set();
        while (names.size < 12) {
          const a = pick(ADJ), n = pick(NOUN);
          const options = seed
            ? [seed + '.' + n, 'the' + seed, seed + '_' + a, a + seed, seed + num2(), 'its' + seed, seed + '.official', n + '.' + seed]
            : [a + '.' + n, a + '_' + n, 'the' + a + n, a + n + num2(), n + '.' + a, a + n + '.x'];
          names.add(pick(options));
        }
        out.textContent = [...names].join('\n') + '\n\nAvailability depends on each platform — try your favourite and add a number if it is taken.';
      };
      b.append(el('label', {}, 'Keyword'), base, el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate usernames'), out, copyBtn(() => out.textContent.split('\n\n')[0]));
      gen();
    } },
  { id: 'gratuity-calculator', cat: 'Calculators', name: 'Gratuity Calculator (India)', desc: 'Estimate gratuity from last salary and years of service.', page: 'gratuity-calculator', run: (b) => {
      const covered = el('select', {}, '');
      covered.append(el('option', { value: '26' }, 'Covered under the Payment of Gratuity Act (15/26)'), el('option', { value: '30' }, 'Not covered (15/30)'));
      b.append(el('label', {}, 'Employer type'), covered);
      const holder = el('div', {});
      b.append(holder);
      const render = () => {
        holder.textContent = '';
        calcTool(holder, [['salary', 'Last drawn monthly salary (Basic + DA) ₹', 50000], ['years', 'Years of service', 10], ['months', 'Extra months (0-11)', 0]], (v) => {
          let yrs = Math.floor(v.years);
          if ((covered.value || '26') === '26' && v.months >= 6) yrs += 1;
          const amount = 15 / (+(covered.value || '26')) * v.salary * yrs;
          return `Estimated gratuity: ${inr(amount)}\nFormula: 15/${covered.value || '26'} × ${inr(v.salary)} × ${yrs} year(s) counted.\nGratuity is generally payable after 5 years of continuous service. This is an estimate, not legal or payroll advice — your employer's calculation decides the final amount.`;
        });
      };
      covered.addEventListener('input', render);
      render();
    } },
  { id: 'epf-calculator', cat: 'Calculators', name: 'EPF Calculator (India)', desc: 'Estimate your Provident Fund balance at retirement.', page: 'epf-calculator', run: (b) => calcTool(b,
      [['basic', 'Monthly Basic + DA ₹', 30000], ['balance', 'Current EPF balance ₹', 100000], ['years', 'Years until withdrawal', 20], ['rate', 'Interest rate % per year', 8.25], ['hike', 'Yearly salary hike %', 5]],
      (v) => {
        let bal = v.balance, basic = v.basic, contributed = 0;
        const months = Math.max(0, Math.round(v.years * 12));
        for (let m = 0; m < months; m++) {
          if (m > 0 && m % 12 === 0) basic *= 1 + v.hike / 100;
          const monthly = basic * 0.12 + Math.min(basic, 15000) * 0.0367 + Math.max(0, basic - 15000) * 0.12;
          bal += monthly; contributed += monthly;
          bal += bal * (v.rate / 100) / 12;
        }
        return `Estimated EPF balance: ${inr(bal)}\nYou and your employer add about ${inr(contributed)} over ${v.years} year(s); the rest is interest.\nAssumes 12% employee contribution and the employer share after the EPS pension split (8.33% of wages up to ₹15,000 goes to EPS). The actual EPFO rate changes yearly, so treat this as an estimate.`;
      }) },
  { id: 'profit-margin-calculator', cat: 'Calculators', name: 'Profit Margin Calculator', desc: 'Margin, markup and profit from cost and selling price.', page: 'profit-margin-calculator', run: (b) => calcTool(b,
      [['cost', 'Cost price ₹', 400], ['price', 'Selling price ₹', 500], ['qty', 'Quantity sold', 100]],
      (v) => {
        const profit = v.price - v.cost;
        const margin = v.price ? profit / v.price * 100 : 0;
        const markup = v.cost ? profit / v.cost * 100 : 0;
        return `Profit per item: ${inr(profit)}\nProfit margin: ${margin.toFixed(1)}% of the selling price\nMarkup: ${markup.toFixed(1)}% over the cost price\nTotal profit on ${v.qty} item(s): ${inr(profit * v.qty)}\nMargin and markup are different: margin divides by price, markup divides by cost.`;
      }) },
  { id: 'todo-list', cat: 'Productivity', name: 'To-Do List', desc: 'A simple task list saved in your browser.', page: 'todo-list', run: (b) => {
      const KEY = 'yourtool_todo';
      let items = [];
      try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch {}
      const input = el('input', { placeholder: 'Add a task and press Add' });
      const list = el('div', { class: 'out' });
      const out = el('output');
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {} };
      const render = () => {
        list.textContent = '';
        if (!items.length) list.append(el('p', {}, 'No tasks yet. Add your first one above.'));
        items.forEach((item, i) => {
          const row = el('div', { class: 'row' });
          const check = el('input', { type: 'checkbox' }); check.checked = !!item.done; check.style.flex = '0 0 auto';
          check.addEventListener('change', () => { item.done = check.checked; save(); render(); });
          const label = el('span', {}, item.text);
          if (item.done) label.style.textDecoration = 'line-through';
          const del = el('button', { type: 'button', onclick: () => { items.splice(i, 1); save(); render(); } }, 'Delete');
          del.style.flex = '0 0 auto';
          row.append(check, label, del);
          list.append(row);
        });
        const done = items.filter((i) => i.done).length;
        out.textContent = items.length ? `${done} of ${items.length} task(s) done. Saved in this browser only.` : 'Your list is saved in this browser only — no account, nothing uploaded.';
      };
      const add = () => { const text = input.value.trim(); if (!text) return; items.push({ text, done: false }); input.value = ''; save(); render(); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      b.append(el('label', {}, 'New task'), input,
        el('button', { class: 'primary', type: 'button', onclick: add }, 'Add task'), list,
        el('button', { type: 'button', onclick: () => { items = items.filter((i) => !i.done); save(); render(); } }, 'Clear completed'), out);
      render();
    } },
  { id: 'expense-tracker', cat: 'Productivity', name: 'Expense Tracker', desc: 'Track daily spending, saved in your browser.', page: 'expense-tracker', run: (b) => {
      const KEY = 'yourtool_expenses';
      let items = [];
      try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch {}
      const amount = el('input', { type: 'number', placeholder: 'Amount ₹', min: '0' });
      const cat = el('select', {}, '');
      for (const c of ['Food', 'Travel', 'Study', 'Shopping', 'Bills', 'Entertainment', 'Health', 'Other']) cat.append(el('option', { value: c }, c));
      const note = el('input', { placeholder: 'Note (optional)' });
      const list = el('div', { class: 'out' });
      const out = el('output');
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {} };
      const render = () => {
        list.textContent = '';
        const now = new Date();
        const month = items.filter((i) => { const d = new Date(i.date); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
        const total = month.reduce((s, i) => s + i.amount, 0);
        const byCat = {};
        for (const i of month) byCat[i.cat] = (byCat[i.cat] || 0) + i.amount;
        if (!items.length) list.append(el('p', {}, 'No expenses yet. Add your first one above.'));
        [...items].reverse().slice(0, 30).forEach((item) => {
          const row = el('div', { class: 'row' });
          row.append(el('span', {}, `${new Date(item.date).toLocaleDateString('en-IN')} · ${item.cat}${item.note ? ' · ' + item.note : ''}`),
            el('strong', {}, inr(item.amount)),
            el('button', { type: 'button', onclick: () => { items = items.filter((x) => x !== item); save(); render(); } }, 'Delete'));
          list.append(row);
        });
        out.textContent = `Spent this month: ${inr(total)} across ${month.length} expense(s).` +
          (Object.keys(byCat).length ? '\n' + Object.entries(byCat).sort((a, b2) => b2[1] - a[1]).map(([c, n]) => `${c}: ${inr(n)}`).join(' · ') : '') +
          '\nSaved in this browser only — clearing browser data deletes the list.';
      };
      b.append(el('label', {}, 'Amount (₹)'), amount, el('label', {}, 'Category'), cat, el('label', {}, 'Note'), note,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const amt = num(amount.value);
          if (!amt || amt <= 0) { out.textContent = 'Enter an amount above zero first.'; return; }
          items.push({ amount: amt, cat: cat.value, note: note.value.trim(), date: new Date().toISOString() });
          amount.value = ''; note.value = ''; save(); render();
        } }, 'Add expense'), list, out);
      render();
    } },
];
TOOLS.push(...BATCH4);
for (const t of BATCH4) SLUGS[t.id] = t.page;

// ---------- batch 5 tools ----------
function b5Canvas(w, h) { const c = el('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }); c.style.maxWidth = '100%'; c.style.height = 'auto'; c.style.borderRadius = '8px'; c.style.marginTop = '.6rem'; return c; }
function b5ImageInput(b, label) {
  const f = el('input', { type: 'file', accept: 'image/*' });
  b.append(el('label', {}, label || 'Image'), f);
  return f;
}
async function b5Bitmap(f, out) {
  const file = f.files && f.files[0];
  if (!file) { out.textContent = 'Please pick an image first.'; return null; }
  try { return { file, bmp: await createImageBitmap(file) }; }
  catch (e) { out.textContent = 'Could not read that image: ' + e.message; return null; }
}
function b5Save(canvas, name, out, img) {
  canvas.toBlob((blob) => {
    if (!blob) { out.textContent = 'Could not create the image file.'; return; }
    download(blob, name);
    if (img) img.src = URL.createObjectURL(blob);
    out.textContent = 'Done — ' + name + ' has downloaded.';
  }, 'image/png');
}
const b5Base = (name) => (name || 'image').replace(/\.[^.]+$/, '');
function b5HexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const b5RgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
function b5RgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}
function b5HslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  let rgb;
  if (h < 60) rgb = [c, x, 0]; else if (h < 120) rgb = [x, c, 0]; else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c]; else if (h < 300) rgb = [x, 0, c]; else rgb = [c, 0, x];
  return b5RgbToHex((rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255);
}
function b5Select(b, label, options, value) {
  const s = el('select', {}, '');
  for (const [v, t] of options) s.append(el('option', { value: v }, t));
  s.value = value != null ? value : options[0][0];
  b.append(el('label', {}, label), s);
  return s;
}
function b5Field(b, label, attrs) {
  const i = el('input', attrs || {});
  b.append(el('label', {}, label), i);
  return i;
}
const b5Fmt = (n, d = 2) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: d });

const BATCH5 = [
  { id: 'image-blur-pixelate', cat: 'Images', name: 'Blur / Pixelate Image', desc: 'Blur or pixelate a photo to hide faces, plates or details.', page: 'image-blur-pixelate', run: (b) => {
      const f = b5ImageInput(b);
      const mode = b5Select(b, 'Effect', [['blur', 'Blur'], ['pixelate', 'Pixelate']]);
      const strength = b5Field(b, 'Strength', { type: 'range', min: '2', max: '60', value: '18' });
      const out = el('output', {}, 'Pick an image, choose blur or pixelate, then download. The effect covers the whole image.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(f, out); if (!got) return;
        const { file, bmp } = got, s = +strength.value;
        const canvas = b5Canvas(bmp.width, bmp.height), ctx = canvas.getContext('2d');
        if (mode.value === 'pixelate') {
          const block = Math.max(2, s);
          const small = b5Canvas(Math.max(1, Math.round(bmp.width / block)), Math.max(1, Math.round(bmp.height / block)));
          small.getContext('2d').drawImage(bmp, 0, 0, small.width, small.height);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(small, 0, 0, bmp.width, bmp.height);
        } else {
          ctx.filter = 'blur(' + s + 'px)';
          ctx.drawImage(bmp, -s, -s, bmp.width + 2 * s, bmp.height + 2 * s);
          ctx.filter = 'none';
        }
        b5Save(canvas, b5Base(file.name) + '-' + mode.value + '.png', out, img);
      } }, 'Apply & download'), out, img);
    } },
  { id: 'circle-crop-image', cat: 'Images', name: 'Circle Crop Image', desc: 'Crop a photo into a circle with a transparent background.', page: 'circle-crop-image', run: (b) => {
      const f = b5ImageInput(b);
      const out = el('output', {}, 'Pick an image — the centre square is cropped into a transparent PNG circle, ready for profile pictures.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(f, out); if (!got) return;
        const { file, bmp } = got, side = Math.min(bmp.width, bmp.height);
        const canvas = b5Canvas(side, side), ctx = canvas.getContext('2d');
        ctx.beginPath(); ctx.arc(side / 2, side / 2, side / 2, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, side, side);
        b5Save(canvas, b5Base(file.name) + '-circle.png', out, img);
      } }, 'Crop to circle & download'), out, img);
    } },
  { id: 'image-border-maker', cat: 'Images', name: 'Image Border Maker', desc: 'Add a clean coloured border or frame around any photo.', page: 'image-border-maker', run: (b) => {
      const f = b5ImageInput(b);
      const color = b5Field(b, 'Border colour', { type: 'color', value: '#0f5257' });
      const width = b5Field(b, 'Border width (% of image width)', { type: 'range', min: '1', max: '20', value: '4' });
      const out = el('output', {}, 'Pick an image, choose a colour and width, then download the framed PNG.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(f, out); if (!got) return;
        const { file, bmp } = got, bw = Math.max(1, Math.round(bmp.width * (+width.value) / 100));
        const canvas = b5Canvas(bmp.width + 2 * bw, bmp.height + 2 * bw), ctx = canvas.getContext('2d');
        ctx.fillStyle = color.value; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bmp, bw, bw);
        b5Save(canvas, b5Base(file.name) + '-border.png', out, img);
      } }, 'Add border & download'), out, img);
    } },
  { id: 'color-palette-generator', cat: 'Images', name: 'Color Palette Generator', desc: 'Generate harmonious colour palettes from one base colour.', page: 'color-palette-generator', run: (b) => {
      const base = b5Field(b, 'Base colour', { type: 'color', value: '#0f5257' });
      const harmony = b5Select(b, 'Harmony', [['analogous', 'Analogous'], ['complementary', 'Complementary'], ['triadic', 'Triadic'], ['monochrome', 'Monochrome'], ['shades', 'Tints & shades']]);
      const swatches = el('div', { class: 'row' }); swatches.style.display = 'flex'; swatches.style.gap = '.5rem'; swatches.style.flexWrap = 'wrap'; swatches.style.marginTop = '.6rem';
      const out = el('output');
      const render = () => {
        const rgb = b5HexToRgb(base.value); if (!rgb) return;
        const [h, s, l] = b5RgbToHsl(rgb[0], rgb[1], rgb[2]);
        let cols;
        if (harmony.value === 'complementary') cols = [[h, s, l], [h, s, Math.min(85, l + 25)], [h + 180, s, l], [h + 180, s, Math.max(15, l - 20)], [h + 180, Math.max(10, s - 30), Math.min(85, l + 30)]];
        else if (harmony.value === 'triadic') cols = [[h, s, l], [h + 120, s, l], [h + 240, s, l], [h, Math.max(10, s - 25), Math.min(85, l + 28)], [h + 120, s, Math.max(15, l - 18)]];
        else if (harmony.value === 'monochrome') cols = [18, 34, 50, 66, 84].map((ll) => [h, s, ll]);
        else if (harmony.value === 'shades') cols = [[h, s, Math.max(8, l - 30)], [h, s, Math.max(12, l - 15)], [h, s, l], [h, Math.max(8, s - 20), Math.min(88, l + 18)], [h, Math.max(5, s - 35), Math.min(94, l + 34)]];
        else cols = [[h - 40, s, l], [h - 20, s, Math.min(85, l + 12)], [h, s, l], [h + 20, s, Math.max(15, l - 12)], [h + 40, s, l]];
        const hexes = cols.map(([hh, ss, ll]) => b5HslToHex(hh, ss, ll).toUpperCase());
        swatches.textContent = '';
        for (const hex of hexes) {
          const card = el('button', { type: 'button', title: 'Copy ' + hex, onclick: async (e) => { await navigator.clipboard.writeText(hex); e.target.textContent = 'Copied ✓'; setTimeout(() => { e.target.textContent = hex; }, 1200); } }, hex);
          card.style.background = hex; card.style.color = '#fff'; card.style.textShadow = '0 1px 3px rgba(0,0,0,.7)';
          card.style.minWidth = '96px'; card.style.minHeight = '72px'; card.style.borderRadius = '8px'; card.style.border = '1px solid rgba(0,0,0,.2)';
          swatches.append(card);
        }
        out.textContent = hexes.join('  ·  ') + '\nClick any swatch to copy its HEX code.';
      };
      base.addEventListener('input', render); harmony.addEventListener('change', render);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { base.value = b5HslToHex(Math.random() * 360, 45 + Math.random() * 45, 35 + Math.random() * 30); render(); } }, 'Random palette'), swatches, out, copyBtn(() => out.textContent.split('\n')[0].replace(/  ·  /g, ', ')));
      render();
    } },
  { id: 'color-palette-extractor', cat: 'Images', name: 'Color Palette Extractor', desc: 'Extract the main colours from any image as HEX codes.', page: 'color-palette-extractor', run: (b) => {
      const f = b5ImageInput(b);
      const swatches = el('div', { class: 'row' }); swatches.style.display = 'flex'; swatches.style.gap = '.5rem'; swatches.style.flexWrap = 'wrap'; swatches.style.marginTop = '.6rem';
      const out = el('output', {}, 'Pick an image to pull out its six most common colours.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(f, out); if (!got) return;
        const { bmp } = got, W = 120, H = Math.max(1, Math.round(120 * bmp.height / bmp.width));
        const canvas = b5Canvas(W, H), ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0, W, H);
        let data;
        try { data = ctx.getImageData(0, 0, W, H).data; } catch (e) { out.textContent = 'Could not read pixels from that image.'; return; }
        const buckets = new Map(); let total = 0;
        for (let i = 0; i < data.length; i += 16) {
          if (data[i + 3] < 128) continue;
          const key = [data[i], data[i + 1], data[i + 2]].map((v) => Math.round(v / 32) * 32).join(',');
          const cur = buckets.get(key) || { n: 0, r: 0, g: 0, bl: 0 };
          cur.n++; cur.r += data[i]; cur.g += data[i + 1]; cur.bl += data[i + 2];
          buckets.set(key, cur); total++;
        }
        const top = [...buckets.values()].sort((a, c) => c.n - a.n).slice(0, 6);
        swatches.textContent = '';
        const lines = top.map((t) => {
          const hex = b5RgbToHex(t.r / t.n, t.g / t.n, t.bl / t.n).toUpperCase();
          const pct = total ? Math.round(1000 * t.n / total) / 10 : 0;
          const card = el('button', { type: 'button', title: 'Copy ' + hex, onclick: async (e) => { await navigator.clipboard.writeText(hex); e.target.textContent = 'Copied ✓'; setTimeout(() => { e.target.textContent = hex; }, 1200); } }, hex);
          card.style.background = hex; card.style.color = '#fff'; card.style.textShadow = '0 1px 3px rgba(0,0,0,.7)';
          card.style.minWidth = '96px'; card.style.minHeight = '72px'; card.style.borderRadius = '8px'; card.style.border = '1px solid rgba(0,0,0,.2)';
          swatches.append(card);
          return hex + ' — about ' + pct + '% of the image';
        });
        out.textContent = lines.join('\n') + '\nClick any swatch to copy its HEX code.';
      } }, 'Extract colours'), swatches, out);
    } },
  { id: 'contrast-checker', cat: 'Developer', name: 'Contrast Checker (WCAG)', desc: 'Check text/background contrast against WCAG AA and AAA.', page: 'contrast-checker', run: (b) => {
      const fg = b5Field(b, 'Text colour', { type: 'color', value: '#ffffff' });
      const bg = b5Field(b, 'Background colour', { type: 'color', value: '#0f5257' });
      const preview = el('div', {}, 'The quick brown fox jumps over the lazy dog. 1234567890');
      preview.style.padding = '1rem'; preview.style.borderRadius = '8px'; preview.style.marginTop = '.6rem'; preview.style.fontSize = '1.1rem';
      const out = el('output');
      const lum = (hex) => {
        const rgb = b5HexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      };
      const render = () => {
        preview.style.color = fg.value; preview.style.background = bg.value;
        const l1 = lum(fg.value), l2 = lum(bg.value);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const mark = (need) => (ratio >= need ? 'PASS' : 'FAIL') + ' (needs ' + need + ':1)';
        out.textContent = 'Contrast ratio: ' + ratio.toFixed(2) + ':1\n' +
          'AA normal text: ' + mark(4.5) + '\nAA large text (18pt+ / 14pt bold): ' + mark(3) + '\n' +
          'AAA normal text: ' + mark(7) + '\nAAA large text: ' + mark(4.5);
      };
      fg.addEventListener('input', render); bg.addEventListener('input', render);
      b.append(el('button', { type: 'button', onclick: () => { const t = fg.value; fg.value = bg.value; bg.value = t; render(); } }, 'Swap colours'), preview, out);
      render();
    } },
  { id: 'css-flexbox-generator', cat: 'Developer', name: 'CSS Flexbox Generator', desc: 'Build flexbox layouts visually and copy the CSS.', page: 'css-flexbox-generator', run: (b) => {
      const dir = b5Select(b, 'flex-direction', [['row', 'row'], ['row-reverse', 'row-reverse'], ['column', 'column'], ['column-reverse', 'column-reverse']]);
      const justify = b5Select(b, 'justify-content', [['flex-start', 'flex-start'], ['center', 'center'], ['flex-end', 'flex-end'], ['space-between', 'space-between'], ['space-around', 'space-around'], ['space-evenly', 'space-evenly']]);
      const align = b5Select(b, 'align-items', [['stretch', 'stretch'], ['flex-start', 'flex-start'], ['center', 'center'], ['flex-end', 'flex-end'], ['baseline', 'baseline']]);
      const wrap = b5Select(b, 'flex-wrap', [['nowrap', 'nowrap'], ['wrap', 'wrap'], ['wrap-reverse', 'wrap-reverse']]);
      const gap = b5Field(b, 'gap (px)', { type: 'number', value: '12', min: '0' });
      const preview = el('div'); preview.style.display = 'flex'; preview.style.border = '1px dashed currentColor';
      preview.style.borderRadius = '8px'; preview.style.padding = '.6rem'; preview.style.minHeight = '120px'; preview.style.marginTop = '.6rem';
      for (let i = 1; i <= 4; i++) {
        const box = el('div', {}, String(i));
        box.style.background = '#0f5257'; box.style.color = '#fff'; box.style.padding = '1rem 1.4rem'; box.style.borderRadius = '6px';
        preview.append(box);
      }
      const out = el('output');
      const render = () => {
        preview.style.flexDirection = dir.value; preview.style.justifyContent = justify.value;
        preview.style.alignItems = align.value; preview.style.flexWrap = wrap.value;
        preview.style.gap = (Math.max(0, num(gap.value))) + 'px';
        out.textContent = '.container {\n  display: flex;\n  flex-direction: ' + dir.value + ';\n  justify-content: ' + justify.value +
          ';\n  align-items: ' + align.value + ';\n  flex-wrap: ' + wrap.value + ';\n  gap: ' + Math.max(0, num(gap.value)) + 'px;\n}';
      };
      for (const s of [dir, justify, align, wrap]) s.addEventListener('change', render);
      gap.addEventListener('input', render);
      b.append(preview, out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'css-grid-generator', cat: 'Developer', name: 'CSS Grid Generator', desc: 'Build CSS grid layouts visually and copy the CSS.', page: 'css-grid-generator', run: (b) => {
      const cols = b5Field(b, 'Columns', { type: 'number', value: '3', min: '1', max: '12' });
      const rows = b5Field(b, 'Rows (preview boxes)', { type: 'number', value: '2', min: '1', max: '8' });
      const gap = b5Field(b, 'gap (px)', { type: 'number', value: '12', min: '0' });
      const justify = b5Select(b, 'justify-items', [['stretch', 'stretch'], ['start', 'start'], ['center', 'center'], ['end', 'end']]);
      const align = b5Select(b, 'align-items', [['stretch', 'stretch'], ['start', 'start'], ['center', 'center'], ['end', 'end']]);
      const preview = el('div'); preview.style.display = 'grid'; preview.style.border = '1px dashed currentColor';
      preview.style.borderRadius = '8px'; preview.style.padding = '.6rem'; preview.style.marginTop = '.6rem';
      const out = el('output');
      const render = () => {
        const c = Math.max(1, Math.min(12, Math.round(num(cols.value, 3))));
        const r = Math.max(1, Math.min(8, Math.round(num(rows.value, 2))));
        preview.style.gridTemplateColumns = 'repeat(' + c + ', 1fr)';
        preview.style.gap = Math.max(0, num(gap.value)) + 'px';
        preview.style.justifyItems = justify.value; preview.style.alignItems = align.value;
        preview.textContent = '';
        for (let i = 1; i <= c * r; i++) {
          const box = el('div', {}, String(i));
          box.style.background = '#0f5257'; box.style.color = '#fff'; box.style.padding = '1rem'; box.style.borderRadius = '6px'; box.style.textAlign = 'center';
          preview.append(box);
        }
        out.textContent = '.container {\n  display: grid;\n  grid-template-columns: repeat(' + c + ', 1fr);\n  gap: ' +
          Math.max(0, num(gap.value)) + 'px;\n  justify-items: ' + justify.value + ';\n  align-items: ' + align.value + ';\n}';
      };
      for (const s of [justify, align]) s.addEventListener('change', render);
      for (const i of [cols, rows, gap]) i.addEventListener('input', render);
      b.append(preview, out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'markdown-table-generator', cat: 'Developer', name: 'Markdown Table Generator', desc: 'Turn pasted rows (tabs or commas) into a Markdown table.', page: 'markdown-table-generator', run: (b) => {
      const t = el('textarea', { rows: '7', placeholder: 'Name, Price, Stock\nPen, 10, 50\nNotebook, 60, 20' });
      const align = b5Select(b, 'Column alignment', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]);
      const out = el('output', {}, 'Paste rows above — the first row becomes the header. Commas or tabs both work.');
      const render = () => {
        const lines = t.value.split('\n').map((l) => l.trim()).filter(Boolean);
        if (!lines.length) { out.textContent = 'Paste rows above — the first row becomes the header.'; return; }
        const rows = lines.map((l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((c) => c.trim().replace(/\|/g, '\\|')));
        const width = Math.max(...rows.map((r) => r.length));
        const pad = (r) => { const x = r.slice(); while (x.length < width) x.push(''); return x; };
        const sep = { left: ':---', center: ':---:', right: '---:' }[align.value];
        const md = ['| ' + pad(rows[0]).join(' | ') + ' |', '| ' + Array(width).fill(sep).join(' | ') + ' |']
          .concat(rows.slice(1).map((r) => '| ' + pad(r).join(' | ') + ' |'));
        out.textContent = md.join('\n');
      };
      t.addEventListener('input', render); align.addEventListener('change', render);
      b.append(el('label', {}, 'Rows (first row = header)'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'cron-expression-generator', cat: 'Developer', name: 'Cron Expression Generator', desc: 'Build a cron schedule and read it in plain English.', page: 'cron-expression-generator', run: (b) => {
      const preset = b5Select(b, 'Preset', [['custom', 'Custom fields below'], ['min', 'Every minute'], ['hour', 'Every hour'], ['daily', 'Daily at 09:00'], ['weekday', 'Weekdays at 09:00'], ['weekly', 'Weekly (Monday 09:00)'], ['monthly', 'Monthly (1st, 09:00)']], 'daily');
      const minute = b5Field(b, 'Minute (0–59)', { value: '0' });
      const hour = b5Field(b, 'Hour (0–23)', { value: '9' });
      const dom = b5Field(b, 'Day of month (1–31)', { value: '*' });
      const month = b5Field(b, 'Month (1–12)', { value: '*' });
      const dow = b5Field(b, 'Day of week (0–6, 0 = Sunday)', { value: '*' });
      const out = el('output');
      const presets = { min: ['*', '*', '*', '*', '*'], hour: ['0', '*', '*', '*', '*'], daily: ['0', '9', '*', '*', '*'], weekday: ['0', '9', '*', '*', '1-5'], weekly: ['0', '9', '*', '*', '1'], monthly: ['0', '9', '1', '*', '*'] };
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const describe = (f) => {
        const [mi, h, d, mo, w] = f;
        const time = /^\d+$/.test(mi) && /^\d+$/.test(h) ? 'at ' + String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0') : null;
        if (f.every((x) => x === '*')) return 'Runs every minute.';
        if (mi === '0' && h === '*' && d === '*' && mo === '*' && w === '*') return 'Runs at the start of every hour.';
        if (time && d === '*' && mo === '*' && w === '*') return 'Runs every day ' + time + '.';
        if (time && d === '*' && mo === '*' && w === '1-5') return 'Runs Monday to Friday ' + time + '.';
        if (time && d === '*' && mo === '*' && /^[0-6]$/.test(w)) return 'Runs every ' + days[+w] + ' ' + time + '.';
        if (time && /^\d+$/.test(d) && mo === '*' && w === '*') return 'Runs on day ' + d + ' of every month ' + time + '.';
        return 'Custom schedule — fields are minute, hour, day of month, month, day of week. * means every value; */n means every n; a-b is a range; commas list values.';
      };
      const valid = (v, lo, hi) => /^(\*|\*\/\d+|\d+|\d+-\d+|\d+(,\d+)*)$/.test(v) &&
        v.split(/[,\/-]/).filter((x) => x && x !== '*').every((x) => +x >= lo && +x <= hi);
      const render = () => {
        if (preset.value !== 'custom') {
          const p = presets[preset.value];
          [minute, hour, dom, month, dow].forEach((input, i) => { input.value = p[i]; });
        }
        const f = [minute, hour, dom, month, dow].map((i) => i.value.trim() || '*');
        const ranges = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
        const bad = f.findIndex((v, i) => !valid(v, ranges[i][0], ranges[i][1]));
        out.textContent = bad >= 0
          ? 'Field ' + (bad + 1) + ' ("' + f[bad] + '") is not valid here. Use *, a number in range, a range like 1-5, a list like 1,15, or a step like */15.'
          : f.join(' ') + '\n' + describe(f) + '\nTimes follow the server clock (usually UTC on cloud hosts) — check your host timezone.';
      };
      preset.addEventListener('change', render);
      for (const i of [minute, hour, dom, month, dow]) i.addEventListener('input', () => { preset.value = 'custom'; render(); });
      b.append(out, copyBtn(() => out.textContent.split('\n')[0]));
      render();
    } },
  { id: 'timestamp-converter', cat: 'Developer', name: 'Timestamp Converter', desc: 'Convert Unix timestamps to dates and dates to timestamps.', page: 'timestamp-converter', run: (b) => {
      const epoch = b5Field(b, 'Unix timestamp (seconds or milliseconds)', { placeholder: 'e.g. 1766534400' });
      const when = b5Field(b, 'Date & time', { type: 'datetime-local' });
      const out = el('output');
      const show = (ms, label) => {
        const d = new Date(ms);
        out.textContent = label + '\nLocal: ' + d.toLocaleString('en-IN') + '\nUTC: ' + d.toUTCString() +
          '\nISO 8601: ' + d.toISOString() + '\nSeconds: ' + Math.floor(ms / 1000) + '\nMilliseconds: ' + ms;
      };
      const render = () => {
        const v = epoch.value.trim();
        if (v) {
          const n = Number(v);
          if (!isFinite(n)) { out.textContent = 'Enter a numeric timestamp, or pick a date below.'; return; }
          show(Math.abs(n) < 1e12 ? n * 1000 : n, 'That timestamp is:');
          return;
        }
        if (when.value) { show(new Date(when.value).getTime(), 'That date is:'); return; }
        show(Date.now(), 'Right now:');
      };
      epoch.addEventListener('input', render); when.addEventListener('input', () => { epoch.value = ''; render(); });
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { epoch.value = ''; when.value = ''; render(); } }, 'Use current time'), out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'html-entity-encode-decode', cat: 'Developer', name: 'HTML Entity Encode / Decode', desc: 'Encode text to HTML entities or decode entities back.', page: 'html-entity-encode-decode', run: (b) => {
      const t = el('textarea', { rows: '6', placeholder: 'Type or paste text / HTML entities…' });
      const mode = b5Select(b, 'Direction', [['encode', 'Encode to entities'], ['decode', 'Decode entities to text']]);
      const out = el('output', {}, 'Your result appears here as you type.');
      const render = () => {
        if (!t.value) { out.textContent = 'Your result appears here as you type.'; return; }
        if (mode.value === 'encode') {
          out.textContent = t.value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
            .replace(/[^\x00-\x7F]/g, (c) => '&#' + c.codePointAt(0) + ';');
        } else {
          const ta = document.createElement('textarea');
          ta.innerHTML = t.value;
          out.textContent = ta.value;
        }
      };
      t.addEventListener('input', render); mode.addEventListener('change', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'calorie-calculator', cat: 'Calculators', name: 'Calorie Calculator', desc: 'Daily calorie needs (BMR & TDEE) from age, weight and activity.', page: 'calorie-calculator', run: (b) => {
      const sex = b5Select(b, 'Sex', [['male', 'Male'], ['female', 'Female']]);
      const age = b5Field(b, 'Age (years)', { type: 'number', value: '25', min: '10', max: '100' });
      const weight = b5Field(b, 'Weight (kg)', { type: 'number', value: '65', min: '20' });
      const height = b5Field(b, 'Height (cm)', { type: 'number', value: '170', min: '100' });
      const activity = b5Select(b, 'Activity level', [['1.2', 'Sedentary (desk job, little exercise)'], ['1.375', 'Light (exercise 1–3 days/week)'], ['1.55', 'Moderate (exercise 3–5 days/week)'], ['1.725', 'Active (exercise 6–7 days/week)'], ['1.9', 'Very active (athlete / physical job)']], '1.375');
      const out = el('output');
      const render = () => {
        const a = num(age.value), w = num(weight.value), h = num(height.value);
        if (!a || !w || !h) { out.textContent = 'Enter your age, weight and height.'; return; }
        const bmr = 10 * w + 6.25 * h - 5 * a + (sex.value === 'male' ? 5 : -161);
        const tdee = bmr * parseFloat(activity.value);
        out.textContent = 'BMR (calories at complete rest): ' + b5Fmt(bmr, 0) + ' kcal/day\n' +
          'Maintenance (TDEE): ' + b5Fmt(tdee, 0) + ' kcal/day\n' +
          'Mild weight loss (−250 kcal): ' + b5Fmt(tdee - 250, 0) + ' kcal/day\n' +
          'Weight loss (−500 kcal): ' + b5Fmt(tdee - 500, 0) + ' kcal/day\n' +
          'Weight gain (+300 kcal): ' + b5Fmt(tdee + 300, 0) + ' kcal/day\n' +
          'Estimate from the Mifflin-St Jeor equation — individual needs vary. This is general information, not medical advice.';
      };
      for (const i of [sex, activity]) i.addEventListener('change', render);
      for (const i of [age, weight, height]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'water-intake-calculator', cat: 'Calculators', name: 'Water Intake Calculator', desc: 'How much water to drink daily for your weight and activity.', page: 'water-intake-calculator', run: (b) => {
      const weight = b5Field(b, 'Weight (kg)', { type: 'number', value: '65', min: '20' });
      const exercise = b5Field(b, 'Exercise (minutes per day)', { type: 'number', value: '30', min: '0' });
      const climate = b5Select(b, 'Climate', [['normal', 'Normal'], ['hot', 'Hot / humid']]);
      const out = el('output');
      const render = () => {
        const w = num(weight.value);
        if (!w) { out.textContent = 'Enter your weight.'; return; }
        let ml = w * 35 + num(exercise.value) * 12;
        if (climate.value === 'hot') ml *= 1.1;
        out.textContent = 'Suggested water: about ' + (ml / 1000).toFixed(1) + ' litres per day (' + b5Fmt(ml, 0) + ' ml), roughly ' +
          Math.round(ml / 250) + ' glasses of 250 ml.\n' +
          'Based on ~35 ml per kg of body weight, plus extra for exercise' + (climate.value === 'hot' ? ' and hot weather' : '') +
          '. Food also provides water, and thirst is a good guide. General guidance only, not medical advice.';
      };
      climate.addEventListener('change', render);
      for (const i of [weight, exercise]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'fuel-cost-calculator', cat: 'Calculators', name: 'Fuel Cost Calculator', desc: 'Trip fuel cost from distance, mileage and fuel price.', page: 'fuel-cost-calculator', run: (b) => {
      const dist = b5Field(b, 'Distance (km)', { type: 'number', value: '300', min: '0' });
      const mileage = b5Field(b, 'Mileage (km per litre)', { type: 'number', value: '18', min: '1' });
      const price = b5Field(b, 'Fuel price (₹ per litre)', { type: 'number', value: '95', min: '0' });
      const people = b5Field(b, 'Split between (people)', { type: 'number', value: '1', min: '1' });
      const out = el('output');
      const render = () => {
        const d = num(dist.value), m = num(mileage.value), p = num(price.value);
        if (!d || !m) { out.textContent = 'Enter the distance and your vehicle mileage.'; return; }
        const litres = d / m, cost = litres * p, n = Math.max(1, Math.round(num(people.value, 1)));
        out.textContent = 'Fuel needed: ' + litres.toFixed(1) + ' litres\nTotal cost: ' + inr(cost) +
          '\nCost per km: ₹' + (cost / d).toFixed(2) +
          (n > 1 ? '\nPer person (' + n + ' people): ' + inr(cost / n) : '') +
          '\nRound trip would be about ' + inr(cost * 2) + ' and ' + (litres * 2).toFixed(1) + ' litres.';
      };
      for (const i of [dist, mileage, price, people]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'electricity-bill-calculator', cat: 'Calculators', name: 'Electricity Bill Calculator', desc: 'Estimate your electricity bill from units and your tariff.', page: 'electricity-bill-calculator', run: (b) => {
      const units = b5Field(b, 'Units used (kWh)', { type: 'number', value: '250', min: '0' });
      const rate = b5Field(b, 'Rate (₹ per unit, from your bill)', { type: 'number', value: '7', min: '0' });
      const fixed = b5Field(b, 'Fixed / meter charge (₹)', { type: 'number', value: '100', min: '0' });
      const duty = b5Field(b, 'Electricity duty / tax (%)', { type: 'number', value: '5', min: '0' });
      const out = el('output');
      const render = () => {
        const u = num(units.value), r = num(rate.value), fx = num(fixed.value), du = num(duty.value);
        const energy = u * r, tax = (energy + fx) * du / 100, total = energy + fx + tax;
        out.textContent = 'Energy charges: ' + inr(energy) + ' (' + b5Fmt(u, 0) + ' units × ₹' + r + ')\n' +
          'Fixed charge: ' + inr(fx) + '\nDuty/tax (' + du + '%): ' + inr(tax) +
          '\nEstimated bill: ' + inr(total) + '\nAverage cost per unit: ₹' + (u ? (total / u).toFixed(2) : '0') +
          '\nTariffs use slabs that differ by state and provider, so enter the average rate from your last bill for a close estimate. Your official bill may differ.';
      };
      for (const i of [units, rate, fixed, duty]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'date-calculator', cat: 'Calculators', name: 'Date Calculator', desc: 'Add or subtract days, weeks, months and years from a date.', page: 'date-calculator', run: (b) => {
      const start = b5Field(b, 'Start date', { type: 'date' });
      start.value = new Date().toISOString().slice(0, 10);
      const mode = b5Select(b, 'Operation', [['add', 'Add'], ['subtract', 'Subtract']]);
      const days = b5Field(b, 'Days', { type: 'number', value: '30', min: '0' });
      const weeks = b5Field(b, 'Weeks', { type: 'number', value: '0', min: '0' });
      const months = b5Field(b, 'Months', { type: 'number', value: '0', min: '0' });
      const years = b5Field(b, 'Years', { type: 'number', value: '0', min: '0' });
      const out = el('output');
      const render = () => {
        if (!start.value) { out.textContent = 'Pick a start date.'; return; }
        const sign = mode.value === 'add' ? 1 : -1;
        const d = new Date(start.value + 'T00:00:00');
        d.setFullYear(d.getFullYear() + sign * Math.round(num(years.value)));
        d.setMonth(d.getMonth() + sign * Math.round(num(months.value)));
        d.setDate(d.getDate() + sign * (Math.round(num(days.value)) + 7 * Math.round(num(weeks.value))));
        const nice = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        out.textContent = 'Result: ' + nice + '\nISO date: ' + d.toISOString().slice(0, 10);
      };
      mode.addEventListener('change', render);
      for (const i of [start, days, weeks, months, years]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'business-days-calculator', cat: 'Calculators', name: 'Business Days Calculator', desc: 'Count working days between two dates, excluding weekends.', page: 'business-days-calculator', run: (b) => {
      const start = b5Field(b, 'Start date', { type: 'date' });
      const end = b5Field(b, 'End date', { type: 'date' });
      const today = new Date(), later = new Date(Date.now() + 30 * 864e5);
      start.value = today.toISOString().slice(0, 10);
      end.value = later.toISOString().slice(0, 10);
      const out = el('output');
      const render = () => {
        if (!start.value || !end.value) { out.textContent = 'Pick both dates.'; return; }
        let a = new Date(start.value + 'T00:00:00'), c = new Date(end.value + 'T00:00:00');
        if (c < a) { const t = a; a = c; c = t; }
        let business = 0, weekend = 0;
        for (let d = new Date(a); d <= c; d.setDate(d.getDate() + 1)) {
          if (d.getDay() === 0 || d.getDay() === 6) weekend++; else business++;
        }
        out.textContent = 'Business days (Mon–Fri, both dates included): ' + business +
          '\nWeekend days: ' + weekend + '\nTotal days: ' + (business + weekend) +
          '\nPublic holidays are not subtracted — check your local holiday list for deadlines.';
      };
      for (const i of [start, end]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'aspect-ratio-calculator', cat: 'Calculators', name: 'Aspect Ratio Calculator', desc: 'Simplify a width:height ratio and scale dimensions.', page: 'aspect-ratio-calculator', run: (b) => {
      const w = b5Field(b, 'Width', { type: 'number', value: '1920', min: '1' });
      const h = b5Field(b, 'Height', { type: 'number', value: '1080', min: '1' });
      const newW = b5Field(b, 'New width (optional)', { type: 'number', value: '1280', min: '0' });
      const out = el('output');
      const gcd = (a, c) => (c ? gcd(c, a % c) : a);
      const render = () => {
        const W = num(w.value), H = num(h.value);
        if (!W || !H) { out.textContent = 'Enter a width and height.'; return; }
        const g = gcd(Math.round(W), Math.round(H));
        const ratio = W / H;
        const common = [[16, 9], [4, 3], [3, 2], [1, 1], [9, 16], [21, 9], [2.39, 1]].find(([a, c]) => Math.abs(ratio - a / c) < 0.01);
        out.textContent = 'Aspect ratio: ' + Math.round(W / g) + ':' + Math.round(H / g) + '  (' + ratio.toFixed(3) + ':1)' +
          (common ? '\nThis matches the common ' + common[0] + ':' + common[1] + ' ratio.' : '') +
          (num(newW.value) ? '\nAt width ' + b5Fmt(num(newW.value), 0) + ', height = ' + b5Fmt(num(newW.value) / ratio, 1) +
            '\nAt height ' + b5Fmt(num(newW.value), 0) + ', width = ' + b5Fmt(num(newW.value) * ratio, 1) : '');
      };
      for (const i of [w, h, newW]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'ppi-calculator', cat: 'Calculators', name: 'PPI Calculator', desc: 'Screen pixel density (PPI) from size and resolution.', page: 'ppi-calculator', run: (b) => {
      const diag = b5Field(b, 'Screen size (inches, diagonal)', { type: 'number', value: '6.7', min: '1' });
      const w = b5Field(b, 'Resolution width (px)', { type: 'number', value: '1080', min: '1' });
      const h = b5Field(b, 'Resolution height (px)', { type: 'number', value: '2400', min: '1' });
      const out = el('output');
      const render = () => {
        const d = num(diag.value), W = num(w.value), H = num(h.value);
        if (!d || !W || !H) { out.textContent = 'Enter the screen size and resolution.'; return; }
        const ppi = Math.hypot(W, H) / d;
        out.textContent = 'Pixel density: ' + Math.round(ppi) + ' PPI\n' +
          'Dot pitch: ' + (25.4 / ppi).toFixed(3) + ' mm\n' +
          'Screen size: ' + (d * W / Math.hypot(W, H) * 2.54).toFixed(1) + ' × ' + (d * H / Math.hypot(W, H) * 2.54).toFixed(1) + ' cm\n' +
          (ppi >= 300 ? 'At 300+ PPI, individual pixels are very hard to see at normal phone distance.' :
           ppi >= 200 ? 'Sharp for a laptop or tablet at arm\'s length.' : 'Pixels may be visible up close; fine for TVs viewed from a distance.');
      };
      for (const i of [diag, w, h]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'download-time-calculator', cat: 'Calculators', name: 'Download Time Calculator', desc: 'How long a download takes at your internet speed.', page: 'download-time-calculator', run: (b) => {
      const size = b5Field(b, 'File size', { type: 'number', value: '1.5', min: '0' });
      const unit = b5Select(b, 'Size unit', [['MB', 'MB'], ['GB', 'GB'], ['KB', 'KB']], 'GB');
      const speed = b5Field(b, 'Internet speed (Mbps)', { type: 'number', value: '50', min: '0' });
      const out = el('output');
      const nice = (sec) => {
        if (sec < 60) return Math.ceil(sec) + ' seconds';
        if (sec < 3600) return Math.floor(sec / 60) + ' min ' + Math.ceil(sec % 60) + ' sec';
        return Math.floor(sec / 3600) + ' hr ' + Math.round((sec % 3600) / 60) + ' min';
      };
      const render = () => {
        const mult = { KB: 1e3, MB: 1e6, GB: 1e9 }[unit.value];
        const bits = num(size.value) * mult * 8, mbps = num(speed.value);
        if (!bits || !mbps) { out.textContent = 'Enter the file size and your speed in Mbps.'; return; }
        out.textContent = 'At ' + mbps + ' Mbps: about ' + nice(bits / (mbps * 1e6)) +
          '\nFor comparison — 10 Mbps: ' + nice(bits / 1e7) + ' · 100 Mbps: ' + nice(bits / 1e8) + ' · 1 Gbps: ' + nice(bits / 1e9) +
          '\nReal downloads are usually a little slower than the plan speed.';
      };
      unit.addEventListener('change', render);
      for (const i of [size, speed]) i.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'statistics-calculator', cat: 'Calculators', name: 'Statistics Calculator', desc: 'Mean, median, mode, standard deviation and more.', page: 'statistics-calculator', run: (b) => {
      const t = el('textarea', { rows: '5', placeholder: 'Paste numbers separated by commas, spaces or lines\ne.g. 12, 15, 15, 20, 23, 42' });
      const out = el('output', {}, 'Paste your numbers — results update as you type.');
      const render = () => {
        const xs = (t.value.match(/-?\d+(\.\d+)?/g) || []).map(Number);
        if (!xs.length) { out.textContent = 'Paste your numbers — results update as you type.'; return; }
        const sorted = [...xs].sort((a, c) => a - c), n = xs.length;
        const sum = xs.reduce((a, c) => a + c, 0), mean = sum / n;
        const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
        const freq = new Map(); xs.forEach((x) => freq.set(x, (freq.get(x) || 0) + 1));
        const maxF = Math.max(...freq.values());
        const modes = [...freq.entries()].filter(([, f]) => f === maxF).map(([x]) => x);
        const varPop = xs.reduce((a, x) => a + (x - mean) ** 2, 0) / n;
        const varSample = n > 1 ? xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) : 0;
        const q = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
        out.textContent = 'Count: ' + n + '\nSum: ' + b5Fmt(sum) + '\nMean (average): ' + b5Fmt(mean, 4) +
          '\nMedian: ' + b5Fmt(median, 4) + '\nMode: ' + (maxF > 1 ? modes.join(', ') + ' (×' + maxF + ')' : 'none — every value appears once') +
          '\nMin: ' + sorted[0] + ' · Max: ' + sorted[n - 1] + ' · Range: ' + b5Fmt(sorted[n - 1] - sorted[0]) +
          '\nQ1: ' + q(0.25) + ' · Q3: ' + q(0.75) +
          '\nStandard deviation (population): ' + b5Fmt(Math.sqrt(varPop), 4) +
          '\nStandard deviation (sample): ' + b5Fmt(Math.sqrt(varSample), 4) +
          '\nVariance (population): ' + b5Fmt(varPop, 4);
      };
      t.addEventListener('input', render);
      b.append(el('label', {}, 'Numbers'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'prime-number-checker', cat: 'Calculators', name: 'Prime Number Checker', desc: 'Check if a number is prime, with its factors.', page: 'prime-number-checker', run: (b) => {
      const input = b5Field(b, 'Number', { type: 'number', value: '97', min: '0' });
      const out = el('output');
      const isPrime = (n) => {
        if (n < 2) return false;
        if (n % 2 === 0) return n === 2;
        for (let i = 3; i * i <= n; i += 2) if (n % i === 0) return false;
        return true;
      };
      const render = () => {
        const n = Math.floor(num(input.value));
        if (!n || n < 1) { out.textContent = 'Enter a whole number above zero.'; return; }
        if (n > 1e12) { out.textContent = 'Please keep it at or below 1,000,000,000,000 so the check stays instant.'; return; }
        const prime = isPrime(n);
        let extra = '';
        if (!prime && n > 1) {
          const factors = [];
          for (let i = 1; i * i <= n && factors.length < 24; i++) if (n % i === 0) { factors.push(i); if (i !== n / i) factors.push(n / i); }
          extra = '\nFactors include: ' + factors.sort((a, c) => a - c).join(', ') + (factors.length >= 24 ? ', …' : '');
        }
        let next = n + 1; while (!isPrime(next)) next++;
        let prev = n - 1; while (prev >= 2 && !isPrime(prev)) prev--;
        out.textContent = n.toLocaleString('en-IN') + (prime ? ' is a prime number ✓' : ' is not a prime number.') + extra +
          '\nNext prime: ' + next.toLocaleString('en-IN') + (prev >= 2 ? '\nPrevious prime: ' + prev.toLocaleString('en-IN') : '');
      };
      input.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'gcd-lcm-calculator', cat: 'Calculators', name: 'GCD & LCM Calculator', desc: 'Greatest common divisor and least common multiple.', page: 'gcd-lcm-calculator', run: (b) => {
      const input = b5Field(b, 'Numbers (comma or space separated)', { value: '24, 36, 60' });
      const out = el('output');
      const gcd2 = (a, c) => (c === 0n ? a : gcd2(c, a % c));
      const render = () => {
        const parts = input.value.split(/[\s,]+/).filter(Boolean);
        let nums;
        try { nums = parts.map((p) => { const v = BigInt(p); return v < 0n ? -v : v; }).filter((v) => v > 0n); }
        catch (e) { out.textContent = 'Enter whole numbers only, like 24, 36, 60.'; return; }
        if (nums.length < 2) { out.textContent = 'Enter at least two whole numbers.'; return; }
        const g = nums.reduce((a, c) => gcd2(a, c));
        const l = nums.reduce((a, c) => (a / gcd2(a, c)) * c);
        out.textContent = 'Numbers: ' + nums.join(', ') + '\nGCD (HCF): ' + g.toString() + '\nLCM: ' + l.toString();
      };
      input.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'passphrase-generator', cat: 'Security', name: 'Passphrase Generator', desc: 'Memorable word passphrases, generated securely on-device.', page: 'passphrase-generator', run: (b) => {
      const WORDS = 'river mountain silver garden window planet orange bridge castle forest meadow thunder velvet harbor lantern compass marble pillow rocket saddle timber umbrella valley walnut yellow zephyr anchor basket candle dolphin ember falcon glacier hammer island jungle kitten ladder magnet needle ocean palace quartz ribbon sunset temple urban violet whisper xenon yogurt zebra amber beacon cinder desert echo feather granite horizon ivory jasmine kettle lagoon mirror nectar oasis pepper quiver raven saffron topaz unity voyage willow breezewood almond breeze cedar dune elm fjord grove hazel indigo juniper krill lotus maple nutmeg onyx pine quince rowan spruce tulip ursa vine wren yarrow zinc atlas birch clover delta ester flint garnet heather iris jade kelp lilac mint opal pearl quest reed sage thyme umber vervain wheat xylem yucca zinnia'.split(' ');
      const count = b5Field(b, 'Words', { type: 'number', value: '5', min: '3', max: '10' });
      const sep = b5Select(b, 'Separator', [['-', 'Hyphen (-)'], [' ', 'Space'], ['.', 'Dot (.)'], ['_', 'Underscore (_)']]);
      const cap = b5Select(b, 'Capitalise first letter of each word', [['yes', 'Yes'], ['no', 'No']]);
      const digit = b5Select(b, 'Add a random number at the end', [['yes', 'Yes'], ['no', 'No']]);
      const out = el('output');
      const rand = (max) => {
        const arr = new Uint32Array(1);
        const limit = Math.floor(4294967296 / max) * max;
        do { crypto.getRandomValues(arr); } while (arr[0] >= limit);
        return arr[0] % max;
      };
      const generate = () => {
        const n = Math.max(3, Math.min(10, Math.round(num(count.value, 5))));
        const words = [];
        for (let i = 0; i < n; i++) {
          let w = WORDS[rand(WORDS.length)];
          if (cap.value === 'yes') w = w[0].toUpperCase() + w.slice(1);
          words.push(w);
        }
        let phrase = words.join(sep.value);
        if (digit.value === 'yes') phrase += sep.value + rand(100);
        const bits = Math.round(n * Math.log2(WORDS.length) + (digit.value === 'yes' ? Math.log2(100) : 0));
        out.textContent = phrase + '\nAbout ' + bits + ' bits of entropy from a ' + WORDS.length +
          '-word list. Generated with your browser\'s secure random source — it never leaves this device. Store it in a password manager.';
      };
      for (const s of [sep, cap, digit]) s.addEventListener('change', generate);
      count.addEventListener('input', generate);
      b.append(el('button', { class: 'primary', type: 'button', onclick: generate }, 'Generate new passphrase'), out,
        copyBtn(() => out.textContent.split('\n')[0]));
      generate();
    } },
  { id: 'email-extractor', cat: 'Text', name: 'Email Extractor', desc: 'Pull every email address out of pasted text, de-duplicated.', page: 'email-extractor', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'Paste any text containing email addresses…' });
      const out = el('output', {}, 'Found addresses appear here, one per line.');
      const render = () => {
        const found = t.value.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
        const unique = [...new Set(found.map((e) => e.toLowerCase()))];
        out.textContent = unique.length
          ? unique.join('\n') + '\n— ' + unique.length + ' unique address(es) from ' + found.length + ' match(es).'
          : 'No email addresses found in that text yet.';
      };
      t.addEventListener('input', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent.replace(/\n— .*$/, '')),
        el('button', { type: 'button', onclick: () => download(new Blob([out.textContent.replace(/\n— .*$/, '')], { type: 'text/plain' }), 'emails.txt') }, 'Download .txt'));
    } },
  { id: 'hex-to-text-converter', cat: 'Developer', name: 'Hex to Text Converter', desc: 'Convert hex bytes to text and text back to hex (UTF-8).', page: 'hex-to-text-converter', run: (b) => {
      const t = el('textarea', { rows: '5', placeholder: 'e.g. 48656c6c6f  or  Hello' });
      const mode = b5Select(b, 'Direction', [['hex2text', 'Hex → Text'], ['text2hex', 'Text → Hex']]);
      const out = el('output', {}, 'Your result appears here as you type.');
      const render = () => {
        const v = t.value.trim();
        if (!v) { out.textContent = 'Your result appears here as you type.'; return; }
        try {
          if (mode.value === 'text2hex') {
            out.textContent = [...new TextEncoder().encode(t.value)].map((x) => x.toString(16).padStart(2, '0')).join(' ');
          } else {
            const clean = v.replace(/0x/gi, '').replace(/[\s,;-]/g, '');
            if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2) throw new Error('That is not valid hex — use pairs of 0–9 / a–f, like 48 65 6c 6c 6f.');
            const bytes = new Uint8Array(clean.match(/../g).map((h) => parseInt(h, 16)));
            out.textContent = new TextDecoder().decode(bytes);
          }
        } catch (e) { out.textContent = e.message; }
      };
      t.addEventListener('input', render); mode.addEventListener('change', render);
      b.append(el('label', {}, 'Input'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'rot13-caesar-cipher', cat: 'Text', name: 'ROT13 & Caesar Cipher', desc: 'Encode and decode ROT13 / Caesar-shifted text.', page: 'rot13-caesar-cipher', run: (b) => {
      const t = el('textarea', { rows: '5', placeholder: 'Type your message…' });
      const shift = b5Field(b, 'Shift (13 = ROT13)', { type: 'range', min: '0', max: '25', value: '13' });
      const mode = b5Select(b, 'Direction', [['encode', 'Encode'], ['decode', 'Decode']]);
      const out = el('output', {}, 'Shifted text appears here. This is a puzzle cipher, not real encryption.');
      const render = () => {
        const s = (+shift.value) * (mode.value === 'encode' ? 1 : -1);
        out.textContent = t.value.replace(/[a-z]/gi, (c) => {
          const base = c <= 'Z' ? 65 : 97;
          return String.fromCharCode(((c.charCodeAt(0) - base + s) % 26 + 26) % 26 + base);
        }) || 'Shifted text appears here. This is a puzzle cipher, not real encryption.';
      };
      t.addEventListener('input', render); shift.addEventListener('input', render); mode.addEventListener('change', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'strikethrough-text-generator', cat: 'Text', name: 'Strikethrough Text Generator', desc: 'S̶t̶r̶i̶k̶e̶t̶h̶r̶o̶u̶g̶h̶ and underline text for social posts.', page: 'strikethrough-text-generator', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'Type your text…' });
      const style = b5Select(b, 'Style', [['strike', 'Strikethrough'], ['under', 'Underline'], ['double', 'Double underline']]);
      const out = el('output', {}, 'Styled text appears here — copy it into WhatsApp, Instagram, X or Discord.');
      const marks = { strike: '̶', under: '̲', double: '̳' };
      const render = () => {
        const mark = marks[style.value];
        out.textContent = t.value ? [...t.value].map((c) => (c === '\n' ? c : c + mark)).join('')
          : 'Styled text appears here — copy it into WhatsApp, Instagram, X or Discord.';
      };
      t.addEventListener('input', render); style.addEventListener('change', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'remove-html-tags', cat: 'Text', name: 'Remove HTML Tags', desc: 'Strip HTML tags and keep clean, readable plain text.', page: 'remove-html-tags', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'Paste HTML here, e.g. <p>Hello <b>world</b></p>' });
      const out = el('output', {}, 'Clean text appears here.');
      const render = () => {
        if (!t.value.trim()) { out.textContent = 'Clean text appears here.'; return; }
        let s = t.value
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
          .replace(/<[^>]+>/g, '');
        const ta = document.createElement('textarea');
        ta.innerHTML = s;
        s = ta.value.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        const words = s ? s.split(/\s+/).length : 0;
        out.textContent = s + '\n— ' + words + ' word(s), ' + s.length + ' character(s).';
      };
      t.addEventListener('input', render);
      b.append(el('label', {}, 'HTML'), t, out, copyBtn(() => out.textContent.replace(/\n— .*$/, '')));
    } },
];
TOOLS.push(...BATCH5);
for (const t of BATCH5) SLUGS[t.id] = t.page;

// ---------- batch 6 tools ----------
function b6Listen(els, fn) { for (const e of els) { e.addEventListener('input', fn); e.addEventListener('change', fn); } }
const b6Fmt = (n, d = 4) => {
  if (!isFinite(n)) return '—';
  if (n !== 0 && (Math.abs(n) >= 1e12 || Math.abs(n) < 0.0001)) return n.toExponential(4);
  return Number(n.toFixed(d)).toLocaleString('en-IN', { maximumFractionDigits: d });
};
const b6Money = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
function b6Converter(b, units, defVal, defFrom, defTo, note) {
  const val = b5Field(b, 'Value', { type: 'number', value: String(defVal), step: 'any' });
  const opts = units.map(([k, label]) => [k, label]);
  const from = b5Select(b, 'From', opts, defFrom);
  const to = b5Select(b, 'To', opts, defTo);
  const out = el('output');
  const factor = (k) => units.find((u) => u[0] === k)[2];
  const label = (k) => units.find((u) => u[0] === k)[1];
  const render = () => {
    const v = num(val.value, NaN);
    if (isNaN(v)) { out.textContent = 'Enter a number to convert.'; return; }
    const base = v * factor(from.value);
    const lines = [b6Fmt(v) + ' ' + label(from.value) + ' = ' + b6Fmt(base / factor(to.value)) + ' ' + label(to.value), '', 'In every unit:'];
    for (const [k, lab] of units) lines.push('• ' + lab + ': ' + b6Fmt(base / factor(k)));
    if (note) lines.push('', note);
    out.textContent = lines.join('\n');
  };
  b6Listen([val, from, to], render);
  b.append(el('button', { type: 'button', onclick: () => { const t = from.value; from.value = to.value; to.value = t; render(); } }, 'Swap units'), out, copyBtn(() => out.textContent.split('\n')[0]));
  render();
}
const b6Rand = (max) => { const buf = new Uint32Array(1); crypto.getRandomValues(buf); return buf[0] % max; };

const BATCH6 = [
  { id: 'length-converter', cat: 'Calculators', name: 'Length Converter', desc: 'Convert metres, kilometres, feet, inches, miles and more.', page: 'length-converter', run: (b) => b6Converter(b, [
      ['mm', 'Millimetres (mm)', 0.001], ['cm', 'Centimetres (cm)', 0.01], ['m', 'Metres (m)', 1], ['km', 'Kilometres (km)', 1000],
      ['in', 'Inches (in)', 0.0254], ['ft', 'Feet (ft)', 0.3048], ['yd', 'Yards (yd)', 0.9144], ['mi', 'Miles (mi)', 1609.344],
      ['nmi', 'Nautical miles', 1852]], 1, 'km', 'mi') },
  { id: 'weight-converter', cat: 'Calculators', name: 'Weight Converter', desc: 'Convert kilograms, grams, pounds, ounces, tonnes and stone.', page: 'weight-converter', run: (b) => b6Converter(b, [
      ['mg', 'Milligrams (mg)', 0.000001], ['g', 'Grams (g)', 0.001], ['kg', 'Kilograms (kg)', 1], ['t', 'Tonnes (t)', 1000],
      ['oz', 'Ounces (oz)', 0.028349523125], ['lb', 'Pounds (lb)', 0.45359237], ['st', 'Stone (st)', 6.35029318]], 70, 'kg', 'lb') },
  { id: 'temperature-converter', cat: 'Calculators', name: 'Temperature Converter', desc: 'Convert Celsius, Fahrenheit, Kelvin and Rankine instantly.', page: 'temperature-converter', run: (b) => {
      const val = b5Field(b, 'Temperature', { type: 'number', value: '37', step: 'any' });
      const opts = [['c', 'Celsius (°C)'], ['f', 'Fahrenheit (°F)'], ['k', 'Kelvin (K)'], ['r', 'Rankine (°R)']];
      const from = b5Select(b, 'From', opts, 'c');
      const to = b5Select(b, 'To', opts, 'f');
      const out = el('output');
      const toC = (v, u) => u === 'c' ? v : u === 'f' ? (v - 32) * 5 / 9 : u === 'k' ? v - 273.15 : (v - 491.67) * 5 / 9;
      const fromC = (c, u) => u === 'c' ? c : u === 'f' ? c * 9 / 5 + 32 : u === 'k' ? c + 273.15 : (c + 273.15) * 9 / 5;
      const lab = (u) => opts.find((o) => o[0] === u)[1];
      const render = () => {
        const v = num(val.value, NaN);
        if (isNaN(v)) { out.textContent = 'Enter a temperature to convert.'; return; }
        const c = toC(v, from.value);
        if (c < -273.15) { out.textContent = 'That is below absolute zero (−273.15 °C), which is not physically possible.'; return; }
        out.textContent = b6Fmt(v, 2) + ' ' + lab(from.value) + ' = ' + b6Fmt(fromC(c, to.value), 2) + ' ' + lab(to.value) + '\n\n' +
          opts.map(([u, l]) => '• ' + l + ': ' + b6Fmt(fromC(c, u), 2)).join('\n');
      };
      b6Listen([val, from, to], render);
      b.append(el('button', { type: 'button', onclick: () => { const t = from.value; from.value = to.value; to.value = t; render(); } }, 'Swap units'), out, copyBtn(() => out.textContent.split('\n')[0]));
      render();
    } },
  { id: 'speed-converter', cat: 'Calculators', name: 'Speed Converter', desc: 'Convert km/h, mph, m/s, knots and Mach.', page: 'speed-converter', run: (b) => b6Converter(b, [
      ['ms', 'Metres per second (m/s)', 1], ['kmh', 'Kilometres per hour (km/h)', 1000 / 3600], ['mph', 'Miles per hour (mph)', 0.44704],
      ['kn', 'Knots (kn)', 1852 / 3600], ['fts', 'Feet per second (ft/s)', 0.3048], ['mach', 'Mach (approx., at sea level)', 343]], 60, 'kmh', 'mph',
      'Mach 1 is taken as about 343 m/s (speed of sound at sea level, 20 °C); the real value changes with altitude and temperature.') },
  { id: 'data-storage-converter', cat: 'Calculators', name: 'Data Storage Converter', desc: 'Convert bytes, KB, MB, GB, TB and KiB/MiB/GiB file sizes.', page: 'data-storage-converter', run: (b) => b6Converter(b, [
      ['bit', 'Bits', 0.125], ['B', 'Bytes (B)', 1], ['KB', 'Kilobytes (KB = 1,000 B)', 1e3], ['MB', 'Megabytes (MB)', 1e6],
      ['GB', 'Gigabytes (GB)', 1e9], ['TB', 'Terabytes (TB)', 1e12], ['KiB', 'Kibibytes (KiB = 1,024 B)', 1024],
      ['MiB', 'Mebibytes (MiB)', 1024 ** 2], ['GiB', 'Gibibytes (GiB)', 1024 ** 3], ['TiB', 'Tebibytes (TiB)', 1024 ** 4]], 1, 'GB', 'MiB',
      'Storage makers use decimal KB/MB/GB (1 GB = 1,000 MB); Windows reports binary GiB, which is why a 500 GB drive shows about 465 GiB.') },
  { id: 'shoe-size-converter', cat: 'Calculators', name: 'Shoe Size Converter', desc: 'Foot length in cm to US, UK and EU shoe sizes.', page: 'shoe-size-converter', run: (b) => {
      const cm = b5Field(b, 'Foot length (cm) — heel to longest toe', { type: 'number', value: '25.4', step: '0.1', min: '10', max: '40' });
      const who = b5Select(b, 'Sizes for', [['men', 'Men'], ['women', 'Women'], ['kids', 'Kids']]);
      const out = el('output');
      const half = (n) => Math.round(n * 2) / 2;
      const render = () => {
        const v = num(cm.value, NaN);
        if (isNaN(v) || v < 10 || v > 40) { out.textContent = 'Enter a foot length between 10 and 40 cm. Stand on paper, mark heel and longest toe, then measure.'; return; }
        const inches = v / 2.54;
        let us, uk;
        if (who.value === 'men') { us = half(3 * inches - 22); uk = us - 0.5; }
        else if (who.value === 'women') { us = half(3 * inches - 21); uk = us - 2; }
        else { us = half(3 * inches - 11.5); uk = us - 0.5; }
        const eu = half(1.5 * v + 2);
        out.textContent = 'Foot length: ' + b6Fmt(v, 1) + ' cm (' + b6Fmt(inches, 2) + ' inches)\n' +
          'US size: ' + us + '\nUK / India size: ' + uk + '\nEU size: ' + eu + '\n\n' +
          'These are standard approximations. Brands vary by up to half a size, and running shoes usually need about 0.5–1 cm of extra room — check the brand size chart before ordering.';
      };
      b6Listen([cm, who], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'triangle-calculator', cat: 'Calculators', name: 'Triangle Calculator', desc: 'Area, perimeter, angles and type from three sides.', page: 'triangle-calculator', run: (b) => {
      const a = b5Field(b, 'Side a', { type: 'number', value: '3', step: 'any', min: '0' });
      const bb = b5Field(b, 'Side b', { type: 'number', value: '4', step: 'any', min: '0' });
      const c = b5Field(b, 'Side c', { type: 'number', value: '5', step: 'any', min: '0' });
      const out = el('output');
      const render = () => {
        const [x, y, z] = [num(a.value), num(bb.value), num(c.value)];
        if (x <= 0 || y <= 0 || z <= 0) { out.textContent = 'Enter three positive side lengths.'; return; }
        if (x + y <= z || x + z <= y || y + z <= x) { out.textContent = 'Those sides cannot form a triangle: any two sides together must be longer than the third.'; return; }
        const s = (x + y + z) / 2;
        const area = Math.sqrt(s * (s - x) * (s - y) * (s - z));
        const ang = (p, q, r) => Math.acos(Math.max(-1, Math.min(1, (q * q + r * r - p * p) / (2 * q * r)))) * 180 / Math.PI;
        const A = ang(x, y, z), B = ang(y, x, z), C = ang(z, x, y);
        const sideType = x === y && y === z ? 'Equilateral' : (x === y || y === z || x === z) ? 'Isosceles' : 'Scalene';
        const maxA = Math.max(A, B, C);
        const angleType = Math.abs(maxA - 90) < 0.01 ? 'Right-angled' : maxA > 90 ? 'Obtuse' : 'Acute';
        out.textContent = 'Type: ' + sideType + ', ' + angleType + '\nPerimeter: ' + b6Fmt(x + y + z) + '\nArea (Heron): ' + b6Fmt(area) +
          '\nAngle opposite a: ' + b6Fmt(A, 2) + '°\nAngle opposite b: ' + b6Fmt(B, 2) + '°\nAngle opposite c: ' + b6Fmt(C, 2) + '°' +
          '\nHeight to side a: ' + b6Fmt(2 * area / x);
      };
      b6Listen([a, bb, c], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'circle-calculator', cat: 'Calculators', name: 'Circle Calculator', desc: 'Radius, diameter, circumference and area of a circle.', page: 'circle-calculator', run: (b) => {
      const val = b5Field(b, 'Value', { type: 'number', value: '7', step: 'any', min: '0' });
      const what = b5Select(b, 'This value is the', [['r', 'Radius'], ['d', 'Diameter'], ['circ', 'Circumference'], ['area', 'Area']]);
      const out = el('output');
      const render = () => {
        const v = num(val.value, NaN);
        if (isNaN(v) || v <= 0) { out.textContent = 'Enter a positive value.'; return; }
        const r = what.value === 'r' ? v : what.value === 'd' ? v / 2 : what.value === 'circ' ? v / (2 * Math.PI) : Math.sqrt(v / Math.PI);
        out.textContent = 'Radius: ' + b6Fmt(r) + '\nDiameter: ' + b6Fmt(2 * r) + '\nCircumference: ' + b6Fmt(2 * Math.PI * r) +
          '\nArea: ' + b6Fmt(Math.PI * r * r) + '\n\nFormulas: circumference = 2πr, area = πr².';
      };
      b6Listen([val, what], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'pythagorean-theorem-calculator', cat: 'Calculators', name: 'Pythagorean Theorem Calculator', desc: 'Find the hypotenuse or a missing leg of a right triangle.', page: 'pythagorean-theorem-calculator', run: (b) => {
      const mode = b5Select(b, 'Find', [['hyp', 'Hypotenuse from two legs'], ['leg', 'Missing leg from hypotenuse + one leg']]);
      const x = b5Field(b, 'First value (leg a)', { type: 'number', value: '3', step: 'any', min: '0' });
      const y = b5Field(b, 'Second value (leg b / hypotenuse)', { type: 'number', value: '4', step: 'any', min: '0' });
      const out = el('output');
      const render = () => {
        const p = num(x.value), q = num(y.value);
        if (p <= 0 || q <= 0) { out.textContent = 'Enter two positive lengths.'; return; }
        if (mode.value === 'hyp') {
          const h = Math.hypot(p, q);
          out.textContent = 'Hypotenuse c = √(a² + b²) = √(' + b6Fmt(p * p) + ' + ' + b6Fmt(q * q) + ') = ' + b6Fmt(h) +
            '\nArea of the triangle: ' + b6Fmt(p * q / 2) + '\nPerimeter: ' + b6Fmt(p + q + h);
        } else {
          const hyp = Math.max(p, q), leg = Math.min(p, q);
          if (hyp === leg) { out.textContent = 'The hypotenuse must be longer than the leg.'; return; }
          const other = Math.sqrt(hyp * hyp - leg * leg);
          out.textContent = 'Missing leg = √(c² − a²) = √(' + b6Fmt(hyp * hyp) + ' − ' + b6Fmt(leg * leg) + ') = ' + b6Fmt(other) +
            '\nArea of the triangle: ' + b6Fmt(leg * other / 2) + '\nPerimeter: ' + b6Fmt(hyp + leg + other);
        }
      };
      b6Listen([mode, x, y], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'quadratic-equation-solver', cat: 'Calculators', name: 'Quadratic Equation Solver', desc: 'Solve ax² + bx + c = 0 with discriminant and vertex.', page: 'quadratic-equation-solver', run: (b) => {
      const a = b5Field(b, 'a', { type: 'number', value: '1', step: 'any' });
      const bb = b5Field(b, 'b', { type: 'number', value: '-5', step: 'any' });
      const c = b5Field(b, 'c', { type: 'number', value: '6', step: 'any' });
      const out = el('output');
      const render = () => {
        const [A, B, C] = [num(a.value), num(bb.value), num(c.value)];
        if (A === 0) { out.textContent = B === 0 ? 'With a = 0 and b = 0 there is no equation to solve.' : 'With a = 0 this is linear: x = ' + b6Fmt(-C / B) + '.'; return; }
        const d = B * B - 4 * A * C;
        const vx = -B / (2 * A), vy = A * vx * vx + B * vx + C;
        let roots;
        if (d > 0) roots = 'x₁ = ' + b6Fmt((-B + Math.sqrt(d)) / (2 * A)) + '\nx₂ = ' + b6Fmt((-B - Math.sqrt(d)) / (2 * A)) + '  (two real roots)';
        else if (d === 0) roots = 'x = ' + b6Fmt(vx) + '  (one repeated real root)';
        else roots = 'x = ' + b6Fmt(vx) + ' ± ' + b6Fmt(Math.sqrt(-d) / (2 * Math.abs(A))) + 'i  (complex roots, no real solution)';
        out.textContent = 'Equation: ' + A + 'x² + ' + B + 'x + ' + C + ' = 0\nDiscriminant b² − 4ac = ' + b6Fmt(d) + '\n' + roots +
          '\nVertex: (' + b6Fmt(vx) + ', ' + b6Fmt(vy) + ') — parabola opens ' + (A > 0 ? 'upward (minimum)' : 'downward (maximum)') +
          '\nSum of roots: ' + b6Fmt(-B / A) + ' · Product of roots: ' + b6Fmt(C / A);
      };
      b6Listen([a, bb, c], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'percentage-error-calculator', cat: 'Calculators', name: 'Percentage Error Calculator', desc: 'Percent error between experimental and accepted values.', page: 'percentage-error-calculator', run: (b) => {
      const exp = b5Field(b, 'Experimental / measured value', { type: 'number', value: '9.6', step: 'any' });
      const acc = b5Field(b, 'Accepted / true value', { type: 'number', value: '9.8', step: 'any' });
      const out = el('output');
      const render = () => {
        const e = num(exp.value, NaN), t = num(acc.value, NaN);
        if (isNaN(e) || isNaN(t)) { out.textContent = 'Enter both values.'; return; }
        if (t === 0) { out.textContent = 'Percentage error is undefined when the accepted value is 0 — report the absolute error instead: ' + b6Fmt(Math.abs(e - t)) + '.'; return; }
        const absErr = Math.abs(e - t), pct = absErr / Math.abs(t) * 100;
        out.textContent = 'Absolute error: ' + b6Fmt(absErr) + '\nPercentage error: ' + b6Fmt(pct, 3) + '%' +
          '\nSigned error: ' + (e >= t ? '+' : '−') + b6Fmt(Math.abs(e - t) / Math.abs(t) * 100, 3) + '% (' + (e >= t ? 'measured high' : 'measured low') + ')' +
          '\n\nFormula: |experimental − accepted| ÷ |accepted| × 100.';
      };
      b6Listen([exp, acc], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'permutation-combination-calculator', cat: 'Calculators', name: 'Permutation & Combination Calculator', desc: 'Exact nPr and nCr values, even for large n.', page: 'permutation-combination-calculator', run: (b) => {
      const n = b5Field(b, 'n (total items)', { type: 'number', value: '10', min: '0', max: '1000' });
      const r = b5Field(b, 'r (items chosen)', { type: 'number', value: '3', min: '0', max: '1000' });
      const out = el('output');
      const render = () => {
        const N = Math.floor(num(n.value)), R = Math.floor(num(r.value));
        if (N < 0 || R < 0 || N > 1000) { out.textContent = 'Enter n between 0 and 1000 and r of 0 or more.'; return; }
        if (R > N) { out.textContent = 'r cannot be larger than n — you cannot choose more items than there are.'; return; }
        let perm = 1n, comb = 1n;
        for (let i = 0; i < R; i++) perm *= BigInt(N - i);
        const k = Math.min(R, N - R);
        for (let i = 1; i <= k; i++) { comb = comb * BigInt(N - k + i) / BigInt(i); }
        out.textContent = 'Permutations  ' + N + 'P' + R + ' = ' + perm.toLocaleString('en-IN') + '  (order matters)\n' +
          'Combinations  ' + N + 'C' + R + ' = ' + comb.toLocaleString('en-IN') + '  (order does not matter)\n\n' +
          'nPr = n! ÷ (n−r)!   ·   nCr = n! ÷ (r! (n−r)!). Values are exact integers.';
      };
      b6Listen([n, r], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'random-name-picker', cat: 'Creator', name: 'Random Name Picker', desc: 'Pick a fair random winner from a list of names.', page: 'random-name-picker', run: (b) => {
      const t = el('textarea', { rows: '7', placeholder: 'One name per line…\nAarav\nMeera\nKabir\nZoya' });
      t.value = 'Aarav\nMeera\nKabir\nZoya\nRohan\nPriya';
      const remove = b5Select(b, 'After picking', [['keep', 'Keep the name in the list'], ['remove', 'Remove the winner from the list']]);
      const out = el('output', {}, 'Add names, then pick a winner.');
      const history = [];
      b.append(el('label', {}, 'Names (one per line)'), t,
        el('button', { class: 'primary', type: 'button', onclick: () => {
          const names = t.value.split('\n').map((s) => s.trim()).filter(Boolean);
          if (!names.length) { out.textContent = 'Add at least one name first.'; return; }
          const winner = names[b6Rand(names.length)];
          history.unshift(winner);
          if (remove.value === 'remove') t.value = names.filter((x) => x !== winner).join('\n');
          out.textContent = 'Winner: ' + winner + '\nPicked from ' + names.length + ' name(s).' +
            (history.length > 1 ? '\nPrevious picks: ' + history.slice(1, 8).join(', ') : '');
        } }, 'Pick a winner'), out);
    } },
  { id: 'dice-roller', cat: 'Creator', name: 'Dice Roller', desc: 'Roll 1–20 dice of any size: d4 to d100.', page: 'dice-roller', run: (b) => {
      const count = b5Field(b, 'Number of dice (1–20)', { type: 'number', value: '2', min: '1', max: '20' });
      const sides = b5Select(b, 'Dice type', [['4', 'd4'], ['6', 'd6 (standard)'], ['8', 'd8'], ['10', 'd10'], ['12', 'd12'], ['20', 'd20'], ['100', 'd100']], '6');
      const out = el('output', {}, 'Press Roll.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const n = Math.max(1, Math.min(20, Math.floor(num(count.value, 1)))), s = +sides.value;
        const rolls = Array.from({ length: n }, () => b6Rand(s) + 1);
        out.textContent = 'Rolled ' + n + 'd' + s + ': ' + rolls.join('  ') +
          (n > 1 ? '\nTotal: ' + rolls.reduce((x, y) => x + y, 0) + ' · Highest: ' + Math.max(...rolls) + ' · Lowest: ' + Math.min(...rolls) : '');
      } }, 'Roll dice'), out);
    } },
  { id: 'coin-flip', cat: 'Creator', name: 'Coin Flip', desc: 'Flip a coin once or many times, with a running tally.', page: 'coin-flip', run: (b) => {
      const count = b5Field(b, 'Flips at once (1–1000)', { type: 'number', value: '1', min: '1', max: '1000' });
      const out = el('output', {}, 'Press Flip.');
      let heads = 0, tails = 0;
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const n = Math.max(1, Math.min(1000, Math.floor(num(count.value, 1))));
        const results = [];
        for (let i = 0; i < n; i++) { const h = b6Rand(2) === 0; if (h) heads++; else tails++; if (n <= 50) results.push(h ? 'Heads' : 'Tails'); }
        out.textContent = (n === 1 ? 'Result: ' + results[0] : 'Flipped ' + n + ' times' + (results.length ? ': ' + results.join(', ') : '.')) +
          '\nSession tally — Heads: ' + heads + ' · Tails: ' + tails + ' (' + (heads + tails) + ' flips)';
      } }, 'Flip coin'),
      el('button', { type: 'button', onclick: () => { heads = 0; tails = 0; out.textContent = 'Tally reset. Press Flip.'; } }, 'Reset tally'), out);
    } },
  { id: 'tally-counter', cat: 'Productivity', name: 'Tally Counter', desc: 'Count anything with big +/− buttons; saved on your device.', page: 'tally-counter', run: (b) => {
      let count = 0;
      try { count = parseInt(localStorage.getItem('yourtool_tally') || '0', 10) || 0; } catch (e) {}
      const out = el('output');
      const show = () => { out.textContent = 'Count: ' + count.toLocaleString('en-IN'); try { localStorage.setItem('yourtool_tally', String(count)); } catch (e) {} };
      const btn = (label, delta) => el('button', { type: 'button', onclick: () => { count += delta; show(); } }, label);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { count += 1; show(); } }, '+1 Count'),
        btn('−1', -1), btn('+5', 5), btn('+10', 10),
        el('button', { type: 'button', onclick: () => { count = 0; show(); } }, 'Reset'), out);
      show();
    } },
  { id: 'habit-tracker', cat: 'Productivity', name: 'Habit Tracker', desc: 'Track daily habits and streaks, saved on your device.', page: 'habit-tracker', run: (b) => {
      const KEY = 'yourtool_habits';
      let habits = [];
      try { habits = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { habits = []; }
      if (!Array.isArray(habits)) habits = [];
      const name = b5Field(b, 'New habit', { type: 'text', placeholder: 'e.g. Read 20 minutes' });
      const list = el('div');
      const out = el('output');
      const todayKey = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() - offset); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(habits)); } catch (e) {} };
      const streak = (days) => {
        const set = new Set(days);
        let s = 0, offset = set.has(todayKey(0)) ? 0 : 1;
        while (set.has(todayKey(offset))) { s++; offset++; }
        return s;
      };
      const render = () => {
        list.textContent = '';
        if (!habits.length) { out.textContent = 'No habits yet. Add one above — it is saved only in this browser.'; return; }
        for (const h of habits) {
          const done = h.days.includes(todayKey(0));
          const row = el('div', { class: 'row' });
          row.append(el('span', {}, h.name + ' — streak ' + streak(h.days) + ' day(s), ' + h.days.length + ' total'),
            el('button', { type: 'button', onclick: () => {
              h.days = done ? h.days.filter((d) => d !== todayKey(0)) : [...h.days, todayKey(0)];
              save(); render();
            } }, done ? 'Done today ✓ (undo)' : 'Mark done today'),
            el('button', { type: 'button', onclick: () => { habits = habits.filter((x) => x !== h); save(); render(); } }, 'Delete'));
          list.append(row);
        }
        out.textContent = habits.length + ' habit(s) tracked on this device.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const v = name.value.trim();
        if (!v) { out.textContent = 'Type a habit name first.'; return; }
        habits.push({ name: v, days: [] }); name.value = ''; save(); render();
      } }, 'Add habit'), list, out);
      render();
    } },
  { id: 'budget-calculator', cat: 'Calculators', name: 'Budget Calculator', desc: 'Plan monthly spending with the 50/30/20 rule.', page: 'budget-calculator', run: (b) => {
      const income = b5Field(b, 'Monthly take-home income (₹)', { type: 'number', value: '60000', min: '0' });
      const needs = b5Field(b, 'Needs — rent, food, bills, transport (₹)', { type: 'number', value: '28000', min: '0' });
      const wants = b5Field(b, 'Wants — eating out, shopping, subscriptions (₹)', { type: 'number', value: '15000', min: '0' });
      const savings = b5Field(b, 'Savings & investments (₹)', { type: 'number', value: '12000', min: '0' });
      const out = el('output');
      const render = () => {
        const inc = num(income.value), nd = num(needs.value), wn = num(wants.value), sv = num(savings.value);
        if (inc <= 0) { out.textContent = 'Enter your monthly take-home income.'; return; }
        const left = inc - nd - wn - sv;
        const pct = (v) => b6Fmt(v / inc * 100, 1) + '%';
        out.textContent = '50/30/20 target for ' + b6Money(inc) + ': needs ' + b6Money(inc * 0.5) + ', wants ' + b6Money(inc * 0.3) + ', savings ' + b6Money(inc * 0.2) + '\n' +
          'Your needs: ' + b6Money(nd) + ' (' + pct(nd) + ')' + (nd > inc * 0.5 ? ' — above the 50% guide' : ' — within guide') + '\n' +
          'Your wants: ' + b6Money(wn) + ' (' + pct(wn) + ')' + (wn > inc * 0.3 ? ' — above the 30% guide' : ' — within guide') + '\n' +
          'Your savings: ' + b6Money(sv) + ' (' + pct(sv) + ')' + (sv < inc * 0.2 ? ' — below the 20% guide' : ' — at or above guide') + '\n' +
          (left >= 0 ? 'Left unassigned: ' + b6Money(left) + ' — give it a job, ideally savings.' : 'Over budget by ' + b6Money(-left) + ' — spending is more than income.');
      };
      b6Listen([income, needs, wants, savings], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'savings-goal-calculator', cat: 'Calculators', name: 'Savings Goal Calculator', desc: 'How long to reach a savings target, with interest.', page: 'savings-goal-calculator', run: (b) => {
      const goal = b5Field(b, 'Goal amount (₹)', { type: 'number', value: '500000', min: '0' });
      const saved = b5Field(b, 'Already saved (₹)', { type: 'number', value: '50000', min: '0' });
      const monthly = b5Field(b, 'Monthly saving (₹)', { type: 'number', value: '10000', min: '0' });
      const rate = b5Field(b, 'Expected annual return (%)', { type: 'number', value: '8', step: '0.1', min: '0' });
      const out = el('output');
      const render = () => {
        const g = num(goal.value), s = num(saved.value), m = num(monthly.value), i = num(rate.value) / 1200;
        if (g <= 0) { out.textContent = 'Enter your goal amount.'; return; }
        if (s >= g) { out.textContent = 'You have already reached this goal.'; return; }
        if (m <= 0 && i <= 0) { out.textContent = 'Add a monthly saving amount to reach the goal.'; return; }
        let months;
        if (i > 0) {
          const numr = Math.log((g * i + m) / (s * i + m));
          months = Math.ceil(numr / Math.log(1 + i));
        } else months = Math.ceil((g - s) / m);
        if (!isFinite(months) || months > 1200) { out.textContent = 'At this pace the goal takes over 100 years — increase the monthly saving.'; return; }
        const fv = i > 0 ? s * Math.pow(1 + i, months) + m * ((Math.pow(1 + i, months) - 1) / i) : s + m * months;
        const when = new Date(); when.setMonth(when.getMonth() + months);
        out.textContent = 'Time to goal: ' + months + ' months (' + b6Fmt(months / 12, 1) + ' years), around ' +
          when.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + '\n' +
          'You put in: ' + b6Money(s + m * months) + '\nGrowth from returns: about ' + b6Money(Math.max(0, fv - s - m * months)) +
          '\nReturns are an assumption, not a guarantee — actual returns vary.';
      };
      b6Listen([goal, saved, monthly, rate], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'cagr-calculator', cat: 'Calculators', name: 'CAGR Calculator', desc: 'Compound annual growth rate of an investment.', page: 'cagr-calculator', run: (b) => {
      const start = b5Field(b, 'Initial value (₹)', { type: 'number', value: '100000', min: '0' });
      const end = b5Field(b, 'Final value (₹)', { type: 'number', value: '180000', min: '0' });
      const years = b5Field(b, 'Years', { type: 'number', value: '5', step: '0.1', min: '0' });
      const out = el('output');
      const render = () => {
        const s = num(start.value), e = num(end.value), y = num(years.value);
        if (s <= 0 || e < 0 || y <= 0) { out.textContent = 'Enter a positive initial value and number of years.'; return; }
        const cagr = (Math.pow(e / s, 1 / y) - 1) * 100;
        out.textContent = 'CAGR: ' + b6Fmt(cagr, 2) + '% per year\nTotal growth: ' + b6Fmt((e / s - 1) * 100, 2) + '% (' + b6Money(e - s) + ')' +
          '\nGrowth multiple: ' + b6Fmt(e / s, 2) + '×\n\nCAGR smooths growth into one yearly rate; real returns move up and down.';
      };
      b6Listen([start, end, years], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'roi-calculator', cat: 'Calculators', name: 'ROI Calculator', desc: 'Return on investment, profit and annualised return.', page: 'roi-calculator', run: (b) => {
      const invested = b5Field(b, 'Amount invested (₹)', { type: 'number', value: '50000', min: '0' });
      const returned = b5Field(b, 'Amount returned / final value (₹)', { type: 'number', value: '65000', min: '0' });
      const years = b5Field(b, 'Holding period in years (optional)', { type: 'number', value: '2', step: '0.1', min: '0' });
      const out = el('output');
      const render = () => {
        const i = num(invested.value), r = num(returned.value), y = num(years.value);
        if (i <= 0) { out.textContent = 'Enter the amount invested.'; return; }
        const profit = r - i, roi = profit / i * 100;
        let text = 'Profit: ' + b6Money(profit) + '\nROI: ' + b6Fmt(roi, 2) + '%';
        if (y > 0 && r > 0) text += '\nAnnualised return: ' + b6Fmt((Math.pow(r / i, 1 / y) - 1) * 100, 2) + '% per year';
        out.textContent = text + '\n\nROI does not account for taxes, fees or inflation unless you include them in the amounts.';
      };
      b6Listen([invested, returned, years], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'salary-hike-calculator', cat: 'Calculators', name: 'Salary Hike Calculator', desc: 'New salary after a percentage hike, monthly and yearly.', page: 'salary-hike-calculator', run: (b) => {
      const current = b5Field(b, 'Current annual salary / CTC (₹)', { type: 'number', value: '600000', min: '0' });
      const hike = b5Field(b, 'Hike (%)', { type: 'number', value: '12', step: '0.1' });
      const out = el('output');
      const render = () => {
        const c = num(current.value), h = num(hike.value);
        if (c <= 0) { out.textContent = 'Enter your current annual salary.'; return; }
        const inc = c * h / 100, nw = c + inc;
        out.textContent = 'New annual salary: ' + b6Money(nw) + '\nIncrease: ' + b6Money(inc) + ' per year (' + b6Money(inc / 12) + ' per month)' +
          '\nMonthly salary: ' + b6Money(c / 12) + ' → ' + b6Money(nw / 12) +
          '\n\nCTC and take-home differ — PF, tax and other deductions decide what reaches your account.';
      };
      b6Listen([current, hike], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'home-loan-eligibility-calculator', cat: 'Calculators', name: 'Home Loan Eligibility Calculator', desc: 'Estimate the home loan your income can support.', page: 'home-loan-eligibility-calculator', run: (b) => {
      const income = b5Field(b, 'Monthly take-home income (₹)', { type: 'number', value: '100000', min: '0' });
      const existing = b5Field(b, 'Existing monthly EMIs (₹)', { type: 'number', value: '10000', min: '0' });
      const rate = b5Field(b, 'Interest rate (% per year)', { type: 'number', value: '8.5', step: '0.05', min: '0' });
      const years = b5Field(b, 'Loan tenure (years)', { type: 'number', value: '20', min: '1', max: '30' });
      const foir = b5Field(b, 'Share of income banks allow for EMIs (%)', { type: 'number', value: '50', min: '10', max: '80' });
      const out = el('output');
      const render = () => {
        const inc = num(income.value), ex = num(existing.value), i = num(rate.value) / 1200, n = Math.round(num(years.value) * 12);
        if (inc <= 0 || n <= 0) { out.textContent = 'Enter your monthly income and tenure.'; return; }
        const maxEmi = inc * num(foir.value, 50) / 100 - ex;
        if (maxEmi <= 0) { out.textContent = 'Existing EMIs already use up the share of income banks usually allow, so eligibility is about ₹0 on these inputs.'; return; }
        const loan = i > 0 ? maxEmi * (1 - Math.pow(1 + i, -n)) / i : maxEmi * n;
        out.textContent = 'Maximum EMI banks may allow: about ' + b6Money(maxEmi) + ' per month\n' +
          'Estimated loan eligibility: about ' + b6Money(loan) + '\n' +
          'Total repaid over ' + num(years.value) + ' years: about ' + b6Money(maxEmi * n) + '\n\n' +
          'This is an estimate using the FOIR method. Actual eligibility depends on credit score, age, employer, property value and each bank policy.';
      };
      b6Listen([income, existing, rate, years, foir], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'credit-card-payoff-calculator', cat: 'Calculators', name: 'Credit Card Payoff Calculator', desc: 'Months and interest to clear a card balance.', page: 'credit-card-payoff-calculator', run: (b) => {
      const balance = b5Field(b, 'Card balance (₹)', { type: 'number', value: '50000', min: '0' });
      const apr = b5Field(b, 'Annual interest rate / APR (%)', { type: 'number', value: '42', step: '0.1', min: '0' });
      const payment = b5Field(b, 'Monthly payment (₹)', { type: 'number', value: '5000', min: '0' });
      const out = el('output');
      const render = () => {
        let bal = num(balance.value);
        const i = num(apr.value) / 1200, pay = num(payment.value);
        if (bal <= 0) { out.textContent = 'Enter your card balance.'; return; }
        if (pay <= bal * i) { out.textContent = 'That payment does not even cover the monthly interest of about ' + b6Money(bal * i) + ', so the balance would never fall. Increase the payment.'; return; }
        let months = 0, interest = 0;
        while (bal > 0 && months < 1200) {
          const int = bal * i; interest += int; bal = bal + int - Math.min(pay, bal + int); months++;
        }
        const when = new Date(); when.setMonth(when.getMonth() + months);
        out.textContent = 'Debt-free in ' + months + ' months (around ' + when.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + ')\n' +
          'Total interest paid: about ' + b6Money(interest) + '\nTotal paid: about ' + b6Money(num(balance.value) + interest) +
          '\n\nAssumes no new spending on the card and the same payment every month. Paying more than the minimum due cuts interest sharply.';
      };
      b6Listen([balance, apr, payment], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'pace-calculator', cat: 'Calculators', name: 'Pace Calculator', desc: 'Running pace per km, speed and race finish times.', page: 'pace-calculator', run: (b) => {
      const dist = b5Field(b, 'Distance (km)', { type: 'number', value: '10', step: '0.1', min: '0' });
      const hours = b5Field(b, 'Time — hours', { type: 'number', value: '0', min: '0' });
      const mins = b5Field(b, 'Time — minutes', { type: 'number', value: '55', min: '0' });
      const secs = b5Field(b, 'Time — seconds', { type: 'number', value: '0', min: '0' });
      const out = el('output');
      const fmtTime = (s) => {
        s = Math.round(s);
        const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
        return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0');
      };
      const render = () => {
        const d = num(dist.value), total = num(hours.value) * 3600 + num(mins.value) * 60 + num(secs.value);
        if (d <= 0 || total <= 0) { out.textContent = 'Enter a distance and a time.'; return; }
        const pace = total / d;
        out.textContent = 'Pace: ' + fmtTime(pace) + ' per km (' + fmtTime(pace * 1.609344) + ' per mile)\n' +
          'Speed: ' + b6Fmt(d / (total / 3600), 2) + ' km/h\n\nAt this pace you would finish:\n' +
          '• 5K in ' + fmtTime(pace * 5) + '\n• 10K in ' + fmtTime(pace * 10) +
          '\n• Half marathon (21.1 km) in ' + fmtTime(pace * 21.0975) + '\n• Marathon (42.2 km) in ' + fmtTime(pace * 42.195);
      };
      b6Listen([dist, hours, mins, secs], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'ideal-weight-calculator', cat: 'Calculators', name: 'Ideal Weight Calculator', desc: 'Healthy weight range for your height (Devine, BMI).', page: 'ideal-weight-calculator', run: (b) => {
      const height = b5Field(b, 'Height (cm)', { type: 'number', value: '170', min: '50', max: '250' });
      const who = b5Select(b, 'Formula for', [['men', 'Men'], ['women', 'Women']]);
      const out = el('output');
      const render = () => {
        const h = num(height.value);
        if (h < 50 || h > 250) { out.textContent = 'Enter your height in centimetres.'; return; }
        const inchesOver5ft = h / 2.54 - 60;
        const base = who.value === 'men' ? { devine: 50, robinson: 52, miller: 56.2, hamwi: 48 } : { devine: 45.5, robinson: 49, miller: 53.1, hamwi: 45.5 };
        const per = who.value === 'men' ? { devine: 2.3, robinson: 1.9, miller: 1.41, hamwi: 2.7 } : { devine: 2.3, robinson: 1.7, miller: 1.36, hamwi: 2.2 };
        const w = (k) => base[k] + per[k] * inchesOver5ft;
        const m = h / 100;
        out.textContent = 'Healthy BMI range (18.5–24.9): ' + b6Fmt(18.5 * m * m, 1) + '–' + b6Fmt(24.9 * m * m, 1) + ' kg\n' +
          'Devine formula: ' + b6Fmt(w('devine'), 1) + ' kg\nRobinson formula: ' + b6Fmt(w('robinson'), 1) + ' kg\n' +
          'Miller formula: ' + b6Fmt(w('miller'), 1) + ' kg\nHamwi formula: ' + b6Fmt(w('hamwi'), 1) + ' kg\n\n' +
          'These are rough population estimates, not medical advice. Muscle, frame and health conditions matter more than one number — ask a doctor for personal guidance.';
      };
      b6Listen([height, who], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'due-date-calculator', cat: 'Calculators', name: 'Due Date Calculator', desc: 'Estimate pregnancy due date from last period (LMP).', page: 'due-date-calculator', run: (b) => {
      const lmp = b5Field(b, 'First day of last period', { type: 'date' });
      const cycle = b5Field(b, 'Average cycle length (days)', { type: 'number', value: '28', min: '20', max: '45' });
      const out = el('output', {}, 'Pick the first day of your last period.');
      const fmt = (d) => d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const render = () => {
        if (!lmp.value) { out.textContent = 'Pick the first day of your last period.'; return; }
        const start = new Date(lmp.value + 'T00:00:00');
        const adjust = Math.max(20, Math.min(45, num(cycle.value, 28))) - 28;
        const due = new Date(start); due.setDate(due.getDate() + 280 + adjust);
        const conception = new Date(start); conception.setDate(conception.getDate() + 14 + adjust);
        const days = Math.floor((new Date() - start) / 86400000);
        let progress = '';
        if (days >= 0 && days <= 300) {
          const weeks = Math.floor(days / 7), rem = days % 7;
          progress = '\nToday you are about ' + weeks + ' week(s) and ' + rem + ' day(s) pregnant (trimester ' + (weeks < 13 ? '1' : weeks < 27 ? '2' : '3') + ').';
        }
        out.textContent = 'Estimated due date: ' + fmt(due) + '\nEstimated conception: around ' + fmt(conception) + progress +
          '\n\nThis uses Naegele\'s rule (LMP + 280 days, adjusted for cycle length). Only about 1 in 20 babies arrive on the exact date, and an ultrasound is more accurate. This is an estimate, not medical advice.';
      };
      b6Listen([lmp, cycle], render);
      b.append(out, copyBtn(() => out.textContent));
    } },
  { id: 'snake-case-converter', cat: 'Developer', name: 'snake_case Converter', desc: 'Convert text to snake_case and SCREAMING_SNAKE_CASE.', page: 'snake-case-converter', run: (b) => {
      const t = el('textarea', { rows: '5', placeholder: 'e.g. My Variable Name or myVariableName' });
      const out = el('output', {}, 'snake_case appears here as you type.');
      const render = () => {
        const words = t.value
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
          .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        out.textContent = words.length ? words.join('_') + '\n' + words.join('_').toUpperCase() : 'snake_case appears here as you type.';
      };
      t.addEventListener('input', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent.split('\n')[0]));
    } },
  { id: 'upside-down-text-generator', cat: 'Text', name: 'Upside Down Text Generator', desc: 'Flip text upside down for chats and social posts.', page: 'upside-down-text-generator', run: (b) => {
      const t = el('textarea', { rows: '4', placeholder: 'Type your text…' });
      const out = el('output', {}, 'uʍop ǝpᴉsdn text appears here.');
      const map = { a: 'ɐ', b: 'q', c: 'ɔ', d: 'p', e: 'ǝ', f: 'ɟ', g: 'ƃ', h: 'ɥ', i: 'ᴉ', j: 'ɾ', k: 'ʞ', l: 'l', m: 'ɯ', n: 'u', o: 'o', p: 'd', q: 'b', r: 'ɹ', s: 's', t: 'ʇ', u: 'n', v: 'ʌ', w: 'ʍ', x: 'x', y: 'ʎ', z: 'z', A: '∀', B: '𐐒', C: 'Ɔ', D: 'ᗡ', E: 'Ǝ', F: 'Ⅎ', G: 'פ', H: 'H', I: 'I', J: 'ſ', K: 'ʞ', L: '˥', M: 'W', N: 'N', O: 'O', P: 'Ԁ', Q: 'Ό', R: 'ᴚ', S: 'S', T: '⊥', U: '∩', V: 'Λ', W: 'M', X: 'X', Y: '⅄', Z: 'Z', '0': '0', '1': 'Ɩ', '2': 'ᄅ', '3': 'Ɛ', '4': 'ㄣ', '5': 'ϛ', '6': '9', '7': 'ㄥ', '8': '8', '9': '6', '.': '˙', ',': "'", "'": ',', '"': '„', '?': '¿', '!': '¡', '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '&': '⅋', '_': '‾' };
      const render = () => {
        out.textContent = t.value ? [...t.value].reverse().map((c) => map[c] || c).join('') : 'uʍop ǝpᴉsdn text appears here.';
      };
      t.addEventListener('input', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent));
    } },
  { id: 'reading-time-calculator', cat: 'Text', name: 'Reading Time Calculator', desc: 'How long a text takes to read aloud or silently.', page: 'reading-time-calculator', run: (b) => {
      const t = el('textarea', { rows: '8', placeholder: 'Paste your article, script or essay…' });
      const wpm = b5Field(b, 'Your reading speed (words per minute)', { type: 'number', value: '200', min: '50', max: '1000' });
      const out = el('output', {}, 'Paste text to see reading and speaking time.');
      const fmt = (min) => min < 1 ? Math.max(1, Math.round(min * 60)) + ' seconds' : b6Fmt(min, 1) + (Math.abs(min - 1) < 0.05 ? ' minute' : ' minutes');
      const render = () => {
        const words = (t.value.match(/\S+/g) || []).length;
        if (!words) { out.textContent = 'Paste text to see reading and speaking time.'; return; }
        const speed = Math.max(50, num(wpm.value, 200));
        out.textContent = 'Words: ' + words.toLocaleString('en-IN') + ' · Characters: ' + t.value.length.toLocaleString('en-IN') + '\n' +
          'Silent reading at ' + speed + ' wpm: about ' + fmt(words / speed) + '\n' +
          'Average reader (200 wpm): about ' + fmt(words / 200) + '\n' +
          'Speaking aloud (130 wpm): about ' + fmt(words / 130) + '\n' +
          'Slow, careful reading (120 wpm): about ' + fmt(words / 120);
      };
      t.addEventListener('input', render); wpm.addEventListener('input', render);
      b.append(el('label', {}, 'Text'), t, out, copyBtn(() => out.textContent));
    } },
];
TOOLS.push(...BATCH6);
for (const t of BATCH6) SLUGS[t.id] = t.page;

// ---------- batch 7 tools ----------
const b7Text = (b, label, placeholder, rows) => {
  const t = el('textarea', { rows: String(rows || 6), placeholder: placeholder || '' });
  b.append(el('label', {}, label), t);
  return t;
};
const b7Emi = (p, annualRate, months) => {
  const r = annualRate / 1200;
  return r === 0 ? p / months : p * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
};
const b7DownloadText = (name, getText) => el('button', {
  type: 'button',
  onclick: () => download(new Blob([getText()], { type: 'text/plain;charset=utf-8' }), name),
}, 'Download as text file');

const BATCH7 = [
  { id: 'area-converter', cat: 'Calculators', name: 'Area Converter', desc: 'Convert square metres, acres, hectares, square feet and guntha.', page: 'area-converter', run: (b) => b6Converter(b, [
      ['mm2', 'Square millimetres (mm²)', 0.000001], ['cm2', 'Square centimetres (cm²)', 0.0001], ['m2', 'Square metres (m²)', 1],
      ['km2', 'Square kilometres (km²)', 1000000], ['ha', 'Hectares (ha)', 10000], ['acre', 'Acres', 4046.8564224],
      ['guntha', 'Guntha (1 guntha = 101.17 m²)', 101.17141], ['ft2', 'Square feet (sq ft)', 0.09290304],
      ['in2', 'Square inches (sq in)', 0.00064516], ['yd2', 'Square yards (sq yd)', 0.83612736],
      ['mi2', 'Square miles (sq mi)', 2589988.110336]], 1, 'acre', 'ft2',
      'Note: bigha and other local land units vary by state, so they are not included — check your local conversion before a land deal.') },
  { id: 'volume-converter', cat: 'Calculators', name: 'Volume Converter', desc: 'Convert litres, millilitres, cups, gallons and cubic metres.', page: 'volume-converter', run: (b) => b6Converter(b, [
      ['ml', 'Millilitres (ml)', 0.001], ['l', 'Litres (L)', 1], ['m3', 'Cubic metres (m³)', 1000],
      ['tsp', 'Teaspoons (US)', 0.00492892], ['tbsp', 'Tablespoons (US)', 0.0147868], ['cup', 'Cups (US)', 0.236588],
      ['floz', 'Fluid ounces (US)', 0.0295735], ['pint', 'Pints (US)', 0.473176], ['quart', 'Quarts (US)', 0.946353],
      ['galus', 'Gallons (US)', 3.78541], ['galuk', 'Gallons (UK / imperial)', 4.54609],
      ['ft3', 'Cubic feet (ft³)', 28.3168], ['in3', 'Cubic inches (in³)', 0.0163871]], 1, 'galus', 'l',
      'US and UK gallons differ: a US gallon is about 3.785 litres, a UK gallon about 4.546 litres.') },
  { id: 'time-converter', cat: 'Calculators', name: 'Time Converter', desc: 'Convert seconds, minutes, hours, days, weeks and years.', page: 'time-converter', run: (b) => b6Converter(b, [
      ['ms', 'Milliseconds (ms)', 0.001], ['s', 'Seconds (s)', 1], ['min', 'Minutes (min)', 60], ['h', 'Hours (h)', 3600],
      ['d', 'Days', 86400], ['wk', 'Weeks', 604800], ['mo', 'Months (average, 30.44 days)', 2629746],
      ['yr', 'Years (365.25 days)', 31557600]], 1, 'd', 'h',
      'Months and years use averages (a year = 365.25 days including leap years), so calendar dates can differ by a day or two.') },
  { id: 'pressure-converter', cat: 'Calculators', name: 'Pressure Converter', desc: 'Convert bar, psi, atm, pascal and mmHg pressure units.', page: 'pressure-converter', run: (b) => b6Converter(b, [
      ['pa', 'Pascal (Pa)', 1], ['kpa', 'Kilopascal (kPa)', 1000], ['bar', 'Bar', 100000], ['atm', 'Atmospheres (atm)', 101325],
      ['psi', 'Pounds per sq inch (psi)', 6894.757], ['mmhg', 'Millimetres of mercury (mmHg)', 133.322],
      ['inhg', 'Inches of mercury (inHg)', 3386.39], ['kgcm2', 'kgf per sq cm (kg/cm²)', 98066.5]], 32, 'psi', 'bar',
      'Tyre pressure in India is often quoted in psi; 32 psi is about 2.21 bar.') },
  { id: 'energy-converter', cat: 'Calculators', name: 'Energy Converter', desc: 'Convert joules, calories, kilowatt-hours and BTU.', page: 'energy-converter', run: (b) => b6Converter(b, [
      ['j', 'Joules (J)', 1], ['kj', 'Kilojoules (kJ)', 1000], ['cal', 'Calories (cal)', 4.184],
      ['kcal', 'Kilocalories (kcal, food Calories)', 4184], ['wh', 'Watt-hours (Wh)', 3600],
      ['kwh', 'Kilowatt-hours (kWh, 1 unit)', 3600000], ['btu', 'BTU', 1055.06],
      ['ftlb', 'Foot-pounds (ft·lb)', 1.35582]], 1, 'kwh', 'kj',
      'One unit on your electricity bill is 1 kWh, which is 3,600 kJ of energy.') },
  { id: 'angle-converter', cat: 'Calculators', name: 'Angle Converter', desc: 'Convert degrees, radians, gradians and arcminutes.', page: 'angle-converter', run: (b) => b6Converter(b, [
      ['deg', 'Degrees (°)', 1], ['rad', 'Radians (rad)', 180 / Math.PI], ['grad', 'Gradians (gon)', 0.9],
      ['arcmin', 'Arcminutes (′)', 1 / 60], ['arcsec', 'Arcseconds (″)', 1 / 3600], ['turn', 'Turns / revolutions', 360]], 180, 'deg', 'rad') },
  { id: 'retirement-calculator', cat: 'Calculators', name: 'Retirement Calculator', desc: 'Estimate the corpus and monthly saving you need to retire.', page: 'retirement-calculator', run: (b) => {
      const age = b5Field(b, 'Your current age', { type: 'number', value: '30', min: '18', max: '80' });
      const retire = b5Field(b, 'Retirement age', { type: 'number', value: '60', min: '40', max: '90' });
      const life = b5Field(b, 'Plan money until age', { type: 'number', value: '85', min: '60', max: '110' });
      const expense = b5Field(b, 'Monthly expenses today (₹)', { type: 'number', value: '50000', min: '0' });
      const infl = b5Field(b, 'Expected inflation (% per year)', { type: 'number', value: '6', step: '0.1' });
      const ret = b5Field(b, 'Expected return on investments (% per year)', { type: 'number', value: '11', step: '0.1' });
      const saved = b5Field(b, 'Already saved for retirement (₹)', { type: 'number', value: '0', min: '0' });
      const out = el('output');
      const render = () => {
        const a = num(age.value), rAge = num(retire.value), lAge = num(life.value);
        const e = num(expense.value), i = num(infl.value) / 100, r = num(ret.value) / 100, s = num(saved.value);
        if (rAge <= a || lAge <= rAge || e <= 0) { out.textContent = 'Check the ages and expenses: retirement age must be above your age, and the plan age above retirement age.'; return; }
        const yrs = rAge - a, yrsRet = lAge - rAge;
        const monthlyAtRetire = e * Math.pow(1 + i, yrs);
        const realRate = (1 + r) / (1 + i) - 1;
        const annual = monthlyAtRetire * 12;
        const corpus = Math.abs(realRate) < 0.0001 ? annual * yrsRet : annual * (1 - Math.pow(1 + realRate, -yrsRet)) / realRate;
        const fvSaved = s * Math.pow(1 + r, yrs);
        const gap = Math.max(0, corpus - fvSaved);
        const mr = r / 12, months = yrs * 12;
        const sip = gap === 0 ? 0 : mr === 0 ? gap / months : gap * mr / (Math.pow(1 + mr, months) - 1);
        out.textContent = 'Monthly expenses at retirement (inflation-adjusted): ' + b6Money(monthlyAtRetire) + '\n' +
          'Corpus needed at age ' + rAge + ' to last until ' + lAge + ': ' + b6Money(corpus) + '\n' +
          'Your current savings could grow to: ' + b6Money(fvSaved) + '\n' +
          (gap === 0 ? 'You are already on track on these assumptions.' : 'Monthly investment needed from now: ' + b6Money(sip)) +
          '\n\nThis is an estimate, not financial advice. Returns and inflation are assumptions, not guarantees; review the plan every year.';
      };
      b6Listen([age, retire, life, expense, infl, ret, saved], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'nps-calculator', cat: 'Calculators', name: 'NPS Calculator', desc: 'Estimate your NPS corpus, lump sum and monthly pension.', page: 'nps-calculator', run: (b) => {
      const monthly = b5Field(b, 'Monthly NPS contribution (₹)', { type: 'number', value: '5000', min: '0' });
      const age = b5Field(b, 'Your current age', { type: 'number', value: '30', min: '18', max: '70' });
      const exitAge = b5Field(b, 'Exit age', { type: 'number', value: '60', min: '50', max: '75' });
      const ret = b5Field(b, 'Expected return (% per year)', { type: 'number', value: '10', step: '0.1' });
      const annuityPct = b5Field(b, 'Share used to buy pension annuity (%)', { type: 'number', value: '40', min: '40', max: '100' });
      const annuityRate = b5Field(b, 'Expected annuity rate (% per year)', { type: 'number', value: '7', step: '0.1' });
      const out = el('output');
      const render = () => {
        const m = num(monthly.value), years = num(exitAge.value) - num(age.value);
        const r = num(ret.value) / 1200, months = years * 12;
        if (m <= 0 || years <= 0) { out.textContent = 'Enter a monthly contribution and an exit age above your current age.'; return; }
        const corpus = r === 0 ? m * months : m * (Math.pow(1 + r, months) - 1) / r * (1 + r);
        const pct = Math.min(100, Math.max(40, num(annuityPct.value, 40)));
        const annuityAmt = corpus * pct / 100, lump = corpus - annuityAmt;
        const pension = annuityAmt * num(annuityRate.value) / 100 / 12;
        out.textContent = 'Total invested: ' + b6Money(m * months) + ' over ' + years + ' years\n' +
          'Estimated corpus at exit: ' + b6Money(corpus) + '\n' +
          'Lump sum you can withdraw (' + (100 - pct) + '%): ' + b6Money(lump) + '\n' +
          'Used to buy annuity (' + pct + '%): ' + b6Money(annuityAmt) + '\n' +
          'Estimated monthly pension: ' + b6Money(pension) +
          '\n\nEstimate only. NPS returns are market-linked and rules can change; under current rules at normal exit at least 40% of the corpus must buy an annuity.';
      };
      b6Listen([monthly, age, exitAge, ret, annuityPct, annuityRate], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'tds-calculator', cat: 'Calculators', name: 'TDS Calculator', desc: 'Work out TDS to deduct and the net amount to pay.', page: 'tds-calculator', run: (b) => {
      const amount = b5Field(b, 'Payment amount (₹)', { type: 'number', value: '100000', min: '0' });
      const section = b5Select(b, 'Type of payment', [
        ['1', 'Contractor / sub-contractor — individual or HUF (194C, 1%)'],
        ['2', 'Contractor / sub-contractor — company or firm (194C, 2%)'],
        ['10', 'Professional or technical fees (194J, 10%)'],
        ['10', 'Rent of land, building or furniture (194I, 10%)'],
        ['2', 'Rent of machinery or equipment (194I, 2%)'],
        ['10', 'Interest other than on securities (194A, 10%)'],
        ['2', 'Commission or brokerage (194H, 2%)'],
        ['custom', 'Other — enter the rate myself'],
      ]);
      const rate = b5Field(b, 'TDS rate (%) — editable', { type: 'number', value: '1', step: '0.1', min: '0', max: '50' });
      const out = el('output');
      section.addEventListener('change', () => { if (section.value !== 'custom') rate.value = section.value; render(); });
      const render = () => {
        const amt = num(amount.value), r = num(rate.value);
        if (amt <= 0 || r < 0) { out.textContent = 'Enter the payment amount and TDS rate.'; return; }
        const tds = amt * r / 100;
        out.textContent = 'Payment amount: ' + b6Money(amt) + '\nTDS at ' + r + '%: ' + b6Money(tds) +
          '\nNet amount to pay: ' + b6Money(amt - tds) +
          '\n\nRates are commonly used defaults and can change in the Budget; thresholds and exemptions also apply. Confirm the current rate and section before deducting — this tool does not file anything.';
      };
      b6Listen([amount, rate], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'car-loan-calculator', cat: 'Calculators', name: 'Car Loan Calculator', desc: 'Car loan EMI, total interest and on-road cost split.', page: 'car-loan-calculator', run: (b) => {
      const price = b5Field(b, 'On-road price of the car (₹)', { type: 'number', value: '1000000', min: '0' });
      const down = b5Field(b, 'Down payment (₹)', { type: 'number', value: '200000', min: '0' });
      const rate = b5Field(b, 'Interest rate (% per year)', { type: 'number', value: '9', step: '0.1' });
      const years = b5Field(b, 'Loan tenure (years)', { type: 'number', value: '5', step: '0.5', min: '1', max: '10' });
      const out = el('output');
      const render = () => {
        const loan = num(price.value) - num(down.value), months = Math.round(num(years.value) * 12);
        if (loan <= 0 || months <= 0) { out.textContent = 'The down payment must be less than the on-road price.'; return; }
        const emi = b7Emi(loan, num(rate.value), months);
        out.textContent = 'Loan amount: ' + b6Money(loan) + '\nMonthly EMI: ' + b6Money(emi) + ' for ' + months + ' months' +
          '\nTotal interest: ' + b6Money(emi * months - loan) + '\nTotal you pay (down payment + EMIs): ' + b6Money(num(down.value) + emi * months) +
          '\n\nProcessing fees, insurance renewals and prepayment charges are not included — check the loan agreement.';
      };
      b6Listen([price, down, rate, years], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'education-loan-calculator', cat: 'Calculators', name: 'Education Loan Calculator', desc: 'Education loan EMI including the moratorium period.', page: 'education-loan-calculator', run: (b) => {
      const amount = b5Field(b, 'Loan amount (₹)', { type: 'number', value: '1000000', min: '0' });
      const rate = b5Field(b, 'Interest rate (% per year)', { type: 'number', value: '11', step: '0.1' });
      const moratorium = b5Field(b, 'Moratorium — course + grace period (months)', { type: 'number', value: '36', min: '0', max: '96' });
      const years = b5Field(b, 'Repayment tenure after moratorium (years)', { type: 'number', value: '10', min: '1', max: '15' });
      const payInterest = b5Select(b, 'Interest during moratorium', [['add', 'Added to the loan (capitalised)'], ['pay', 'Paid monthly by us']]);
      const out = el('output');
      const render = () => {
        const p = num(amount.value), r = num(rate.value), mMonths = Math.round(num(moratorium.value)), months = Math.round(num(years.value) * 12);
        if (p <= 0 || months <= 0) { out.textContent = 'Enter the loan amount and repayment tenure.'; return; }
        const monthlyInterest = p * r / 1200;
        const principal = payInterest.value === 'add' ? p * Math.pow(1 + r / 1200, mMonths) : p;
        const emi = b7Emi(principal, r, months);
        out.textContent = (payInterest.value === 'add'
          ? 'Interest during moratorium is added to the loan, so repayment starts on ' + b6Money(principal) + '.\n'
          : 'Interest to pay each month during moratorium: ' + b6Money(monthlyInterest) + ' (' + b6Money(monthlyInterest * mMonths) + ' in total).\n') +
          'Monthly EMI after moratorium: ' + b6Money(emi) + ' for ' + months + ' months\n' +
          'Total interest over the whole loan: ' + b6Money(emi * months - principal + (payInterest.value === 'add' ? principal - p : monthlyInterest * mMonths)) +
          '\n\nThis assumes the full amount is disbursed at once; real loans disburse in parts, so actual interest is usually a little lower.';
      };
      b6Listen([amount, rate, moratorium, years, payInterest], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'one-rep-max-calculator', cat: 'Calculators', name: 'One Rep Max Calculator', desc: 'Estimate your 1RM from a weight and reps, with % chart.', page: 'one-rep-max-calculator', run: (b) => {
      const weight = b5Field(b, 'Weight lifted (kg)', { type: 'number', value: '60', min: '1', step: '0.5' });
      const reps = b5Field(b, 'Reps completed', { type: 'number', value: '8', min: '1', max: '30' });
      const out = el('output');
      const render = () => {
        const w = num(weight.value), r = Math.round(num(reps.value));
        if (w <= 0 || r < 1) { out.textContent = 'Enter the weight and reps.'; return; }
        if (r > 15) { out.textContent = 'Estimates get unreliable above about 15 reps. Test with a heavier set of 3–10 reps for a better estimate.'; return; }
        const epley = r === 1 ? w : w * (1 + r / 30);
        const brzycki = r === 1 ? w : w * 36 / (37 - r);
        const avg = (epley + brzycki) / 2;
        const lines = ['Estimated one-rep max: ' + b6Fmt(avg, 1) + ' kg',
          '(Epley formula: ' + b6Fmt(epley, 1) + ' kg · Brzycki formula: ' + b6Fmt(brzycki, 1) + ' kg)', '', 'Training weights:'];
        for (const pct of [95, 90, 85, 80, 75, 70, 65, 60, 50]) lines.push('• ' + pct + '% — ' + b6Fmt(avg * pct / 100, 1) + ' kg');
        lines.push('', 'An estimate for planning training, not a target to attempt without a spotter and good form.');
        out.textContent = lines.join('\n');
      };
      b6Listen([weight, reps], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'heart-rate-zones-calculator', cat: 'Calculators', name: 'Heart Rate Zones Calculator', desc: 'Your 5 training heart-rate zones from age and resting HR.', page: 'heart-rate-zones-calculator', run: (b) => {
      const age = b5Field(b, 'Your age', { type: 'number', value: '30', min: '10', max: '100' });
      const resting = b5Field(b, 'Resting heart rate (bpm, optional)', { type: 'number', placeholder: 'e.g. 65', min: '30', max: '120' });
      const out = el('output');
      const zones = [['Zone 1 — very light, warm-up and recovery', 50, 60], ['Zone 2 — light, easy aerobic base', 60, 70],
        ['Zone 3 — moderate, aerobic fitness', 70, 80], ['Zone 4 — hard, threshold', 80, 90], ['Zone 5 — maximum effort, short bursts', 90, 100]];
      const render = () => {
        const a = num(age.value), rest = num(resting.value, NaN);
        if (a < 10 || a > 100) { out.textContent = 'Enter your age.'; return; }
        const maxHr = Math.round(208 - 0.7 * a);
        const lines = ['Estimated maximum heart rate: ' + maxHr + ' bpm (Tanaka formula, 208 − 0.7 × age)'];
        if (!isNaN(rest) && rest >= 30 && rest < maxHr) {
          lines.push('Using the Karvonen method with your resting heart rate of ' + rest + ' bpm:');
          for (const [name, lo, hi] of zones) lines.push('• ' + name + ': ' + Math.round(rest + (maxHr - rest) * lo / 100) + '–' + Math.round(rest + (maxHr - rest) * hi / 100) + ' bpm');
        } else {
          lines.push('Add your resting heart rate for personalised Karvonen zones. Percentage-of-max zones:');
          for (const [name, lo, hi] of zones) lines.push('• ' + name + ': ' + Math.round(maxHr * lo / 100) + '–' + Math.round(maxHr * hi / 100) + ' bpm');
        }
        lines.push('', 'Estimates for training only. If you have a heart condition or take heart medication, ask your doctor before high-intensity training.');
        out.textContent = lines.join('\n');
      };
      b6Listen([age, resting], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'body-fat-calculator', cat: 'Calculators', name: 'Body Fat Calculator', desc: 'Estimate body fat % from waist, neck and height (US Navy).', page: 'body-fat-calculator', run: (b) => {
      const sex = b5Select(b, 'Sex', [['male', 'Male'], ['female', 'Female']]);
      const height = b5Field(b, 'Height (cm)', { type: 'number', value: '170', min: '100', max: '250' });
      const waist = b5Field(b, 'Waist at navel level (cm)', { type: 'number', value: '85', min: '40', max: '250' });
      const neck = b5Field(b, 'Neck circumference (cm)', { type: 'number', value: '38', min: '20', max: '80' });
      const hip = b5Field(b, 'Hip circumference (cm, women only)', { type: 'number', value: '95', min: '40', max: '250' });
      const out = el('output');
      const render = () => {
        const h = num(height.value), w = num(waist.value), n = num(neck.value), hp = num(hip.value);
        const log10 = Math.log10;
        let bf;
        if (sex.value === 'male') {
          if (w <= n || h <= 0) { out.textContent = 'Waist must be larger than neck. Measure both in centimetres.'; return; }
          bf = 495 / (1.0324 - 0.19077 * log10(w - n) + 0.15456 * log10(h)) - 450;
        } else {
          if (w + hp <= n || h <= 0) { out.textContent = 'Check the measurements in centimetres.'; return; }
          bf = 495 / (1.29579 - 0.35004 * log10(w + hp - n) + 0.22100 * log10(h)) - 450;
        }
        if (!isFinite(bf) || bf < 2 || bf > 70) { out.textContent = 'Those measurements give an unrealistic result — please re-measure carefully.'; return; }
        const cat = sex.value === 'male'
          ? (bf < 6 ? 'essential fat range' : bf < 14 ? 'athlete range' : bf < 18 ? 'fitness range' : bf < 25 ? 'average range' : 'above average range')
          : (bf < 14 ? 'essential fat range' : bf < 21 ? 'athlete range' : bf < 25 ? 'fitness range' : bf < 32 ? 'average range' : 'above average range');
        out.textContent = 'Estimated body fat: ' + bf.toFixed(1) + '% (' + cat + ')\n\n' +
          'US Navy circumference method. It is a rough estimate — tape placement alone can shift it by a few percent — and it is not a medical measurement.';
      };
      b6Listen([sex, height, waist, neck, hip], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'days-until-calculator', cat: 'Calculators', name: 'Days Until Calculator', desc: 'How many days until a date — exam, birthday, trip or deadline.', page: 'days-until-calculator', run: (b) => {
      const d = b5Field(b, 'Target date', { type: 'date' });
      const label = b5Field(b, 'What is it? (optional)', { type: 'text', placeholder: 'e.g. GATE exam' });
      const out = el('output');
      const render = () => {
        if (!d.value) { out.textContent = 'Pick a date to count down to.'; return; }
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const target = new Date(d.value + 'T00:00:00');
        const days = Math.round((target - today) / 86400000);
        const name = label.value.trim() || 'That date';
        const nice = target.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        if (days === 0) out.textContent = name + ' is today (' + nice + ').';
        else if (days > 0) out.textContent = days.toLocaleString('en-IN') + ' days until ' + name + ' (' + nice + ').\nThat is ' +
          Math.floor(days / 7) + ' weeks and ' + (days % 7) + ' days, or about ' + (days / 30.44).toFixed(1) + ' months.';
        else out.textContent = name + ' was ' + Math.abs(days).toLocaleString('en-IN') + ' days ago (' + nice + ').';
      };
      b6Listen([d, label], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'hours-calculator', cat: 'Calculators', name: 'Hours Calculator', desc: 'Hours between two times, minus breaks, with optional pay.', page: 'hours-calculator', run: (b) => {
      const start = b5Field(b, 'Start time', { type: 'time', value: '09:00' });
      const end = b5Field(b, 'End time', { type: 'time', value: '17:30' });
      const brk = b5Field(b, 'Break time (minutes)', { type: 'number', value: '30', min: '0' });
      const rate = b5Field(b, 'Hourly rate (₹, optional)', { type: 'number', placeholder: 'e.g. 300', min: '0' });
      const out = el('output');
      const mins = (v) => { const p = v.split(':'); return p.length === 2 ? (+p[0]) * 60 + (+p[1]) : NaN; };
      const render = () => {
        let diff = mins(end.value) - mins(start.value);
        if (isNaN(diff)) { out.textContent = 'Enter a start and end time.'; return; }
        let overnight = false;
        if (diff < 0) { diff += 1440; overnight = true; }
        const worked = diff - num(brk.value);
        if (worked < 0) { out.textContent = 'The break is longer than the time between start and end.'; return; }
        const hrs = worked / 60;
        let text = 'Time worked: ' + Math.floor(worked / 60) + ' hours ' + (worked % 60) + ' minutes (' + hrs.toFixed(2) + ' hours)' +
          (overnight ? '\n(End time is next day — night shift.)' : '');
        if (num(rate.value) > 0) text += '\nPay at ₹' + num(rate.value) + '/hour: ' + b6Money(hrs * num(rate.value));
        out.textContent = text;
      };
      b6Listen([start, end, brk, rate], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'week-number-calculator', cat: 'Calculators', name: 'Week Number Calculator', desc: 'ISO week number, day of year and days left for any date.', page: 'week-number-calculator', run: (b) => {
      const d = b5Field(b, 'Date', { type: 'date' });
      const out = el('output');
      const isoWeek = (date) => {
        const t = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const day = t.getUTCDay() || 7;
        t.setUTCDate(t.getUTCDate() + 4 - day);
        const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
        return { week: Math.ceil(((t - yearStart) / 86400000 + 1) / 7), year: t.getUTCFullYear() };
      };
      const render = () => {
        const date = d.value ? new Date(d.value + 'T00:00:00') : new Date();
        const { week, year } = isoWeek(date);
        const start = new Date(date.getFullYear(), 0, 0);
        const doy = Math.floor((date - start) / 86400000);
        const leap = (date.getFullYear() % 4 === 0 && date.getFullYear() % 100 !== 0) || date.getFullYear() % 400 === 0;
        const total = leap ? 366 : 365;
        out.textContent = date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
          '\nISO week: ' + week + ' of ' + year + ' (weeks start on Monday)\nDay of the year: ' + doy + ' of ' + total +
          '\nDays left in the year after this date: ' + (total - doy);
      };
      b6Listen([d], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'camel-case-converter', cat: 'Text', name: 'camelCase Converter', desc: 'Convert text to camelCase and PascalCase for code.', page: 'camel-case-converter', run: (b) => {
      const t = b7Text(b, 'Text', 'e.g. my first variable name', 4);
      const out = el('output');
      const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
      const render = () => {
        const w = words(t.value);
        if (!w.length) { out.textContent = 'Type some text to convert.'; return; }
        const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
        out.textContent = 'camelCase: ' + w[0].toLowerCase() + w.slice(1).map(cap).join('') +
          '\nPascalCase: ' + w.map(cap).join('');
      };
      b6Listen([t], render);
      b.append(out, copyBtn(() => out.textContent.split('\n')[0].replace('camelCase: ', '')));
      render();
    } },
  { id: 'kebab-case-converter', cat: 'Text', name: 'kebab-case Converter', desc: 'Convert text to kebab-case for URLs and CSS classes.', page: 'kebab-case-converter', run: (b) => {
      const t = b7Text(b, 'Text', 'e.g. My Blog Post Title', 4);
      const out = el('output');
      const render = () => {
        const s = t.value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        out.textContent = s || 'Type some text to convert.';
      };
      b6Listen([t], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'remove-blank-lines', cat: 'Text', name: 'Remove Blank Lines', desc: 'Delete empty lines from text, keeping the rest untouched.', page: 'remove-blank-lines', run: (b) => {
      const t = b7Text(b, 'Text with blank lines', 'Paste your text…', 8);
      const out = el('output');
      const render = () => {
        const lines = t.value.split('\n');
        const kept = lines.filter((l) => l.trim() !== '');
        out.textContent = t.value ? kept.join('\n') + '\n\n— Removed ' + (lines.length - kept.length) + ' blank line(s); ' + kept.length + ' line(s) kept.' : 'Paste text to remove its blank lines.';
      };
      b6Listen([t], render);
      b.append(out, copyBtn(() => out.textContent.split('\n\n— Removed')[0]));
      render();
    } },
  { id: 'add-line-numbers', cat: 'Text', name: 'Add Line Numbers', desc: 'Number every line of text, code or a list.', page: 'add-line-numbers', run: (b) => {
      const t = b7Text(b, 'Text', 'Paste lines to number…', 8);
      const style = b5Select(b, 'Number style', [['dot', '1. '], ['paren', '1) '], ['bracket', '[1] '], ['colon', '1: ']]);
      const out = el('output');
      const render = () => {
        if (!t.value) { out.textContent = 'Paste text to add line numbers.'; return; }
        const lines = t.value.split('\n');
        const width = String(lines.length).length;
        out.textContent = lines.map((l, i) => {
          const n = String(i + 1).padStart(width, ' ');
          const suffix = { dot: '. ', paren: ') ', colon: ': ' }[style.value];
          return (style.value === 'bracket' ? '[' + n.trim() + '] ' : n + suffix) + l;
        }).join('\n');
      };
      b6Listen([t, style], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'readability-score-calculator', cat: 'Text', name: 'Readability Score Calculator', desc: 'Flesch reading ease and grade level for your writing.', page: 'readability-score-calculator', run: (b) => {
      const t = b7Text(b, 'Your text', 'Paste a paragraph or article…', 8);
      const out = el('output');
      const syllables = (word) => {
        const w = word.toLowerCase().replace(/[^a-z]/g, '');
        if (w.length <= 3) return w.length ? 1 : 0;
        const groups = w.replace(/e$/, '').match(/[aeiouy]+/g);
        return Math.max(1, groups ? groups.length : 1);
      };
      const render = () => {
        const words = t.value.match(/[A-Za-z']+/g) || [];
        const sentences = Math.max(1, (t.value.match(/[.!?]+/g) || []).length);
        if (words.length < 10) { out.textContent = 'Paste at least a few sentences (10+ words) for a meaningful score.'; return; }
        const syl = words.reduce((s, w) => s + syllables(w), 0);
        const asl = words.length / sentences, asw = syl / words.length;
        const ease = Math.max(0, Math.min(100, 206.835 - 1.015 * asl - 84.6 * asw));
        const grade = 0.39 * asl + 11.8 * asw - 15.59;
        const label = ease >= 80 ? 'very easy' : ease >= 70 ? 'easy' : ease >= 60 ? 'plain English' : ease >= 50 ? 'fairly difficult' : ease >= 30 ? 'difficult' : 'very difficult';
        out.textContent = 'Flesch Reading Ease: ' + ease.toFixed(0) + ' (' + label + '; higher is easier)\n' +
          'Flesch–Kincaid grade level: about ' + Math.max(0, grade).toFixed(1) + ' (US school grade)\n' +
          'Words: ' + words.length + ' · Sentences: ' + sentences + ' · Average sentence: ' + asl.toFixed(1) + ' words\n\n' +
          'Shorter sentences and simpler words raise the score. Syllables are estimated, so treat the score as a guide.';
      };
      b6Listen([t], render);
      b.append(out, copyBtn(() => out.textContent));
      render();
    } },
  { id: 'rent-receipt-generator', cat: 'Business', name: 'Rent Receipt Generator', desc: 'Make a monthly rent receipt for HRA claims, ready to print.', page: 'rent-receipt-generator', run: (b) => {
      const tenant = b5Field(b, 'Tenant name', { type: 'text', placeholder: 'e.g. Aarav Sharma' });
      const landlord = b5Field(b, 'Landlord name', { type: 'text', placeholder: 'e.g. Meena Gupta' });
      const address = b5Field(b, 'Property address', { type: 'text', placeholder: 'Flat, building, area, city, PIN' });
      const amount = b5Field(b, 'Monthly rent (₹)', { type: 'number', value: '15000', min: '0' });
      const month = b5Field(b, 'For the month', { type: 'month' });
      const mode = b5Select(b, 'Payment mode', [['bank transfer', 'Bank transfer'], ['UPI', 'UPI'], ['cash', 'Cash'], ['cheque', 'Cheque']]);
      const pan = b5Field(b, 'Landlord PAN (optional)', { type: 'text', placeholder: 'Only if your employer asks for it', maxlength: '10' });
      const out = el('output');
      const receipt = () => {
        const amt = num(amount.value);
        const m = month.value ? new Date(month.value + '-02T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : '[month]';
        return 'RENT RECEIPT\n\n' +
          'Received with thanks from ' + (tenant.value.trim() || '[tenant name]') + ' a sum of ₹' + amt.toLocaleString('en-IN') +
          ' towards rent for the month of ' + m + ' for the property at ' + (address.value.trim() || '[property address]') +
          ', paid by ' + mode.value + '.\n\n' +
          'Landlord: ' + (landlord.value.trim() || '[landlord name]') +
          (pan.value.trim() ? '\nLandlord PAN: ' + pan.value.trim().toUpperCase() : '') +
          '\n\nSignature: ____________________\nDate: ____________________';
      };
      const render = () => { out.textContent = receipt() + '\n\nPrint this, get it signed by your landlord, and keep it with your HRA documents. Employers usually ask for the landlord PAN when yearly rent crosses ₹1,00,000 — confirm with your HR.'; };
      b6Listen([tenant, landlord, address, amount, month, mode, pan], render);
      b.append(out, copyBtn(receipt), b7DownloadText('rent-receipt.txt', receipt));
      render();
    } },
  { id: 'salary-slip-generator', cat: 'Business', name: 'Salary Slip Generator', desc: 'Make a clean monthly salary slip from earnings and deductions.', page: 'salary-slip-generator', run: (b) => {
      const company = b5Field(b, 'Company / employer name', { type: 'text', placeholder: 'e.g. Bright Traders' });
      const employee = b5Field(b, 'Employee name', { type: 'text', placeholder: 'e.g. Aarav Sharma' });
      const month = b5Field(b, 'For the month', { type: 'month' });
      const basic = b5Field(b, 'Basic salary (₹)', { type: 'number', value: '30000', min: '0' });
      const hra = b5Field(b, 'HRA (₹)', { type: 'number', value: '12000', min: '0' });
      const other = b5Field(b, 'Other allowances (₹)', { type: 'number', value: '8000', min: '0' });
      const pf = b5Field(b, 'Provident fund deduction (₹)', { type: 'number', value: '3600', min: '0' });
      const tax = b5Field(b, 'TDS / tax deduction (₹)', { type: 'number', value: '0', min: '0' });
      const otherDed = b5Field(b, 'Other deductions (₹)', { type: 'number', value: '0', min: '0' });
      const out = el('output');
      const slip = () => {
        const gross = num(basic.value) + num(hra.value) + num(other.value);
        const ded = num(pf.value) + num(tax.value) + num(otherDed.value);
        const m = month.value ? new Date(month.value + '-02T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : '[month]';
        const row = (k, v) => k.padEnd(28, ' ') + '₹' + Math.round(v).toLocaleString('en-IN');
        return (company.value.trim() || '[Company]') + '\nSalary slip for ' + m + '\nEmployee: ' + (employee.value.trim() || '[employee name]') + '\n\n' +
          'EARNINGS\n' + row('Basic salary', num(basic.value)) + '\n' + row('HRA', num(hra.value)) + '\n' + row('Other allowances', num(other.value)) +
          '\n' + row('Gross salary', gross) + '\n\nDEDUCTIONS\n' + row('Provident fund', num(pf.value)) + '\n' + row('TDS / tax', num(tax.value)) +
          '\n' + row('Other deductions', num(otherDed.value)) + '\n' + row('Total deductions', ded) +
          '\n\n' + row('NET PAY', gross - ded);
      };
      const render = () => { out.textContent = slip() + '\n\nFor your own records or a small team. Banks and employers may ask for the official slip issued by the employer.'; };
      b6Listen([company, employee, month, basic, hra, other, pf, tax, otherDed], render);
      b.append(out, copyBtn(slip), b7DownloadText('salary-slip.txt', slip));
      render();
    } },
  { id: 'whatsapp-link-generator', cat: 'Creator', name: 'WhatsApp Link Generator', desc: 'Create a wa.me chat link with a ready-made message.', page: 'whatsapp-link-generator', run: (b) => {
      const phone = b5Field(b, 'WhatsApp number with country code', { type: 'tel', placeholder: 'e.g. 919876543210' });
      const msg = b7Text(b, 'Pre-filled message (optional)', 'e.g. Hi, I want to know the price', 3);
      const out = el('output');
      const link = () => {
        const digits = phone.value.replace(/\D/g, '');
        if (digits.length < 10 || digits.length > 15) return '';
        return 'https://wa.me/' + digits + (msg.value.trim() ? '?text=' + encodeURIComponent(msg.value.trim()) : '');
      };
      const render = () => {
        const l = link();
        out.textContent = l ? 'Your WhatsApp link:\n' + l + '\n\nAnyone tapping it opens a chat with this number; the message is pre-filled but they press send themselves.'
          : 'Enter the number with country code, digits only — for India, 91 followed by the 10-digit number.';
      };
      b6Listen([phone, msg], render);
      b.append(out, copyBtn(link), el('button', { type: 'button', onclick: () => { const l = link(); if (l) window.open(l, '_blank'); } }, 'Test the link'));
      render();
    } },
  { id: 'upi-qr-generator', cat: 'Business', name: 'UPI QR Code Generator', desc: 'Make a UPI payment QR code for your shop or freelancing.', page: 'upi-qr-generator', run: (b) => {
      const vpa = b5Field(b, 'Your UPI ID (VPA)', { type: 'text', placeholder: 'e.g. yourname@okhdfcbank' });
      const name = b5Field(b, 'Payee name (shown in the payer app)', { type: 'text', placeholder: 'e.g. Bright Traders' });
      const amount = b5Field(b, 'Fixed amount (₹, optional — leave blank to let payer type it)', { type: 'number', min: '0', step: '0.01' });
      const note = b5Field(b, 'Note (optional)', { type: 'text', placeholder: 'e.g. Payment for order 12' });
      const out = el('output', {}, 'Enter your UPI ID and tap Generate.');
      const img = el('img', { class: 'preview', alt: 'UPI QR code' });
      const upiString = () => {
        const id = vpa.value.trim();
        if (!/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(id)) return '';
        let s = 'upi://pay?pa=' + encodeURIComponent(id) + '&pn=' + encodeURIComponent(name.value.trim() || 'Payee') + '&cu=INR';
        if (num(amount.value) > 0) s += '&am=' + num(amount.value).toFixed(2);
        if (note.value.trim()) s += '&tn=' + encodeURIComponent(note.value.trim());
        return s;
      };
      const gen = el('button', { class: 'primary', type: 'button', onclick: async () => {
        const s = upiString();
        if (!s) { out.textContent = 'That UPI ID does not look right. It should look like name@bank.'; return; }
        out.textContent = 'Generating…';
        try {
          if (!window.QRCode) await loadScript('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/build/qrcode.min.js');
          img.src = await window.QRCode.toDataURL(s, { width: 512, margin: 2 });
          out.textContent = 'Done. Test it with a ₹1 payment from another phone before printing. Right-click or long-press the QR code to save it.\nPayment string: ' + s;
        } catch (e) { out.textContent = 'Could not load the QR library — check your connection and try again. Your UPI ID was not sent anywhere.'; }
      } }, 'Generate UPI QR code');
      b.append(gen, out, img, copyBtn(upiString));
    } },
  { id: 'gstin-validator', cat: 'Business', name: 'GSTIN Validator', desc: 'Check a GSTIN format and checksum digit instantly.', page: 'gstin-validator', run: (b) => {
      const g = b5Field(b, 'GSTIN (15 characters)', { type: 'text', placeholder: 'e.g. 27AAPFU0939F1ZV', maxlength: '15' });
      const out = el('output');
      const checkDigit = (s) => {
        const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        let factor = 1, sum = 0;
        for (let i = 0; i < 14; i++) {
          const p = factor * chars.indexOf(s[i]);
          factor = factor === 1 ? 2 : 1;
          sum += Math.floor(p / 36) + (p % 36);
        }
        return chars[(36 - (sum % 36)) % 36];
      };
      const render = () => {
        const v = g.value.trim().toUpperCase();
        if (!v) { out.textContent = 'Type a GSTIN to check it. Nothing is sent anywhere.'; return; }
        if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(v)) {
          out.textContent = '✗ Not a valid GSTIN format. A GSTIN is 15 characters: 2-digit state code, 10-character PAN, entity code, Z, and a check digit.';
          return;
        }
        const expected = checkDigit(v);
        out.textContent = expected === v[14]
          ? '✓ Format and checksum are valid.\nState code: ' + v.slice(0, 2) + ' · PAN inside it: ' + v.slice(2, 12) + '\n\nThis only proves the number is well-formed. It does not confirm the registration is active — verify that on the official GST portal before paying a new supplier.'
          : '✗ Checksum mismatch: the last character should be ' + expected + ', not ' + v[14] + '. The GSTIN was probably typed wrong.';
      };
      b6Listen([g], render);
      b.append(out);
      render();
    } },
  { id: 'pan-validator', cat: 'Business', name: 'PAN Validator', desc: 'Check a PAN format and what its fourth letter means.', page: 'pan-validator', run: (b) => {
      const p = b5Field(b, 'PAN (10 characters)', { type: 'text', placeholder: 'e.g. ABCPE1234F', maxlength: '10' });
      const out = el('output');
      const types = { P: 'individual person', C: 'company', H: 'Hindu Undivided Family (HUF)', F: 'firm or LLP', A: 'association of persons', T: 'trust', B: 'body of individuals', L: 'local authority', J: 'artificial juridical person', G: 'government' };
      const render = () => {
        const v = p.value.trim().toUpperCase();
        if (!v) { out.textContent = 'Type a PAN to check its format. It stays in your browser — never share your PAN with strangers or unknown websites.'; return; }
        if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v)) {
          out.textContent = '✗ Not a valid PAN format. A PAN is 5 letters, 4 digits, then 1 letter — like ABCPE1234F.';
          return;
        }
        const t = types[v[3]];
        out.textContent = '✓ Format is valid.' + (t ? '\nThe fourth letter (' + v[3] + ') means the holder is a ' + t + '.' : '\nThe fourth letter (' + v[3] + ') is not a recognised holder type, so double-check it.') +
          '\n\nFormat check only — it cannot confirm the PAN is real or active. Verify on the official income-tax portal when it matters, and never share your own PAN unnecessarily.';
      };
      b6Listen([p], render);
      b.append(out);
      render();
    } },
  { id: 'reaction-time-test', cat: 'Games', name: 'Reaction Time Test', desc: 'How fast can you click when the box turns green?', page: 'reaction-time-test', run: (b) => {
      const out = el('output', {}, 'Press Start, wait for green, then click as fast as you can.');
      let state = 'idle', timer = null, startAt = 0, best = null, tries = 0;
      const box = el('button', { type: 'button' }, 'Start');
      box.style.cssText = 'display:block;width:100%;min-height:180px;font-size:1.4rem;border-radius:12px;cursor:pointer;background:#0f5257;color:#fff;border:0';
      const setBox = (text, bg) => { box.textContent = text; box.style.background = bg; };
      box.onclick = () => {
        if (state === 'idle' || state === 'done') {
          state = 'waiting';
          setBox('Wait for green…', '#b3261e');
          out.textContent = 'Wait for green, then click!';
          timer = setTimeout(() => { state = 'ready'; startAt = performance.now(); setBox('Click!', '#1e7d32'); }, 1200 + Math.random() * 3000);
        } else if (state === 'waiting') {
          clearTimeout(timer); state = 'idle';
          setBox('Too soon! Click to try again', '#0f5257');
          out.textContent = 'You clicked before green. Try again.';
        } else if (state === 'ready') {
          const ms = Math.round(performance.now() - startAt);
          tries++; best = best === null ? ms : Math.min(best, ms);
          state = 'done';
          setBox(ms + ' ms — click to go again', '#0f5257');
          out.textContent = 'Reaction time: ' + ms + ' ms · Best of ' + tries + ': ' + best + ' ms\n' +
            (ms < 200 ? 'Very fast — quicker than most people.' : ms < 280 ? 'Around the typical human range (roughly 200–300 ms).' : 'A little slow — focus and try again; sleep and practice help.');
        }
      };
      b.append(box, out);
    } },
  { id: 'click-speed-test', cat: 'Games', name: 'Click Speed Test (CPS)', desc: 'Count your clicks per second in 5 or 10 seconds.', page: 'click-speed-test', run: (b) => {
      const duration = b5Select(b, 'Test length', [['5', '5 seconds'], ['10', '10 seconds'], ['3', '3 seconds']]);
      const out = el('output', {}, 'Click the big box to start. The timer starts on your first click.');
      let clicks = 0, running = false, timer = null;
      const box = el('button', { type: 'button' }, 'Click here to start');
      box.style.cssText = 'display:block;width:100%;min-height:180px;font-size:1.4rem;border-radius:12px;cursor:pointer;background:#0f5257;color:#fff;border:0;user-select:none;-webkit-user-select:none;touch-action:manipulation';
      box.onclick = () => {
        if (!running) {
          running = true; clicks = 0;
          const secs = +duration.value;
          timer = setTimeout(() => {
            running = false;
            const cps = clicks / secs;
            box.textContent = clicks + ' clicks — click to retry';
            out.textContent = 'You clicked ' + clicks + ' times in ' + secs + ' seconds = ' + cps.toFixed(1) + ' CPS (clicks per second).\n' +
              (cps >= 10 ? 'Extremely fast — pro-gamer territory.' : cps >= 7 ? 'Fast clicking.' : cps >= 5 ? 'Around average.' : 'Keep practising — short, light clicks help.');
          }, secs * 1000);
        }
        clicks++;
        box.textContent = String(clicks);
      };
      duration.addEventListener('change', () => { if (timer) clearTimeout(timer); running = false; clicks = 0; box.textContent = 'Click here to start'; });
      b.append(box, out);
    } },
];
TOOLS.push(...BATCH7);
for (const t of BATCH7) SLUGS[t.id] = t.page;

// ---------- batch 8 tools ----------
const b8Text = (b, label, placeholder, rows) => {
  const t = el('textarea', { rows: String(rows || 6), placeholder: placeholder || '' });
  b.append(el('label', {}, label), t);
  return t;
};
const b8Out = (b) => { const o = el('output'); b.append(o); return o; };
function b8Transform(b, label, placeholder, fn, extra) {
  const t = b8Text(b, label, placeholder);
  const out = b8Out(b);
  const render = () => { out.textContent = t.value ? fn(t.value) : 'Type or paste text above — the result appears here instantly.'; };
  t.addEventListener('input', render);
  if (extra) extra(render);
  b.append(copyBtn(() => (t.value ? fn(t.value) : '')));
  render();
  return { t, out, render };
}
function b8Extract(b, label, placeholder, regex, noun, clean) {
  const t = b8Text(b, label, placeholder);
  const dedupe = b5Select(b, 'Duplicates', [['unique', 'Remove duplicates'], ['all', 'Keep every match']]);
  const out = b8Out(b);
  const found = () => {
    let m = t.value.match(regex) || [];
    if (clean) m = m.map(clean).filter(Boolean);
    if (dedupe.value === 'unique') m = [...new Set(m)];
    return m;
  };
  const render = () => {
    const m = found();
    out.textContent = m.length ? m.length + ' ' + noun + ' found:\n' + m.join('\n')
      : 'No ' + noun + ' found yet. Paste some text above.';
  };
  b6Listen([t, dedupe], render);
  b.append(copyBtn(() => found().join('\n')),
    el('button', { type: 'button', onclick: () => download(new Blob([found().join('\n')], { type: 'text/plain;charset=utf-8' }), noun.replace(/\s+/g, '-') + '.txt') }, 'Download as text file'));
  render();
}
async function b8Qr(b, payload, out, img, okMsg) {
  if (!payload) return;
  out.textContent = 'Generating…';
  try {
    if (!window.QRCode) await loadScript('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/build/qrcode.min.js');
    img.src = await window.QRCode.toDataURL(payload, { width: 512, margin: 2 });
    out.textContent = okMsg;
  } catch (e) {
    out.textContent = 'Could not load the QR library — check your connection and try again. Your details were not sent anywhere.';
  }
}
const b8EscQr = (s) => String(s).replace(/([\\;,":])/g, '\\$1');

const BATCH8 = [
  { id: 'power-converter', cat: 'Calculators', name: 'Power Converter', desc: 'Convert watts, kilowatts, horsepower, PS and BTU per hour.', page: 'power-converter', run: (b) => b6Converter(b, [
      ['w', 'Watts (W)', 1], ['kw', 'Kilowatts (kW)', 1000], ['mw', 'Megawatts (MW)', 1000000],
      ['hp', 'Horsepower, mechanical (hp)', 745.699872], ['ps', 'Metric horsepower (PS)', 735.49875],
      ['btuh', 'BTU per hour (BTU/h)', 0.29307107], ['kcalh', 'Kilocalories per hour (kcal/h)', 1.163],
      ['ton', 'Tons of refrigeration (TR)', 3516.8525]], 1, 'hp', 'w',
      'Car and bike power is often quoted in PS or bhp: 1 PS is about 0.986 hp, so the numbers are close but not identical.') },
  { id: 'cooking-converter', cat: 'Calculators', name: 'Cooking Converter', desc: 'Convert cups, tablespoons and grams for flour, sugar, butter and more.', page: 'cooking-converter', run: (b) => {
      const foods = [['Water', 236], ['Milk', 245], ['All-purpose flour (maida)', 120], ['Whole wheat flour (atta)', 120],
        ['Granulated sugar', 200], ['Powdered sugar', 120], ['Brown sugar (packed)', 220], ['Butter', 227],
        ['Cooking oil / ghee (melted)', 218], ['Uncooked rice', 185], ['Rolled oats', 90], ['Cocoa powder', 100],
        ['Honey', 340], ['Grated cheese', 113], ['Chopped onion', 160]];
      const food = b5Select(b, 'Ingredient', foods.map(([n], i) => [String(i), n]), '2');
      const amt = b5Field(b, 'Amount', { type: 'number', value: '1', step: 'any', min: '0' });
      const unit = b5Select(b, 'Unit you have', [['cup', 'US cups'], ['tbsp', 'Tablespoons'], ['tsp', 'Teaspoons'],
        ['ml', 'Millilitres (ml)'], ['g', 'Grams (g)'], ['oz', 'Ounces (oz)']]);
      const out = b8Out(b);
      const render = () => {
        const [name, gPerCup] = foods[+food.value];
        const a = num(amt.value, NaN);
        if (isNaN(a) || a < 0) { out.textContent = 'Enter an amount.'; return; }
        const perCupMl = 236.588;
        const toCups = { cup: 1, tbsp: 1 / 16, tsp: 1 / 48, ml: 1 / perCupMl, g: 1 / gPerCup, oz: 28.3495 / gPerCup };
        const cups = a * toCups[unit.value];
        const grams = cups * gPerCup;
        out.textContent = [
          name + ': ' + b6Fmt(a) + ' ' + unit.value + ' ≈',
          '• ' + b6Fmt(grams, 1) + ' grams',
          '• ' + b6Fmt(grams / 28.3495, 2) + ' ounces',
          '• ' + b6Fmt(cups, 3) + ' US cups',
          '• ' + b6Fmt(cups * 16, 1) + ' tablespoons',
          '• ' + b6Fmt(cups * perCupMl, 0) + ' ml (volume)',
          '',
          'Cup weights vary with how tightly an ingredient is packed, so treat these as close kitchen estimates, not laboratory values. A kitchen scale is exact.',
        ].filter(Boolean).join('\n');
      };
      b6Listen([food, amt, unit], render);
      b.append(copyBtn(() => out.textContent));
      render();
    } },
  { id: 'recipe-scaler', cat: 'Calculators', name: 'Recipe Scaler', desc: 'Scale ingredient quantities up or down for more or fewer servings.', page: 'recipe-scaler', run: (b) => {
      const from = b5Field(b, 'Recipe serves', { type: 'number', value: '4', min: '0.1', step: 'any' });
      const to = b5Field(b, 'You want to serve', { type: 'number', value: '6', min: '0.1', step: 'any' });
      const t = b8Text(b, 'Ingredients (one per line, quantity first)', '2 cups flour\n1/2 tsp salt\n1 1/2 tbsp sugar\n3 eggs', 8);
      t.value = '2 cups flour\n1/2 tsp salt\n1 1/2 tbsp sugar\n3 eggs\nSalt to taste';
      const out = b8Out(b);
      const nice = (n) => {
        const whole = Math.floor(n), frac = n - whole;
        const fr = [[0, ''], [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4'], [1, '']];
        let best = fr[0];
        for (const f of fr) if (Math.abs(frac - f[0]) < Math.abs(frac - best[0])) best = f;
        if (Math.abs(frac - best[0]) > 0.04) return String(Math.round(n * 100) / 100);
        if (best[0] === 1) return String(whole + 1);
        if (whole === 0) return best[1] || '0';
        return best[1] ? whole + ' ' + best[1] : String(whole);
      };
      const scaled = () => {
        const f = num(from.value), s = num(to.value);
        if (!(f > 0) || !(s > 0)) return 'Enter both serving counts (above zero).';
        const k = s / f;
        let changed = 0, plain = 0;
        const lines = t.value.split('\n').map((line) => {
          const m = line.match(/^\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.*)$/);
          if (!m || !line.trim()) { if (line.trim()) plain++; return line; }
          let q;
          if (m[1].includes(' ')) { const [w, fr] = m[1].split(/\s+/); const [x, y] = fr.split('/'); q = +w + x / y; }
          else if (m[1].includes('/')) { const [x, y] = m[1].split('/'); q = x / y; }
          else q = parseFloat(m[1]);
          changed++;
          return nice(q * k) + (m[2] ? ' ' + m[2] : '');
        });
        return 'Scaled ×' + b6Fmt(k, 3) + ' (serves ' + b6Fmt(s) + '):\n' + lines.join('\n') +
          '\n\n' + changed + ' quantities scaled' + (plain ? '; ' + plain + ' line(s) had no leading quantity and were left unchanged' : '') +
          '. Seasoning, baking time and pan size do not always scale in a straight line — taste and check as you cook.';
      };
      const render = () => { out.textContent = scaled(); };
      b6Listen([from, to, t], render);
      b.append(copyBtn(scaled));
      render();
    } },
  { id: 'sleep-calculator', cat: 'Calculators', name: 'Sleep Calculator', desc: 'Find bedtimes and wake-up times based on 90-minute sleep cycles.', page: 'sleep-calculator', run: (b) => {
      const mode = b5Select(b, 'I want to…', [['wake', 'Wake up at a set time — when should I sleep?'],
        ['sleep', 'Sleep at a set time — when should I wake up?']]);
      const time = b5Field(b, 'Time', { type: 'time', value: '07:00' });
      const fall = b5Field(b, 'Minutes to fall asleep', { type: 'number', value: '14', min: '0', max: '120' });
      const out = b8Out(b);
      const fmt = (mins) => {
        mins = ((mins % 1440) + 1440) % 1440;
        let h = Math.floor(mins / 60); const m = mins % 60;
        const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
        return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
      };
      const render = () => {
        const m = /^(\d{1,2}):(\d{2})$/.exec(time.value || '');
        if (!m) { out.textContent = 'Pick a time.'; return; }
        const base = +m[1] * 60 + +m[2], f = Math.max(0, num(fall.value));
        const lines = [];
        if (mode.value === 'wake') {
          lines.push('To wake at ' + fmt(base) + ' feeling rested, be in bed by:');
          for (let c = 6; c >= 3; c--) lines.push('• ' + fmt(base - c * 90 - f) + '  (' + c + ' cycles, ' + (c * 1.5) + ' hours of sleep)');
        } else {
          lines.push('If you get into bed at ' + fmt(base) + ', aim to wake at:');
          for (let c = 3; c <= 6; c++) lines.push('• ' + fmt(base + f + c * 90) + '  (' + c + ' cycles, ' + (c * 1.5) + ' hours of sleep)');
        }
        lines.push('', 'Sleep runs in roughly 90-minute cycles; waking at the end of one usually feels easier than waking mid-cycle. ' +
          'Most adults do best with 5–6 cycles (7.5–9 hours). Cycle length varies between people, so treat this as a guide, not medical advice.');
        out.textContent = lines.join('\n');
      };
      b6Listen([mode, time, fall], render);
      render();
    } },
  { id: 'study-timetable-generator', cat: 'Education', name: 'Study Timetable Generator', desc: 'Build a weekly study timetable from your subjects and free hours.', page: 'study-timetable-generator', run: (b) => {
      const subs = b8Text(b, 'Subjects, one per line (add a weight for more time, e.g. "Maths 3")', 'Maths 3\nPhysics 2\nChemistry 2\nEnglish 1', 6);
      subs.value = 'Maths 3\nPhysics 2\nChemistry 2\nEnglish 1';
      const start = b5Field(b, 'Study starts at', { type: 'time', value: '17:00' });
      const session = b5Field(b, 'Minutes per session', { type: 'number', value: '50', min: '10', max: '240' });
      const brk = b5Field(b, 'Break between sessions (minutes)', { type: 'number', value: '10', min: '0', max: '120' });
      const perDay = b5Field(b, 'Sessions per day', { type: 'number', value: '4', min: '1', max: '12' });
      const days = b5Select(b, 'Study days', [['6', 'Monday to Saturday'], ['5', 'Monday to Friday'], ['7', 'All 7 days']]);
      const out = b8Out(b);
      const fmt = (mins) => {
        mins = ((mins % 1440) + 1440) % 1440;
        let h = Math.floor(mins / 60); const m = mins % 60;
        const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
        return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
      };
      const build = () => {
        const list = subs.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
          const m = l.match(/^(.*?)\s+(\d+(?:\.\d+)?)$/);
          return m ? { name: m[1], w: parseFloat(m[2]) } : { name: l, w: 1 };
        });
        if (!list.length) return 'Add at least one subject.';
        const m = /^(\d{1,2}):(\d{2})$/.exec(start.value || '');
        if (!m) return 'Pick a start time.';
        const base = +m[1] * 60 + +m[2];
        const sess = Math.max(10, num(session.value, 50)), gap = Math.max(0, num(brk.value, 10));
        const slots = Math.max(1, Math.min(12, Math.round(num(perDay.value, 4))));
        const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].slice(0, +days.value);
        // weighted round-robin: always pick the subject furthest behind its share
        const totalW = list.reduce((s, x) => s + x.w, 0);
        const done = list.map(() => 0);
        let placed = 0;
        const pick = () => {
          let best = 0, bestScore = -Infinity;
          list.forEach((x, i) => {
            const score = (x.w / totalW) * (placed + 1) - done[i];
            if (score > bestScore) { bestScore = score; best = i; }
          });
          done[best]++; placed++;
          return list[best].name;
        };
        const lines = ['Weekly study timetable — ' + slots + ' session(s) of ' + sess + ' min, ' + gap + ' min breaks', ''];
        for (const d of dayNames) {
          lines.push(d + ':');
          for (let i = 0; i < slots; i++) {
            const s0 = base + i * (sess + gap);
            lines.push('  ' + fmt(s0) + ' – ' + fmt(s0 + sess) + '  ' + pick());
          }
        }
        lines.push('', 'Sessions this week: ' + list.map((x, i) => x.name + ' ×' + done[i]).join(', ') +
          '. Keep one lighter day if you can, and revise the previous day\'s work in the first session.');
        return lines.join('\n');
      };
      const render = () => { out.textContent = build(); };
      b6Listen([subs, start, session, brk, perDay, days], render);
      b.append(copyBtn(build),
        el('button', { type: 'button', onclick: () => download(new Blob([build()], { type: 'text/plain;charset=utf-8' }), 'study-timetable.txt') }, 'Download timetable'));
      render();
    } },
  { id: 'exam-countdown', cat: 'Education', name: 'Exam Countdown', desc: 'Days left to your exam and how many chapters to finish per day.', page: 'exam-countdown', run: (b) => {
      const name = b5Field(b, 'Exam name', { type: 'text', placeholder: 'e.g. GATE 2027 / Class 12 Boards' });
      const dflt = new Date(Date.now() + 60 * 86400000);
      const date = b5Field(b, 'Exam date', { type: 'date', value: dflt.toISOString().slice(0, 10) });
      const chapters = b5Field(b, 'Total chapters / topics to cover', { type: 'number', value: '40', min: '0' });
      const done = b5Field(b, 'Already finished', { type: 'number', value: '10', min: '0' });
      const out = b8Out(b);
      const render = () => {
        if (!date.value) { out.textContent = 'Pick your exam date.'; return; }
        const target = new Date(date.value + 'T09:00:00');
        const ms = target - Date.now();
        const label = name.value.trim() || 'Your exam';
        if (ms <= 0) { out.textContent = label + ' date has passed. All the best for the result!'; return; }
        const days = Math.floor(ms / 86400000), hours = Math.floor(ms % 86400000 / 3600000), mins = Math.floor(ms % 3600000 / 60000);
        const left = Math.max(0, num(chapters.value) - num(done.value));
        const studyDays = Math.max(1, days);
        const lines = [label + ' is in ' + days + ' day(s), ' + hours + ' hour(s) and ' + mins + ' minute(s).',
          'That is about ' + b6Fmt(ms / 604800000, 1) + ' weeks.'];
        if (num(chapters.value) > 0) {
          lines.push(left + ' chapter(s) left of ' + num(chapters.value) + ' (' +
            Math.round(100 * num(done.value) / num(chapters.value)) + '% done).');
          lines.push('Finish about ' + b6Fmt(left / studyDays, 2) + ' chapter(s) per day to complete the syllabus by exam day' +
            (days > 14 ? ' — finishing 2 weeks early would need ' + b6Fmt(left / (days - 14), 2) + ' per day, leaving time for revision and mock tests.' : '.'));
        }
        out.textContent = lines.join('\n');
      };
      b6Listen([name, date, chapters, done], render);
      render();
      const timer = setInterval(render, 60000);
      if (timer && timer.unref) timer.unref();
    } },
  { id: 'marks-needed-calculator', cat: 'Education', name: 'Marks Needed Calculator', desc: 'Work out the marks you need in remaining papers to hit your target.', page: 'marks-needed-calculator', run: (b) => {
      const got = b5Field(b, 'Marks scored so far', { type: 'number', value: '320', min: '0' });
      const soFar = b5Field(b, 'Out of (total so far)', { type: 'number', value: '500', min: '0' });
      const remaining = b5Field(b, 'Marks still to come (remaining papers)', { type: 'number', value: '500', min: '0' });
      const target = b5Field(b, 'Target overall percentage (%)', { type: 'number', value: '75', min: '0', max: '100', step: '0.1' });
      const out = b8Out(b);
      const render = () => {
        const g = num(got.value), s = num(soFar.value), r = num(remaining.value), t = num(target.value);
        if (!(s > 0) || !(r > 0) || g < 0 || g > s) { out.textContent = 'Check the numbers: marks scored cannot be more than the total so far, and remaining marks must be above zero.'; return; }
        const grand = s + r, needTotal = t / 100 * grand, need = needTotal - g;
        const lines = ['Current: ' + b6Fmt(g) + '/' + b6Fmt(s) + ' = ' + b6Fmt(100 * g / s, 1) + '%',
          'For ' + b6Fmt(t, 1) + '% overall you need ' + b6Fmt(needTotal, 1) + ' out of ' + b6Fmt(grand) + ' in total.'];
        if (need <= 0) lines.push('You have already reached the target — even 0 in the remaining papers keeps you at ' + b6Fmt(100 * g / grand, 1) + '% overall.');
        else if (need > r) lines.push('That needs ' + b6Fmt(need, 1) + ' of the remaining ' + b6Fmt(r) + ' marks — more than 100%, so ' + b6Fmt(t, 1) +
          '% is no longer reachable. The highest possible overall is ' + b6Fmt(100 * (g + r) / grand, 1) + '%. Try a target just below that.');
        else lines.push('So you need ' + b6Fmt(Math.ceil(need)) + ' marks out of the remaining ' + b6Fmt(r) +
          ' — that is ' + b6Fmt(100 * need / r, 1) + '% in the remaining papers.');
        out.textContent = lines.join('\n');
      };
      b6Listen([got, soFar, remaining, target], render);
      render();
    } },
  { id: 'flashcard-maker', cat: 'Education', name: 'Flashcard Maker', desc: 'Make flashcards, flip and shuffle them. Saved on your device only.', page: 'flashcard-maker', run: (b) => {
      const KEY = 'yourtool_flashcards';
      let cards = [];
      try { cards = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(cards)) cards = []; } catch (e) { cards = []; }
      let idx = 0, flipped = false;
      const front = b5Field(b, 'Front (question / word)', { type: 'text', placeholder: 'e.g. Capital of Japan?' });
      const back = b5Field(b, 'Back (answer / meaning)', { type: 'text', placeholder: 'e.g. Tokyo' });
      const out = b8Out(b);
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cards)); } catch (e) {} };
      const show = () => {
        if (!cards.length) { out.textContent = 'No cards yet. Add your first card above — cards are saved in this browser on this device only, never uploaded.'; return; }
        idx = ((idx % cards.length) + cards.length) % cards.length;
        const c = cards[idx];
        out.textContent = 'Card ' + (idx + 1) + ' of ' + cards.length + (flipped ? ' (back)' : ' (front)') + '\n\n' +
          (flipped ? c.b : c.f) + '\n\nTap Flip to see the other side.';
      };
      const add = el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!front.value.trim() || !back.value.trim()) { out.textContent = 'Fill both the front and the back, then add the card.'; return; }
        cards.push({ f: front.value.trim(), b: back.value.trim() });
        front.value = ''; back.value = ''; idx = cards.length - 1; flipped = false; save(); show();
      } }, 'Add card');
      const flip = el('button', { type: 'button', onclick: () => { flipped = !flipped; show(); } }, 'Flip');
      const prev = el('button', { type: 'button', onclick: () => { idx--; flipped = false; show(); } }, 'Previous');
      const next = el('button', { type: 'button', onclick: () => { idx++; flipped = false; show(); } }, 'Next');
      const shuffle = el('button', { type: 'button', onclick: () => {
        for (let i = cards.length - 1; i > 0; i--) { const j = b6Rand(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]]; }
        idx = 0; flipped = false; save(); show();
      } }, 'Shuffle');
      const del = el('button', { type: 'button', onclick: () => {
        if (!cards.length) return;
        cards.splice(idx, 1); flipped = false; save(); show();
      } }, 'Delete this card');
      const exp = el('button', { type: 'button', onclick: () =>
        download(new Blob([cards.map((c) => c.f + '\t' + c.b).join('\n')], { type: 'text/plain;charset=utf-8' }), 'flashcards.txt') }, 'Download all cards');
      b.append(add, flip, prev, next, shuffle, del, exp);
      show();
    } },
  { id: 'bubble-text-generator', cat: 'Text', name: 'Bubble Text Generator', desc: 'Turn text into circled bubble letters for bios and posts. Copy and paste.', page: 'bubble-text-generator', run: (b) => {
      const map = (s) => [...s].map((c) => {
        if (c >= 'A' && c <= 'Z') return String.fromCodePoint(0x24B6 + c.charCodeAt(0) - 65);
        if (c >= 'a' && c <= 'z') return String.fromCodePoint(0x24D0 + c.charCodeAt(0) - 97);
        if (c === '0') return '⓪';
        if (c >= '1' && c <= '9') return String.fromCodePoint(0x2460 + c.charCodeAt(0) - 49);
        return c;
      }).join('');
      b8Transform(b, 'Your text', 'Hello 2026', map);
    } },
  { id: 'cursive-text-generator', cat: 'Text', name: 'Cursive Text Generator', desc: 'Convert text to elegant cursive script letters for bios and captions.', page: 'cursive-text-generator', run: (b) => {
      const upper = [...'𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵'];
      const lower = [...'𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏'];
      const map = (s) => [...s].map((c) => {
        if (c >= 'A' && c <= 'Z') return upper[c.charCodeAt(0) - 65];
        if (c >= 'a' && c <= 'z') return lower[c.charCodeAt(0) - 97];
        return c;
      }).join('');
      b8Transform(b, 'Your text', 'Beautiful words', map);
    } },
  { id: 'small-text-generator', cat: 'Text', name: 'Small Text Generator', desc: 'Make small caps and tiny text for bios, captions and usernames.', page: 'small-text-generator', run: (b) => {
      const mode = b5Select(b, 'Style', [['caps', 'Small caps (ʜᴇʟʟᴏ)'], ['tiny', 'Tiny superscript (ʰᵉˡˡᵒ)']]);
      const caps = [...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ'];
      const tiny = [...'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖ𐞥ʳˢᵗᵘᵛʷˣʸᶻ'];
      const map = (s) => [...s.toLowerCase()].map((c) =>
        c >= 'a' && c <= 'z' ? (mode.value === 'caps' ? caps : tiny)[c.charCodeAt(0) - 97] : c).join('');
      const { render } = b8Transform(b, 'Your text', 'hello world', map);
      mode.addEventListener('change', render);
    } },
  { id: 'superscript-generator', cat: 'Text', name: 'Superscript Generator', desc: 'Write superscript and subscript text like x² and H₂O, copy and paste.', page: 'superscript-generator', run: (b) => {
      const mode = b5Select(b, 'Style', [['super', 'Superscript (x²)'], ['sub', 'Subscript (H₂O)']]);
      const supD = '⁰¹²³⁴⁵⁶⁷⁸⁹', subD = '₀₁₂₃₄₅₆₇₈₉';
      const supL = { a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
        A: 'ᴬ', B: 'ᴮ', D: 'ᴰ', E: 'ᴱ', G: 'ᴳ', H: 'ᴴ', I: 'ᴵ', J: 'ᴶ', K: 'ᴷ', L: 'ᴸ', M: 'ᴹ', N: 'ᴺ', O: 'ᴼ', P: 'ᴾ', R: 'ᴿ', T: 'ᵀ', U: 'ᵁ', V: 'ⱽ', W: 'ᵂ',
        '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾' };
      const subL = { a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
        '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎' };
      const map = (s) => [...s].map((c) => {
        if (c >= '0' && c <= '9') return (mode.value === 'super' ? supD : subD)[+c];
        const table = mode.value === 'super' ? supL : subL;
        return table[c] || c;
      }).join('');
      const { render } = b8Transform(b, 'Your text', 'x2 + H2O', map);
      mode.addEventListener('change', render);
    } },
  { id: 'zalgo-text-generator', cat: 'Text', name: 'Zalgo Text Generator', desc: 'Add glitchy combining marks to text for a corrupted horror effect.', page: 'zalgo-text-generator', run: (b) => {
      const level = b5Select(b, 'Glitch level', [['2', 'Light'], ['5', 'Medium'], ['10', 'Heavy'], ['18', 'Extreme']]);
      const marks = [];
      for (let i = 0x0300; i <= 0x036F; i++) marks.push(String.fromCodePoint(i));
      const map = (s) => [...s].map((c) => {
        if (c === ' ' || c === '\n') return c;
        let r = c;
        const n = +level.value;
        for (let i = 0; i < n; i++) r += marks[b6Rand(marks.length)];
        return r;
      }).join('');
      const { t, out, render } = b8Transform(b, 'Your text', 'glitch', map);
      level.addEventListener('change', render);
      b.append(el('button', { type: 'button', onclick: render }, 'Re-glitch'));
    } },
  { id: 'unicode-converter', cat: 'Developer', name: 'Unicode Converter', desc: 'Convert text to Unicode code points and back: U+0041, \\u0041, entities.', page: 'unicode-converter', run: (b) => {
      const mode = b5Select(b, 'Direction', [['enc', 'Text → code points'], ['dec', 'Code points → text']]);
      const convert = (s) => {
        if (mode.value === 'enc') {
          return [...s].map((c) => {
            const cp = c.codePointAt(0);
            const hex = cp.toString(16).toUpperCase().padStart(4, '0');
            return c + '  U+' + hex + '  \\u' + hex.toLowerCase() + '  &#' + cp + ';';
          }).join('\n');
        }
        const found = s.match(/U\+[0-9A-Fa-f]{1,6}|\\u\{?[0-9A-Fa-f]{1,6}\}?|&#\d+;|&#x[0-9A-Fa-f]+;/g) || [];
        if (!found.length) return 'No code points found. Paste things like U+0041, \\u0041 or &#65;.';
        return found.map((tok) => {
          let cp;
          if (tok.startsWith('&#x')) cp = parseInt(tok.slice(3, -1), 16);
          else if (tok.startsWith('&#')) cp = parseInt(tok.slice(2, -1), 10);
          else cp = parseInt(tok.replace(/U\+|\\u\{?|\}/g, ''), 16);
          return cp <= 0x10FFFF ? String.fromCodePoint(cp) : '�';
        }).join('');
      };
      const { render } = b8Transform(b, 'Text or code points', 'Hello ₹', convert);
      mode.addEventListener('change', render);
    } },
  { id: 'ascii-converter', cat: 'Developer', name: 'ASCII Converter', desc: 'Convert text to ASCII codes (decimal, hex, binary) and back.', page: 'ascii-converter', run: (b) => {
      const mode = b5Select(b, 'Direction', [['enc', 'Text → ASCII codes'], ['dec', 'ASCII codes → text']]);
      const base = b5Select(b, 'Number format', [['10', 'Decimal (72)'], ['16', 'Hex (48)'], ['2', 'Binary (1001000)']]);
      const convert = (s) => {
        const radix = +base.value;
        if (mode.value === 'enc') {
          const codes = [...s].map((c) => c.codePointAt(0));
          const nonAscii = codes.filter((c) => c > 127).length;
          return codes.map((c) => c.toString(radix).toUpperCase()).join(' ') +
            (nonAscii ? '\n\nNote: ' + nonAscii + ' character(s) are outside ASCII (above 127); their full Unicode code points are shown.' : '');
        }
        const parts = s.trim().split(/[\s,]+/).filter(Boolean);
        if (!parts.length) return 'Paste codes separated by spaces, like 72 101 108 108 111.';
        let bad = 0;
        const text = parts.map((p) => {
          const n = parseInt(p, radix);
          if (isNaN(n) || n < 0 || n > 0x10FFFF) { bad++; return '�'; }
          return String.fromCodePoint(n);
        }).join('');
        return text + (bad ? '\n\n(' + bad + ' code(s) could not be read in this number format.)' : '');
      };
      const { render } = b8Transform(b, 'Text or ASCII codes', 'Hello', convert);
      mode.addEventListener('change', render);
      base.addEventListener('change', render);
    } },
  { id: 'base32-encoder-decoder', cat: 'Developer', name: 'Base32 Encoder / Decoder', desc: 'Encode text to Base32 (RFC 4648) and decode Base32 back to text.', page: 'base32-encoder-decoder', run: (b) => {
      const mode = b5Select(b, 'Direction', [['enc', 'Encode text → Base32'], ['dec', 'Decode Base32 → text']]);
      const ALPH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
      const encode = (s) => {
        const bytes = new TextEncoder().encode(s);
        let out = '', bits = 0, val = 0;
        for (const byte of bytes) {
          val = (val << 8) | byte; bits += 8;
          while (bits >= 5) { out += ALPH[(val >>> (bits - 5)) & 31]; bits -= 5; }
        }
        if (bits > 0) out += ALPH[(val << (5 - bits)) & 31];
        while (out.length % 8) out += '=';
        return out;
      };
      const decode = (s) => {
        const clean = s.toUpperCase().replace(/[\s=]/g, '');
        if (!clean) return 'Paste Base32 text to decode.';
        if (/[^A-Z2-7]/.test(clean)) return 'That is not valid Base32 — it may only contain A–Z and 2–7 (plus = padding).';
        const bytes = [];
        let bits = 0, val = 0;
        for (const c of clean) {
          val = (val << 5) | ALPH.indexOf(c); bits += 5;
          if (bits >= 8) { bytes.push((val >>> (bits - 8)) & 255); bits -= 8; }
        }
        try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); }
        catch (e) { return 'Decoded bytes are not valid UTF-8 text. Check the Base32 input.'; }
      };
      const { render } = b8Transform(b, 'Text or Base32', 'Hello', (s) => mode.value === 'enc' ? encode(s) : decode(s));
      mode.addEventListener('change', render);
    } },
  { id: 'vigenere-cipher', cat: 'Developer', name: 'Vigenère Cipher', desc: 'Encrypt and decrypt text with the Vigenère cipher and your keyword.', page: 'vigenere-cipher', run: (b) => {
      const key = b5Field(b, 'Keyword (letters only)', { type: 'text', value: 'KEY' });
      const mode = b5Select(b, 'Direction', [['enc', 'Encrypt'], ['dec', 'Decrypt']]);
      const convert = (s) => {
        const k = key.value.toUpperCase().replace(/[^A-Z]/g, '');
        if (!k) return 'Enter a keyword with at least one letter.';
        let ki = 0;
        return [...s].map((c) => {
          const isUpper = c >= 'A' && c <= 'Z', isLower = c >= 'a' && c <= 'z';
          if (!isUpper && !isLower) return c;
          const shift = k.charCodeAt(ki++ % k.length) - 65;
          const base = isUpper ? 65 : 97;
          const v = c.charCodeAt(0) - base;
          const r = mode.value === 'enc' ? (v + shift) % 26 : (v - shift + 26) % 26;
          return String.fromCharCode(base + r);
        }).join('');
      };
      const { render } = b8Transform(b, 'Your text', 'Attack at dawn', convert);
      key.addEventListener('input', render);
      mode.addEventListener('change', render);
    } },
  { id: 'url-extractor', cat: 'Text', name: 'URL Extractor', desc: 'Pull every link out of a block of text, one per line, deduplicated.', page: 'url-extractor', run: (b) =>
      b8Extract(b, 'Paste text containing links', 'See https://example.com/page and www.yourtool.in …',
        /(?:https?:\/\/|www\.)[^\s<>"'()[\]{}]+/gi, 'URLs',
        (u) => u.replace(/[.,;:!?]+$/, '')) },
  { id: 'phone-number-extractor', cat: 'Text', name: 'Phone Number Extractor', desc: 'Extract phone numbers from text, with country codes where present.', page: 'phone-number-extractor', run: (b) =>
      b8Extract(b, 'Paste text containing phone numbers', 'Call +91 98765 43210 or 080-4719-1234 …',
        /\+?\d[\d\s().-]{7,}\d/g, 'phone numbers',
        (p) => {
          const digits = p.replace(/\D/g, '');
          return digits.length >= 10 && digits.length <= 15 ? p.trim().replace(/\s+/g, ' ') : '';
        }) },
  { id: 'hashtag-extractor', cat: 'Text', name: 'Hashtag Extractor', desc: 'Extract all hashtags from a caption or post, ready to copy.', page: 'hashtag-extractor', run: (b) =>
      b8Extract(b, 'Paste your caption or post', 'New song out now #music #indie #NewRelease', /#[\p{L}_][\p{L}\p{M}\p{N}_]*/gu, 'hashtags') },
  { id: 'remove-line-breaks', cat: 'Text', name: 'Remove Line Breaks', desc: 'Remove line breaks from copied text and join it into one paragraph.', page: 'remove-line-breaks', run: (b) => {
      const mode = b5Select(b, 'How to join', [['space', 'Join lines with a space'],
        ['para', 'Keep paragraph breaks (blank lines), join the rest'],
        ['none', 'Remove breaks completely (no space)']]);
      const convert = (s) => {
        if (mode.value === 'none') return s.replace(/\r?\n/g, '');
        if (mode.value === 'para') return s.split(/\r?\n\s*\r?\n/).map((p) => p.replace(/\s*\r?\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim()).join('\n\n');
        return s.replace(/\s*\r?\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim();
      };
      const { render } = b8Transform(b, 'Paste text with line breaks', 'Line one\nLine two\nLine three', convert);
      mode.addEventListener('change', render);
    } },
  { id: 'text-repeater', cat: 'Text', name: 'Text Repeater', desc: 'Repeat any text or emoji many times, with your choice of separator.', page: 'text-repeater', run: (b) => {
      const count = b5Field(b, 'Repeat how many times?', { type: 'number', value: '10', min: '1', max: '10000' });
      const sep = b5Select(b, 'Separator', [[' ', 'Space'], ['\n', 'New line'], ['', 'None'], [', ', 'Comma']]);
      const convert = (s) => {
        const n = Math.max(1, Math.min(10000, Math.round(num(count.value, 1))));
        const out = Array(n).fill(s).join(sep.value);
        return out.length > 200000 ? out.slice(0, 200000) + '\n…(truncated at 200,000 characters)' : out;
      };
      const { render } = b8Transform(b, 'Text to repeat', 'Hello ', convert);
      count.addEventListener('input', render);
      sep.addEventListener('change', render);
    } },
  { id: 'syllable-counter', cat: 'Text', name: 'Syllable Counter', desc: 'Count syllables, words, sentences and paragraphs in your text or poem.', page: 'syllable-counter', run: (b) => {
      const syllablesIn = (word) => {
        const w = word.toLowerCase().replace(/[^a-z]/g, '');
        if (!w) return 0;
        if (w.length <= 3) return 1;
        let count = (w.match(/[aeiouy]+/g) || []).length;
        if (w.endsWith('e') && !w.endsWith('le')) count--;
        if (w.endsWith('ed') && !/[td]ed$/.test(w)) count--;
        return Math.max(1, count);
      };
      const analyse = (s) => {
        const words = s.match(/[\p{L}][\p{L}'-]*/gu) || [];
        const sentences = (s.match(/[^.!?]+[.!?]+/g) || []).length || (words.length ? 1 : 0);
        const paragraphs = s.split(/\n\s*\n/).filter((p) => p.trim()).length;
        const syl = words.reduce((sum, w) => sum + syllablesIn(w), 0);
        return ['Syllables: ' + syl.toLocaleString('en-IN'),
          'Words: ' + words.length.toLocaleString('en-IN'),
          'Sentences: ' + sentences,
          'Paragraphs: ' + paragraphs,
          words.length ? 'Average syllables per word: ' + b6Fmt(syl / words.length, 2) : '',
          '',
          'Syllable counting follows English pronunciation rules of thumb, so unusual names and words can be off by one.'].filter(Boolean).join('\n');
      };
      b8Transform(b, 'Your text or poem', 'Twinkle twinkle little star', analyse);
    } },
  { id: 'wifi-qr-code-generator', cat: 'Creator', name: 'Wi-Fi QR Code Generator', desc: 'Make a QR code guests scan to join your Wi-Fi — no typing the password.', page: 'wifi-qr-code-generator', run: (b) => {
      const ssid = b5Field(b, 'Wi-Fi network name (SSID)', { type: 'text', placeholder: 'e.g. HomeWiFi' });
      const pass = b5Field(b, 'Wi-Fi password', { type: 'text', placeholder: 'Your Wi-Fi password' });
      const sec = b5Select(b, 'Security type', [['WPA', 'WPA / WPA2 / WPA3 (most networks)'], ['WEP', 'WEP (old routers)'], ['nopass', 'Open network (no password)']]);
      const hiddenWrap = el('label', {}, 'Hidden network ');
      const hidden = el('input', { type: 'checkbox' });
      hiddenWrap.append(hidden);
      b.append(hiddenWrap);
      const out = el('output', {}, 'Enter your network name and password, then generate. The password stays on this device — it is only inside the QR code you print.');
      const img = el('img', { class: 'preview', alt: 'Wi-Fi QR code' });
      const payload = () => {
        const s = ssid.value.trim();
        if (!s) return '';
        let p = 'WIFI:T:' + sec.value + ';S:' + b8EscQr(s) + ';';
        if (sec.value !== 'nopass') p += 'P:' + b8EscQr(pass.value) + ';';
        if (hidden.checked) p += 'H:true;';
        return p + ';';
      };
      const gen = el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!ssid.value.trim()) { out.textContent = 'Enter the Wi-Fi network name first.'; return; }
        if (sec.value !== 'nopass' && !pass.value) { out.textContent = 'Enter the Wi-Fi password, or choose "Open network".'; return; }
        await b8Qr(b, payload(), out, img,
          'Done — print it or show it to guests; scanning joins the network. Anyone with the QR code can join, so share it like you would the password. Right-click or long-press to save the image.');
      } }, 'Generate Wi-Fi QR code');
      b.append(gen, out, img);
    } },
  { id: 'vcard-qr-code-generator', cat: 'Creator', name: 'vCard QR Code Generator', desc: 'Make a QR code that saves your name, phone and email as a contact.', page: 'vcard-qr-code-generator', run: (b) => {
      const name = b5Field(b, 'Full name', { type: 'text', placeholder: 'e.g. Aarav Sharma' });
      const phone = b5Field(b, 'Phone (with country code)', { type: 'tel', placeholder: 'e.g. +91 98765 43210' });
      const email = b5Field(b, 'Email', { type: 'email', placeholder: 'e.g. aarav@example.com' });
      const org = b5Field(b, 'Company / organisation (optional)', { type: 'text' });
      const title = b5Field(b, 'Job title (optional)', { type: 'text' });
      const site = b5Field(b, 'Website (optional)', { type: 'url', placeholder: 'https://…' });
      const out = el('output', {}, 'Fill your details, then generate. Scanning the QR code offers to save you as a contact.');
      const img = el('img', { class: 'preview', alt: 'Contact QR code' });
      const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
      const payload = () => {
        if (!name.value.trim()) return '';
        const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + esc(name.value.trim()), 'N:' + esc(name.value.trim()) + ';;;;'];
        if (phone.value.trim()) lines.push('TEL;TYPE=CELL:' + esc(phone.value.trim()));
        if (email.value.trim()) lines.push('EMAIL:' + esc(email.value.trim()));
        if (org.value.trim()) lines.push('ORG:' + esc(org.value.trim()));
        if (title.value.trim()) lines.push('TITLE:' + esc(title.value.trim()));
        if (site.value.trim()) lines.push('URL:' + esc(site.value.trim()));
        lines.push('END:VCARD');
        return lines.join('\n');
      };
      const gen = el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!name.value.trim()) { out.textContent = 'Enter at least your name.'; return; }
        await b8Qr(b, payload(), out, img,
          'Done — put it on your visiting card, shop counter or resume. Test it with your own phone camera first. Right-click or long-press to save the image.');
      } }, 'Generate contact QR code');
      b.append(gen, out, img, copyBtn(payload));
    } },
  { id: 'ean-13-barcode-generator', cat: 'Creator', name: 'EAN-13 Barcode Generator', desc: 'Generate a scannable EAN-13 barcode with checksum, download as PNG.', page: 'ean-13-barcode-generator', run: (b) => {
      const input = b5Field(b, '12 digits (checksum is added) or a full 13-digit EAN', { type: 'text', value: '890123456789', maxlength: '13', inputmode: 'numeric' });
      const out = b8Out(b);
      const canvas = el('canvas', { width: '570', height: '220' });
      canvas.style.maxWidth = '100%';
      canvas.style.background = '#ffffff';
      b.append(canvas);
      const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
      const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
      const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
      const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
      const checksum = (d12) => {
        let sum = 0;
        for (let i = 0; i < 12; i++) sum += (+d12[i]) * (i % 2 === 0 ? 1 : 3);
        return String((10 - (sum % 10)) % 10);
      };
      const full = () => {
        const d = input.value.replace(/\D/g, '');
        if (d.length === 12) return d + checksum(d);
        if (d.length === 13 && checksum(d.slice(0, 12)) === d[12]) return d;
        return '';
      };
      const render = () => {
        const d = input.value.replace(/\D/g, '');
        const code = full();
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 570, 220);
        if (!code) {
          out.textContent = d.length === 13
            ? 'The 13th digit does not match the EAN-13 checksum for the first 12 digits (it should be ' + checksum(d.slice(0, 12)) + ').'
            : 'Enter 12 digits and the checksum digit is calculated for you, or paste a complete 13-digit EAN to validate it.';
          return;
        }
        let bits = '101';
        const parity = PARITY[+code[0]];
        for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? L : G)[+code[i]];
        bits += '01010';
        for (let i = 7; i <= 12; i++) bits += R[+code[i]];
        bits += '101';
        const moduleW = 5, x0 = (570 - bits.length * moduleW) / 2;
        ctx.fillStyle = '#000000';
        for (let i = 0; i < bits.length; i++) {
          if (bits[i] === '1') {
            const guard = i < 3 || (i >= 45 && i < 50) || i >= bits.length - 3;
            ctx.fillRect(x0 + i * moduleW, 20, moduleW, guard ? 160 : 145);
          }
        }
        ctx.font = '28px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(code[0], x0 - 18, 205);
        ctx.fillText(code.slice(1, 7).split('').join(' '), x0 + 24 * moduleW, 205);
        ctx.fillText(code.slice(7).split('').join(' '), x0 + 71 * moduleW, 205);
        out.textContent = 'EAN-13: ' + code + ' (checksum digit ' + code[12] + '). Download the PNG and test-scan a printout before bulk printing. ' +
          'A barcode you invent works for internal stock, but selling in shops usually needs a GS1-registered number.';
      };
      input.addEventListener('input', render);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!full()) { render(); return; }
        canvas.toBlob((blob) => download(blob, 'ean13-' + full() + '.png'), 'image/png');
      } }, 'Download barcode PNG'));
      render();
    } },
  { id: 'paint-calculator', cat: 'Calculators', name: 'Paint Calculator', desc: 'How many litres of paint a room needs, with doors, windows and coats.', page: 'paint-calculator', run: (b) => {
      const len = b5Field(b, 'Room length (feet)', { type: 'number', value: '12', min: '0', step: 'any' });
      const wid = b5Field(b, 'Room width (feet)', { type: 'number', value: '10', min: '0', step: 'any' });
      const hei = b5Field(b, 'Wall height (feet)', { type: 'number', value: '10', min: '0', step: 'any' });
      const doors = b5Field(b, 'Doors', { type: 'number', value: '1', min: '0' });
      const windows = b5Field(b, 'Windows', { type: 'number', value: '2', min: '0' });
      const coats = b5Field(b, 'Coats of paint', { type: 'number', value: '2', min: '1', max: '5' });
      const cover = b5Field(b, 'Coverage per litre per coat (sq ft)', { type: 'number', value: '100', min: '1' });
      const ceilWrap = el('label', {}, 'Also paint the ceiling ');
      const ceil = el('input', { type: 'checkbox' });
      ceilWrap.append(ceil);
      b.append(ceilWrap);
      const out = b8Out(b);
      const render = () => {
        const L = num(len.value), W = num(wid.value), H = num(hei.value);
        if (!(L > 0 && W > 0 && H > 0)) { out.textContent = 'Enter the room length, width and wall height.'; return; }
        let area = 2 * (L + W) * H;
        const openings = num(doors.value) * 21 + num(windows.value) * 15;
        area = Math.max(0, area - openings);
        if (ceil.checked) area += L * W;
        const litres = area * Math.max(1, num(coats.value, 2)) / Math.max(1, num(cover.value, 100));
        const withWaste = litres * 1.1;
        out.textContent = [
          'Paintable area: ' + b6Fmt(area, 0) + ' sq ft (after subtracting about ' + b6Fmt(openings, 0) + ' sq ft for doors and windows' + (ceil.checked ? ', ceiling included' : '') + ')',
          'Paint needed: about ' + b6Fmt(litres, 1) + ' litres for ' + Math.max(1, num(coats.value, 2)) + ' coat(s)',
          'Buy about ' + b6Fmt(withWaste, 1) + ' litres to allow 10% for touch-ups and wastage — for example ' +
            Math.ceil(withWaste / 4) + ' × 4-litre tin(s), or a 10-litre bucket if that works out cheaper.',
          '',
          'Coverage varies by paint, surface and colour change: rough or unpainted walls drink more, and a primer coat is extra. Check the coverage printed on the tin and adjust the figure above.',
        ].join('\n');
      };
      b6Listen([len, wid, hei, doors, windows, coats, cover, ceil], render);
      render();
    } },
  { id: 'tile-calculator', cat: 'Calculators', name: 'Tile Calculator', desc: 'How many floor or wall tiles and boxes you need, including wastage.', page: 'tile-calculator', run: (b) => {
      const len = b5Field(b, 'Area length (feet)', { type: 'number', value: '12', min: '0', step: 'any' });
      const wid = b5Field(b, 'Area width (feet)', { type: 'number', value: '10', min: '0', step: 'any' });
      const tileL = b5Field(b, 'Tile length (inches)', { type: 'number', value: '24', min: '0', step: 'any' });
      const tileW = b5Field(b, 'Tile width (inches)', { type: 'number', value: '24', min: '0', step: 'any' });
      const perBox = b5Field(b, 'Tiles per box', { type: 'number', value: '4', min: '1' });
      const waste = b5Field(b, 'Wastage for cuts and breakage (%)', { type: 'number', value: '10', min: '0', max: '50' });
      const out = b8Out(b);
      const render = () => {
        const areaFt = num(len.value) * num(wid.value);
        const tileFt = (num(tileL.value) / 12) * (num(tileW.value) / 12);
        if (!(areaFt > 0 && tileFt > 0)) { out.textContent = 'Enter the area and tile sizes.'; return; }
        const exact = areaFt / tileFt;
        const withWaste = Math.ceil(exact * (1 + num(waste.value, 10) / 100));
        const boxes = Math.ceil(withWaste / Math.max(1, num(perBox.value, 1)));
        out.textContent = [
          'Area: ' + b6Fmt(areaFt, 1) + ' sq ft. Each tile covers ' + b6Fmt(tileFt, 2) + ' sq ft.',
          'Tiles needed: ' + b6Fmt(exact, 1) + ' exactly, so buy ' + withWaste + ' tiles including ' + num(waste.value, 10) + '% wastage.',
          'That is ' + boxes + ' box(es) of ' + Math.max(1, num(perBox.value, 1)) + ' (' + boxes * Math.max(1, num(perBox.value, 1)) + ' tiles in total).',
          '',
          'Diagonal layouts and many corners waste more — 15% is safer there. Keep a few spare tiles from the same batch for future repairs, as shades vary between batches.',
        ].join('\n');
      };
      b6Listen([len, wid, tileL, tileW, perBox, waste], render);
      render();
    } },
  { id: 'concrete-calculator', cat: 'Calculators', name: 'Concrete Calculator', desc: 'Cement bags, sand and aggregate for a slab, by mix grade (M15–M25).', page: 'concrete-calculator', run: (b) => {
      const len = b5Field(b, 'Slab length (feet)', { type: 'number', value: '10', min: '0', step: 'any' });
      const wid = b5Field(b, 'Slab width (feet)', { type: 'number', value: '10', min: '0', step: 'any' });
      const thick = b5Field(b, 'Thickness (inches)', { type: 'number', value: '4', min: '0', step: 'any' });
      const grade = b5Select(b, 'Concrete grade (mix ratio)', [['1,2,4', 'M15 — 1 : 2 : 4'], ['1,1.5,3', 'M20 — 1 : 1.5 : 3'],
        ['1,1,2', 'M25 — 1 : 1 : 2'], ['1,3,6', 'M10 — 1 : 3 : 6 (lean / PCC)']], '1,1.5,3');
      const out = b8Out(b);
      const render = () => {
        const wetFt3 = num(len.value) * num(wid.value) * num(thick.value) / 12;
        if (!(wetFt3 > 0)) { out.textContent = 'Enter the slab length, width and thickness.'; return; }
        const wetM3 = wetFt3 * 0.0283168;
        const dryM3 = wetM3 * 1.54;
        const [c, s, a] = grade.value.split(',').map(Number);
        const parts = c + s + a;
        const cementM3 = dryM3 * c / parts, sandM3 = dryM3 * s / parts, aggM3 = dryM3 * a / parts;
        const bags = cementM3 * 1440 / 50;
        out.textContent = [
          'Wet concrete volume: ' + b6Fmt(wetFt3, 1) + ' cubic feet (' + b6Fmt(wetM3, 2) + ' m³)',
          'Dry material volume (×1.54 for voids and shrinkage): ' + b6Fmt(dryM3, 2) + ' m³',
          'Cement: ' + b6Fmt(bags, 1) + ' bags of 50 kg — buy ' + Math.ceil(bags) + ' bag(s)',
          'Sand: ' + b6Fmt(sandM3, 2) + ' m³ (' + b6Fmt(sandM3 * 35.3147, 1) + ' cubic feet)',
          'Aggregate (stone chips): ' + b6Fmt(aggM3, 2) + ' m³ (' + b6Fmt(aggM3 * 35.3147, 1) + ' cubic feet)',
          '',
          'This is a site estimate using the standard 1.54 dry-volume factor and 1,440 kg/m³ cement density. Structural work (columns, beams, roof slabs) should follow your engineer\'s design mix and drawings.',
        ].join('\n');
      };
      b6Listen([len, wid, thick, grade], render);
      render();
    } },
  { id: 'solar-panel-calculator', cat: 'Calculators', name: 'Solar Panel Calculator', desc: 'Rooftop solar size, panel count and roof area from your monthly units.', page: 'solar-panel-calculator', run: (b) => {
      const units = b5Field(b, 'Electricity used per month (units / kWh)', { type: 'number', value: '300', min: '0' });
      const sun = b5Field(b, 'Average peak sun hours per day', { type: 'number', value: '5', min: '1', max: '9', step: '0.1' });
      const panelW = b5Field(b, 'Wattage of one panel (W)', { type: 'number', value: '550', min: '50' });
      const cover = b5Field(b, 'Share of your bill to cover (%)', { type: 'number', value: '100', min: '10', max: '100' });
      const rate = b5Field(b, 'Installed cost per kW (₹, optional — from your quote)', { type: 'number', value: '', min: '0' });
      const out = b8Out(b);
      const render = () => {
        const u = num(units.value), sh = Math.max(1, num(sun.value, 5));
        if (!(u > 0)) { out.textContent = 'Enter your average monthly units from a recent electricity bill.'; return; }
        const target = u * num(cover.value, 100) / 100;
        const kw = target / (30 * sh * 0.8);
        const panels = Math.ceil(kw * 1000 / Math.max(50, num(panelW.value, 550)));
        const actualKw = panels * Math.max(50, num(panelW.value, 550)) / 1000;
        const gen = actualKw * sh * 30 * 0.8;
        const lines = [
          'Suggested system size: about ' + b6Fmt(kw, 2) + ' kW',
          'Panels: ' + panels + ' × ' + Math.max(50, num(panelW.value, 550)) + ' W = ' + b6Fmt(actualKw, 2) + ' kW installed',
          'Expected generation: roughly ' + b6Fmt(gen, 0) + ' units per month (about ' + b6Fmt(gen / 30, 1) + ' per day)',
          'Shadow-free roof area needed: roughly ' + b6Fmt(actualKw * 10, 0) + ' m² (' + b6Fmt(actualKw * 100, 0) + ' sq ft)',
        ];
        if (num(rate.value) > 0) lines.push('At your quoted rate, estimated cost: ' + inr(actualKw * num(rate.value)) + ' before any subsidy.');
        lines.push('', 'The estimate assumes a performance ratio of 0.8 (dust, heat, wiring and inverter losses) and your sun-hours figure; ' +
          'monsoon months generate less and summer more. Actual output, net-metering rules and subsidies depend on your state and DISCOM — get a site survey before buying.');
        out.textContent = lines.join('\n');
      };
      b6Listen([units, sun, panelW, cover, rate], render);
      render();
    } },
];
TOOLS.push(...BATCH8);
for (const t of BATCH8) SLUGS[t.id] = t.page;

// ---------- batch 9 tools ----------
const b9CardCanvas = (b, w, h) => {
  const canvas = el('canvas', { width: w, height: h, class: 'preview' });
  canvas.style.maxWidth = '100%'; canvas.style.height = 'auto';
  canvas.style.border = '1px solid currentColor'; canvas.style.borderRadius = '8px';
  b.append(canvas);
  return canvas;
};
const b9DownloadCanvas = (canvas, name) => canvas.toBlob((blob) => { if (blob) download(blob, name); }, 'image/png');

const BATCH9 = [
  { id: 'notes-app', cat: 'Productivity', name: 'Notes App', desc: 'Quick notes saved on this device — no account, nothing uploaded.', page: 'notes-app', run: (b) => {
      const KEY = 'yourtool_notes';
      const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
      const save = (n) => { try { localStorage.setItem(KEY, JSON.stringify(n)); } catch (e) {} };
      let notes = load();
      const title = b5Field(b, 'Title', { type: 'text', placeholder: 'e.g. Exam dates' });
      const text = b8Text(b, 'Note', 'Write your note here…', 5);
      const search = b5Field(b, 'Search saved notes', { type: 'text', placeholder: 'Type to filter…' });
      const list = el('div');
      const out = b8Out(b);
      const render = () => {
        const q = search.value.trim().toLowerCase();
        const shown = notes.filter((n) => !q || (n.title + ' ' + n.text).toLowerCase().includes(q));
        list.textContent = '';
        for (const n of shown) {
          const card = el('div');
          card.style.border = '1px solid currentColor'; card.style.borderRadius = '8px';
          card.style.padding = '.6rem'; card.style.marginTop = '.6rem';
          card.append(el('strong', {}, n.title || 'Untitled'), el('p', {}, n.text),
            el('small', {}, new Date(n.at).toLocaleString('en-IN') + ' '),
            el('button', { type: 'button', onclick: () => { notes = notes.filter((x) => x !== n); save(notes); render(); } }, 'Delete'));
          list.append(card);
        }
        out.textContent = notes.length
          ? notes.length + ' note(s) saved on this device' + (q ? ', ' + shown.length + ' matching your search.' : '.')
          : 'No notes yet. Write one above and press “Add note” — it is saved in this browser on this device only.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!title.value.trim() && !text.value.trim()) { out.textContent = 'Write something first — a title, the note, or both.'; return; }
        notes.unshift({ title: title.value.trim(), text: text.value.trim(), at: Date.now() });
        save(notes); title.value = ''; text.value = ''; render();
      } }, 'Add note'));
      search.addEventListener('input', render);
      b.append(list, out);
      render();
    } },
  { id: 'stamp-duty-calculator', cat: 'Calculators', name: 'Stamp Duty Calculator', desc: 'Estimate stamp duty and registration charges at your state’s rates.', page: 'stamp-duty-calculator', run: (b) => {
      const value = b5Field(b, 'Property value / agreement value (₹)', { type: 'number', value: '5000000', min: '0' });
      const stampRate = b5Field(b, 'Stamp duty rate in your state (%)', { type: 'number', value: '6', min: '0', step: '0.1' });
      const regRate = b5Field(b, 'Registration charge rate (%)', { type: 'number', value: '1', min: '0', step: '0.1' });
      const regCap = b5Field(b, 'Registration cap if your state has one (₹, optional)', { type: 'number', value: '', min: '0' });
      const out = b8Out(b);
      const render = () => {
        const v = num(value.value);
        if (!(v > 0)) { out.textContent = 'Enter the property or agreement value.'; return; }
        const stamp = v * num(stampRate.value) / 100;
        let reg = v * num(regRate.value) / 100;
        const cap = num(regCap.value);
        if (cap > 0) reg = Math.min(reg, cap);
        out.textContent = [
          'Stamp duty (' + num(stampRate.value) + '%): ' + inr(stamp),
          'Registration charges: ' + inr(reg) + (cap > 0 && v * num(regRate.value) / 100 > cap ? ' (capped at ' + inr(cap) + ')' : ''),
          'Total government charges: ' + inr(stamp + reg),
          'Property value + charges: ' + inr(v + stamp + reg),
          '',
          'Rates, concessions (for women buyers, first homes, rural areas) and caps differ by state and change over time, and duty is usually charged on the higher of the agreement value and the circle/ready-reckoner rate. Enter your state’s current rates above and confirm the final figure at the sub-registrar office or your state’s registration portal before paying.',
        ].join('\n');
      };
      b6Listen([value, stampRate, regRate, regCap], render);
      render();
    } },
  { id: 'age-in-days-calculator', cat: 'Calculators', name: 'Age in Days Calculator', desc: 'Your exact age in days, weeks, hours and minutes — plus your next birthday.', page: 'age-in-days-calculator', run: (b) => {
      const dob = b5Field(b, 'Date of birth', { type: 'date', value: '2000-01-15' });
      const out = b8Out(b);
      const render = () => {
        const d = new Date(dob.value + 'T00:00:00');
        if (isNaN(d)) { out.textContent = 'Pick your date of birth.'; return; }
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const days = Math.floor((today - d) / 86400000);
        if (days < 0) { out.textContent = 'That date is in the future — pick a date of birth that has already happened.'; return; }
        let years = today.getFullYear() - d.getFullYear();
        const hadBirthday = (today.getMonth() > d.getMonth()) || (today.getMonth() === d.getMonth() && today.getDate() >= d.getDate());
        if (!hadBirthday) years--;
        let next = new Date(today.getFullYear(), d.getMonth(), d.getDate());
        if (next <= today) next = new Date(today.getFullYear() + 1, d.getMonth(), d.getDate());
        const toNext = Math.round((next - today) / 86400000);
        const fmtD = (x) => x.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        out.textContent = [
          'Age: ' + years + ' years',
          'That is ' + days.toLocaleString('en-IN') + ' days',
          '…or ' + Math.floor(days / 7).toLocaleString('en-IN') + ' weeks and ' + (days % 7) + ' day(s)',
          '…or about ' + (days * 24).toLocaleString('en-IN') + ' hours / ' + (days * 24 * 60).toLocaleString('en-IN') + ' minutes lived',
          'Born on: ' + fmtD(d),
          'Next birthday: ' + fmtD(next) + ' — in ' + toNext + ' day(s), turning ' + (years + 1),
          days > 0 && days % 10000 === 0 ? 'Today is a milestone: exactly ' + days.toLocaleString('en-IN') + ' days old!' : 'Your ' + (Math.ceil((days + 1) / 10000) * 10000).toLocaleString('en-IN') + '-day milestone falls in ' + ((Math.ceil((days + 1) / 10000) * 10000) - days) + ' day(s).',
        ].join('\n');
      };
      b6Listen([dob], render);
      render();
    } },
  { id: 'time-duration-calculator', cat: 'Calculators', name: 'Time Duration Calculator', desc: 'Hours between two times, with breaks deducted — night shifts handled.', page: 'time-duration-calculator', run: (b) => {
      const start = b5Field(b, 'Start time', { type: 'time', value: '09:30' });
      const end = b5Field(b, 'End time', { type: 'time', value: '18:00' });
      const brk = b5Field(b, 'Break to deduct (minutes)', { type: 'number', value: '45', min: '0' });
      const out = b8Out(b);
      const mins = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(v || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
      const render = () => {
        const s = mins(start.value), e0 = mins(end.value);
        if (s == null || e0 == null) { out.textContent = 'Pick a start and an end time.'; return; }
        let e = e0, overnight = false;
        if (e <= s) { e += 1440; overnight = true; }
        const gross = e - s, net = Math.max(0, gross - num(brk.value));
        const hm = (m) => Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min';
        out.textContent = [
          'Duration: ' + hm(gross) + (overnight ? ' (end time taken as next day — night shift)' : ''),
          'After deducting a ' + num(brk.value) + '-minute break: ' + hm(net),
          'In decimal hours: ' + (net / 60).toFixed(2) + ' hours (gross ' + (gross / 60).toFixed(2) + ')',
          'In minutes: ' + net + ' minutes net, ' + gross + ' minutes gross',
        ].join('\n');
      };
      b6Listen([start, end, brk], render);
      render();
    } },
  { id: 'sentence-counter', cat: 'Text', name: 'Sentence Counter', desc: 'Count sentences, words per sentence and the longest sentence in your text.', page: 'sentence-counter', run: (b) => {
      const t = b8Text(b, 'Your text', 'Paste or type your text here…', 8);
      const out = b8Out(b);
      const render = () => {
        const s = t.value.trim();
        if (!s) { out.textContent = 'Type or paste text above — sentences are counted instantly.'; return; }
        const sentences = (s.match(/[^.!?…]+[.!?…]+["')\]]*\s*/g) || []).map((x) => x.trim()).filter(Boolean);
        const tail = s.replace(/[^.!?…]+[.!?…]+["')\]]*\s*/g, '').trim();
        if (tail) sentences.push(tail);
        const words = s.split(/\s+/).filter(Boolean).length;
        const paras = s.split(/\n\s*\n/).filter((p) => p.trim()).length;
        const counts = sentences.map((x) => x.split(/\s+/).filter(Boolean).length);
        const longest = counts.length ? Math.max(...counts) : 0;
        out.textContent = [
          'Sentences: ' + sentences.length,
          'Words: ' + words + '  ·  Paragraphs: ' + paras,
          'Average sentence length: ' + (sentences.length ? (words / sentences.length).toFixed(1) : '0') + ' words',
          'Longest sentence: ' + longest + ' words' + (longest > 30 ? ' — consider splitting it for readability.' : ''),
          'Questions: ' + (s.match(/\?/g) || []).length + '  ·  Exclamations: ' + (s.match(/!/g) || []).length,
          '',
          'Counting rule: a sentence ends at . ! ? or … (abbreviations like “Dr.” can inflate the count slightly).',
        ].join('\n');
      };
      t.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'id-card-maker', cat: 'Creator', name: 'ID Card Maker', desc: 'Design a simple ID card with name, role and photo space; download as PNG.', page: 'id-card-maker', run: (b) => {
      const name = b5Field(b, 'Full name', { type: 'text', value: 'Aarav Sharma' });
      const role = b5Field(b, 'Role / class / designation', { type: 'text', value: 'Class 10 — Section B' });
      const org = b5Field(b, 'School / company / organisation', { type: 'text', value: 'Sunrise Public School' });
      const idno = b5Field(b, 'ID number', { type: 'text', value: 'ID-2026-1042' });
      const phone = b5Field(b, 'Phone (optional)', { type: 'text', value: '' });
      const color = b5Field(b, 'Theme colour', { type: 'color', value: '#0f5257' });
      const canvas = b9CardCanvas(b, 640, 400);
      const out = b8Out(b);
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 640, 400);
        ctx.fillStyle = color.value; ctx.fillRect(0, 0, 640, 92);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(org.value || 'Organisation', 320, 58, 600);
        ctx.fillStyle = '#e8eef0'; ctx.fillRect(40, 130, 170, 210);
        ctx.strokeStyle = color.value; ctx.lineWidth = 3; ctx.strokeRect(40, 130, 170, 210);
        ctx.fillStyle = '#5a6b70'; ctx.font = '20px sans-serif';
        ctx.fillText('PHOTO', 125, 245);
        ctx.textAlign = 'left'; ctx.fillStyle = '#14242a';
        ctx.font = 'bold 34px sans-serif'; ctx.fillText(name.value || 'Your Name', 240, 175, 370);
        ctx.font = '24px sans-serif'; ctx.fillStyle = '#33484f';
        ctx.fillText(role.value || '', 240, 220, 370);
        ctx.fillText('ID: ' + (idno.value || '—'), 240, 262, 370);
        if (phone.value.trim()) ctx.fillText('Phone: ' + phone.value.trim(), 240, 304, 370);
        ctx.fillStyle = color.value; ctx.fillRect(0, 368, 640, 32);
        out.textContent = 'Preview updates as you type. The photo box is left blank to paste or print a photo onto. This makes a simple card design — it is not an official document, and must not be used to imitate a government or institution ID.';
      };
      b6Listen([name, role, org, idno, phone, color], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => b9DownloadCanvas(canvas, 'id-card.png') }, 'Download PNG'), out);
      draw();
    } },
  { id: 'visiting-card-maker', cat: 'Business', name: 'Visiting Card Maker', desc: 'Design a clean business/visiting card and download it as a PNG.', page: 'visiting-card-maker', run: (b) => {
      const name = b5Field(b, 'Your name', { type: 'text', value: 'Aarav Sharma' });
      const title = b5Field(b, 'Title / what you do', { type: 'text', value: 'Electrician & Home Repairs' });
      const biz = b5Field(b, 'Business name (optional)', { type: 'text', value: 'Sharma Services' });
      const phone = b5Field(b, 'Phone / WhatsApp', { type: 'text', value: '+91 98765 43210' });
      const email = b5Field(b, 'Email (optional)', { type: 'text', value: '' });
      const place = b5Field(b, 'City / address line (optional)', { type: 'text', value: 'Patna, Bihar' });
      const color = b5Field(b, 'Theme colour', { type: 'color', value: '#0f5257' });
      const canvas = b9CardCanvas(b, 1050, 600);
      const out = b8Out(b);
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1050, 600);
        ctx.fillStyle = color.value; ctx.fillRect(0, 0, 26, 600);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#14242a'; ctx.font = 'bold 64px sans-serif';
        ctx.fillText(name.value || 'Your Name', 80, 170, 920);
        ctx.fillStyle = color.value; ctx.font = '36px sans-serif';
        ctx.fillText(title.value || '', 80, 230, 920);
        if (biz.value.trim()) { ctx.fillStyle = '#33484f'; ctx.font = 'bold 34px sans-serif'; ctx.fillText(biz.value.trim(), 80, 300, 920); }
        ctx.fillStyle = '#33484f'; ctx.font = '34px sans-serif';
        let y = 400;
        for (const line of [phone.value, email.value, place.value]) {
          if (line.trim()) { ctx.fillText(line.trim(), 80, y, 920); y += 56; }
        }
        out.textContent = 'Standard visiting-card proportions (3.5 × 2 inches at 300 dpi). Download the PNG and share it on WhatsApp, or give it to a print shop.';
      };
      b6Listen([name, title, biz, phone, email, place, color], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => b9DownloadCanvas(canvas, 'visiting-card.png') }, 'Download PNG'), out);
      draw();
    } },
  { id: 'code128-barcode-generator', cat: 'Creator', name: 'Code 128 Barcode Generator', desc: 'Generate a scannable Code 128 barcode for labels, stock and parcels.', page: 'code128-barcode-generator', run: (b) => {
      const text = b5Field(b, 'Text or number to encode (letters, digits, symbols)', { type: 'text', value: 'YOURTOOL-123' });
      const canvas = b9CardCanvas(b, 640, 220);
      const out = el('output', {}, 'Press “Generate barcode”. Code 128 suits stock labels, parcel IDs and asset tags; for retail products sold in shops you need a registered EAN/UPC number instead.');
      const gen = async () => {
        const v = text.value.trim();
        if (!v) { out.textContent = 'Type the text or number to encode first.'; return; }
        if (/[^\x20-\x7E]/.test(v)) { out.textContent = 'Code 128 covers plain ASCII letters, digits and symbols — remove special or non-English characters.'; return; }
        out.textContent = 'Generating…';
        try {
          if (!window.JsBarcode) await loadScript('https://cdn.jsdelivr.net/npm/jsbarcode@3.12.1/dist/JsBarcode.all.min.js');
          window.JsBarcode(canvas, v, { format: 'CODE128', width: 2.4, height: 120, displayValue: true, margin: 16 });
          out.textContent = 'Barcode for “' + v + '” is ready — download it and print at 100% size or larger so scanners can read it.';
        } catch (e) {
          out.textContent = 'Could not load the barcode library — check your connection and try again. Your text was not sent anywhere.';
        }
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate barcode'),
        el('button', { type: 'button', onclick: () => b9DownloadCanvas(canvas, 'code128-barcode.png') }, 'Download PNG'), out);
    } },
  { id: 'ifsc-code-validator', cat: 'Business', name: 'IFSC Code Validator', desc: 'Check an IFSC code’s format and identify the bank from its first letters.', page: 'ifsc-code-validator', run: (b) => {
      const banks = { SBIN: 'State Bank of India', HDFC: 'HDFC Bank', ICIC: 'ICICI Bank', PUNB: 'Punjab National Bank', BARB: 'Bank of Baroda', BKID: 'Bank of India', CNRB: 'Canara Bank', UBIN: 'Union Bank of India', IOBA: 'Indian Overseas Bank', MAHB: 'Bank of Maharashtra', KKBK: 'Kotak Mahindra Bank', UTIB: 'Axis Bank', YESB: 'Yes Bank', IDFB: 'IDFC First Bank', RATN: 'RBL Bank', FDRL: 'Federal Bank', INDB: 'IndusInd Bank', PSIB: 'Punjab & Sind Bank', UCBA: 'UCO Bank', IDIB: 'Indian Bank', CBIN: 'Central Bank of India', PYTM: 'Paytm Payments Bank', AIRP: 'Airtel Payments Bank', FINO: 'Fino Payments Bank', BDBL: 'Bandhan Bank', AUBL: 'AU Small Finance Bank', ESFB: 'Equitas Small Finance Bank' };
      const input = b5Field(b, 'IFSC code (11 characters)', { type: 'text', value: 'SBIN0123456' });
      const out = b8Out(b);
      const render = () => {
        const v = input.value.trim().toUpperCase().replace(/\s+/g, '');
        if (!v) { out.textContent = 'Type an IFSC code, for example SBIN0123456.'; return; }
        const problems = [];
        if (v.length !== 11) problems.push('it has ' + v.length + ' characters instead of 11');
        if (!/^[A-Z]{4}/.test(v)) problems.push('the first 4 characters must be letters (the bank code)');
        if (v.length >= 5 && v[4] !== '0') problems.push('the 5th character must be zero (0)');
        if (v.length === 11 && !/^[A-Z0-9]{6}$/.test(v.slice(5))) problems.push('the last 6 characters must be letters or digits (the branch code)');
        if (problems.length) {
          out.textContent = '“' + v + '” does not look like a valid IFSC: ' + problems.join('; ') + '.\nFormat: 4 letters (bank) + 0 + 6 letters/digits (branch), e.g. HDFC0001234.';
          return;
        }
        const bank = banks[v.slice(0, 4)];
        out.textContent = [
          '✓ “' + v + '” matches the IFSC format.',
          'Bank code: ' + v.slice(0, 4) + (bank ? ' — ' + bank : ' (not in this tool’s short bank list)'),
          'Branch code: ' + v.slice(5),
          '',
          'This checks the format only. It cannot confirm the branch exists or that the code matches a particular account — for that, check the cheque leaf, passbook, or your bank’s official IFSC list before sending money.',
        ].join('\n');
      };
      input.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'sudoku-generator', cat: 'Games', name: 'Sudoku Generator', desc: 'A fresh Sudoku puzzle at your difficulty, with checking and solution.', page: 'sudoku-generator', run: (b) => {
      const diff = b5Select(b, 'Difficulty', [['easy', 'Easy (about 40 clues)'], ['medium', 'Medium (about 32 clues)'], ['hard', 'Hard (about 26 clues)']], 'easy');
      const grid = el('div');
      grid.style.display = 'grid'; grid.style.gridTemplateColumns = 'repeat(9, minmax(30px, 44px))';
      grid.style.gap = '2px'; grid.style.marginTop = '.6rem'; grid.style.maxWidth = '420px';
      const out = b8Out(b);
      let solution = [], given = [];
      const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      const newPuzzle = () => {
        const base = 3, side = 9;
        const rBase = shuffle([0, 1, 2]), rows = [];
        for (const g of rBase) for (const r of shuffle([0, 1, 2])) rows.push(g * base + r);
        const cBase = shuffle([0, 1, 2]), cols = [];
        for (const g of cBase) for (const c of shuffle([0, 1, 2])) cols.push(g * base + c);
        const nums = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        solution = rows.map((r) => cols.map((c) => nums[(base * (r % base) + Math.floor(r / base) + c) % side]));
        const clues = diff.value === 'hard' ? 26 : diff.value === 'medium' ? 32 : 40;
        const cells = shuffle([...Array(81).keys()]);
        given = Array(81).fill(false);
        cells.slice(0, clues).forEach((i) => { given[i] = true; });
        grid.textContent = '';
        for (let i = 0; i < 81; i++) {
          const r = Math.floor(i / 9), c = i % 9;
          const cell = el('input', { type: 'text', maxlength: '1', inputmode: 'numeric', 'aria-label': 'Row ' + (r + 1) + ' column ' + (c + 1) });
          cell.style.textAlign = 'center'; cell.style.fontSize = '1.15rem'; cell.style.padding = '.35rem 0';
          cell.style.width = '100%'; cell.style.boxSizing = 'border-box';
          if ((Math.floor(r / 3) + Math.floor(c / 3)) % 2 === 0) cell.style.background = 'rgba(127,127,127,.12)';
          if (given[i]) { cell.value = String(solution[r][c]); cell.readOnly = true; cell.style.fontWeight = '700'; }
          grid.append(cell);
        }
        out.textContent = 'New ' + diff.value + ' puzzle ready. Fill every row, column and 3×3 box with 1–9, then press “Check my answers”.';
      };
      const cellValues = () => grid.children.map((cell) => parseInt(cell.value, 10) || 0);
      const check = () => {
        const v = cellValues();
        const empty = v.filter((x) => !x).length;
        if (empty) { out.textContent = empty + ' cell(s) are still empty — fill the whole grid, then check again.'; return; }
        const okSet = (idx) => new Set(idx.map((i) => v[i])).size === 9;
        let ok = true;
        for (let r = 0; r < 9 && ok; r++) ok = okSet([...Array(9).keys()].map((c) => r * 9 + c));
        for (let c = 0; c < 9 && ok; c++) ok = okSet([...Array(9).keys()].map((r) => r * 9 + c));
        for (let br = 0; br < 3 && ok; br++) for (let bc = 0; bc < 3 && ok; bc++)
          ok = okSet([0, 1, 2].flatMap((dr) => [0, 1, 2].map((dc) => (br * 3 + dr) * 9 + bc * 3 + dc)));
        out.textContent = ok
          ? '🎉 Solved! Every row, column and 3×3 box contains 1–9 exactly once. Press “New puzzle” for another.'
          : 'Not quite — some row, column or 3×3 box repeats a number. Look for duplicates and try again (the bold clues never change).';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: newPuzzle }, 'New puzzle'),
        el('button', { type: 'button', onclick: check }, 'Check my answers'),
        el('button', { type: 'button', onclick: () => {
          grid.children.forEach((cell, i) => { cell.value = String(solution[Math.floor(i / 9)][i % 9]); });
          out.textContent = 'Solution shown. Press “New puzzle” to play again.';
        } }, 'Show solution'), grid, out);
      diff.addEventListener('change', newPuzzle);
      newPuzzle();
    } },
  { id: 'tic-tac-toe', cat: 'Games', name: 'Tic Tac Toe', desc: 'Play X against the computer — it never makes a silly move on Hard.', page: 'tic-tac-toe', run: (b) => {
      const level = b5Select(b, 'Computer strength', [['hard', 'Hard (best possible moves)'], ['easy', 'Easy (sometimes random)']], 'hard');
      const grid = el('div');
      grid.style.display = 'grid'; grid.style.gridTemplateColumns = 'repeat(3, 76px)';
      grid.style.gap = '6px'; grid.style.marginTop = '.6rem';
      const out = b8Out(b);
      let board = Array(9).fill(''), over = false;
      const score = { you: 0, computer: 0, draws: 0 };
      const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
      const winner = (bd) => { for (const [a, c, d] of lines) if (bd[a] && bd[a] === bd[c] && bd[a] === bd[d]) return bd[a]; return bd.every(Boolean) ? 'draw' : null; };
      const minimax = (bd, turn) => {
        const w = winner(bd);
        if (w === 'O') return 10; if (w === 'X') return -10; if (w === 'draw') return 0;
        let best = turn === 'O' ? -99 : 99;
        for (let i = 0; i < 9; i++) if (!bd[i]) {
          bd[i] = turn;
          const s = minimax(bd, turn === 'O' ? 'X' : 'O');
          bd[i] = '';
          best = turn === 'O' ? Math.max(best, s) : Math.min(best, s);
        }
        return best;
      };
      const render = (msg) => {
        grid.children.forEach((cell, i) => { cell.textContent = board[i] || '·'; });
        out.textContent = (msg || 'Your turn — you are X.') +
          '\nScore — You: ' + score.you + ' · Computer: ' + score.computer + ' · Draws: ' + score.draws;
      };
      const finish = (w) => {
        over = true;
        if (w === 'X') { score.you++; render('🎉 You win! Press “New game” to play again.'); }
        else if (w === 'O') { score.computer++; render('Computer wins this one. Press “New game” for a rematch.'); }
        else { score.draws++; render('It is a draw. Press “New game” to play again.'); }
      };
      const computerMove = () => {
        const free = board.map((v, i) => v ? -1 : i).filter((i) => i >= 0);
        if (!free.length) return;
        let move;
        if (level.value === 'easy' && Math.random() < 0.55) move = free[Math.floor(Math.random() * free.length)];
        else {
          let bestScore = -99;
          for (const i of free) {
            board[i] = 'O';
            const s = minimax(board, 'X');
            board[i] = '';
            if (s > bestScore) { bestScore = s; move = i; }
          }
        }
        board[move] = 'O';
        const w = winner(board);
        if (w) finish(w); else render();
      };
      for (let i = 0; i < 9; i++) {
        const cell = el('button', { type: 'button', 'aria-label': 'Cell ' + (i + 1), onclick: () => {
          if (over || board[i]) return;
          board[i] = 'X';
          const w = winner(board);
          if (w) { finish(w); return; }
          render('Computer is thinking…');
          computerMove();
        } }, '·');
        cell.style.fontSize = '2rem'; cell.style.height = '76px'; cell.style.cursor = 'pointer';
        grid.append(cell);
      }
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { board = Array(9).fill(''); over = false; render('New game — your move, X.'); } }, 'New game'), grid, out);
      render();
    } },
  { id: 'metronome', cat: 'Creator', name: 'Metronome', desc: 'A steady click from 30 to 240 BPM with accent and tap tempo.', page: 'metronome', run: (b) => {
      const bpm = b5Field(b, 'Tempo (BPM)', { type: 'number', value: '100', min: '30', max: '240' });
      const beats = b5Select(b, 'Beats per bar', [['2', '2'], ['3', '3'], ['4', '4'], ['6', '6']], '4');
      const out = b8Out(b);
      let timer = null, audio = null, beat = 0, taps = [];
      const interval = () => 60000 / Math.min(240, Math.max(30, num(bpm.value, 100)));
      const show = (msg) => {
        out.textContent = (msg ? msg + '\n' : '') + Math.round(60000 / interval()) + ' BPM = one click every ' +
          Math.round(interval()) + ' ms, ' + beats.value + ' beats per bar (first beat accented).';
      };
      const click = () => {
        beat = (beat % Number(beats.value)) + 1;
        if (audio) {
          const osc = audio.createOscillator(), gain = audio.createGain();
          osc.frequency.value = beat === 1 ? 1568 : 1046;
          gain.gain.setValueAtTime(0.25, audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.07);
          osc.connect(gain); gain.connect(audio.destination);
          osc.start(); osc.stop(audio.currentTime + 0.08);
        }
        show('Beat ' + beat + ' of ' + beats.value + (beat === 1 ? ' (accent)' : ''));
      };
      const stop = () => { if (timer) { clearInterval(timer); timer = null; } beat = 0; };
      const startBtn = el('button', { class: 'primary', type: 'button', onclick: () => {
        if (timer) { stop(); startBtn.textContent = 'Start'; show('Stopped.'); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { show('This browser does not support Web Audio, so the click cannot play here.'); return; }
        if (!audio) audio = new AC();
        if (audio.resume) audio.resume();
        beat = 0; click();
        timer = setInterval(click, interval());
        startBtn.textContent = 'Stop';
      } }, 'Start');
      const restart = () => { if (timer) { clearInterval(timer); timer = setInterval(click, interval()); } show(); };
      b6Listen([bpm, beats], restart);
      b.append(startBtn, el('button', { type: 'button', onclick: () => {
        const now = Date.now();
        taps = taps.filter((t) => now - t < 3000); taps.push(now);
        if (taps.length >= 2) {
          const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
          bpm.value = String(Math.min(240, Math.max(30, Math.round(60000 / avg))));
          restart();
          show('Tap tempo set from ' + taps.length + ' taps.');
        } else show('Tap again in time with the music…');
      } }, 'Tap tempo'), out);
      show();
    } },
  { id: 'drawing-canvas', cat: 'Images', name: 'Drawing Canvas', desc: 'Sketch with mouse or finger, choose colours and brush size, save as PNG.', page: 'drawing-canvas', run: (b) => {
      const color = b5Field(b, 'Brush colour', { type: 'color', value: '#0f5257' });
      const size = b5Field(b, 'Brush size (px)', { type: 'range', min: '1', max: '40', value: '5' });
      const canvas = b9CardCanvas(b, 900, 560);
      canvas.style.touchAction = 'none'; canvas.style.background = '#ffffff';
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 900, 560);
      let drawing = false, last = null;
      const pos = (e) => {
        const r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: 900, height: 560 };
        return { x: (e.clientX - r.left) * 900 / (r.width || 900), y: (e.clientY - r.top) * 560 / (r.height || 560) };
      };
      canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); });
      canvas.addEventListener('pointermove', (e) => {
        if (!drawing || !last) return;
        const p = pos(e);
        ctx.strokeStyle = color.value; ctx.lineWidth = num(size.value, 5);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        last = p;
      });
      const end = () => { drawing = false; last = null; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointerleave', end);
      const out = el('output', {}, 'Draw in the box with your mouse or finger. Nothing leaves this device.');
      b.append(el('button', { type: 'button', onclick: () => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 900, 560); out.textContent = 'Canvas cleared.'; } }, 'Clear'),
        el('button', { class: 'primary', type: 'button', onclick: () => b9DownloadCanvas(canvas, 'drawing.png') }, 'Download PNG'), out);
    } },
  { id: 'signature-maker', cat: 'Images', name: 'Signature Maker', desc: 'Draw your signature and download it as a transparent PNG for documents.', page: 'signature-maker', run: (b) => {
      const color = b5Select(b, 'Ink colour', [['#14242a', 'Black'], ['#1a3a8f', 'Blue']], '#14242a');
      const typed = b5Field(b, 'Or type your name for a script-style signature', { type: 'text', placeholder: 'e.g. Aarav Sharma' });
      const canvas = b9CardCanvas(b, 900, 320);
      canvas.style.touchAction = 'none';
      const ctx = canvas.getContext('2d');
      let drawing = false, last = null;
      const pos = (e) => {
        const r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: 900, height: 320 };
        return { x: (e.clientX - r.left) * 900 / (r.width || 900), y: (e.clientY - r.top) * 320 / (r.height || 320) };
      };
      canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); });
      canvas.addEventListener('pointermove', (e) => {
        if (!drawing || !last) return;
        const p = pos(e);
        ctx.strokeStyle = color.value; ctx.lineWidth = 3.5;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        last = p;
      });
      const end = () => { drawing = false; last = null; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointerleave', end);
      const out = el('output', {}, 'Sign in the box with your mouse or finger, or type your name and press “Use typed name”. The PNG has a transparent background, ready to place on a PDF or form. Only create and use your own signature.');
      b.append(el('button', { type: 'button', onclick: () => {
          if (!typed.value.trim()) { out.textContent = 'Type your name first, then press “Use typed name”.'; return; }
          ctx.clearRect(0, 0, 900, 320);
          ctx.fillStyle = color.value; ctx.textAlign = 'center';
          ctx.font = 'italic 84px "Segoe Script", "Brush Script MT", cursive';
          ctx.fillText(typed.value.trim(), 450, 185, 840);
          out.textContent = 'Typed signature drawn — download it, or clear and sign by hand instead.';
        } }, 'Use typed name'),
        el('button', { type: 'button', onclick: () => { ctx.clearRect(0, 0, 900, 320); out.textContent = 'Cleared. Sign again in the box.'; } }, 'Clear'),
        el('button', { class: 'primary', type: 'button', onclick: () => b9DownloadCanvas(canvas, 'signature.png') }, 'Download PNG'), out);
    } },
  { id: 'brick-calculator', cat: 'Calculators', name: 'Brick Calculator', desc: 'How many bricks a wall needs, including wastage allowance.', page: 'brick-calculator', run: (b) => {
      const len = b5Field(b, 'Wall length (feet)', { type: 'number', value: '10', min: '0', step: '0.5' });
      const height = b5Field(b, 'Wall height (feet)', { type: 'number', value: '10', min: '0', step: '0.5' });
      const thick = b5Select(b, 'Wall thickness', [['9', '9 inch (full brick wall)'], ['4.5', '4.5 inch (half brick wall)']], '9');
      const waste = b5Field(b, 'Wastage / breakage allowance (%)', { type: 'number', value: '5', min: '0', max: '30' });
      const price = b5Field(b, 'Price per brick (₹, optional)', { type: 'number', value: '', min: '0' });
      const out = b8Out(b);
      const render = () => {
        const areaFt = num(len.value) * num(height.value);
        if (!(areaFt > 0)) { out.textContent = 'Enter the wall length and height.'; return; }
        const areaM = areaFt * 0.092903;
        const volM = areaM * (num(thick.value) * 0.0254);
        const exact = volM / 0.002;
        const buy = Math.ceil(exact * (1 + num(waste.value) / 100));
        const lines = [
          'Wall area: ' + b6Fmt(areaFt, 1) + ' sq ft (' + b6Fmt(areaM, 2) + ' m²)',
          'Bricks in the finished wall: about ' + Math.ceil(exact).toLocaleString('en-IN'),
          'Buy about ' + buy.toLocaleString('en-IN') + ' bricks (includes ' + num(waste.value) + '% wastage)',
        ];
        if (num(price.value) > 0) lines.push('Estimated brick cost: ' + inr(buy * num(price.value)));
        lines.push('', 'Based on the standard Indian brick 190 × 90 × 90 mm with 10 mm mortar joints (200 × 100 × 100 mm per brick in the wall). Deduct door/window openings from the length or height, and confirm counts with your mason — brick sizes vary by region and kiln.');
        out.textContent = lines.join('\n');
      };
      b6Listen([len, height, thick, waste, price], render);
      render();
    } },
  { id: 'flooring-calculator', cat: 'Calculators', name: 'Flooring Calculator', desc: 'Floor area, tiles or planks needed, boxes and cost with wastage.', page: 'flooring-calculator', run: (b) => {
      const len = b5Field(b, 'Room length (feet)', { type: 'number', value: '12', min: '0', step: '0.5' });
      const wid = b5Field(b, 'Room width (feet)', { type: 'number', value: '10', min: '0', step: '0.5' });
      const pieceL = b5Field(b, 'Tile / plank length (inches)', { type: 'number', value: '24', min: '1' });
      const pieceW = b5Field(b, 'Tile / plank width (inches)', { type: 'number', value: '24', min: '1' });
      const perBox = b5Field(b, 'Pieces per box (optional)', { type: 'number', value: '4', min: '0' });
      const waste = b5Field(b, 'Wastage for cuts (%)', { type: 'number', value: '10', min: '0', max: '40' });
      const rate = b5Field(b, 'Material price per sq ft (₹, optional)', { type: 'number', value: '', min: '0' });
      const out = b8Out(b);
      const render = () => {
        const area = num(len.value) * num(wid.value);
        const pieceArea = num(pieceL.value) * num(pieceW.value) / 144;
        if (!(area > 0) || !(pieceArea > 0)) { out.textContent = 'Enter the room size and the tile or plank size.'; return; }
        const pieces = Math.ceil(area * (1 + num(waste.value) / 100) / pieceArea);
        const lines = [
          'Floor area: ' + b6Fmt(area, 1) + ' sq ft',
          'Each piece covers: ' + b6Fmt(pieceArea, 2) + ' sq ft',
          'Pieces to buy: ' + pieces + ' (includes ' + num(waste.value) + '% wastage for cuts)',
        ];
        if (num(perBox.value) > 0) lines.push('That is ' + Math.ceil(pieces / num(perBox.value)) + ' box(es) of ' + num(perBox.value) + '.');
        if (num(rate.value) > 0) lines.push('Material cost at your rate: about ' + inr(area * (1 + num(waste.value) / 100) * num(rate.value)) + ' (laying charges extra).');
        lines.push('', 'Diagonal layouts and many corners waste more — 15% is safer there. Keep a few spare pieces from the same batch for future repairs, as shades vary between batches.');
        out.textContent = lines.join('\n');
      };
      b6Listen([len, wid, pieceL, pieceW, perBox, waste, rate], render);
      render();
    } },
  { id: 'ac-tonnage-calculator', cat: 'Calculators', name: 'AC Tonnage Calculator', desc: 'What size (ton) split AC your room needs, from area, sun and people.', page: 'ac-tonnage-calculator', run: (b) => {
      const area = b5Field(b, 'Room area (sq ft)', { type: 'number', value: '150', min: '20' });
      const sun = b5Select(b, 'Sun / floor', [['normal', 'Normal room'], ['sunny', 'Top floor or strong afternoon sun (+15%)'], ['shaded', 'Shaded / ground floor (−10%)']], 'normal');
      const people = b5Field(b, 'People usually in the room', { type: 'number', value: '3', min: '1' });
      const out = b8Out(b);
      const render = () => {
        const a = num(area.value);
        if (!(a > 0)) { out.textContent = 'Enter the room area in square feet (length × width).'; return; }
        let tons = a / 120;
        if (sun.value === 'sunny') tons *= 1.15;
        if (sun.value === 'shaded') tons *= 0.9;
        tons += Math.max(0, num(people.value, 2) - 2) * 0.05;
        const sizes = [0.8, 1, 1.2, 1.5, 1.8, 2, 2.2, 3];
        const rec = sizes.find((s) => s >= tons) || 3;
        out.textContent = [
          'Estimated cooling load: about ' + b6Fmt(tons, 2) + ' ton (' + Math.round(tons * 12000).toLocaleString('en-IN') + ' BTU/hour)',
          'Recommended AC size: ' + rec + ' ton',
          '',
          'Rule of thumb used: roughly 1 ton per 120 sq ft in Indian summer conditions, adjusted for sun exposure and extra people. High ceilings, large glass windows, a kitchen next door, or very hot cities push the need up; an oversized AC cools fast but leaves humidity and costs more. For rooms above about 250 sq ft or commercial spaces, get a proper heat-load calculation.',
        ].join('\n');
      };
      b6Listen([area, sun, people], render);
      render();
    } },
  { id: 'inverter-battery-calculator', cat: 'Calculators', name: 'Inverter Battery Calculator', desc: 'Battery Ah and inverter VA needed for your load and backup hours.', page: 'inverter-battery-calculator', run: (b) => {
      const load = b5Field(b, 'Total load to run (watts)', { type: 'number', value: '400', min: '1' });
      const hours = b5Field(b, 'Backup time needed (hours)', { type: 'number', value: '4', min: '0.5', step: '0.5' });
      const volts = b5Select(b, 'Battery bank voltage', [['12', '12 V (single battery, most homes)'], ['24', '24 V (two batteries in series)'], ['48', '48 V (four in series)']], '12');
      const out = b8Out(b);
      const render = () => {
        const w = num(load.value), h = num(hours.value), v = num(volts.value, 12);
        if (!(w > 0) || !(h > 0)) { out.textContent = 'Enter your total load in watts and the backup hours you need.'; return; }
        const ah = w * h / (v * 0.85 * 0.5);
        const perBattery = Math.ceil(ah / 10) * 10;
        const va = Math.ceil(w / 0.8 / 50) * 50;
        out.textContent = [
          'Battery capacity needed: about ' + Math.ceil(ah) + ' Ah at ' + v + ' V',
          v === 12
            ? 'In practice: one ' + Math.max(100, perBattery) + ' Ah tubular battery' + (perBattery > 220 ? ' — or two batteries in parallel, as single batteries rarely exceed about 220 Ah' : '') + '.'
            : 'In practice: ' + (v / 12) + ' batteries of about ' + Math.max(100, perBattery) + ' Ah each in series.',
          'Inverter size: at least ' + va + ' VA for a ' + w + ' W load (allowing for power factor).',
          'Energy used over the backup: ' + b6Fmt(w * h / 1000, 2) + ' kWh (units).',
          '',
          'Assumes 85% inverter efficiency and using only half the lead-acid battery’s charge (deeper discharge shortens its life). Add up your load honestly: a fan is about 70 W, an LED bulb 9 W, a TV 80–120 W, a fridge 150–250 W with a higher starting surge. Actual backup falls as the battery ages.',
        ].join('\n');
      };
      b6Listen([load, hours, volts], render);
      render();
    } },
  { id: 'resistor-color-code-calculator', cat: 'Developer', name: 'Resistor Colour Code Calculator', desc: 'Read a 4-band resistor: pick the colours, get ohms and tolerance.', page: 'resistor-color-code-calculator', run: (b) => {
      const colors = [['black', 'Black', 0], ['brown', 'Brown', 1], ['red', 'Red', 2], ['orange', 'Orange', 3], ['yellow', 'Yellow', 4], ['green', 'Green', 5], ['blue', 'Blue', 6], ['violet', 'Violet', 7], ['grey', 'Grey', 8], ['white', 'White', 9]];
      const opts = colors.map(([v, label, d]) => [String(d), label + ' (' + d + ')']);
      const band1 = b5Select(b, 'Band 1 (first digit)', opts.slice(1), '1');
      const band2 = b5Select(b, 'Band 2 (second digit)', opts, '0');
      const mult = b5Select(b, 'Band 3 (multiplier)', colors.map(([v, label, d]) => [String(d), label + ' (×10^' + d + ')']), '2');
      const tol = b5Select(b, 'Band 4 (tolerance)', [['1', 'Brown (±1%)'], ['2', 'Red (±2%)'], ['5', 'Gold (±5%)'], ['10', 'Silver (±10%)']], '5');
      const out = b8Out(b);
      const fmtOhms = (r) => r >= 1e6 ? b6Fmt(r / 1e6, 3) + ' MΩ' : r >= 1000 ? b6Fmt(r / 1000, 3) + ' kΩ' : b6Fmt(r, 2) + ' Ω';
      const render = () => {
        const value = (Number(band1.value) * 10 + Number(band2.value)) * Math.pow(10, Number(mult.value));
        const t = Number(tol.value);
        out.textContent = [
          'Resistance: ' + fmtOhms(value) + '  (' + value.toLocaleString('en-IN') + ' Ω)',
          'Tolerance: ±' + t + '% — actual value between ' + fmtOhms(value * (1 - t / 100)) + ' and ' + fmtOhms(value * (1 + t / 100)),
          '',
          'Read the bands from the end nearest the edge of the resistor; the tolerance band (gold or silver) sits slightly apart. Common values: 220 Ω (red-red-brown), 1 kΩ (brown-black-red), 10 kΩ (brown-black-orange).',
        ].join('\n');
      };
      b6Listen([band1, band2, mult, tol], render);
      render();
    } },
  { id: 'ohms-law-calculator', cat: 'Calculators', name: 'Ohm’s Law Calculator', desc: 'Enter any two of voltage, current, resistance and power — get the rest.', page: 'ohms-law-calculator', run: (b) => {
      const vF = b5Field(b, 'Voltage V (volts)', { type: 'number', value: '12', step: 'any' });
      const iF = b5Field(b, 'Current I (amps)', { type: 'number', value: '2', step: 'any' });
      const rF = b5Field(b, 'Resistance R (ohms)', { type: 'number', value: '', step: 'any' });
      const pF = b5Field(b, 'Power P (watts)', { type: 'number', value: '', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        let V = num(vF.value, NaN), I = num(iF.value, NaN), R = num(rF.value, NaN), P = num(pF.value, NaN);
        const known = [V, I, R, P].filter((x) => !isNaN(x) && x > 0).length;
        if (known < 2) { out.textContent = 'Fill in any two boxes (leave the other two empty) — the rest are calculated.'; return; }
        if (isNaN(V) && !isNaN(I) && !isNaN(R)) V = I * R;
        if (isNaN(V) && !isNaN(P) && !isNaN(I)) V = P / I;
        if (isNaN(V) && !isNaN(P) && !isNaN(R)) V = Math.sqrt(P * R);
        if (isNaN(I) && !isNaN(V) && !isNaN(R)) I = V / R;
        if (isNaN(I) && !isNaN(P) && !isNaN(V)) I = P / V;
        if (isNaN(R) && !isNaN(V) && !isNaN(I)) R = V / I;
        if (isNaN(P) && !isNaN(V) && !isNaN(I)) P = V * I;
        out.textContent = [
          'Voltage: ' + b6Fmt(V, 4) + ' V',
          'Current: ' + b6Fmt(I, 4) + ' A',
          'Resistance: ' + b6Fmt(R, 4) + ' Ω',
          'Power: ' + b6Fmt(P, 4) + ' W',
          '',
          'Formulas: V = I × R and P = V × I. If you filled more than two boxes, the first values win — clear a box to solve for it instead.',
        ].join('\n');
      };
      b6Listen([vF, iF, rF, pF], render);
      render();
    } },
  { id: 'dead-pixel-test', cat: 'Developer', name: 'Dead Pixel Test', desc: 'Full-screen solid colours to spot dead or stuck pixels on any display.', page: 'dead-pixel-test', run: (b) => {
      const preview = el('div');
      preview.style.height = '260px'; preview.style.borderRadius = '8px';
      preview.style.border = '1px solid currentColor'; preview.style.marginTop = '.6rem';
      preview.style.background = '#000000';
      const out = el('output', {}, 'Showing black. Look closely for bright dots that should not be there, then try white and each colour. Use Full screen for a proper check, ideally in a dim room.');
      const row = el('div');
      for (const [label, css] of [['Black', '#000000'], ['White', '#ffffff'], ['Red', '#ff0000'], ['Green', '#00c800'], ['Blue', '#0000ff'], ['Grey', '#808080']]) {
        row.append(el('button', { type: 'button', onclick: () => {
          preview.style.background = css;
          out.textContent = 'Showing ' + label.toLowerCase() + '. ' + (label === 'White'
            ? 'Dark dots on white are dead pixels; coloured dots are stuck sub-pixels.'
            : 'Any dot of a different colour is a stuck or dead pixel. Note its position and check the next colour.');
        } }, label));
      }
      b.append(row, preview, el('button', { class: 'primary', type: 'button', onclick: () => {
        if (preview.requestFullscreen) preview.requestFullscreen();
        else out.textContent = 'Full screen is not available in this browser — maximise the window and use the colour box above.';
      } }, 'Full screen'), out);
    } },
  { id: 'keyboard-tester', cat: 'Developer', name: 'Keyboard Tester', desc: 'Press every key and see which ones register — spot dead keys fast.', page: 'keyboard-tester', run: (b) => {
      const capture = b5Field(b, 'Click here, then press keys on your keyboard', { type: 'text', placeholder: 'Keys you press appear below…' });
      const keys = ['Esc', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
        '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'Backspace',
        'Tab', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P',
        'CapsLock', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Enter',
        'Shift', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Control', 'Alt', 'Space', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'];
      const grid = el('div');
      grid.style.display = 'flex'; grid.style.flexWrap = 'wrap'; grid.style.gap = '4px'; grid.style.marginTop = '.6rem';
      const cells = {};
      for (const k of keys) {
        const cell = el('span', {}, k === 'Space' ? 'Space' : k.replace('Arrow', ''));
        cell.style.border = '1px solid currentColor'; cell.style.borderRadius = '6px';
        cell.style.padding = '.35rem .5rem'; cell.style.fontSize = '.85rem'; cell.style.opacity = '.55';
        cells[k.toLowerCase()] = cell;
        grid.append(cell);
      }
      const out = b8Out(b);
      const pressed = new Set();
      const onKey = (e) => {
        if (e.preventDefault) e.preventDefault();
        const name = e.key === ' ' ? 'Space' : e.key;
        pressed.add(name.toLowerCase());
        const cell = cells[name.toLowerCase()];
        if (cell) { cell.style.opacity = '1'; cell.style.background = '#0f5257'; cell.style.color = '#ffffff'; cell.style.fontWeight = '700'; }
        out.textContent = 'Last key: ' + name + (e.code ? '  (code: ' + e.code + ')' : '') +
          '\nDistinct keys registered so far: ' + pressed.size +
          '\nKeys that never light up after a firm press are likely faulty. Note: some laptop Fn combinations are handled by hardware and never reach the browser.';
      };
      capture.addEventListener('keydown', onKey);
      if (document.addEventListener) document.addEventListener('keydown', onKey);
      b.append(grid, out);
      out.textContent = 'Click the box above and press keys one by one — each working key lights up green.';
    } },
  { id: 'utm-builder', cat: 'Developer', name: 'UTM Builder', desc: 'Build campaign URLs with utm_source, medium and campaign tags.', page: 'utm-builder', run: (b) => {
      const url = b5Field(b, 'Website URL', { type: 'url', value: 'https://example.com/sale' });
      const source = b5Field(b, 'Campaign source (utm_source) — e.g. instagram, newsletter', { type: 'text', value: 'instagram' });
      const medium = b5Field(b, 'Campaign medium (utm_medium) — e.g. social, cpc, email', { type: 'text', value: 'social' });
      const campaign = b5Field(b, 'Campaign name (utm_campaign)', { type: 'text', value: 'diwali-sale' });
      const term = b5Field(b, 'Campaign term (utm_term, optional)', { type: 'text', value: '' });
      const content = b5Field(b, 'Campaign content (utm_content, optional)', { type: 'text', value: '' });
      const out = b8Out(b);
      const build = () => {
        const base = url.value.trim();
        if (!/^https?:\/\//i.test(base)) return '';
        const params = [['utm_source', source.value], ['utm_medium', medium.value], ['utm_campaign', campaign.value],
          ['utm_term', term.value], ['utm_content', content.value]]
          .filter(([, v]) => v.trim())
          .map(([k, v]) => k + '=' + encodeURIComponent(v.trim().replace(/\s+/g, '-').toLowerCase()));
        if (!params.length) return base;
        return base + (base.includes('?') ? '&' : '?') + params.join('&');
      };
      const render = () => {
        const built = build();
        out.textContent = built
          ? built + '\n\nUse lowercase with hyphens (done for you above) and keep names consistent — “Instagram” and “instagram” count as different sources in analytics.'
          : 'Enter a full URL starting with https:// and at least a source, medium and campaign.';
      };
      b6Listen([url, source, medium, campaign, term, content], render);
      b.append(out, copyBtn(build));
      render();
    } },
  { id: 'email-qr-code-generator', cat: 'Creator', name: 'Email QR Code Generator', desc: 'A QR code that opens a pre-filled email when scanned.', page: 'email-qr-code-generator', run: (b) => {
      const email = b5Field(b, 'Email address', { type: 'email', placeholder: 'e.g. hello@yourshop.in' });
      const subject = b5Field(b, 'Subject (optional)', { type: 'text', value: 'Enquiry' });
      const bodyText = b8Text(b, 'Message (optional)', 'e.g. Hello, I saw your poster and want to know more.', 3);
      const out = el('output', {}, 'Enter your email address, then generate. Scanning opens the visitor’s mail app with everything pre-filled — they just press send.');
      const img = el('img', { class: 'preview', alt: 'Email QR code' });
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const to = email.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { out.textContent = 'Enter a valid email address first.'; return; }
        const q = [];
        if (subject.value.trim()) q.push('subject=' + encodeURIComponent(subject.value.trim()));
        if (bodyText.value.trim()) q.push('body=' + encodeURIComponent(bodyText.value.trim()));
        b8Qr(b, 'mailto:' + to + (q.length ? '?' + q.join('&') : ''), out, img,
          'QR code ready — print it on posters, packaging or your visiting card. Test it with your own phone before printing many.');
      } }, 'Generate QR code'), out, img);
    } },
  { id: 'keyword-density-checker', cat: 'Text', name: 'Keyword Density Checker', desc: 'How often a keyword appears in your text, plus your most-used words.', page: 'keyword-density-checker', run: (b) => {
      const t = b8Text(b, 'Your article or page text', 'Paste your text here…', 8);
      const kw = b5Field(b, 'Keyword or phrase to check', { type: 'text', placeholder: 'e.g. home loan' });
      const out = b8Out(b);
      const render = () => {
        const words = (t.value.toLowerCase().match(/[a-z0-9']+/g) || []);
        if (!words.length) { out.textContent = 'Paste your text above — density is calculated instantly.'; return; }
        const lines = ['Total words: ' + words.length];
        const phrase = kw.value.trim().toLowerCase();
        if (phrase) {
          const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const hits = (t.value.toLowerCase().match(new RegExp('\\b' + esc + '\\b', 'g')) || []).length;
          const density = hits * phrase.split(/\s+/).length / words.length * 100;
          lines.push('“' + phrase + '” appears ' + hits + ' time(s) — keyword density ' + density.toFixed(2) + '%' +
            (density > 3 ? ' (that is high; stuffing keywords can hurt rankings — write naturally).' : density >= 0.5 ? ' (a natural range for most pages).' : ' (quite low if this is your target keyword).'));
        }
        const stop = new Set('the a an and or of to in is are was were for on with as at by it this that from be has have had not but you your we our they their he she his her its will can all more than then so if when what which who how'.split(' '));
        const freq = {};
        for (const w of words) if (!stop.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1;
        const top = Object.entries(freq).sort((x, y) => y[1] - x[1]).slice(0, 10);
        if (top.length) lines.push('', 'Most-used words (excluding common words):', ...top.map(([w, c]) => '• ' + w + ' — ' + c + ' (' + (c / words.length * 100).toFixed(2) + '%)'));
        out.textContent = lines.join('\n');
      };
      b6Listen([t, kw], render);
      b.append(out);
      render();
    } },
  { id: 'meta-description-checker', cat: 'Developer', name: 'Meta Description Checker', desc: 'Check length and preview how your meta description looks in search.', page: 'meta-description-checker', run: (b) => {
      const t = b8Text(b, 'Meta description', 'e.g. Free online tools that run in your browser — merge PDFs, compress images and calculate EMIs. No sign-up, nothing uploaded.', 4);
      const out = b8Out(b);
      const render = () => {
        const s = t.value.trim();
        if (!s) { out.textContent = 'Type or paste a meta description — length and a search-result preview appear instantly.'; return; }
        const chars = s.length;
        const words = s.split(/\s+/).length;
        const status = chars < 70 ? 'Too short — you are wasting search-result space. Aim for about 120–160 characters.'
          : chars <= 160 ? 'Good length for desktop and most mobile results.'
          : chars <= 180 ? 'Slightly long — the end may be cut off on mobile. Trim towards 160 characters.'
          : 'Too long — search engines will cut it off. Shorten to about 150–160 characters and put the key point first.';
        const preview = chars > 160 ? s.slice(0, 157).trimEnd() + '…' : s;
        out.textContent = [
          'Characters: ' + chars + '  ·  Words: ' + words,
          status,
          '',
          'How it may appear in search results:',
          preview,
          '',
          'Search engines sometimes rewrite descriptions to match the query, so treat this as a guide. Write one clear sentence with your main keyword and a reason to click; avoid stuffing keywords or repeating the page title.',
        ].join('\n');
      };
      t.addEventListener('input', render);
      b.append(out, copyBtn(() => t.value.trim()));
      render();
    } },
  { id: 'swp-calculator', cat: 'Calculators', name: 'SWP Calculator', desc: 'Systematic withdrawal plan: monthly income from a lump sum, and what remains.', page: 'swp-calculator', run: (b) => {
      const corpus = b5Field(b, 'Starting amount invested (₹)', { type: 'number', value: '1000000', min: '0' });
      const withdraw = b5Field(b, 'Monthly withdrawal (₹)', { type: 'number', value: '10000', min: '0' });
      const rate = b5Field(b, 'Expected annual return (%)', { type: 'number', value: '10', min: '0', step: '0.5' });
      const years = b5Field(b, 'Period (years)', { type: 'number', value: '15', min: '1', max: '50' });
      const out = b8Out(b);
      const render = () => {
        let bal = num(corpus.value);
        const w = num(withdraw.value), months = Math.round(num(years.value) * 12);
        if (!(bal > 0) || !(w > 0) || !(months > 0)) { out.textContent = 'Enter the invested amount, monthly withdrawal and period.'; return; }
        const r = num(rate.value) / 1200;
        let taken = 0, lasted = months;
        for (let m = 1; m <= months; m++) {
          bal = bal * (1 + r) - w;
          taken += w;
          if (bal <= 0) { lasted = m; bal = 0; break; }
        }
        const lines = [
          'Total withdrawn: ' + inr(taken) + ' over ' + lasted + ' month(s)',
          'Balance remaining: ' + inr(bal),
        ];
        if (lasted < months) lines.push('⚠ At this withdrawal and return, the money runs out after about ' + Math.floor(lasted / 12) + ' year(s) ' + (lasted % 12) + ' month(s) — before your ' + num(years.value) + '-year period ends. Lower the withdrawal or expect a higher return.');
        else lines.push('Your corpus survives the full ' + num(years.value) + ' years at these assumptions.');
        lines.push('', 'Assumes a steady return every month, which markets never deliver — in bad years withdrawals eat more units. SWP withdrawals from mutual funds are taxed as capital gains on the gains portion; this estimate is before tax.');
        out.textContent = lines.join('\n');
      };
      b6Listen([corpus, withdraw, rate, years], render);
      render();
    } },
  { id: 'lumpsum-calculator', cat: 'Calculators', name: 'Lumpsum Calculator', desc: 'Future value of a one-time investment, with inflation adjustment.', page: 'lumpsum-calculator', run: (b) => {
      const amount = b5Field(b, 'One-time investment (₹)', { type: 'number', value: '100000', min: '0' });
      const rate = b5Field(b, 'Expected annual return (%)', { type: 'number', value: '12', min: '0', step: '0.5' });
      const years = b5Field(b, 'Period (years)', { type: 'number', value: '10', min: '1', max: '50' });
      const inflation = b5Field(b, 'Inflation to adjust for (%)', { type: 'number', value: '6', min: '0', step: '0.5' });
      const out = b8Out(b);
      const render = () => {
        const p = num(amount.value), y = num(years.value);
        if (!(p > 0) || !(y > 0)) { out.textContent = 'Enter the amount and the period.'; return; }
        const fv = p * Math.pow(1 + num(rate.value) / 100, y);
        const real = fv / Math.pow(1 + num(inflation.value) / 100, y);
        out.textContent = [
          'Invested: ' + inr(p),
          'Estimated value after ' + y + ' years at ' + num(rate.value) + '%: ' + inr(fv),
          'Estimated gains: ' + inr(fv - p) + ' (' + b6Fmt((fv / p - 1) * 100, 1) + '% total growth)',
          'In today’s purchasing power (after ' + num(inflation.value) + '% inflation): about ' + inr(real),
          '',
          'This is compound-growth arithmetic, not a promise — mutual fund and market returns vary and can be negative. Taxes and expense ratios reduce the final amount.',
        ].join('\n');
      };
      b6Listen([amount, rate, years, inflation], render);
      render();
    } },
  { id: 'step-up-sip-calculator', cat: 'Calculators', name: 'Step-Up SIP Calculator', desc: 'SIP that rises every year with your salary — versus a flat SIP.', page: 'step-up-sip-calculator', run: (b) => {
      const monthly = b5Field(b, 'Starting monthly SIP (₹)', { type: 'number', value: '10000', min: '0' });
      const step = b5Field(b, 'Annual step-up (%)', { type: 'number', value: '10', min: '0', max: '50' });
      const rate = b5Field(b, 'Expected annual return (%)', { type: 'number', value: '12', min: '0', step: '0.5' });
      const years = b5Field(b, 'Period (years)', { type: 'number', value: '15', min: '1', max: '50' });
      const out = b8Out(b);
      const simulate = (stepPct) => {
        const r = num(rate.value) / 1200;
        let bal = 0, invested = 0, sip = num(monthly.value);
        for (let y = 0; y < num(years.value); y++) {
          for (let m = 0; m < 12; m++) { bal = (bal + sip) * (1 + r); invested += sip; }
          sip *= 1 + stepPct / 100;
        }
        return { bal, invested, finalSip: sip / (1 + stepPct / 100) };
      };
      const render = () => {
        if (!(num(monthly.value) > 0) || !(num(years.value) > 0)) { out.textContent = 'Enter the starting SIP and the period.'; return; }
        const up = simulate(num(step.value));
        const flat = simulate(0);
        out.textContent = [
          'With ' + num(step.value) + '% yearly step-up:',
          '  Total invested: ' + inr(up.invested) + '  ·  Estimated value: ' + inr(up.bal),
          '  Monthly SIP in the final year: ' + inr(up.finalSip),
          'Flat SIP of ' + inr(num(monthly.value)) + ' for comparison:',
          '  Total invested: ' + inr(flat.invested) + '  ·  Estimated value: ' + inr(flat.bal),
          'Step-up advantage: about ' + inr(up.bal - flat.bal) + ' more (you also invest ' + inr(up.invested - flat.invested) + ' more).',
          '',
          'Assumes the same return every month and that you never miss a step-up. Market returns are not guaranteed; taxes and fund costs are not included.',
        ].join('\n');
      };
      b6Listen([monthly, step, rate, years], render);
      render();
    } },
  { id: 'in-hand-salary-calculator', cat: 'Calculators', name: 'In-Hand Salary Calculator', desc: 'Estimate monthly take-home pay from annual CTC, PF and new-regime tax.', page: 'in-hand-salary-calculator', run: (b) => {
      const ctc = b5Field(b, 'Annual CTC (₹)', { type: 'number', value: '1200000', min: '0' });
      const basicPct = b5Field(b, 'Basic salary as % of CTC', { type: 'number', value: '50', min: '10', max: '90' });
      const pt = b5Field(b, 'Professional tax per month (₹, state-dependent)', { type: 'number', value: '200', min: '0' });
      const out = b8Out(b);
      const newRegimeTax = (taxable) => {
        const slabs = [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]];
        let tax = 0, prev = 0;
        for (const [limit, r] of slabs) {
          if (taxable > prev) tax += (Math.min(taxable, limit) - prev) * r;
          prev = limit;
        }
        if (taxable <= 1275000) tax = Math.max(0, tax - Math.min(tax, 60000));
        return tax * 1.04;
      };
      const render = () => {
        const c = num(ctc.value);
        if (!(c > 0)) { out.textContent = 'Enter your annual CTC (cost to company).'; return; }
        const basic = c * num(basicPct.value, 50) / 100;
        const employerPf = Math.min(basic, 180000) * 0.12;
        const gratuity = basic * 0.0481;
        const gross = c - employerPf - gratuity;
        const employeePf = Math.min(basic, 180000) * 0.12;
        const taxable = Math.max(0, gross - 75000);
        const tax = newRegimeTax(taxable);
        const annualInHand = gross - employeePf - num(pt.value) * 12 - tax;
        out.textContent = [
          'Estimated monthly in-hand salary: ' + inr(annualInHand / 12),
          'Estimated annual in-hand: ' + inr(annualInHand),
          '',
          'How it is estimated:',
          '  Basic (' + num(basicPct.value, 50) + '% of CTC): ' + inr(basic) + ' / year',
          '  Employer PF + gratuity inside CTC: ' + inr(employerPf + gratuity) + ' → gross salary ' + inr(gross),
          '  Your PF contribution: ' + inr(employeePf) + ' / year',
          '  Income tax (new regime FY 2025-26 estimate, incl. 4% cess): ' + inr(tax) + ' / year',
          '  Professional tax: ' + inr(num(pt.value) * 12) + ' / year',
          '',
          'An estimate only: PF is capped at the ₹15,000/month wage ceiling here, and your actual breakup may include variable pay, NPS, insurance, meal cards or a different basic %. HRA and other exemptions belong to the old regime. Confirm with your offer letter or payslip, and use the Income Tax Calculator for a detailed tax figure.',
        ].join('\n');
      };
      b6Listen([ctc, basicPct, pt], render);
      render();
    } },
];
TOOLS.push(...BATCH9);
for (const t of BATCH9) SLUGS[t.id] = t.page;

// ---------- editors & universal reader batch ----------
// Third-party libraries are loaded lazily, only when a tool needs them, from
// pinned CDN versions. Licences and attribution: docs/open-source-credits.md
//   PDF.js 3.11.174 (Apache-2.0, Mozilla) · mammoth 1.8.0 (BSD-2-Clause)
//   SheetJS xlsx 0.18.5 (Apache-2.0) · JSZip 3.10.1 (MIT option elected)
//   marked 12.0.2 (MIT) · @cantoo/pdf-lib 2.11.1 (MIT)
// EPUB, PPTX, code highlighting and video trimming use original code on top of
// JSZip / native browser APIs — no other library is involved.
const ED_CDN = {
  pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
  pdfWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  mammoth: 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js',
  xlsx: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  jszip: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
  marked: 'https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js',
};
async function edLib(globalName, url, label) {
  if (!window[globalName]) {
    try { await loadScript(url); } catch (e) {
      throw new Error('Could not load the ' + label + ' library from the CDN. Check your internet connection and try again — your file was not sent anywhere.');
    }
  }
  if (!window[globalName]) throw new Error('The ' + label + ' library loaded but did not start. Please reload the page and try again.');
  return window[globalName];
}
const edPdfjs = async () => {
  const lib = await edLib('pdfjsLib', ED_CDN.pdfjs, 'PDF.js');
  lib.GlobalWorkerOptions.workerSrc = ED_CDN.pdfWorker;
  return lib;
};
const edEsc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const edSize = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
const edTime = (s) => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60), sec = Math.floor(s % 60); return m + ':' + String(sec).padStart(2, '0'); };
const edExt = (name) => (String(name).split('.').pop() || '').toLowerCase();
const edBase = (name) => String(name).replace(/\.[^.]+$/, '') || 'file';
function edBtn(label, onclick, primary) {
  return el('button', { type: 'button', class: primary ? 'primary' : '', onclick }, label);
}
function edRow(b, ...nodes) {
  const r = el('div'); r.style.display = 'flex'; r.style.flexWrap = 'wrap'; r.style.gap = '.5rem'; r.style.margin = '.6rem 0';
  r.append(...nodes); b.append(r); return r;
}
function edDrop(b, accept, label, onFile) {
  const input = el('input', { type: 'file', accept: accept || '' });
  const zone = el('div', {}, label || 'Drag and drop a file here, or pick one below.');
  zone.style.border = '2px dashed currentColor'; zone.style.borderRadius = '10px';
  zone.style.padding = '1.2rem'; zone.style.textAlign = 'center'; zone.style.margin = '.6rem 0'; zone.style.opacity = '.85';
  const pick = (f) => { if (f) onFile(f); };
  input.addEventListener('change', () => pick(input.files[0]));
  for (const ev of ['dragenter', 'dragover']) zone.addEventListener(ev, (e) => { e.preventDefault(); zone.style.opacity = '1'; });
  for (const ev of ['dragleave', 'drop']) zone.addEventListener(ev, (e) => { e.preventDefault(); zone.style.opacity = '.85'; });
  zone.addEventListener('drop', (e) => pick(e.dataTransfer && e.dataTransfer.files[0]));
  b.append(zone, el('label', {}, 'Choose file'), input);
  return input;
}
function edSanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,form,link,meta,base,style').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((n) => {
    for (const a of [...n.attributes]) {
      const v = a.value.trim().toLowerCase();
      if (a.name.toLowerCase().startsWith('on') || ((a.name === 'href' || a.name === 'src') && (v.startsWith('javascript:') || v.startsWith('data:text/html')))) n.removeAttribute(a.name);
    }
  });
  return doc.body.innerHTML;
}
function edViewerBox(b) {
  const box = el('div');
  box.style.border = '1px solid currentColor'; box.style.borderRadius = '10px';
  box.style.padding = '1rem'; box.style.marginTop = '.8rem'; box.style.overflowX = 'auto';
  box.style.maxHeight = '75vh'; box.style.overflowY = 'auto';
  b.append(box); return box;
}
// __PURE_START__
function edCsvParse(text, delim) {
  const rows = []; let row = [], cell = '', quoted = false;
  const src = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || (r[0] != null && String(r[0]).trim() !== ''));
}
function edCsvStringify(rows, delim) {
  const q = (v) => { const s = String(v == null ? '' : v); return /["\n]/.test(s) || s.includes(delim) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return rows.map((r) => r.map(q).join(delim)).join('\r\n') + '\r\n';
}
function edDetectDelim(text) {
  const first = String(text).split(/\r?\n/)[0] || '';
  let best = ',', bestN = -1;
  for (const d of [',', ';', '\t', '|']) { const n = first.split(d).length - 1; if (n > bestN) { bestN = n; best = d; } }
  return best;
}
function edSortKeys(value) {
  if (Array.isArray(value)) return value.map(edSortKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = edSortKeys(value[k]);
    return out;
  }
  return value;
}
function edWavBlob(channels, sampleRate, startSec, endSec, fadeIn, fadeOut) {
  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const end = Math.min(channels[0].length, Math.floor(endSec * sampleRate));
  const frames = Math.max(0, end - start);
  const nCh = channels.length;
  const buf = new ArrayBuffer(44 + frames * nCh * 2);
  const v = new DataView(buf);
  const wstr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + frames * nCh * 2, true); wstr(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nCh * 2, true);
  v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true); wstr(36, 'data');
  v.setUint32(40, frames * nCh * 2, true);
  const fadeFrames = Math.floor(0.5 * sampleRate);
  let off = 44;
  for (let i = 0; i < frames; i++) {
    let gain = 1;
    if (fadeIn && i < fadeFrames) gain = Math.min(gain, i / fadeFrames);
    if (fadeOut && frames - i < fadeFrames) gain = Math.min(gain, (frames - i) / fadeFrames);
    for (let ch = 0; ch < nCh; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][start + i] * gain));
      v.setInt16(off, s < 0 ? s * 32768 : s * 32767, true); off += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}
function edXmlText(xml, localName) {
  const out = []; const re = new RegExp('<(?:[A-Za-z0-9]+:)?' + localName + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9]+:)?' + localName + '>', 'g');
  let m;
  while ((m = re.exec(String(xml)))) out.push(m[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));
  return out;
}
// __PURE_END__
async function edRenderPdfPages(file, box, out, maxPages) {
  const pdfjs = await edPdfjs();
  const data = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data }).promise;
  const total = pdf.numPages;
  const show = Math.min(total, maxPages || 30);
  box.textContent = '';
  for (let p = 1; p <= show; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const scale = Math.min(1.6, 820 / viewport.width);
    const vp = page.getViewport({ scale });
    const canvas = el('canvas', { width: Math.floor(vp.width), height: Math.floor(vp.height) });
    canvas.style.maxWidth = '100%'; canvas.style.height = 'auto'; canvas.style.display = 'block';
    canvas.style.margin = '0 auto .8rem'; canvas.style.background = '#fff';
    box.append(el('p', {}, 'Page ' + p + ' of ' + total), canvas);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  }
  out.textContent = total > show
    ? 'Showing the first ' + show + ' of ' + total + ' pages so the tab stays fast. The file itself is unchanged.'
    : 'Done — ' + total + ' page(s) rendered in your browser. Nothing was uploaded.';
  return pdf;
}
async function edDocxHtml(file) {
  const mammoth = await edLib('mammoth', ED_CDN.mammoth, 'mammoth');
  const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  return { html: edSanitizeHtml(result.value), warnings: (result.messages || []).length };
}
async function edWorkbook(file) {
  const XLSX = await edLib('XLSX', ED_CDN.xlsx, 'SheetJS');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return { XLSX, wb };
}
const edSheetRows = (XLSX, wb, name) =>
  XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false });
function edTablePreview(box, rows, maxRows, maxCols) {
  box.textContent = '';
  const table = el('table'); table.style.borderCollapse = 'collapse'; table.style.fontSize = '.9rem';
  const showR = Math.min(rows.length, maxRows || 100);
  for (let r = 0; r < showR; r++) {
    const tr = el('tr');
    const cols = Math.min(rows[r].length, maxCols || 20);
    for (let c = 0; c < cols; c++) {
      const td = el(r === 0 ? 'th' : 'td', {}, String(rows[r][c] == null ? '' : rows[r][c]));
      td.style.border = '1px solid currentColor'; td.style.padding = '.25rem .5rem'; td.style.textAlign = 'left';
      tr.append(td);
    }
    table.append(tr);
  }
  box.append(table);
  if (rows.length > showR) box.append(el('p', {}, 'Showing ' + showR + ' of ' + rows.length + ' rows.'));
}
async function edPptxSlides(file) {
  const JSZip = await edLib('JSZip', ED_CDN.jszip, 'JSZip');
  const zip = await JSZip.loadAsync(file);
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  if (!names.length) throw new Error('No slides were found inside this file. It may not be a PowerPoint (.pptx) file, or it may be the older .ppt format, which browsers cannot read.');
  const slides = [];
  for (const n of names) {
    const xml = await zip.file(n).async('string');
    const paras = xml.split(/<a:p[ >]/).slice(1).map((chunk) => edXmlText(chunk, 't').join('')).filter((s) => s.trim());
    slides.push(paras.length ? paras : edXmlText(xml, 't'));
  }
  const media = Object.keys(zip.files).filter((n) => /^ppt\/media\//.test(n) && /\.(png|jpe?g|gif|webp)$/i.test(n));
  return { zip, slides, media };
}
async function edEpubChapters(file) {
  const JSZip = await edLib('JSZip', ED_CDN.jszip, 'JSZip');
  const zip = await JSZip.loadAsync(file);
  const container = zip.file('META-INF/container.xml');
  if (!container) throw new Error('This does not look like an EPUB file (no META-INF/container.xml inside).');
  const cXml = await container.async('string');
  const opfPath = (cXml.match(/full-path="([^"]+)"/) || [])[1];
  if (!opfPath || !zip.file(opfPath)) throw new Error('The EPUB package file could not be found inside this book.');
  const opf = await zip.file(opfPath).async('string');
  const baseDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const manifest = {};
  for (const m of opf.matchAll(/<item\s[^>]*>/g)) {
    const id = (m[0].match(/\bid="([^"]+)"/) || [])[1];
    const href = (m[0].match(/\bhref="([^"]+)"/) || [])[1];
    if (id && href) manifest[id] = decodeURIComponent(href);
  }
  const spine = [...opf.matchAll(/<itemref\s[^>]*\bidref="([^"]+)"/g)].map((m) => manifest[m[1]]).filter(Boolean);
  if (!spine.length) throw new Error('No readable chapters were listed in this EPUB.');
  const chapters = [];
  for (const href of spine) {
    const entry = zip.file(baseDir + href) || zip.file(href);
    if (!entry) continue;
    const raw = await entry.async('string');
    const body = (raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i) || [])[1] || raw;
    chapters.push({ href, html: edSanitizeHtml(body) });
  }
  if (!chapters.length) throw new Error('The chapters listed in this EPUB could not be read.');
  return chapters;
}

const EDITORS = [
  { id: 'universal-file-opener', cat: 'Editors & Viewers', name: 'Universal File Opener / Reader', desc: 'Open PDF, Word, Excel, PowerPoint, text, CSV, JSON, images, audio, video, ZIP and EPUB files in your browser.', page: 'universal-file-opener', run: (b) => {
      const out = b8Out(b); out.textContent = 'Drop a file above. It is opened on this device only — nothing is uploaded.';
      const box = edViewerBox(b); box.hidden = true;
      const showText = (text) => { box.hidden = false; box.textContent = ''; const pre = el('pre', {}, text.slice(0, 200000)); pre.style.whiteSpace = 'pre-wrap'; pre.style.wordBreak = 'break-word'; box.append(pre); };
      const open = async (file) => {
        const ext = edExt(file.name);
        box.hidden = false; box.textContent = '';
        out.textContent = 'Opening ' + file.name + ' (' + edSize(file.size) + ')…';
        try {
          if (ext === 'pdf' || file.type === 'application/pdf') { await edRenderPdfPages(file, box, out, 30); }
          else if (ext === 'docx') { const r = await edDocxHtml(file); box.innerHTML = r.html || '<p>(No readable text found.)</p>'; out.textContent = 'Word document rendered as web text. Layout, fonts and page breaks may differ from Word.' + (r.warnings ? ' ' + r.warnings + ' part(s) could not be converted exactly.' : ''); }
          else if (['xlsx', 'xls', 'ods'].includes(ext)) {
            const { XLSX, wb } = await edWorkbook(file);
            const sel = el('select');
            for (const n of wb.SheetNames) sel.append(el('option', { value: n }, n));
            const holder = el('div');
            const draw = () => edTablePreview(holder, edSheetRows(XLSX, wb, sel.value), 100, 20);
            sel.addEventListener('change', draw);
            box.append(el('label', {}, 'Sheet'), sel, holder); draw();
            out.textContent = 'Spreadsheet opened: ' + wb.SheetNames.length + ' sheet(s). Values are shown; formulas are not recalculated.';
          }
          else if (ext === 'pptx') {
            const { slides } = await edPptxSlides(file);
            slides.forEach((paras, i) => { box.append(el('h3', {}, 'Slide ' + (i + 1))); for (const p of paras) box.append(el('p', {}, p)); if (!paras.length) box.append(el('p', {}, '(No text on this slide.)')); });
            out.textContent = 'Presentation opened: ' + slides.length + ' slide(s), text only. Design, animations and speaker notes are not shown — use the Presentation Viewer for slide images too.';
          }
          else if (ext === 'epub') {
            const chapters = await edEpubChapters(file);
            let i = 0;
            const holder = el('div'); const label = el('p');
            const draw = () => { holder.innerHTML = chapters[i].html; label.textContent = 'Chapter ' + (i + 1) + ' of ' + chapters.length; };
            box.append(label, holder);
            edRow(box, edBtn('← Previous chapter', () => { i = Math.max(0, i - 1); draw(); }),
              edBtn('Next chapter →', () => { i = Math.min(chapters.length - 1, i + 1); draw(); }));
            draw();
            out.textContent = 'EPUB opened: ' + chapters.length + ' chapter(s). Book images and styling may be simplified.';
          }
          else if (ext === 'zip') {
            const JSZip = await edLib('JSZip', ED_CDN.jszip, 'JSZip');
            const zip = await JSZip.loadAsync(file);
            const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
            box.append(el('p', {}, names.length + ' file(s) inside. Use the Archive Explorer to preview and extract them.'));
            const ul = el('ul');
            for (const n of names.slice(0, 500)) ul.append(el('li', {}, n));
            box.append(ul);
            out.textContent = 'ZIP archive listed. Nothing was extracted or uploaded.';
          }
          else if (['txt', 'log', 'xml', 'html', 'htm', 'js', 'css', 'py', 'java', 'c', 'cpp', 'ini', 'yml', 'yaml'].includes(ext) || file.type.startsWith('text/')) {
            showText(await file.text());
            out.textContent = 'Text file opened. HTML is shown as source code, not run.';
          }
          else if (ext === 'md' || ext === 'markdown') {
            const marked = await edLib('marked', ED_CDN.marked, 'marked');
            box.innerHTML = edSanitizeHtml(marked.parse(await file.text()));
            out.textContent = 'Markdown rendered. Scripts inside the file are removed for safety.';
          }
          else if (ext === 'csv' || ext === 'tsv') {
            const text = await file.text();
            edTablePreview(box, edCsvParse(text, ext === 'tsv' ? '\t' : edDetectDelim(text)), 100, 20);
            out.textContent = 'CSV opened as a table.';
          }
          else if (ext === 'json') {
            const parsed = JSON.parse(await file.text());
            showText(JSON.stringify(parsed, null, 2));
            out.textContent = 'Valid JSON, shown formatted.';
          }
          else if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) {
            const img = el('img', { alt: file.name, src: URL.createObjectURL(file) });
            img.style.maxWidth = '100%'; box.append(img);
            out.textContent = 'Image opened.';
          }
          else if (file.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
            const audio = el('audio', { controls: '', src: URL.createObjectURL(file) }); audio.style.width = '100%'; box.append(audio);
            out.textContent = 'Audio ready to play. If it does not play, this browser cannot decode that codec.';
          }
          else if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext)) {
            const video = el('video', { controls: '', src: URL.createObjectURL(file) }); video.style.maxWidth = '100%'; box.append(video);
            out.textContent = 'Video ready to play. Some codecs (for example HEVC in .mov/.mkv) may not play in every browser.';
          }
          else {
            box.hidden = true;
            out.textContent = 'Sorry — “.' + (ext || '?') + '” files cannot be opened in the browser yet. Supported: PDF, DOCX, XLSX/XLS/ODS, PPTX, EPUB, ZIP, TXT/MD/CSV/JSON/XML and common image, audio and video formats. Old .doc/.ppt files and password-protected files are not supported.';
          }
        } catch (e) {
          out.textContent = 'Could not open this file: ' + (e && e.message ? e.message : 'it may be damaged, password-protected, or not really a .' + ext + ' file.');
        }
      };
      edDrop(b, '', 'Drag and drop any supported file here — PDF, Word, Excel, PowerPoint, EPUB, ZIP, text, image, audio or video.', open);
      b.append(out, box);
    } },
  { id: 'pdf-editor', cat: 'Editors & Viewers', name: 'PDF Editor', desc: 'Annotate a PDF: draw, highlight, add text, shapes and a signature, then save.', page: 'pdf-editor', run: (b) => {
      const out = b8Out(b); out.textContent = 'Open a PDF, pick a tool, then draw or click on the page. Your edits are saved into a new PDF.';
      const toolSel = b5Select(b, 'Tool', [['pen', 'Pen (draw / annotate)'], ['highlight', 'Highlighter'], ['rect', 'Rectangle'], ['text', 'Add text (click to place)'], ['signature', 'Signature (draw)']]);
      const color = b5Field(b, 'Colour', { type: 'color', value: '#d32f2f' });
      const textIn = b5Field(b, 'Text to place', { type: 'text', placeholder: 'e.g. Approved — Gopal' });
      const wrap = el('div'); wrap.style.position = 'relative'; wrap.style.display = 'inline-block'; wrap.style.maxWidth = '100%';
      const pageCanvas = el('canvas'); pageCanvas.style.maxWidth = '100%'; pageCanvas.style.height = 'auto'; pageCanvas.style.background = '#fff'; pageCanvas.style.display = 'block';
      const overlay = el('canvas'); overlay.style.position = 'absolute'; overlay.style.left = '0'; overlay.style.top = '0';
      overlay.style.width = '100%'; overlay.style.height = '100%'; overlay.style.touchAction = 'none'; overlay.style.cursor = 'crosshair';
      wrap.append(pageCanvas, overlay);
      let pdf = null, file = null, pageNo = 1, marks = {}, drawing = null;
      const pageLabel = el('p', {}, 'No PDF open yet.');
      const redraw = () => {
        const ctx = overlay.getContext('2d');
        ctx.clearRect(0, 0, overlay.width, overlay.height);
        for (const m of (marks[pageNo] || [])) {
          ctx.strokeStyle = m.color; ctx.fillStyle = m.color; ctx.lineWidth = Math.max(1.5, overlay.width * (m.width || 0.003));
          ctx.globalAlpha = m.type === 'highlight' ? 0.35 : 1;
          if (m.type === 'pen' || m.type === 'signature') {
            ctx.beginPath();
            m.points.forEach((p, i) => i ? ctx.lineTo(p[0] * overlay.width, p[1] * overlay.height) : ctx.moveTo(p[0] * overlay.width, p[1] * overlay.height));
            ctx.stroke();
          } else if (m.type === 'rect' || m.type === 'highlight') {
            if (m.type === 'highlight') ctx.fillRect(m.x * overlay.width, m.y * overlay.height, m.w * overlay.width, m.h * overlay.height);
            else ctx.strokeRect(m.x * overlay.width, m.y * overlay.height, m.w * overlay.width, m.h * overlay.height);
          } else if (m.type === 'text') {
            ctx.font = 'bold ' + Math.max(12, overlay.width * 0.022) + 'px sans-serif';
            ctx.fillText(m.text, m.x * overlay.width, m.y * overlay.height);
          }
          ctx.globalAlpha = 1;
        }
      };
      const renderPage = async () => {
        const page = await pdf.getPage(pageNo);
        const vp0 = page.getViewport({ scale: 1 });
        const scale = Math.min(1.8, 860 / vp0.width);
        const vp = page.getViewport({ scale });
        pageCanvas.width = overlay.width = Math.floor(vp.width);
        pageCanvas.height = overlay.height = Math.floor(vp.height);
        await page.render({ canvasContext: pageCanvas.getContext('2d'), viewport: vp }).promise;
        pageLabel.textContent = 'Page ' + pageNo + ' of ' + pdf.numPages + ' — ' + (marks[pageNo] || []).length + ' edit(s) on this page.';
        redraw();
      };
      const pos = (e) => { const r = overlay.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
      overlay.addEventListener('pointerdown', (e) => {
        if (!pdf) return;
        overlay.setPointerCapture(e.pointerId);
        const [x, y] = pos(e); const t = toolSel.value;
        if (t === 'text') {
          if (!textIn.value.trim()) { out.textContent = 'Type the text first, then click where it should go.'; return; }
          (marks[pageNo] = marks[pageNo] || []).push({ type: 'text', x, y, text: textIn.value.trim(), color: color.value });
          redraw(); renderPageLabelOnly(); return;
        }
        drawing = (t === 'pen' || t === 'signature')
          ? { type: t, color: t === 'signature' ? '#123a8f' : color.value, width: t === 'signature' ? 0.004 : 0.003, points: [[x, y]] }
          : { type: t, color: color.value, x, y, w: 0, h: 0 };
        (marks[pageNo] = marks[pageNo] || []).push(drawing);
      });
      overlay.addEventListener('pointermove', (e) => {
        if (!drawing) return;
        const [x, y] = pos(e);
        if (drawing.points) drawing.points.push([x, y]);
        else { drawing.w = x - drawing.x; drawing.h = y - drawing.y; }
        redraw();
      });
      const endDraw = () => { if (drawing) { drawing = null; renderPageLabelOnly(); } };
      overlay.addEventListener('pointerup', endDraw); overlay.addEventListener('pointercancel', endDraw);
      const renderPageLabelOnly = () => { if (pdf) pageLabel.textContent = 'Page ' + pageNo + ' of ' + pdf.numPages + ' — ' + (marks[pageNo] || []).length + ' edit(s) on this page.'; };
      edDrop(b, 'application/pdf,.pdf', 'Drag and drop a PDF here to edit it.', async (f) => {
        try {
          file = f; marks = {}; pageNo = 1;
          const pdfjs = await edPdfjs();
          pdf = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
          await renderPage();
          out.textContent = 'PDF open. Draw, highlight, add text or sign, then press “Save edited PDF”. Existing text in the PDF cannot be retyped — this adds new marks on top, like writing on paper.';
        } catch (e) { out.textContent = 'Could not open this PDF: ' + e.message + ' Password-protected PDFs cannot be edited here.'; }
      });
      edRow(b,
        edBtn('← Previous page', async () => { if (pdf && pageNo > 1) { pageNo--; await renderPage(); } }),
        edBtn('Next page →', async () => { if (pdf && pageNo < pdf.numPages) { pageNo++; await renderPage(); } }),
        edBtn('Undo last edit', () => { if (marks[pageNo]) marks[pageNo].pop(); redraw(); renderPageLabelOnly(); }),
        edBtn('Clear this page', () => { marks[pageNo] = []; redraw(); renderPageLabelOnly(); }),
        edBtn('Save edited PDF', async () => {
          if (!file) { out.textContent = 'Open a PDF first.'; return; }
          try {
            out.textContent = 'Saving…';
            const { PDFDocument, StandardFonts, rgb } = await import('https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.esm.js');
            const doc = await PDFDocument.load(await file.arrayBuffer());
            const font = await doc.embedFont(StandardFonts.HelveticaBold);
            const hex = (h) => { const n = parseInt(h.slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
            for (const [pStr, list] of Object.entries(marks)) {
              const page = doc.getPage(parseInt(pStr, 10) - 1);
              const { width: W, height: H } = page.getSize();
              for (const m of list) {
                const col = hex(m.color);
                if (m.points) {
                  for (let i = 1; i < m.points.length; i++) {
                    page.drawLine({ start: { x: m.points[i - 1][0] * W, y: (1 - m.points[i - 1][1]) * H }, end: { x: m.points[i][0] * W, y: (1 - m.points[i][1]) * H }, thickness: Math.max(1, W * (m.width || 0.003)), color: col });
                  }
                } else if (m.type === 'rect' || m.type === 'highlight') {
                  const x = Math.min(m.x, m.x + m.w) * W, w = Math.abs(m.w) * W;
                  const yTop = Math.min(m.y, m.y + m.h), h = Math.abs(m.h) * H;
                  if (m.type === 'highlight') page.drawRectangle({ x, y: H - yTop * H - h, width: w, height: h, color: col, opacity: 0.35 });
                  else page.drawRectangle({ x, y: H - yTop * H - h, width: w, height: h, borderColor: col, borderWidth: 2 });
                } else if (m.type === 'text') {
                  page.drawText(m.text.replace(/[^\x20-\x7E]/g, '?'), { x: m.x * W, y: (1 - m.y) * H, size: Math.max(10, W * 0.022), font, color: col });
                }
              }
            }
            download(new Blob([await doc.save()], { type: 'application/pdf' }), edBase(file.name) + '-edited.pdf');
            out.textContent = 'Done — your edited PDF has downloaded. Note: added text uses a standard font, so non-English characters may show as “?”.';
          } catch (e) { out.textContent = 'Could not save: ' + e.message; }
        }, true));
      b.append(pageLabel, wrap, out);
    } },
  { id: 'image-editor', cat: 'Editors & Viewers', name: 'Image Editor', desc: 'Crop, rotate, filter, draw and add text or stickers to a photo, then export PNG or JPG.', page: 'image-editor', run: (b) => {
      const out = b8Out(b); out.textContent = 'Open an image to start editing. Everything happens on this device.';
      const canvas = el('canvas', { width: 640, height: 400 });
      canvas.style.maxWidth = '100%'; canvas.style.height = 'auto'; canvas.style.border = '1px solid currentColor';
      canvas.style.borderRadius = '8px'; canvas.style.touchAction = 'none';
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#888'; ctx.font = '20px sans-serif'; ctx.fillText('Your image will appear here', 180, 200);
      let fileName = 'image', undoStack = [], preFilter = null, drag = null;
      const toolSel = b5Select(b, 'Tool', [['draw', 'Draw'], ['crop', 'Crop (drag a box)'], ['text', 'Add text (click)'], ['sticker', 'Sticker (click)']]);
      const color = b5Field(b, 'Draw / text colour', { type: 'color', value: '#d32f2f' });
      const brush = b5Field(b, 'Brush size', { type: 'range', min: '1', max: '40', value: '5' });
      const textIn = b5Field(b, 'Text to add', { type: 'text', placeholder: 'Type, choose “Add text”, then click the image' });
      const stickerSel = b5Select(b, 'Sticker', [['★', 'Star ★'], ['♥', 'Heart ♥'], ['☺', 'Smile ☺'], ['✔', 'Tick ✔'], ['➤', 'Arrow ➤'], ['✿', 'Flower ✿']]);
      const snap = () => { undoStack.push(canvas.toDataURL()); if (undoStack.length > 20) undoStack.shift(); };
      const restore = (url) => new Promise((res) => { const i = new Image(); i.onload = () => { canvas.width = i.width; canvas.height = i.height; ctx.drawImage(i, 0, 0); res(); }; i.src = url; });
      const bakeFilters = () => { preFilter = null; };
      const filters = {};
      for (const [key, label, min, max, val] of [['brightness', 'Brightness %', 20, 200, 100], ['contrast', 'Contrast %', 20, 200, 100], ['saturate', 'Saturation %', 0, 300, 100], ['grayscale', 'Grayscale %', 0, 100, 0], ['sepia', 'Sepia %', 0, 100, 0], ['hue-rotate', 'Hue shift (degrees)', 0, 360, 0]]) {
        filters[key] = b5Field(b, label, { type: 'range', min: String(min), max: String(max), value: String(val) });
        filters[key].addEventListener('input', async () => {
          if (!preFilter) preFilter = canvas.toDataURL();
          const keep = preFilter;
          await restore(keep);
          const tmp = el('canvas', { width: canvas.width, height: canvas.height });
          tmp.getContext('2d').drawImage(canvas, 0, 0);
          ctx.filter = Object.entries(filters).map(([k, input]) => k + '(' + input.value + (k === 'hue-rotate' ? 'deg' : '%') + ')').join(' ');
          ctx.drawImage(tmp, 0, 0); ctx.filter = 'none';
          preFilter = keep;
        });
      }
      edDrop(b, 'image/*', 'Drag and drop an image here to edit it.', async (f) => {
        try {
          const bmp = await createImageBitmap(f);
          const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
          canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
          ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
          fileName = edBase(f.name); undoStack = []; preFilter = null;
          out.textContent = 'Image open (' + canvas.width + '×' + canvas.height + 'px' + (scale < 1 ? ', scaled down for smooth editing' : '') + '). Pick a tool above.';
        } catch (e) { out.textContent = 'Could not open that image. Try a JPG, PNG or WebP file.'; }
      });
      const pos = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * canvas.width, (e.clientY - r.top) / r.height * canvas.height]; };
      canvas.addEventListener('pointerdown', (e) => {
        bakeFilters(); snap();
        const [x, y] = pos(e); const t = toolSel.value;
        if (t === 'text') {
          if (!textIn.value.trim()) { out.textContent = 'Type the text first, then click where it should go.'; return; }
          ctx.fillStyle = color.value; ctx.font = 'bold ' + Math.max(18, canvas.width * 0.045) + 'px sans-serif';
          ctx.fillText(textIn.value.trim(), x, y);
        } else if (t === 'sticker') {
          ctx.font = Math.max(28, canvas.width * 0.09) + 'px sans-serif'; ctx.fillStyle = color.value;
          ctx.fillText(stickerSel.value, x, y);
        } else { drag = { t, x, y, last: [x, y] }; canvas.setPointerCapture(e.pointerId); }
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const [x, y] = pos(e);
        if (drag.t === 'draw') {
          ctx.strokeStyle = color.value; ctx.lineWidth = Number(brush.value); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(drag.last[0], drag.last[1]); ctx.lineTo(x, y); ctx.stroke();
          drag.last = [x, y];
        } else { drag.x2 = x; drag.y2 = y; }
      });
      canvas.addEventListener('pointerup', async () => {
        if (!drag) return;
        if (drag.t === 'crop' && drag.x2 != null) {
          const x = Math.min(drag.x, drag.x2), y = Math.min(drag.y, drag.y2);
          const w = Math.abs(drag.x2 - drag.x), h = Math.abs(drag.y2 - drag.y);
          if (w > 8 && h > 8) {
            const tmp = el('canvas', { width: Math.round(w), height: Math.round(h) });
            tmp.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
            canvas.width = tmp.width; canvas.height = tmp.height; ctx.drawImage(tmp, 0, 0);
            out.textContent = 'Cropped to ' + canvas.width + '×' + canvas.height + 'px. Undo brings the full image back.';
          } else out.textContent = 'Drag a bigger box to crop.';
        }
        drag = null;
      });
      const transform = (fn) => { bakeFilters(); snap(); fn(); };
      edRow(b,
        edBtn('Rotate 90°', () => transform(() => { const tmp = el('canvas', { width: canvas.height, height: canvas.width }); const c = tmp.getContext('2d'); c.translate(tmp.width / 2, tmp.height / 2); c.rotate(Math.PI / 2); c.drawImage(canvas, -canvas.width / 2, -canvas.height / 2); canvas.width = tmp.width; canvas.height = tmp.height; ctx.drawImage(tmp, 0, 0); })),
        edBtn('Flip sideways', () => transform(() => { const tmp = el('canvas', { width: canvas.width, height: canvas.height }); const c = tmp.getContext('2d'); c.translate(tmp.width, 0); c.scale(-1, 1); c.drawImage(canvas, 0, 0); ctx.drawImage(tmp, 0, 0); })),
        edBtn('Apply filters', () => { bakeFilters(); out.textContent = 'Filters applied. Move a slider again to adjust further, or Undo to go back.'; }),
        edBtn('Undo', async () => { const prev = undoStack.pop(); if (prev) { await restore(prev); preFilter = null; out.textContent = 'Undone.'; } else out.textContent = 'Nothing to undo.'; }),
        edBtn('Download PNG', () => canvas.toBlob((blob) => { if (blob) download(blob, fileName + '-edited.png'); }, 'image/png'), true),
        edBtn('Download JPG', () => canvas.toBlob((blob) => { if (blob) download(blob, fileName + '-edited.jpg'); }, 'image/jpeg', 0.92)));
      b.append(canvas, out);
    } },
  { id: 'code-editor', cat: 'Editors & Viewers', name: 'Text / Code Editor', desc: 'Write code with line numbers, syntax colours, find & replace, then download the file.', page: 'code-editor', run: (b) => {
      const lang = b5Select(b, 'Language (for colours and file type)', [['js', 'JavaScript (.js)'], ['html', 'HTML (.html)'], ['css', 'CSS (.css)'], ['py', 'Python (.py)'], ['json', 'JSON (.json)'], ['txt', 'Plain text (.txt)'], ['md', 'Markdown (.md)'], ['c', 'C / C++ (.c)'], ['java', 'Java (.java)']]);
      const nameIn = b5Field(b, 'File name (without extension)', { type: 'text', value: 'my-code' });
      const findIn = b5Field(b, 'Find', { type: 'text', placeholder: 'Text to find' });
      const replIn = b5Field(b, 'Replace with', { type: 'text', placeholder: 'Replacement text' });
      const out = b8Out(b);
      const wrap = el('div'); wrap.style.display = 'flex'; wrap.style.gap = '.5rem'; wrap.style.alignItems = 'stretch';
      const gutter = el('pre', {}, '1');
      gutter.style.textAlign = 'right'; gutter.style.opacity = '.6'; gutter.style.margin = '0';
      gutter.style.fontFamily = 'monospace'; gutter.style.overflow = 'hidden'; gutter.style.paddingTop = '.5rem';
      const area = el('textarea', { rows: '16', spellcheck: 'false', placeholder: '// Start typing, or open a file below…' });
      area.style.flex = '1'; area.style.fontFamily = 'monospace'; area.style.whiteSpace = 'pre'; area.style.overflowX = 'auto';
      const preview = el('pre'); preview.style.overflowX = 'auto'; preview.style.border = '1px solid currentColor';
      preview.style.borderRadius = '8px'; preview.style.padding = '.7rem'; preview.style.maxHeight = '40vh'; preview.style.overflowY = 'auto';
      const highlight = (src) => {
        const keywords = /\b(const|let|var|function|return|if|else|for|while|class|import|from|export|new|def|print|public|static|void|int|float|char|include|True|False|None|true|false|null|async|await|try|catch|throw|switch|case|break|continue|in|of|typeof)\b/g;
        return edEsc(src)
          .replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;|&#39;(?:[^&]|&(?!#39;))*?&#39;|`[^`]*`)/g, '<span style="color:#b5651d">$1</span>')
          .replace(/(\/\/[^\n]*|#[^\n]*)/g, '<span style="opacity:.55;font-style:italic">$1</span>')
          .replace(keywords, '<strong style="color:#0f6f8f">$1</strong>')
          .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span style="color:#7a3fa0">$1</span>');
      };
      const render = () => {
        const lines = area.value.split('\n').length;
        gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
        preview.innerHTML = highlight(area.value) || '<span style="opacity:.6">Coloured preview appears here as you type.</span>';
        const words = area.value.trim() ? area.value.trim().split(/\s+/).length : 0;
        out.textContent = lines + ' line(s), ' + area.value.length + ' characters, ' + words + ' word(s). Colours are a reading aid only — your file is saved exactly as typed.';
      };
      area.addEventListener('input', render);
      area.addEventListener('scroll', () => { gutter.scrollTop = area.scrollTop; });
      area.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') { e.preventDefault(); const s = area.selectionStart; area.setRangeText('  ', s, area.selectionEnd, 'end'); render(); }
      });
      edDrop(b, '.txt,.js,.html,.css,.py,.json,.md,.c,.cpp,.java,.xml,.csv', 'Drag and drop a text or code file here to edit it.', async (f) => {
        area.value = await f.text();
        nameIn.value = edBase(f.name);
        const ext = edExt(f.name);
        if ([...lang.options].some((o) => o.value === ext)) lang.value = ext;
        render(); out.textContent = 'Opened ' + f.name + '. Edit freely — the original file on your device is not changed until you download.';
      });
      wrap.append(gutter, area);
      edRow(b,
        edBtn('Find next', () => {
          if (!findIn.value) { out.textContent = 'Type what to find first.'; return; }
          const from = area.selectionEnd || 0;
          let idx = area.value.indexOf(findIn.value, from);
          if (idx < 0) idx = area.value.indexOf(findIn.value);
          if (idx < 0) { out.textContent = '“' + findIn.value + '” was not found.'; return; }
          area.focus(); area.setSelectionRange(idx, idx + findIn.value.length);
          const count = area.value.split(findIn.value).length - 1;
          out.textContent = 'Found ' + count + ' match(es). Press again for the next one.';
        }),
        edBtn('Replace all', () => {
          if (!findIn.value) { out.textContent = 'Type what to find first.'; return; }
          const count = area.value.split(findIn.value).length - 1;
          area.value = area.value.split(findIn.value).join(replIn.value);
          render(); out.textContent = 'Replaced ' + count + ' match(es).';
        }),
        edBtn('Download file', () => {
          download(new Blob([area.value], { type: 'text/plain;charset=utf-8' }), (nameIn.value.trim() || 'my-code') + '.' + lang.value);
          out.textContent = 'Done — your file has downloaded.';
        }, true),
        copyBtn(() => area.value));
      b.append(wrap, el('h3', {}, 'Syntax-coloured preview'), preview, out);
      area.value = '// Welcome to the YourTool code editor\nfunction greet(name) {\n  return "Hello, " + name + "!";\n}\nconsole.log(greet("world"));\n';
      render();
    } },
  { id: 'markdown-editor', cat: 'Editors & Viewers', name: 'Markdown Editor', desc: 'Write Markdown with a live preview, then export .md or a standalone HTML page.', page: 'markdown-editor', run: (b) => {
      const out = b8Out(b); out.textContent = 'Type Markdown on the left; the preview updates as you write.';
      const area = b8Text(b, 'Markdown', '# Heading\n\nWrite **bold**, *italic*, lists and links…', 14);
      area.style.fontFamily = 'monospace';
      const preview = edViewerBox(b);
      let markedLib = null;
      const render = async () => {
        try {
          if (!markedLib) markedLib = await edLib('marked', ED_CDN.marked, 'marked');
          preview.innerHTML = edSanitizeHtml(markedLib.parse(area.value)) || '<p style="opacity:.6">Preview appears here.</p>';
          const words = area.value.trim() ? area.value.trim().split(/\s+/).length : 0;
          out.textContent = words + ' word(s), ' + area.value.length + ' characters. Scripts in the Markdown are removed from the preview for safety.';
        } catch (e) { out.textContent = e.message; }
      };
      const wrapSel = (before, after, fallback) => {
        const s = area.selectionStart, e = area.selectionEnd;
        const sel = area.value.slice(s, e) || fallback;
        area.setRangeText(before + sel + after, s, e, 'end'); area.focus(); render();
      };
      edRow(b,
        edBtn('Bold', () => wrapSel('**', '**', 'bold text')),
        edBtn('Italic', () => wrapSel('*', '*', 'italic text')),
        edBtn('Heading', () => wrapSel('\n## ', '\n', 'Heading')),
        edBtn('Link', () => wrapSel('[', '](https://example.com)', 'link text')),
        edBtn('Code', () => wrapSel('`', '`', 'code')),
        edBtn('List item', () => wrapSel('\n- ', '', 'item')),
        edBtn('Quote', () => wrapSel('\n> ', '\n', 'quote')));
      area.addEventListener('input', render);
      edDrop(b, '.md,.markdown,.txt', 'Drag and drop a .md file here to edit it.', async (f) => { area.value = await f.text(); render(); });
      edRow(b,
        edBtn('Download .md', () => download(new Blob([area.value], { type: 'text/markdown;charset=utf-8' }), 'document.md'), true),
        edBtn('Download HTML page', async () => {
          if (!markedLib) markedLib = await edLib('marked', ED_CDN.marked, 'marked');
          const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Document</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6}code{background:#eee;padding:.1em .3em;border-radius:4px}pre{background:#f4f4f4;padding:1rem;overflow:auto}</style></head><body>\n'
            + edSanitizeHtml(markedLib.parse(area.value)) + '\n</body></html>';
          download(new Blob([html], { type: 'text/html;charset=utf-8' }), 'document.html');
          out.textContent = 'Done — a standalone HTML page has downloaded. It opens in any browser, no internet needed.';
        }),
        copyBtn(() => area.value));
      b.append(out);
      area.value = '# My notes\n\nWrite **Markdown** here and watch the preview.\n\n- First point\n- Second point\n\n> A quote for good measure.\n';
      render();
    } },
  { id: 'csv-editor', cat: 'Editors & Viewers', name: 'CSV Editor', desc: 'Edit CSV data in a table — add or delete rows and columns, then export.', page: 'csv-editor', run: (b) => {
      const out = b8Out(b);
      const paste = b8Text(b, 'Paste CSV here (or open a file below)', 'Name,Marks,City\nAsha,92,Patna\nRavi,85,Gaya', 5);
      let rows = [['Name', 'Marks', 'City'], ['Asha', '92', 'Patna'], ['Ravi', '85', 'Gaya']];
      let fileName = 'data';
      const holder = el('div'); holder.style.overflowX = 'auto'; holder.style.marginTop = '.6rem';
      const render = () => {
        holder.textContent = '';
        const table = el('table'); table.style.borderCollapse = 'collapse';
        rows.forEach((row, r) => {
          const tr = el('tr');
          row.forEach((cell, c) => {
            const td = el('td'); td.style.border = '1px solid currentColor'; td.style.padding = '2px';
            const input = el('input', { type: 'text', value: String(cell == null ? '' : cell) });
            input.style.minWidth = '90px'; if (r === 0) input.style.fontWeight = 'bold';
            input.addEventListener('input', () => { rows[r][c] = input.value; });
            td.append(input); tr.append(td);
          });
          const del = el('td');
          del.append(edBtn('✕ row', () => { rows.splice(r, 1); render(); }));
          tr.append(del); table.append(tr);
        });
        holder.append(table);
        out.textContent = rows.length + ' row(s) × ' + (rows[0] ? rows[0].length : 0) + ' column(s). The first row is treated as headings.';
      };
      const loadText = (text, name) => {
        const parsed = edCsvParse(text, edDetectDelim(text));
        if (!parsed.length) { out.textContent = 'No rows found. Check the CSV and try again.'; return; }
        const width = Math.max(...parsed.map((r) => r.length));
        rows = parsed.map((r) => { while (r.length < width) r.push(''); return r; });
        if (name) fileName = edBase(name);
        render();
      };
      edRow(b,
        edBtn('Load pasted CSV', () => loadText(paste.value)),
        edBtn('Add row', () => { rows.push(new Array(rows[0] ? rows[0].length : 1).fill('')); render(); }),
        edBtn('Add column', () => { rows.forEach((r, i) => r.push(i === 0 ? 'New column' : '')); render(); }),
        edBtn('Delete last column', () => { if (rows[0] && rows[0].length > 1) rows.forEach((r) => r.pop()); render(); }),
        edBtn('Download CSV', () => { download(new Blob([edCsvStringify(rows, ',')], { type: 'text/csv;charset=utf-8' }), fileName + '.csv'); out.textContent = 'Done — your CSV has downloaded and opens in Excel or Google Sheets.'; }, true));
      edDrop(b, '.csv,.tsv,.txt', 'Drag and drop a CSV file here to edit it.', async (f) => loadText(await f.text(), f.name));
      b.append(holder, out);
      render();
    } },
  { id: 'json-editor', cat: 'Editors & Viewers', name: 'JSON Editor', desc: 'Validate, format, explore as a tree and edit JSON values, then download.', page: 'json-editor', run: (b) => {
      const out = b8Out(b);
      const area = b8Text(b, 'JSON', '{\n  "name": "Asha",\n  "marks": [92, 85, 78]\n}', 12);
      area.style.fontFamily = 'monospace'; area.setAttribute('spellcheck', 'false');
      const tree = edViewerBox(b);
      const parse = () => JSON.parse(area.value);
      const renderTree = () => {
        tree.textContent = '';
        let data;
        try { data = parse(); } catch (e) { tree.append(el('p', {}, 'Fix the JSON above to see the tree view.')); return; }
        const build = (value, path) => {
          if (value && typeof value === 'object') {
            const details = el('details'); details.open = path.length < 2;
            const keys = Array.isArray(value) ? value.map((_, i) => i) : Object.keys(value);
            details.append(el('summary', {}, (Array.isArray(value) ? 'Array' : 'Object') + ' · ' + keys.length + ' item(s)'));
            const ul = el('ul');
            for (const k of keys) {
              const li = el('li');
              li.append(el('strong', {}, String(k) + ': '), build(value[k], [...path, k]));
              ul.append(li);
            }
            details.append(ul);
            return details;
          }
          const span = el('span', {}, JSON.stringify(value) + ' ');
          const edit = edBtn('Edit', () => {
            const next = prompt('New value for ' + path.join('.') + ' (use quotes for text, e.g. "hello"):', JSON.stringify(value));
            if (next == null) return;
            try {
              const root = parse(); let node = root;
              for (let i = 0; i < path.length - 1; i++) node = node[path[i]];
              node[path[path.length - 1]] = JSON.parse(next);
              area.value = JSON.stringify(root, null, 2); validate();
            } catch (e) { out.textContent = 'That value is not valid JSON. Text needs double quotes, numbers do not.'; }
          });
          edit.style.padding = '.1rem .4rem';
          span.append(edit);
          return span;
        };
        tree.append(build(data, []));
      };
      const validate = () => {
        try {
          const data = parse();
          const kind = Array.isArray(data) ? 'an array with ' + data.length + ' item(s)' : data && typeof data === 'object' ? 'an object with ' + Object.keys(data).length + ' key(s)' : 'a single ' + typeof data + ' value';
          out.textContent = 'Valid JSON — ' + kind + '.';
          renderTree();
          return data;
        } catch (e) {
          out.textContent = 'Invalid JSON: ' + e.message + ' Common causes: single quotes, trailing commas, or unquoted keys.';
          renderTree();
          return null;
        }
      };
      area.addEventListener('input', validate);
      edDrop(b, '.json,.txt', 'Drag and drop a JSON file here.', async (f) => { area.value = await f.text(); validate(); });
      edRow(b,
        edBtn('Validate', validate),
        edBtn('Format (pretty)', () => { const d = validate(); if (d !== null) { area.value = JSON.stringify(d, null, 2); validate(); } }),
        edBtn('Minify', () => { const d = validate(); if (d !== null) { area.value = JSON.stringify(d); validate(); } }),
        edBtn('Sort keys A–Z', () => { const d = validate(); if (d !== null) { area.value = JSON.stringify(edSortKeys(d), null, 2); validate(); } }),
        edBtn('Download JSON', () => { if (validate() !== null) download(new Blob([area.value], { type: 'application/json;charset=utf-8' }), 'data.json'); }, true),
        copyBtn(() => area.value));
      b.append(out);
      area.value = '{\n  "name": "Asha",\n  "city": "Patna",\n  "marks": [92, 85, 78],\n  "passed": true\n}';
      validate();
    } },
  { id: 'audio-trimmer', cat: 'Editors & Viewers', name: 'Audio Trimmer', desc: 'Trim MP3/WAV/OGG audio with a waveform and export a clean WAV file.', page: 'audio-trimmer', run: (b) => {
      const out = b8Out(b); out.textContent = 'Open an audio file to see its waveform and choose the part to keep.';
      const canvas = el('canvas', { width: 860, height: 140 });
      canvas.style.maxWidth = '100%'; canvas.style.height = 'auto'; canvas.style.border = '1px solid currentColor'; canvas.style.borderRadius = '8px';
      const startIn = b5Field(b, 'Start (seconds)', { type: 'number', value: '0', min: '0', step: '0.1' });
      const endIn = b5Field(b, 'End (seconds)', { type: 'number', value: '0', min: '0', step: '0.1' });
      const fadeIn = el('input', { type: 'checkbox' }); const fadeOut = el('input', { type: 'checkbox' });
      let buffer = null, fileName = 'audio', playing = null;
      const drawWave = () => {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (!buffer) return;
        const data = buffer.getChannelData(0);
        const per = Math.floor(data.length / canvas.width);
        const s = num(startIn.value), e = num(endIn.value, buffer.duration);
        for (let x = 0; x < canvas.width; x++) {
          let peak = 0;
          for (let i = 0; i < per; i += Math.max(1, Math.floor(per / 50))) peak = Math.max(peak, Math.abs(data[x * per + i] || 0));
          const t = x / canvas.width * buffer.duration;
          ctx.fillStyle = (t >= s && t <= e) ? '#0f6f8f' : '#9aa5a8';
          const h = Math.max(2, peak * canvas.height);
          ctx.fillRect(x, (canvas.height - h) / 2, 1, h);
        }
      };
      const clampTimes = () => {
        if (!buffer) return;
        let s = Math.max(0, Math.min(num(startIn.value), buffer.duration));
        let e = Math.max(0, Math.min(num(endIn.value, buffer.duration), buffer.duration));
        if (e <= s) e = Math.min(buffer.duration, s + 0.1);
        startIn.value = s.toFixed(1); endIn.value = e.toFixed(1);
        drawWave();
        out.textContent = 'Keeping ' + edTime(s) + ' to ' + edTime(e) + ' (' + (e - s).toFixed(1) + ' seconds of ' + edTime(buffer.duration) + '). Click the waveform to set the start, Shift-click to set the end.';
      };
      canvas.addEventListener('click', (ev) => {
        if (!buffer) return;
        const r = canvas.getBoundingClientRect();
        const t = (ev.clientX - r.left) / r.width * buffer.duration;
        if (ev.shiftKey) endIn.value = t.toFixed(1); else startIn.value = t.toFixed(1);
        clampTimes();
      });
      b6Listen([startIn, endIn], clampTimes);
      edDrop(b, 'audio/*,.mp3,.wav,.ogg,.m4a,.flac', 'Drag and drop an audio file here to trim it.', async (f) => {
        try {
          out.textContent = 'Decoding audio…';
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          buffer = await ctx.decodeAudioData(await f.arrayBuffer());
          fileName = edBase(f.name);
          startIn.value = '0'; endIn.value = buffer.duration.toFixed(1);
          clampTimes();
        } catch (e) { out.textContent = 'This browser could not decode that audio file. MP3, WAV and OGG work in most browsers; some M4A/FLAC files may not.'; }
      });
      const fadeRow = el('p');
      fadeRow.append(fadeIn, el('span', {}, ' Fade in (0.5s)   '), fadeOut, el('span', {}, ' Fade out (0.5s)'));
      edRow(b,
        edBtn('▶ Play selection', () => {
          if (!buffer) { out.textContent = 'Open an audio file first.'; return; }
          if (playing) { try { playing.stop(); } catch (e) {} playing = null; }
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(ctx.destination);
          src.start(0, num(startIn.value), Math.max(0.1, num(endIn.value) - num(startIn.value)));
          playing = src;
        }),
        edBtn('Stop', () => { if (playing) { try { playing.stop(); } catch (e) {} playing = null; } }),
        edBtn('Download trimmed WAV', () => {
          if (!buffer) { out.textContent = 'Open an audio file first.'; return; }
          const channels = [];
          for (let ch = 0; ch < buffer.numberOfChannels; ch++) channels.push(buffer.getChannelData(ch));
          download(edWavBlob(channels, buffer.sampleRate, num(startIn.value), num(endIn.value), fadeIn.checked, fadeOut.checked), fileName + '-trimmed.wav');
          out.textContent = 'Done — your trimmed WAV has downloaded. WAV is uncompressed, so the file may be larger than the original MP3; that keeps the quality exact.';
        }, true));
      b.append(canvas, fadeRow, out);
    } },
  { id: 'video-trimmer', cat: 'Editors & Viewers', name: 'Video Trimmer', desc: 'Cut the start and end off a video in your browser and download the clip.', page: 'video-trimmer', run: (b) => {
      const out = b8Out(b);
      out.textContent = 'Open a video, choose start and end times, then export. Export plays the clip once while recording it, so a 30-second clip takes about 30 seconds — keep this tab in front.';
      const video = el('video', { controls: '' }); video.style.maxWidth = '100%'; video.style.borderRadius = '8px';
      const startIn = b5Field(b, 'Start (seconds)', { type: 'number', value: '0', min: '0', step: '0.1' });
      const endIn = b5Field(b, 'End (seconds)', { type: 'number', value: '0', min: '0', step: '0.1' });
      let fileName = 'video', stopAt = null;
      video.addEventListener('loadedmetadata', () => {
        endIn.value = video.duration.toFixed(1);
        out.textContent = 'Video open: ' + edTime(video.duration) + ' long (' + video.videoWidth + '×' + video.videoHeight + '). Set the start and end, preview, then export.';
      });
      video.addEventListener('timeupdate', () => {
        if (stopAt != null && video.currentTime >= stopAt) { video.pause(); stopAt = null; }
      });
      edDrop(b, 'video/*,.mp4,.webm,.mov', 'Drag and drop a video here to trim it.', (f) => {
        if (f.size > 300 * 1048576) out.textContent = 'That video is ' + edSize(f.size) + ' — very large files may run out of memory in the browser. A shorter or smaller clip works best.';
        fileName = edBase(f.name);
        video.src = URL.createObjectURL(f);
      });
      edRow(b,
        edBtn('Use current time as start', () => { startIn.value = video.currentTime.toFixed(1); }),
        edBtn('Use current time as end', () => { endIn.value = video.currentTime.toFixed(1); }),
        edBtn('▶ Preview selection', () => {
          video.currentTime = num(startIn.value); stopAt = num(endIn.value); video.play();
        }),
        edBtn('Save frame as PNG', () => {
          if (!video.videoWidth) { out.textContent = 'Open a video first.'; return; }
          const c = el('canvas', { width: video.videoWidth, height: video.videoHeight });
          c.getContext('2d').drawImage(video, 0, 0);
          c.toBlob((blob) => { if (blob) download(blob, fileName + '-frame.png'); }, 'image/png');
          out.textContent = 'Done — the current frame has downloaded as a PNG.';
        }),
        edBtn('Export trimmed clip (WebM)', async () => {
          if (!video.videoWidth) { out.textContent = 'Open a video first.'; return; }
          const capture = video.captureStream || video.mozCaptureStream;
          if (!capture || typeof MediaRecorder === 'undefined') {
            out.textContent = 'This browser cannot record video clips (try Chrome or Edge on desktop/Android). You can still preview the selection and save frames here.';
            return;
          }
          const s = Math.max(0, num(startIn.value)), e = Math.min(video.duration || 0, num(endIn.value));
          if (e <= s) { out.textContent = 'The end time must be after the start time.'; return; }
          try {
            const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
            const stream = capture.call(video);
            const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 5000000 } : undefined);
            const chunks = [];
            rec.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
            const done = new Promise((res) => { rec.onstop = res; });
            video.pause(); video.currentTime = s;
            await new Promise((res) => { video.onseeked = res; setTimeout(res, 1500); });
            out.textContent = 'Recording your clip… keep this tab visible until it finishes (' + (e - s).toFixed(0) + ' seconds).';
            rec.start(250);
            stopAt = null;
            await video.play();
            await new Promise((res) => {
              const check = setInterval(() => {
                out.textContent = 'Recording… ' + Math.max(0, e - video.currentTime).toFixed(0) + ' second(s) left. Keep this tab in front.';
                if (video.currentTime >= e || video.ended) { clearInterval(check); res(); }
              }, 250);
            });
            video.pause(); rec.stop(); await done;
            download(new Blob(chunks, { type: 'video/webm' }), fileName + '-trimmed.webm');
            out.textContent = 'Done — your trimmed clip has downloaded as WebM (plays in browsers, VLC and most editors; WhatsApp/Instagram may prefer MP4, which needs a converter). Quality is close to the original but re-recorded, not a bit-exact cut.';
          } catch (err) { out.textContent = 'Export failed: ' + err.message; }
        }, true));
      b.append(video, out);
    } },
  { id: 'docx-viewer-editor', cat: 'Editors & Viewers', name: 'DOCX Viewer & Editor', desc: 'Open a Word .docx, edit the text with basic formatting, export HTML or text.', page: 'docx-viewer-editor', run: (b) => {
      const out = b8Out(b);
      out.textContent = 'Open a .docx file. This is a light editor for reading and fixing text — not a full replacement for Microsoft Word.';
      const doc = edViewerBox(b); doc.contentEditable = 'true'; doc.style.minHeight = '220px';
      doc.innerHTML = '<p style="opacity:.6">Your document will appear here. You can click and type to edit it.</p>';
      let fileName = 'document';
      const cmd = (c, v) => () => { document.execCommand(c, false, v || null); doc.focus(); };
      edRow(b,
        edBtn('Bold', cmd('bold')), edBtn('Italic', cmd('italic')), edBtn('Underline', cmd('underline')),
        edBtn('Heading', cmd('formatBlock', 'H2')), edBtn('Normal text', cmd('formatBlock', 'P')),
        edBtn('Bullet list', cmd('insertUnorderedList')), edBtn('Numbered list', cmd('insertOrderedList')));
      edDrop(b, '.docx', 'Drag and drop a Word .docx file here.', async (f) => {
        try {
          out.textContent = 'Opening document…';
          const r = await edDocxHtml(f);
          doc.innerHTML = r.html || '<p>(No readable text found in this document.)</p>';
          fileName = edBase(f.name);
          const words = doc.textContent.trim() ? doc.textContent.trim().split(/\s+/).length : 0;
          out.textContent = 'Document open: about ' + words + ' word(s). Headings, bold, lists and tables are kept; exact fonts, page layout, headers/footers and images may differ from Word.' + (r.warnings ? ' ' + r.warnings + ' part(s) could not be converted exactly.' : '');
        } catch (e) { out.textContent = 'Could not open this file: ' + e.message + ' Old .doc files and password-protected documents are not supported.'; }
      });
      edRow(b,
        edBtn('Download as HTML', () => {
          const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>' + edEsc(fileName) + '</title><style>body{font-family:Georgia,serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.3rem .6rem}</style></head><body>\n' + doc.innerHTML + '\n</body></html>';
          download(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName + '.html');
          out.textContent = 'Done — HTML downloaded. It opens in any browser and can be pasted into Word or Google Docs.';
        }, true),
        edBtn('Download as plain text', () => {
          download(new Blob([doc.innerText], { type: 'text/plain;charset=utf-8' }), fileName + '.txt');
          out.textContent = 'Done — plain text downloaded (formatting removed).';
        }),
        copyBtn(() => doc.innerText));
      b.append(out);
    } },
  { id: 'spreadsheet-editor', cat: 'Editors & Viewers', name: 'Spreadsheet Viewer & Editor', desc: 'Open Excel/CSV sheets, edit cells, add rows, export XLSX or CSV.', page: 'spreadsheet-editor', run: (b) => {
      const out = b8Out(b);
      out.textContent = 'Open an .xlsx, .xls, .ods or .csv file, edit the cells, then export. Values are edited directly — formulas are shown as their last calculated values and are not recalculated.';
      const sheetSel = b5Select(b, 'Sheet', [['', '(open a file first)']]);
      const holder = el('div'); holder.style.overflowX = 'auto'; holder.style.marginTop = '.6rem'; holder.style.maxHeight = '60vh'; holder.style.overflowY = 'auto';
      let XLSX = null, wb = null, rows = [], fileName = 'spreadsheet';
      const MAXR = 200, MAXC = 30;
      const render = () => {
        holder.textContent = '';
        if (!rows.length) return;
        const table = el('table'); table.style.borderCollapse = 'collapse';
        const showR = Math.min(rows.length, MAXR);
        for (let r = 0; r < showR; r++) {
          const tr = el('tr');
          const showC = Math.min(rows[r].length, MAXC);
          for (let c = 0; c < showC; c++) {
            const td = el('td'); td.style.border = '1px solid currentColor'; td.style.padding = '2px';
            const input = el('input', { type: 'text', value: String(rows[r][c] == null ? '' : rows[r][c]) });
            input.style.minWidth = '90px'; if (r === 0) input.style.fontWeight = 'bold';
            input.addEventListener('input', () => { rows[r][c] = input.value; });
            td.append(input); tr.append(td);
          }
          table.append(tr);
        }
        holder.append(table);
        out.textContent = rows.length + ' row(s) × ' + (rows[0] ? rows[0].length : 0) + ' column(s)'
          + (rows.length > MAXR || (rows[0] && rows[0].length > MAXC) ? ' — showing the first ' + MAXR + ' rows and ' + MAXC + ' columns for editing; the rest is kept unchanged on export.' : '.')
          + ' Numbers you type are saved as numbers when they look numeric.';
      };
      const loadSheet = () => {
        if (!wb) return;
        rows = edSheetRows(XLSX, wb, sheetSel.value);
        const width = Math.max(1, ...rows.map((r) => r.length));
        rows = rows.map((r) => { while (r.length < width) r.push(''); return r; });
        if (!rows.length) rows = [['']];
        render();
      };
      sheetSel.addEventListener('change', loadSheet);
      edDrop(b, '.xlsx,.xls,.ods,.csv', 'Drag and drop a spreadsheet here.', async (f) => {
        try {
          out.textContent = 'Opening spreadsheet…';
          fileName = edBase(f.name);
          if (edExt(f.name) === 'csv') {
            XLSX = await edLib('XLSX', ED_CDN.xlsx, 'SheetJS');
            wb = XLSX.utils.book_new();
            const parsed = edCsvParse(await f.text(), edDetectDelim(await f.text()));
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(parsed), 'Sheet1');
          } else {
            const got = await edWorkbook(f); XLSX = got.XLSX; wb = got.wb;
          }
          sheetSel.textContent = '';
          for (const n of wb.SheetNames) sheetSel.append(el('option', { value: n }, n));
          loadSheet();
        } catch (e) { out.textContent = 'Could not open this spreadsheet: ' + e.message; }
      });
      const typedRows = () => rows.map((r) => r.map((v) => {
        const s = String(v == null ? '' : v).trim();
        return s !== '' && !isNaN(Number(s)) ? Number(s) : v;
      }));
      edRow(b,
        edBtn('Add row', () => { if (rows.length) { rows.push(new Array(rows[0].length).fill('')); render(); } }),
        edBtn('Add column', () => { rows.forEach((r, i) => r.push(i === 0 ? 'New column' : '')); render(); }),
        edBtn('Download XLSX', () => {
          if (!wb) { out.textContent = 'Open a spreadsheet first.'; return; }
          wb.Sheets[sheetSel.value] = XLSX.utils.aoa_to_sheet(typedRows());
          const data = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
          download(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName + '-edited.xlsx');
          out.textContent = 'Done — your edited workbook has downloaded. Other sheets are kept; the edited sheet now holds values instead of formulas.';
        }, true),
        edBtn('Download CSV (this sheet)', () => {
          if (!rows.length) { out.textContent = 'Open a spreadsheet first.'; return; }
          download(new Blob([edCsvStringify(rows, ',')], { type: 'text/csv;charset=utf-8' }), fileName + '-' + sheetSel.value + '.csv');
          out.textContent = 'Done — CSV downloaded.';
        }));
      b.append(holder, out);
    } },
  { id: 'presentation-viewer', cat: 'Editors & Viewers', name: 'Presentation Viewer', desc: 'Read PowerPoint .pptx slides as text with slide images, no PowerPoint needed.', page: 'presentation-viewer', run: (b) => {
      const out = b8Out(b);
      out.textContent = 'Open a .pptx file to read its slides. This shows slide text and pictures — exact layout, animations and transitions need PowerPoint.';
      const list = el('div'); const view = edViewerBox(b); view.hidden = true;
      let slides = [], fileName = 'presentation';
      edDrop(b, '.pptx', 'Drag and drop a PowerPoint .pptx file here.', async (f) => {
        try {
          out.textContent = 'Opening presentation…';
          const got = await edPptxSlides(f);
          slides = got.slides; fileName = edBase(f.name);
          list.textContent = ''; view.hidden = false;
          const show = (i) => {
            view.textContent = '';
            view.append(el('h3', {}, 'Slide ' + (i + 1) + ' of ' + slides.length));
            if (slides[i].length) for (const p of slides[i]) view.append(el('p', {}, p));
            else view.append(el('p', {}, '(No text on this slide — it may be a picture-only slide.)'));
          };
          slides.forEach((paras, i) => {
            const btn = edBtn('Slide ' + (i + 1) + (paras[0] ? ': ' + paras[0].slice(0, 40) : ''), () => show(i));
            btn.style.display = 'block'; btn.style.margin = '.3rem 0'; btn.style.textAlign = 'left';
            list.append(btn);
          });
          show(0);
          if (got.media.length) {
            view.append(el('h3', {}, 'Pictures inside the presentation (' + got.media.length + ')'));
            for (const name of got.media.slice(0, 30)) {
              const blob = await got.zip.file(name).async('blob');
              const img = el('img', { alt: name, src: URL.createObjectURL(blob) });
              img.style.maxWidth = '220px'; img.style.margin = '.3rem'; img.style.borderRadius = '6px';
              view.append(img);
            }
          }
          out.textContent = 'Presentation open: ' + slides.length + ' slide(s), ' + got.media.length + ' picture(s). Click a slide on the list to read it.';
        } catch (e) { out.textContent = 'Could not open this file: ' + e.message; }
      });
      edRow(b, edBtn('Download all slide text (.txt)', () => {
        if (!slides.length) { out.textContent = 'Open a presentation first.'; return; }
        const text = slides.map((paras, i) => '--- Slide ' + (i + 1) + ' ---\n' + paras.join('\n')).join('\n\n');
        download(new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName + '-slides.txt');
        out.textContent = 'Done — slide text downloaded, handy for notes and revision.';
      }, true));
      b.append(list, view, out);
    } },
  { id: 'archive-explorer', cat: 'Editors & Viewers', name: 'Archive Explorer (ZIP)', desc: 'List, preview and extract files inside a ZIP archive without unzipping software.', page: 'archive-explorer', run: (b) => {
      const out = b8Out(b);
      out.textContent = 'Open a ZIP file to see what is inside. Files are read on this device — nothing is uploaded.';
      const search = b5Field(b, 'Search inside archive', { type: 'text', placeholder: 'Type part of a file name…' });
      const list = el('div'); const preview = edViewerBox(b); preview.hidden = true;
      let zip = null, names = [];
      const renderList = () => {
        list.textContent = '';
        const q = search.value.trim().toLowerCase();
        const shown = names.filter((n) => !q || n.toLowerCase().includes(q));
        for (const name of shown.slice(0, 500)) {
          const row = el('div');
          row.style.display = 'flex'; row.style.gap = '.5rem'; row.style.flexWrap = 'wrap';
          row.style.alignItems = 'center'; row.style.margin = '.35rem 0';
          const entry = zip.files[name];
          const size = entry._data && entry._data.uncompressedSize ? ' (' + edSize(entry._data.uncompressedSize) + ')' : '';
          row.append(el('span', {}, name + size),
            edBtn('Preview', async () => {
              preview.hidden = false; preview.textContent = 'Loading preview…';
              try {
                const ext = edExt(name);
                if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
                  const blob = await entry.async('blob');
                  preview.textContent = '';
                  const img = el('img', { alt: name, src: URL.createObjectURL(blob) });
                  img.style.maxWidth = '100%'; preview.append(img);
                } else if (['txt', 'md', 'csv', 'json', 'xml', 'html', 'js', 'css', 'log'].includes(ext)) {
                  const text = await entry.async('string');
                  preview.textContent = '';
                  const pre = el('pre', {}, text.slice(0, 100000));
                  pre.style.whiteSpace = 'pre-wrap'; pre.style.wordBreak = 'break-word';
                  preview.append(pre);
                } else {
                  preview.textContent = 'No preview for .' + ext + ' files — download it and open it with the Universal File Opener instead.';
                }
                out.textContent = 'Previewing ' + name + '.';
              } catch (e) { preview.textContent = 'Could not preview this file: ' + e.message; }
            }),
            edBtn('Download', async () => {
              const blob = await entry.async('blob');
              download(blob, name.split('/').pop());
              out.textContent = 'Done — ' + name.split('/').pop() + ' has downloaded.';
            }));
          list.append(row);
        }
        if (shown.length > 500) list.append(el('p', {}, 'Showing 500 of ' + shown.length + ' files — search to narrow the list.'));
        if (zip) out.textContent = names.length + ' file(s) in this archive' + (q ? ', ' + shown.length + ' matching your search.' : '.') + ' Preview text and images, or download files one by one (browsers block bulk downloads from a page).';
      };
      search.addEventListener('input', renderList);
      edDrop(b, '.zip,application/zip', 'Drag and drop a ZIP file here.', async (f) => {
        try {
          out.textContent = 'Reading archive…';
          const JSZip = await edLib('JSZip', ED_CDN.jszip, 'JSZip');
          zip = await JSZip.loadAsync(f);
          names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
          preview.hidden = true;
          renderList();
          if (!names.length) out.textContent = 'This ZIP appears to be empty.';
        } catch (e) { out.textContent = 'Could not open this archive: ' + e.message + ' Password-protected ZIPs and .rar/.7z files are not supported.'; }
      });
      b.append(list, preview, out);
    } },
];
TOOLS.push(...EDITORS);
for (const t of EDITORS) SLUGS[t.id] = t.page;

// ---------- batch 10 tools ----------
// __PURE_START__
const b10Atbash = (s) => String(s).replace(/[a-z]/gi, (c) => {
  const base = c <= 'Z' ? 65 : 97;
  return String.fromCharCode(base + 25 - (c.charCodeAt(0) - base));
});
const b10Paragraphs = (s) => String(s).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
const b10Sentences = (s) => (String(s).match(/[^.!?\n]+[.!?]+["')\]]*\s*|[^.!?\n]+$/g) || []).map((x) => x.trim()).filter((x) => /[a-z0-9]/i.test(x));
function b10Summarize(text, count) {
  const sents = b10Sentences(text);
  if (sents.length <= count) return sents;
  const stop = new Set('the a an and or but of to in on for with as is are was were be been it its this that these those at by from not have has had will would can could should i you he she we they'.split(' '));
  const freq = {};
  for (const w of text.toLowerCase().match(/[a-z']+/g) || []) if (!stop.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1;
  const scored = sents.map((s, i) => {
    const words = s.toLowerCase().match(/[a-z']+/g) || [];
    let score = words.reduce((a, w) => a + (freq[w] || 0), 0) / Math.max(1, words.length);
    if (i === 0) score *= 1.25;
    return { s, i, score };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.i - b.i).map((x) => x.s);
}
const b10Telegram = (user, msg) => {
  const u = String(user).trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '').replace(/\/.*$/, '');
  if (!/^[A-Za-z0-9_]{5,32}$/.test(u)) return '';
  return 'https://t.me/' + u + (msg && String(msg).trim() ? '?text=' + encodeURIComponent(String(msg).trim()) : '');
};
function b10WordSearch(words, size, rng) {
  const rand = rng || Math.random;
  const grid = Array.from({ length: size }, () => Array(size).fill(''));
  const placed = [], failed = [];
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0]];
  for (const raw of words) {
    const w = String(raw).toUpperCase().replace(/[^A-Z]/g, '');
    if (!w || w.length > size) { if (w) failed.push(w); continue; }
    let done = false;
    for (let tries = 0; tries < 200 && !done; tries++) {
      const [dr, dc] = dirs[Math.floor(rand() * dirs.length)];
      const r = Math.floor(rand() * size), c = Math.floor(rand() * size);
      const er = r + dr * (w.length - 1), ec = c + dc * (w.length - 1);
      if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
      let ok = true;
      for (let i = 0; i < w.length; i++) { const cell = grid[r + dr * i][c + dc * i]; if (cell && cell !== w[i]) { ok = false; break; } }
      if (!ok) continue;
      for (let i = 0; i < w.length; i++) grid[r + dr * i][c + dc * i] = w[i];
      placed.push(w); done = true;
    }
    if (!done) failed.push(w);
  }
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++)
    if (!grid[r][c]) grid[r][c] = letters[Math.floor(rand() * 26)];
  return { grid: grid.map((row) => row.join(' ')), placed, failed };
}
const b10NoteFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const b10MixHex = (hexA, hexB, pctB) => {
  const pa = [1, 3, 5].map((i) => parseInt(hexA.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(hexB.slice(i, i + 2), 16));
  const t = Math.max(0, Math.min(100, pctB)) / 100;
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
function b10Brokerage(o) {
  const buyVal = o.buyPrice * o.qty, sellVal = o.sellPrice * o.qty;
  const turnover = buyVal + sellVal;
  const brokerage = Math.min(o.cap > 0 ? o.cap : Infinity, turnover * o.brokeragePct / 100);
  const stt = (o.intraday ? sellVal : turnover) * o.sttPct / 100;
  const exchange = turnover * o.exchangePct / 100;
  const sebi = turnover * 0.0001 / 100;
  const stamp = buyVal * o.stampPct / 100;
  const gst = (brokerage + exchange + sebi) * 0.18;
  const charges = brokerage + stt + exchange + sebi + stamp + gst;
  const gross = sellVal - buyVal;
  return { buyVal, sellVal, turnover, brokerage, stt, exchange, sebi, stamp, gst, charges, gross, net: gross - charges };
}
const b10StockAverage = (lots) => {
  let qty = 0, cost = 0;
  for (const [q, p] of lots) if (q > 0 && p >= 0) { qty += q; cost += q * p; }
  return { qty, cost, avg: qty ? cost / qty : 0 };
};
const b10AdvanceTax = (tax) => [0.15, 0.45, 0.75, 1].map((f, i, a) => ({
  cumulative: tax * f, instalment: tax * (f - (a[i - 1] || 0)),
}));
function b10CapitalGains(o) {
  const sale = o.sellPrice * o.qty, cost = o.buyPrice * o.qty;
  const gain = sale - cost - (o.expenses || 0);
  const taxable = gain > 0 ? Math.max(0, gain - (o.exemption || 0)) : gain;
  const tax = gain > 0 ? taxable * o.ratePct / 100 : 0;
  return { sale, cost, gain, taxable, tax, net: gain - tax };
}
function b10RentVsBuy(o) {
  const r = o.loanRate / 1200, n = o.years * 12;
  const emi = r === 0 ? o.loan / n : o.loan * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
  let balance = o.loan, interest = 0;
  for (let m = 0; m < n; m++) { const i = balance * r; interest += i; balance = Math.max(0, balance - (emi - i)); }
  const homeValue = o.price * Math.pow(1 + o.appreciation / 100, o.years);
  const buyCost = o.down + o.buyingCosts + emi * n + o.maintenanceYearly * o.years - (homeValue - balance);
  let rentTotal = 0, rent = o.monthlyRent;
  for (let y = 0; y < o.years; y++) { rentTotal += rent * 12; rent *= 1 + o.rentHike / 100; }
  return { emi, interest, balance, homeValue, buyCost, rentTotal, diff: rentTotal - buyCost };
}
const b10RentalYield = (price, monthlyRent, yearlyCosts) => {
  const gross = monthlyRent * 12;
  return { gross, net: gross - yearlyCosts, grossPct: price ? gross / price * 100 : 0, netPct: price ? (gross - yearlyCosts) / price * 100 : 0, paybackYears: gross - yearlyCosts > 0 ? price / (gross - yearlyCosts) : Infinity };
};
const b10Protein = (kg, activity) => ({ low: kg * activity, high: kg * activity * 1.25 });
function b10Macros(calories, proteinG, fatPct) {
  const fatG = calories * fatPct / 100 / 9;
  const carbCal = calories - proteinG * 4 - fatG * 9;
  return { proteinG, fatG, carbG: Math.max(0, carbCal / 4), carbCal };
}
const b10Hreflang = (rows, xDefault) => rows.filter(([l, u]) => l.trim() && u.trim())
  .map(([l, u]) => '<link rel="alternate" hreflang="' + l.trim() + '" href="' + u.trim() + '" />')
  .concat(xDefault && xDefault.trim() ? ['<link rel="alternate" hreflang="x-default" href="' + xDefault.trim() + '" />'] : [])
  .join('\n');
const b10BreathPhase = (elapsed, pattern) => {
  const cycle = pattern.reduce((a, b) => a + b, 0);
  let t = elapsed % cycle;
  const names = ['Breathe in', 'Hold', 'Breathe out', 'Hold'];
  for (let i = 0; i < pattern.length; i++) {
    if (t < pattern[i]) return { name: names[i], remaining: Math.ceil(pattern[i] - t), cycle: Math.floor(elapsed / cycle) + 1 };
    t -= pattern[i];
  }
  return { name: names[0], remaining: pattern[0], cycle: 1 };
};
// __PURE_END__

const b10QrTool = (b, fields, build, okMsg) => {
  const inputs = fields.map(([label, attrs]) => b5Field(b, label, attrs));
  const out = el('output', {}, 'Fill in the details, then generate your QR code.');
  const img = el('img', { class: 'preview', alt: 'QR code' }); img.style.maxWidth = '100%';
  b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
    const payload = build(inputs.map((i) => i.value.trim()));
    if (!payload) { out.textContent = 'Please check the details above — something needed is missing or not in the right format.'; return; }
    b8Qr(b, payload, out, img, okMsg);
  } }, 'Generate QR code'), out, img);
};

const BATCH10 = [
  { id: 'label-maker', cat: 'Creator', name: 'Label Maker', desc: 'Design printable name and address labels — a full sheet as PNG.', page: 'label-maker', run: (b) => {
      const line1 = b5Field(b, 'First line (name)', { type: 'text', value: 'Asha Sharma' });
      const line2 = b5Field(b, 'Second line', { type: 'text', value: 'Flat 4B, MG Road' });
      const line3 = b5Field(b, 'Third line', { type: 'text', value: 'Pune 411001 · 98765 43210' });
      const cols = b5Select(b, 'Labels per row', [['2', '2 per row'], ['3', '3 per row'], ['4', '4 per row']], '3');
      const rows = b5Select(b, 'Rows on the sheet', [['4', '4 rows'], ['6', '6 rows'], ['8', '8 rows']], '6');
      const colour = b5Field(b, 'Border colour', { type: 'color', value: '#0f5257' });
      const canvas = b9CardCanvas(b, 1240, 1754);
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1240, 1754);
        const C = +cols.value, R = +rows.value, mx = 60, my = 60, gap = 24;
        const w = (1240 - mx * 2 - gap * (C - 1)) / C, h = (1754 - my * 2 - gap * (R - 1)) / R;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          const x = mx + c * (w + gap), y = my + r * (h + gap);
          ctx.strokeStyle = colour.value; ctx.lineWidth = 4;
          ctx.strokeRect(x, y, w, h);
          ctx.fillStyle = '#111111'; ctx.textAlign = 'center';
          ctx.font = 'bold ' + Math.min(44, w / 9) + 'px sans-serif';
          ctx.fillText(line1.value, x + w / 2, y + h * 0.38, w - 24);
          ctx.font = Math.min(34, w / 11) + 'px sans-serif';
          ctx.fillText(line2.value, x + w / 2, y + h * 0.6, w - 24);
          ctx.fillText(line3.value, x + w / 2, y + h * 0.8, w - 24);
        }
      };
      b6Listen([line1, line2, line3, cols, rows, colour], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => b9DownloadCanvas(canvas, 'labels-sheet.png') }, 'Download label sheet (PNG)'));
      draw();
    } },
  { id: 'telegram-link-generator', cat: 'Business', name: 'Telegram Link Generator', desc: 'Make a t.me link with a pre-filled message for your channel or shop.', page: 'telegram-link-generator', run: (b) => {
      const user = b5Field(b, 'Telegram username (without @)', { type: 'text', placeholder: 'e.g. yourshop' });
      const msg = b8Text(b, 'Pre-filled message (optional)', 'Hello, I want to know more about…', 3);
      const out = b8Out(b);
      const render = () => {
        const link = b10Telegram(user.value, msg.value);
        out.textContent = link
          ? 'Your Telegram link:\n' + link + '\n\nShare it on your website, Instagram bio or visiting card. It opens Telegram with your message ready to send.'
          : 'Enter a valid username: 5–32 letters, numbers or underscores, exactly as it appears in Telegram settings.';
      };
      b6Listen([user, msg], render);
      b.append(copyBtn(() => b10Telegram(user.value, msg.value)));
      render();
    } },
  { id: 'word-search-generator', cat: 'Education', name: 'Word Search Generator', desc: 'Create a printable word search puzzle from your own word list.', page: 'word-search-generator', run: (b) => {
      const words = b8Text(b, 'Words (one per line or comma separated)', 'APPLE\nBANANA\nMANGO\nORANGE\nGRAPES', 6);
      words.value = 'APPLE\nBANANA\nMANGO\nORANGE\nGRAPES\nPAPAYA';
      const size = b5Select(b, 'Grid size', [['10', '10 × 10 (easy)'], ['12', '12 × 12'], ['15', '15 × 15 (hard)']], '12');
      const out = b8Out(b);
      const make = () => {
        const list = words.value.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
        if (!list.length) { out.textContent = 'Type at least one word above.'; return; }
        const res = b10WordSearch(list, +size.value);
        out.textContent = res.grid.join('\n') + '\n\nFind these words: ' + res.placed.join(', ')
          + (res.failed.length ? '\nCould not fit (too long or no space): ' + res.failed.join(', ') + ' — try a bigger grid.' : '')
          + '\n\nWords run across, down, diagonally or backwards. Copy and print, or screenshot the puzzle.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: make }, 'Generate puzzle'),
        copyBtn(() => out.textContent));
      make();
    } },
  { id: 'memory-game', cat: 'Games', name: 'Memory Game', desc: 'Flip the cards and match the pairs in as few moves as you can.', page: 'memory-game', run: (b) => {
      const level = b5Select(b, 'Difficulty', [['6', 'Easy — 6 pairs'], ['8', 'Medium — 8 pairs'], ['12', 'Hard — 12 pairs']], '8');
      const board = el('div'); board.style.display = 'flex'; board.style.flexWrap = 'wrap'; board.style.gap = '.5rem'; board.style.marginTop = '.6rem';
      const out = b8Out(b);
      let open = [], moves = 0, matched = 0, lock = false, start = 0;
      const startGame = () => {
        const symbols = ['🍎', '🚗', '🎸', '⚽', '🌙', '🐶', '🍕', '✈️', '🎲', '🌻', '🚀', '🎁'].slice(0, +level.value);
        const deck = [...symbols, ...symbols];
        for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        board.textContent = ''; open = []; moves = 0; matched = 0; lock = false; start = Date.now();
        out.textContent = 'Find all ' + symbols.length + ' pairs. Tap two cards at a time.';
        for (const sym of deck) {
          const card = el('button', { type: 'button' }, '❓');
          card.style.fontSize = '1.6rem'; card.style.width = '3.4rem'; card.style.height = '3.4rem';
          card.dataset.sym = sym;
          card.onclick = () => {
            if (lock || card.disabled || open.includes(card)) return;
            card.textContent = sym; open.push(card);
            if (open.length < 2) return;
            moves++;
            if (open[0].dataset.sym === open[1].dataset.sym) {
              open.forEach((c) => { c.disabled = true; }); matched++; open = [];
              out.textContent = matched === symbols.length
                ? 'You win! All ' + symbols.length + ' pairs in ' + moves + ' moves and ' + Math.round((Date.now() - start) / 1000) + ' seconds. Press New game to play again.'
                : matched + ' of ' + symbols.length + ' pairs found · ' + moves + ' moves.';
            } else {
              lock = true;
              setTimeout(() => { open.forEach((c) => { c.textContent = '❓'; }); open = []; lock = false; }, 750);
              out.textContent = matched + ' of ' + symbols.length + ' pairs found · ' + moves + ' moves.';
            }
          };
          board.append(card);
        }
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: startGame }, 'New game'), board, out);
      level.addEventListener('change', startGame);
      startGame();
    } },
  { id: 'piano-keyboard', cat: 'Creator', name: 'Piano Keyboard', desc: 'Play a two-octave piano in your browser — tap keys or use your keyboard.', page: 'piano-keyboard', run: (b) => {
      const out = el('output', {}, 'Tap a key, or play with computer keys A W S E D F T G Y H U J K like a piano row.');
      const wrap = el('div'); wrap.style.position = 'relative'; wrap.style.display = 'flex'; wrap.style.marginTop = '.6rem'; wrap.style.userSelect = 'none';
      let ctx = null;
      const play = (midi, name) => {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = 'triangle'; osc.frequency.value = b10NoteFreq(midi);
        gain.gain.setValueAtTime(0.35, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.4);
        osc.connect(gain).connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 1.45);
        out.textContent = 'Playing ' + name + ' (' + Math.round(b10NoteFreq(midi)) + ' Hz).';
      };
      const whites = [['C', 60], ['D', 62], ['E', 64], ['F', 65], ['G', 67], ['A', 69], ['B', 71], ['C', 72], ['D', 74], ['E', 76], ['F', 77], ['G', 79], ['A', 81], ['B', 83], ['C', 84]];
      const blacks = { 0: ['C#', 61], 1: ['D#', 63], 3: ['F#', 66], 4: ['G#', 68], 5: ['A#', 70], 7: ['C#', 73], 8: ['D#', 75], 10: ['F#', 78], 11: ['G#', 80], 12: ['A#', 82] };
      const keyMap = {};
      const whiteKeys = 'awsedftgyhujkolp';
      whites.forEach(([name, midi], i) => {
        const key = el('button', { type: 'button', 'aria-label': name }, name);
        key.style.flex = '1'; key.style.height = '9rem'; key.style.background = '#fff'; key.style.color = '#111';
        key.style.border = '1px solid #999'; key.style.borderRadius = '0 0 6px 6px'; key.style.alignSelf = 'flex-end';
        key.addEventListener('pointerdown', () => play(midi, name));
        wrap.append(key);
        if (whiteKeys[i]) keyMap[whiteKeys[i]] = [midi, name];
        if (blacks[i]) {
          const [bn, bm] = blacks[i];
          const bk = el('button', { type: 'button', 'aria-label': bn }, '');
          bk.style.position = 'absolute'; bk.style.top = '0'; bk.style.height = '5.6rem'; bk.style.width = '4.2%';
          bk.style.left = 'calc(' + ((i + 1) / whites.length * 100) + '% - 2.1%)';
          bk.style.background = '#111'; bk.style.borderRadius = '0 0 5px 5px'; bk.style.zIndex = '2';
          bk.addEventListener('pointerdown', (e) => { e.stopPropagation(); play(bm, bn); });
          wrap.append(bk);
        }
      });
      const onKey = (e) => { const hit = keyMap[e.key.toLowerCase()]; if (hit && !e.metaKey && !e.ctrlKey) play(hit[0], hit[1]); };
      document.addEventListener('keydown', onKey);
      b.append(wrap, out);
    } },
  { id: 'color-mixer', cat: 'Creator', name: 'Colour Mixer', desc: 'Mix two colours in any proportion and copy the resulting hex code.', page: 'color-mixer', run: (b) => {
      const a = b5Field(b, 'First colour', { type: 'color', value: '#0f5257' });
      const c2 = b5Field(b, 'Second colour', { type: 'color', value: '#f2c14e' });
      const pct = b5Field(b, 'Share of second colour (%)', { type: 'range', min: '0', max: '100', value: '50' });
      const swatch = el('div'); swatch.style.height = '5rem'; swatch.style.borderRadius = '8px'; swatch.style.marginTop = '.6rem'; swatch.style.border = '1px solid currentColor';
      const out = b8Out(b);
      const render = () => {
        const mixed = b10MixHex(a.value, c2.value, +pct.value);
        swatch.style.background = mixed;
        const steps = [0, 25, 50, 75, 100].map((p) => p + '%: ' + b10MixHex(a.value, c2.value, p)).join('  ·  ');
        out.textContent = 'Mixed colour: ' + mixed.toUpperCase() + ' (' + (100 - pct.value) + '% of ' + a.value.toUpperCase() + ' + ' + pct.value + '% of ' + c2.value.toUpperCase() + ')\nBlend steps — ' + steps;
      };
      b6Listen([a, c2, pct], render);
      b.append(swatch, out, copyBtn(() => b10MixHex(a.value, c2.value, +pct.value).toUpperCase()));
      render();
    } },
  { id: 'atbash-cipher', cat: 'Security', name: 'Atbash Cipher', desc: 'Encode or decode Atbash — A becomes Z, B becomes Y, and back again.', page: 'atbash-cipher', run: (b) => b8Transform(b, 'Text', 'Type a message…', b10Atbash) },
  { id: 'paragraph-counter', cat: 'Text', name: 'Paragraph Counter', desc: 'Count paragraphs, sentences and words per paragraph in your text.', page: 'paragraph-counter', run: (b) => {
      const t = b8Text(b, 'Your text', 'Paste your essay or article here…', 8);
      const out = b8Out(b);
      const render = () => {
        const paras = b10Paragraphs(t.value);
        if (!paras.length) { out.textContent = 'Paste text above — paragraphs are separated by a blank line.'; return; }
        const words = paras.map((p) => (p.match(/\S+/g) || []).length);
        const totalWords = words.reduce((x, y) => x + y, 0);
        out.textContent = [
          'Paragraphs: ' + paras.length,
          'Words: ' + totalWords + ' (average ' + Math.round(totalWords / paras.length) + ' per paragraph)',
          'Sentences: ' + b10Sentences(t.value).length,
          'Longest paragraph: ' + Math.max(...words) + ' words · Shortest: ' + Math.min(...words) + ' words',
          '', 'Words in each paragraph: ' + words.join(', '),
        ].join('\n');
      };
      t.addEventListener('input', render);
      b.append(out);
      render();
    } },
  { id: 'microphone-test', cat: 'Productivity', name: 'Microphone Test', desc: 'Check your mic works and see your voice level live before a call.', page: 'microphone-test', run: (b) => {
      const out = el('output', {}, 'Press start and allow microphone access when your browser asks. Your voice stays on this device — nothing is recorded or sent anywhere.');
      const bar = el('div'); bar.style.height = '1.4rem'; bar.style.border = '1px solid currentColor'; bar.style.borderRadius = '6px'; bar.style.marginTop = '.6rem'; bar.style.overflow = 'hidden';
      const fill = el('div'); fill.style.height = '100%'; fill.style.width = '0%'; fill.style.background = '#2e9e5b'; bar.append(fill);
      let stream = null, raf = 0;
      const stop = () => { cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; fill.style.width = '0%'; };
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        stop();
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
          ctx.createMediaStreamSource(stream).connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteTimeDomainData(data);
            let peak = 0;
            for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
            fill.style.width = Math.min(100, peak * 140) + '%';
            fill.style.background = peak > 0.85 ? '#d64545' : peak > 0.15 ? '#2e9e5b' : '#e0a800';
            out.textContent = peak > 0.85 ? 'Very loud — move a little away from the mic to avoid distortion.'
              : peak > 0.05 ? 'Your microphone is working. Speak normally and watch the level stay in the green.'
              : 'Listening… speak into your microphone. If the bar never moves, check the mic is not muted.';
            raf = requestAnimationFrame(tick);
          };
          tick();
        } catch (e) {
          out.textContent = 'Microphone access was blocked or no microphone was found. Allow access in the browser address bar, check the mic is plugged in and not muted, then try again.';
        }
      } }, 'Start microphone test'),
      el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Test stopped and microphone released.'; } }, 'Stop'),
      bar, out);
    } },
  { id: 'webcam-test', cat: 'Productivity', name: 'Webcam Test', desc: 'Preview your camera and check resolution before a video call.', page: 'webcam-test', run: (b) => {
      const video = el('video', { autoplay: '', playsinline: '', muted: '' });
      video.style.maxWidth = '100%'; video.style.borderRadius = '8px'; video.style.marginTop = '.6rem'; video.style.background = '#111';
      const out = el('output', {}, 'Press start and allow camera access when your browser asks. The preview stays on this device — nothing is recorded or sent anywhere.');
      let stream = null;
      const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        stop();
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
          video.srcObject = stream;
          const track = stream.getVideoTracks()[0];
          const s = track.getSettings ? track.getSettings() : {};
          out.textContent = 'Camera is working' + (track.label ? ': ' + track.label : '')
            + (s.width ? ' · ' + s.width + '×' + s.height + (s.frameRate ? ' at ' + Math.round(s.frameRate) + ' fps' : '') : '')
            + '. Check your lighting and framing, then press Stop.';
        } catch (e) {
          out.textContent = 'Camera access was blocked or no camera was found. Allow access in the browser address bar, close other apps using the camera, then try again.';
        }
      } }, 'Start camera test'),
      el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Test stopped and camera released.'; } }, 'Stop'),
      video, out);
    } },
  { id: 'tone-generator', cat: 'Creator', name: 'Tone Generator', desc: 'Play a pure tone at any frequency — for speaker and hearing checks.', page: 'tone-generator', run: (b) => {
      const freq = b5Field(b, 'Frequency (Hz)', { type: 'number', value: '440', min: '20', max: '20000', step: '1' });
      const wave = b5Select(b, 'Wave shape', [['sine', 'Sine (pure tone)'], ['square', 'Square'], ['triangle', 'Triangle'], ['sawtooth', 'Sawtooth']], 'sine');
      const vol = b5Field(b, 'Volume (%)', { type: 'range', min: '1', max: '60', value: '20' });
      const out = el('output', {}, 'Start with a low volume, especially with headphones. Very high frequencies may be inaudible — that is normal for adults.');
      let ctx = null, osc = null, gain = null;
      const stop = () => { if (osc) { try { osc.stop(); } catch (e) {} osc = null; } };
      const presets = el('div');
      for (const f of [100, 440, 1000, 8000, 15000]) {
        presets.append(el('button', { type: 'button', onclick: () => { freq.value = String(f); } }, f + ' Hz'), ' ');
      }
      b.append(presets, el('button', { class: 'primary', type: 'button', onclick: () => {
        stop();
        const f = Math.max(20, Math.min(20000, num(freq.value, 440)));
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        osc = ctx.createOscillator(); gain = ctx.createGain();
        osc.type = wave.value; osc.frequency.value = f;
        gain.gain.value = +vol.value / 100;
        osc.connect(gain).connect(ctx.destination); osc.start();
        out.textContent = 'Playing ' + f + ' Hz ' + wave.value + ' wave. Press Stop when done.';
      } }, 'Play tone'),
      el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Tone stopped.'; } }, 'Stop'), out);
    } },
  { id: 'battery-status-checker', cat: 'Developer', name: 'Battery Status Checker', desc: 'See this device’s battery level and charging state, if supported.', page: 'battery-status-checker', run: (b) => {
      const out = b8Out(b);
      if (!navigator.getBattery) {
        out.textContent = 'This browser does not expose battery information (Safari and Firefox block it for privacy). Try Chrome or Edge on Android or a laptop. Your device’s own battery icon remains the reliable source.';
        return;
      }
      navigator.getBattery().then((bat) => {
        const render = () => {
          const fmt = (s) => !isFinite(s) || s <= 0 ? '—' : Math.floor(s / 3600) + 'h ' + Math.round(s % 3600 / 60) + 'm';
          out.textContent = [
            'Battery level: ' + Math.round(bat.level * 100) + '%',
            'Charging: ' + (bat.charging ? 'Yes, plugged in' : 'No, running on battery'),
            bat.charging ? 'Estimated time to full: ' + fmt(bat.chargingTime) : 'Estimated time remaining: ' + fmt(bat.dischargingTime),
            '', 'This updates live while the page is open. Estimates come from your device and can jump around.',
          ].join('\n');
        };
        bat.addEventListener('levelchange', render);
        bat.addEventListener('chargingchange', render);
        render();
      }).catch(() => { out.textContent = 'Battery information could not be read on this device.'; });
    } },
  { id: 'device-info-checker', cat: 'Developer', name: 'Device Info Checker', desc: 'Your screen, browser, operating system and hardware details at a glance.', page: 'device-info-checker', run: (b) => {
      const out = b8Out(b);
      const ua = navigator.userAgent;
      const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
      const browser = /Edg\//.test(ua) ? 'Microsoft Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Unknown';
      const lines = [
        'Operating system (detected): ' + os,
        'Browser (detected): ' + browser,
        'Screen: ' + screen.width + ' × ' + screen.height + ' px · window: ' + innerWidth + ' × ' + innerHeight + ' px',
        'Pixel ratio: ' + (window.devicePixelRatio || 1) + ' · Colour depth: ' + screen.colorDepth + '-bit',
        'Touch points: ' + (navigator.maxTouchPoints || 0),
        'CPU threads reported: ' + (navigator.hardwareConcurrency || 'not reported'),
        'Device memory reported: ' + (navigator.deviceMemory ? navigator.deviceMemory + ' GB (approximate)' : 'not reported by this browser'),
        'Language: ' + navigator.language + ' · Time zone: ' + Intl.DateTimeFormat().resolvedOptions().timeZone,
        'Online: ' + (navigator.onLine ? 'yes' : 'no') + (navigator.connection && navigator.connection.effectiveType ? ' · connection type reported: ' + navigator.connection.effectiveType : ''),
        '', 'User agent string:', ua,
        '', 'Detected values are read from your browser and can be spoofed; treat them as a guide, not proof. Nothing here is sent anywhere.',
      ];
      out.textContent = lines.join('\n');
      b.append(copyBtn(() => lines.join('\n')));
    } },
  { id: 'sms-qr-code-generator', cat: 'Business', name: 'SMS QR Code Generator', desc: 'A QR code that opens a text message to your number, pre-filled.', page: 'sms-qr-code-generator', run: (b) => b10QrTool(b, [
      ['Mobile number (with country code)', { type: 'tel', placeholder: 'e.g. +919876543210' }],
      ['Pre-filled message (optional)', { type: 'text', value: 'Hello, I want to enquire about…' }],
    ], ([number, message]) => {
      const n = number.replace(/[\s-]/g, '');
      if (!/^\+?\d{7,15}$/.test(n)) return '';
      return 'SMSTO:' + n + ':' + message;
    }, 'SMS QR code ready — scanning opens the messaging app with your number and message filled in. Test it with your own phone before printing.') },
  { id: 'phone-qr-code-generator', cat: 'Business', name: 'Phone QR Code Generator', desc: 'A QR code customers scan to call your number instantly.', page: 'phone-qr-code-generator', run: (b) => b10QrTool(b, [
      ['Phone number (with country code)', { type: 'tel', placeholder: 'e.g. +919876543210' }],
    ], ([number]) => {
      const n = number.replace(/[\s-]/g, '');
      return /^\+?\d{7,15}$/.test(n) ? 'tel:' + n : '';
    }, 'Phone QR code ready — put it on your shop board, poster or visiting card. Scanning shows your number ready to call; the caller still confirms before dialling.') },
  { id: 'location-qr-code-generator', cat: 'Business', name: 'Location QR Code Generator', desc: 'A QR code that opens your shop or venue location in maps apps.', page: 'location-qr-code-generator', run: (b) => {
      const lat = b5Field(b, 'Latitude', { type: 'number', step: 'any', placeholder: 'e.g. 28.6139' });
      const lng = b5Field(b, 'Longitude', { type: 'number', step: 'any', placeholder: 'e.g. 77.2090' });
      const label = b5Field(b, 'Place name (optional)', { type: 'text', placeholder: 'e.g. Sharma General Store' });
      const out = el('output', {}, 'Tip: long-press your location in Google Maps to copy its coordinates, or press “Use my current location” while standing at the place.');
      const img = el('img', { class: 'preview', alt: 'Location QR code' }); img.style.maxWidth = '100%';
      b.append(el('button', { type: 'button', onclick: () => {
        if (!navigator.geolocation) { out.textContent = 'This browser does not support location. Enter coordinates manually.'; return; }
        out.textContent = 'Finding your location… allow access when asked. It is only filled into the boxes here, never sent anywhere.';
        navigator.geolocation.getCurrentPosition((pos) => {
          lat.value = pos.coords.latitude.toFixed(6); lng.value = pos.coords.longitude.toFixed(6);
          out.textContent = 'Location filled in. Now generate the QR code.';
        }, () => { out.textContent = 'Location was blocked or unavailable. Enter the coordinates manually instead.'; });
      } }, 'Use my current location'),
      el('button', { class: 'primary', type: 'button', onclick: () => {
        const la = num(lat.value, NaN), lo = num(lng.value, NaN);
        if (isNaN(la) || isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) { out.textContent = 'Enter a valid latitude (−90 to 90) and longitude (−180 to 180).'; return; }
        const payload = 'geo:' + la + ',' + lo + (label.value.trim() ? '?q=' + la + ',' + lo + '(' + encodeURIComponent(label.value.trim()) + ')' : '');
        b8Qr(b, payload, out, img, 'Location QR code ready — scanning opens the spot in the visitor’s maps app. Print it on invitations, posters or your shop board, and test it first.');
      } }, 'Generate QR code'), out, img);
    } },
  { id: 'hreflang-tag-generator', cat: 'Developer', name: 'Hreflang Tag Generator', desc: 'Build correct hreflang link tags for multilingual pages.', page: 'hreflang-tag-generator', run: (b) => {
      const rowsBox = el('div');
      const rows = [];
      const out = b8Out(b);
      const render = () => {
        const tags = b10Hreflang(rows.map(([l, u]) => [l.value, u.value]), xdef.value);
        out.textContent = tags
          ? 'Paste these into the <head> of every language version of the page:\n\n' + tags
          : 'Add at least one language code and its full URL, e.g. en-in and https://example.com/in/page';
      };
      const addRow = (lang, url) => {
        const l = b5Field(rowsBox, 'Language-region code', { type: 'text', value: lang, placeholder: 'e.g. hi-in' });
        const u = b5Field(rowsBox, 'Full URL for that version', { type: 'url', value: url, placeholder: 'https://…' });
        rows.push([l, u]); b6Listen([l, u], render);
      };
      b.append(rowsBox);
      const xdef = b5Field(b, 'x-default URL (fallback, optional)', { type: 'url', placeholder: 'https://example.com/page' });
      xdef.addEventListener('input', render);
      addRow('en-in', ''); addRow('hi-in', '');
      b.append(el('button', { type: 'button', onclick: () => addRow('', '') }, 'Add another language'),
        out, copyBtn(() => b10Hreflang(rows.map(([l, u]) => [l.value, u.value]), xdef.value)));
      render();
    } },
  { id: 'text-summarizer', cat: 'Text', name: 'Text Summarizer', desc: 'Pull the key sentences out of a long article or chapter instantly.', page: 'text-summarizer', run: (b) => {
      const t = b8Text(b, 'Article or chapter text', 'Paste the long text here…', 9);
      const count = b5Select(b, 'Summary length', [['3', '3 sentences'], ['5', '5 sentences'], ['8', '8 sentences'], ['12', '12 sentences']], '5');
      const out = b8Out(b);
      const render = () => {
        const sents = b10Sentences(t.value);
        if (sents.length < 3) { out.textContent = 'Paste a longer passage (at least a few sentences) to summarise.'; return; }
        const summary = b10Summarize(t.value, +count.value);
        out.textContent = 'Summary (' + summary.length + ' of ' + sents.length + ' sentences):\n\n' + summary.join(' ')
          + '\n\nThis is an extractive summary: it picks the original sentences with the most important repeated words. It cannot rewrite or add context, so skim the source before quoting it.';
      };
      b6Listen([t, count], render);
      b.append(out, copyBtn(() => b10Summarize(t.value, +count.value).join(' ')));
      render();
    } },
  { id: 'brokerage-calculator', cat: 'Calculators', name: 'Brokerage Calculator', desc: 'Estimate brokerage, STT, GST and total charges on a share trade in India.', page: 'brokerage-calculator', run: (b) => {
      const buy = b5Field(b, 'Buy price per share (₹)', { type: 'number', value: '500', min: '0', step: 'any' });
      const sell = b5Field(b, 'Sell price per share (₹)', { type: 'number', value: '540', min: '0', step: 'any' });
      const qty = b5Field(b, 'Quantity of shares', { type: 'number', value: '100', min: '1', step: '1' });
      const kind = b5Select(b, 'Trade type', [['delivery', 'Delivery (CNC)'], ['intraday', 'Intraday (MIS)']], 'delivery');
      const brok = b5Field(b, 'Brokerage rate (% of turnover)', { type: 'number', value: '0.03', min: '0', step: 'any' });
      const cap = b5Field(b, 'Brokerage cap per order in ₹ (0 = no cap; discount brokers often cap at ₹20)', { type: 'number', value: '20', min: '0', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        const intraday = kind.value === 'intraday';
        const r = b10Brokerage({ buyPrice: num(buy.value), sellPrice: num(sell.value), qty: num(qty.value),
          intraday, brokeragePct: num(brok.value), cap: num(cap.value) * 2,
          sttPct: intraday ? 0.025 : 0.1, exchangePct: 0.00297, stampPct: intraday ? 0.003 : 0.015 });
        if (!(r.turnover > 0)) { out.textContent = 'Enter buy price, sell price and quantity.'; return; }
        const m = (n) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
        out.textContent = [
          'Buy value: ' + m(r.buyVal) + ' · Sell value: ' + m(r.sellVal) + ' · Turnover: ' + m(r.turnover),
          'Brokerage: ' + m(r.brokerage),
          'STT (' + (intraday ? '0.025% on sell side' : '0.1% on both sides') + '): ' + m(r.stt),
          'Exchange transaction charges: ' + m(r.exchange) + ' · SEBI charges: ' + m(r.sebi),
          'Stamp duty (buy side): ' + m(r.stamp) + ' · GST 18% on brokerage + exchange + SEBI: ' + m(r.gst),
          'Total charges: ' + m(r.charges),
          'Gross profit/loss: ' + m(r.gross) + ' → Net after charges: ' + m(r.net),
          '', 'Rates shown are the commonly charged NSE equity rates and your broker’s brokerage may differ; DP charges on delivery sales (often around ₹15 per scrip per day) are not included. Check your broker’s contract note for the exact figures. This is an estimate, not investment advice.',
        ].join('\n');
      };
      b6Listen([buy, sell, qty, kind, brok, cap], render);
      b.append(out);
      render();
    } },
  { id: 'stock-average-calculator', cat: 'Calculators', name: 'Stock Average Calculator', desc: 'Find your average buy price after buying shares at different prices.', page: 'stock-average-calculator', run: (b) => {
      const lotsBox = el('div'); const lots = [];
      const cur = b5Field(b, 'Current market price (₹, optional)', { type: 'number', value: '', min: '0', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        const r = b10StockAverage(lots.map(([q, p]) => [num(q.value), num(p.value)]));
        if (!r.qty) { out.textContent = 'Enter at least one buy: quantity and price per share.'; return; }
        const lines = ['Total shares: ' + r.qty.toLocaleString('en-IN'),
          'Total invested: ' + inr(r.cost),
          'Average buy price: ₹' + r.avg.toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' per share'];
        const c = num(cur.value);
        if (c > 0) {
          const now = c * r.qty, diff = now - r.cost;
          lines.push('Current value at ₹' + c + ': ' + inr(now),
            'Profit/loss: ' + (diff >= 0 ? '+' : '−') + inr(Math.abs(diff)) + ' (' + (diff / r.cost * 100).toFixed(2) + '%) before charges and taxes.');
        }
        lines.push('', 'Averaging down lowers your average price but increases the money at risk in one stock. This calculator does the maths only — it is not investment advice.');
        out.textContent = lines.join('\n');
      };
      const addLot = (q, p) => {
        const qf = b5Field(lotsBox, 'Quantity bought', { type: 'number', value: q, min: '0', step: '1' });
        const pf = b5Field(lotsBox, 'Price per share (₹)', { type: 'number', value: p, min: '0', step: 'any' });
        lots.push([qf, pf]); b6Listen([qf, pf], render);
      };
      b.append(lotsBox);
      addLot('50', '500'); addLot('50', '420');
      cur.addEventListener('input', render);
      b.append(el('button', { type: 'button', onclick: () => { addLot('', ''); render(); } }, 'Add another buy'), out);
      render();
    } },
  { id: 'advance-tax-calculator', cat: 'Calculators', name: 'Advance Tax Calculator', desc: 'Split your estimated yearly tax into the four advance-tax instalments.', page: 'advance-tax-calculator', run: (b) => {
      const tax = b5Field(b, 'Estimated total tax for the year (₹)', { type: 'number', value: '60000', min: '0', step: 'any' });
      const tds = b5Field(b, 'TDS / tax already deducted (₹)', { type: 'number', value: '10000', min: '0', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        const due = Math.max(0, num(tax.value) - num(tds.value));
        if (!(num(tax.value) > 0)) { out.textContent = 'Enter your estimated total tax for the financial year.'; return; }
        const dates = ['15 June — 15% of the year’s tax', '15 September — 45% cumulative', '15 December — 75% cumulative', '15 March — 100% cumulative'];
        const rows = b10AdvanceTax(due).map((r, i) =>
          dates[i] + '\n   Pay this instalment: ' + inr(r.instalment) + ' (total paid by then: ' + inr(r.cumulative) + ')');
        out.textContent = 'Tax still to pay after TDS: ' + inr(due) + '\n\n' + rows.join('\n')
          + '\n\nAdvance tax generally applies when your tax after TDS is ₹10,000 or more in a financial year. Paying late or short can attract interest under sections 234B and 234C. Senior citizens without business income are exempt. This is a planning estimate — confirm with the Income Tax portal or a tax professional.';
      };
      b6Listen([tax, tds], render);
      b.append(out);
      render();
    } },
  { id: 'capital-gains-calculator', cat: 'Calculators', name: 'Capital Gains Calculator', desc: 'Estimate tax on profit from selling shares, property or other assets.', page: 'capital-gains-calculator', run: (b) => {
      const buy = b5Field(b, 'Buy price per unit / total cost (₹)', { type: 'number', value: '100000', min: '0', step: 'any' });
      const sell = b5Field(b, 'Sell price per unit / total sale value (₹)', { type: 'number', value: '160000', min: '0', step: 'any' });
      const qty = b5Field(b, 'Quantity (use 1 for property or totals)', { type: 'number', value: '1', min: '1', step: 'any' });
      const rate = b5Select(b, 'Tax rate that applies to you', [
        ['12.5', '12.5% — listed equity LTCG above exemption, many other LTCG'],
        ['20', '20% — equity STCG, some other gains'],
        ['30', '30% — slab-rate short-term gains (enter your slab below instead if different)'],
        ['custom', 'Custom rate…']], '12.5');
      const custom = b5Field(b, 'Custom rate (%)', { type: 'number', value: '15', min: '0', step: 'any' });
      const exempt = b5Field(b, 'Exemption available (₹, e.g. ₹1,25,000 yearly for listed equity LTCG)', { type: 'number', value: '125000', min: '0', step: 'any' });
      const expenses = b5Field(b, 'Transfer expenses / brokerage (₹)', { type: 'number', value: '0', min: '0', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        const ratePct = rate.value === 'custom' ? num(custom.value) : num(rate.value);
        const r = b10CapitalGains({ buyPrice: num(buy.value), sellPrice: num(sell.value), qty: num(qty.value),
          ratePct, exemption: num(exempt.value), expenses: num(expenses.value) });
        out.textContent = r.gain <= 0
          ? 'No capital gain: sale ' + inr(r.sale) + ' minus cost ' + inr(r.cost) + ' gives a loss of ' + inr(-r.gain) + '. Capital losses can often be carried forward if you file your return on time — check the rules for your asset type.'
          : ['Sale value: ' + inr(r.sale) + ' · Cost: ' + inr(r.cost),
             'Capital gain: ' + inr(r.gain),
             'Taxable after exemption: ' + inr(r.taxable),
             'Estimated tax at ' + ratePct + '%: ' + inr(r.tax) + ' (plus surcharge and cess where applicable)',
             'Gain after this tax: ' + inr(r.net),
             '', 'Holding-period rules and rates differ by asset (listed shares, property, gold, crypto at 30% with no loss set-off) and change in Budgets. Pick the rate that applies to you and confirm before filing — this is an estimate, not tax advice.'].join('\n');
      };
      b6Listen([buy, sell, qty, rate, custom, exempt, expenses], render);
      b.append(out);
      render();
    } },
  { id: 'rent-vs-buy-calculator', cat: 'Calculators', name: 'Rent vs Buy Calculator', desc: 'Compare the true cost of renting versus buying a home over the years.', page: 'rent-vs-buy-calculator', run: (b) => {
      const price = b5Field(b, 'Home price (₹)', { type: 'number', value: '6000000', min: '0', step: 'any' });
      const down = b5Field(b, 'Down payment (₹)', { type: 'number', value: '1200000', min: '0', step: 'any' });
      const rate = b5Field(b, 'Home loan interest rate (% per year)', { type: 'number', value: '8.5', min: '0', step: 'any' });
      const rent = b5Field(b, 'Monthly rent for a similar home (₹)', { type: 'number', value: '18000', min: '0', step: 'any' });
      const years = b5Field(b, 'Years you will stay', { type: 'number', value: '10', min: '1', max: '30', step: '1' });
      const appr = b5Field(b, 'Expected home price rise (% per year)', { type: 'number', value: '5', step: 'any' });
      const hike = b5Field(b, 'Expected rent rise (% per year)', { type: 'number', value: '5', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        const p = num(price.value), d = Math.min(num(down.value), p);
        if (!(p > 0) || !(num(years.value) > 0)) { out.textContent = 'Enter the home price and how many years you will stay.'; return; }
        const r = b10RentVsBuy({ price: p, down: d, loan: p - d, loanRate: num(rate.value), monthlyRent: num(rent.value),
          years: Math.round(num(years.value)), appreciation: num(appr.value), rentHike: num(hike.value),
          buyingCosts: p * 0.07, maintenanceYearly: p * 0.005 });
        out.textContent = [
          'Loan: ' + inr(p - d) + ' · EMI over ' + Math.round(num(years.value)) + ' years: ' + inr(r.emi) + '/month · total interest: ' + inr(r.interest),
          'Home value after ' + Math.round(num(years.value)) + ' years at your assumed rise: ' + inr(r.homeValue),
          'Net cost of buying (down payment + ~7% stamp/registration + EMIs + maintenance − home value left): ' + inr(r.buyCost),
          'Total rent paid over the same period: ' + inr(r.rentTotal),
          r.diff > 0 ? 'Buying comes out about ' + inr(r.diff) + ' cheaper on these assumptions.'
                     : 'Renting comes out about ' + inr(-r.diff) + ' cheaper on these assumptions.',
          '', 'This ignores what the down payment could earn if invested while renting, tax benefits, and the freedom to move. Short stays usually favour renting because stamp duty and registration are sunk costs. Try different appreciation and rent-rise figures to see how sensitive the answer is.',
        ].join('\n');
      };
      b6Listen([price, down, rate, rent, years, appr, hike], render);
      b.append(out);
      render();
    } },
  { id: 'rental-yield-calculator', cat: 'Calculators', name: 'Rental Yield Calculator', desc: 'Gross and net rental yield on a property, and payback period.', page: 'rental-yield-calculator', run: (b) => {
      const price = b5Field(b, 'Property price including registration (₹)', { type: 'number', value: '5000000', min: '0', step: 'any' });
      const rent = b5Field(b, 'Monthly rent expected (₹)', { type: 'number', value: '16000', min: '0', step: 'any' });
      const costs = b5Field(b, 'Yearly costs: maintenance, tax, insurance, vacancy (₹)', { type: 'number', value: '30000', min: '0', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        if (!(num(price.value) > 0)) { out.textContent = 'Enter the property price.'; return; }
        const r = b10RentalYield(num(price.value), num(rent.value), num(costs.value));
        out.textContent = [
          'Gross rent per year: ' + inr(r.gross) + ' → gross yield ' + r.grossPct.toFixed(2) + '%',
          'Net rent after yearly costs: ' + inr(r.net) + ' → net yield ' + r.netPct.toFixed(2) + '%',
          'Rent alone repays the price in about ' + (isFinite(r.paybackYears) ? r.paybackYears.toFixed(1) + ' years' : '— (costs exceed rent)'),
          '', 'Residential rental yields in Indian metros are often around 3–4% gross. Yield is only part of the return — price appreciation, vacancy months, loan interest and tax on rent matter too. This is a calculation aid, not investment advice.',
        ].join('\n');
      };
      b6Listen([price, rent, costs], render);
      b.append(out);
      render();
    } },
  { id: 'protein-calculator', cat: 'Calculators', name: 'Protein Calculator', desc: 'How much protein you need daily for your weight and goal.', page: 'protein-calculator', run: (b) => {
      const weight = b5Field(b, 'Body weight (kg)', { type: 'number', value: '65', min: '20', step: 'any' });
      const goal = b5Select(b, 'Goal / activity', [
        ['0.8', 'General health, mostly sedentary (0.8 g/kg)'],
        ['1.2', 'Active lifestyle / light training (1.2 g/kg)'],
        ['1.6', 'Building muscle with regular training (1.6 g/kg)'],
        ['2.0', 'Fat loss while keeping muscle, heavy training (2.0 g/kg)']], '1.6');
      const out = b8Out(b);
      const render = () => {
        if (!(num(weight.value) > 0)) { out.textContent = 'Enter your body weight.'; return; }
        const r = b10Protein(num(weight.value), num(goal.value));
        out.textContent = [
          'Daily protein target: about ' + Math.round(r.low) + '–' + Math.round(r.high) + ' g',
          'That is roughly ' + Math.round(r.low / 3) + '–' + Math.round(r.high / 3) + ' g in each of three meals.',
          '', 'Everyday sources: 100 g paneer ≈ 18 g, 1 cup cooked dal ≈ 12–15 g, 2 eggs ≈ 12 g, 250 ml milk ≈ 8 g, 100 g soya chunks (dry) ≈ 52 g, 100 g chicken breast ≈ 31 g. Spread protein across meals and pair it with training and sleep. People with kidney conditions should follow their doctor’s protein advice instead.',
        ].join('\n');
      };
      b6Listen([weight, goal], render);
      b.append(out);
      render();
    } },
  { id: 'macro-calculator', cat: 'Calculators', name: 'Macro Calculator', desc: 'Split daily calories into protein, fat and carbohydrate grams.', page: 'macro-calculator', run: (b) => {
      const cal = b5Field(b, 'Daily calories (kcal)', { type: 'number', value: '2200', min: '800', step: 'any' });
      const weight = b5Field(b, 'Body weight (kg)', { type: 'number', value: '65', min: '20', step: 'any' });
      const prot = b5Field(b, 'Protein (g per kg body weight)', { type: 'number', value: '1.6', min: '0', step: 'any' });
      const fat = b5Field(b, 'Fat share of calories (%)', { type: 'number', value: '28', min: '10', max: '60', step: 'any' });
      const out = b8Out(b);
      const render = () => {
        if (!(num(cal.value) > 0)) { out.textContent = 'Enter your daily calorie target. Not sure? Use the Calorie Calculator first.'; return; }
        const proteinG = num(weight.value) * num(prot.value);
        const r = b10Macros(num(cal.value), proteinG, num(fat.value));
        out.textContent = r.carbCal < 0
          ? 'Protein plus fat already exceed your calories. Lower the protein per kg or the fat share, or raise calories.'
          : ['Protein: ' + Math.round(r.proteinG) + ' g (' + Math.round(r.proteinG * 4) + ' kcal)',
             'Fat: ' + Math.round(r.fatG) + ' g (' + Math.round(r.fatG * 9) + ' kcal)',
             'Carbohydrate: ' + Math.round(r.carbG) + ' g (' + Math.round(r.carbCal) + ' kcal)',
             '', 'Protein and carbohydrate give about 4 kcal per gram, fat about 9. Treat these as starting targets and adjust by how your weight and energy actually respond over 2–3 weeks.'].join('\n');
      };
      b6Listen([cal, weight, prot, fat], render);
      b.append(out);
      render();
    } },
  { id: 'breathing-exercise-timer', cat: 'Productivity', name: 'Breathing Exercise Timer', desc: 'Guided box breathing and 4-7-8 breathing with a calming timer.', page: 'breathing-exercise-timer', run: (b) => {
      const pattern = b5Select(b, 'Breathing pattern', [
        ['4,4,4,4', 'Box breathing — in 4, hold 4, out 4, hold 4'],
        ['4,7,8,0', '4-7-8 — in 4, hold 7, out 8 (for sleep)'],
        ['4,0,6,0', 'Slow breathing — in 4, out 6']], '4,4,4,4');
      const minutes = b5Select(b, 'Session length', [['1', '1 minute'], ['2', '2 minutes'], ['5', '5 minutes'], ['10', '10 minutes']], '2');
      const circle = el('div', {}, 'Ready');
      circle.style.width = '9rem'; circle.style.height = '9rem'; circle.style.borderRadius = '50%';
      circle.style.border = '2px solid currentColor'; circle.style.display = 'flex'; circle.style.alignItems = 'center';
      circle.style.justifyContent = 'center'; circle.style.margin = '1rem auto'; circle.style.textAlign = 'center';
      circle.style.transition = 'transform 1s ease';
      const out = el('output', {}, 'Sit comfortably, breathe through your nose, and follow the circle. Stop if you feel dizzy.');
      let timer = 0;
      const stop = () => { clearInterval(timer); timer = 0; circle.style.transform = 'scale(1)'; circle.textContent = 'Ready'; };
      b.append(circle, el('button', { class: 'primary', type: 'button', onclick: () => {
        stop();
        const pat = pattern.value.split(',').map(Number);
        const total = +minutes.value * 60;
        const started = Date.now();
        out.textContent = 'Session started — ' + minutes.value + ' minute(s).';
        timer = setInterval(() => {
          const elapsed = (Date.now() - started) / 1000;
          if (elapsed >= total) { stop(); out.textContent = 'Session complete. Notice how you feel before rushing back.'; return; }
          const phase = b10BreathPhase(elapsed, pat.filter((x) => x > 0).length === pat.length ? pat : pat.map((x) => x || 0.001));
          circle.textContent = phase.name + '\n' + phase.remaining;
          circle.style.transform = phase.name === 'Breathe in' ? 'scale(1.25)' : phase.name === 'Breathe out' ? 'scale(0.9)' : 'scale(1.05)';
          out.textContent = 'Cycle ' + phase.cycle + ' · ' + Math.max(0, Math.ceil(total - elapsed)) + ' seconds left in the session.';
        }, 250);
      } }, 'Start session'),
      el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Session stopped.'; } }, 'Stop'), out);
    } },
  { id: 'teleprompter', cat: 'Creator', name: 'Teleprompter', desc: 'Auto-scrolling script reader for videos, speeches and reels.', page: 'teleprompter', run: (b) => {
      const script = b8Text(b, 'Your script', 'Paste the script you want to read on camera…', 6);
      script.value = 'Welcome back to the channel. Today we are going to learn something useful, step by step, in simple words. Stay till the end, because the last tip is the one most people miss.';
      const speed = b5Field(b, 'Scroll speed', { type: 'range', min: '1', max: '10', value: '3' });
      const size = b5Field(b, 'Text size', { type: 'range', min: '20', max: '64', value: '36' });
      const mirror = b5Select(b, 'Mirror text (for beam-splitter rigs)', [['no', 'Normal'], ['yes', 'Mirrored']], 'no');
      const stage = el('div');
      stage.style.height = '55vh'; stage.style.overflow = 'hidden'; stage.style.background = '#000'; stage.style.color = '#fff';
      stage.style.borderRadius = '10px'; stage.style.padding = '2rem 8%'; stage.style.marginTop = '.6rem'; stage.style.position = 'relative';
      const text = el('div'); text.style.lineHeight = '1.5'; text.style.fontWeight = '600'; text.style.whiteSpace = 'pre-wrap';
      stage.append(text);
      const out = el('output', {}, 'Press Play and read as the text scrolls. Adjust speed so it matches your natural pace.');
      let raf = 0, y = 0, last = 0;
      const apply = () => {
        text.textContent = script.value;
        text.style.fontSize = size.value + 'px';
        text.style.transform = (mirror.value === 'yes' ? 'scaleX(-1) ' : '') + 'translateY(' + y + 'px)';
      };
      const stop = () => cancelAnimationFrame(raf);
      b6Listen([script, size, mirror], apply);
      b.append(stage, el('button', { class: 'primary', type: 'button', onclick: () => {
        stop(); last = performance.now();
        const tick = (now) => {
          y -= (now - last) / 1000 * (+speed.value) * 14; last = now;
          apply();
          if (-y < text.scrollHeight) raf = requestAnimationFrame(tick);
          else out.textContent = 'End of script. Press Restart to read again.';
        };
        raf = requestAnimationFrame(tick);
      } }, 'Play'),
      el('button', { type: 'button', onclick: stop }, 'Pause'),
      el('button', { type: 'button', onclick: () => { stop(); y = 0; apply(); } }, 'Restart'), out);
      apply();
    } },
  { id: 'resize-image-to-10kb', cat: 'Images', name: 'Resize Image to 10 KB', desc: 'Shrink a photo or signature under 10 KB for strict form limits.', page: 'resize-image-to-10kb', run: (b) => b4TargetKb(b, 10) },
  { id: 'resize-image-to-30kb', cat: 'Images', name: 'Resize Image to 30 KB', desc: 'Shrink a photo under 30 KB for exam and job application forms.', page: 'resize-image-to-30kb', run: (b) => b4TargetKb(b, 30) },
];
TOOLS.push(...BATCH10);
for (const t of BATCH10) SLUGS[t.id] = t.page;

// ---------- batch 11 tools ----------
// __PURE_START__
function b11Headings(html) {
  const list = [];
  const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m;
  while ((m = re.exec(String(html))) !== null) {
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    list.push({ level: +m[1], text });
  }
  const issues = [];
  const h1s = list.filter((h) => h.level === 1).length;
  if (!list.length) issues.push('No headings found. Paste page HTML that contains h1–h6 tags.');
  if (list.length && h1s === 0) issues.push('No H1 found — every page should have exactly one clear H1.');
  if (h1s > 1) issues.push(h1s + ' H1 headings found — keep one H1 and demote the rest to H2.');
  for (let i = 1; i < list.length; i++) {
    if (list[i].level > list[i - 1].level + 1) {
      issues.push('Heading level jumps from H' + list[i - 1].level + ' to H' + list[i].level + ' at "' + list[i].text.slice(0, 50) + '" — do not skip levels.');
    }
  }
  for (const h of list) {
    if (!h.text) issues.push('An empty H' + h.level + ' heading was found — remove it or add text.');
    else if (h.text.length > 100) issues.push('H' + h.level + ' "' + h.text.slice(0, 50) + '…" is over 100 characters — long headings are hard to scan.');
  }
  const seen = {};
  for (const h of list) {
    const k = h.text.toLowerCase();
    if (k && seen[k]) issues.push('Duplicate heading text: "' + h.text.slice(0, 60) + '".');
    seen[k] = true;
  }
  return { list, issues };
}
function b11Sitemap(xml) {
  const s = String(xml);
  const urls = [...s.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].trim());
  const issues = [];
  if (!/<urlset[\s>]/i.test(s) && !/<sitemapindex[\s>]/i.test(s)) issues.push('No <urlset> or <sitemapindex> root element found — this does not look like a sitemap.');
  if (!urls.length) issues.push('No <loc> URLs found.');
  if (urls.length > 50000) issues.push(urls.length + ' URLs — a single sitemap file may hold at most 50,000; split it and use a sitemap index.');
  const seen = new Set(); let dup = 0, insecure = 0, relative = 0;
  for (const u of urls) {
    if (seen.has(u)) dup++;
    seen.add(u);
    if (/^http:\/\//i.test(u)) insecure++;
    if (!/^https?:\/\//i.test(u)) relative++;
  }
  if (dup) issues.push(dup + ' duplicate URL(s) — each URL should appear once.');
  if (insecure) issues.push(insecure + ' URL(s) use http:// instead of https://.');
  if (relative) issues.push(relative + ' URL(s) are not absolute — sitemap entries must start with https:// and the full domain.');
  const lastmods = [...s.matchAll(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/gi)].map((m) => m[1].trim());
  const badDates = lastmods.filter((d) => isNaN(Date.parse(d)));
  if (badDates.length) issues.push(badDates.length + ' <lastmod> value(s) are not valid dates, e.g. "' + badDates[0] + '". Use YYYY-MM-DD.');
  const priorities = [...s.matchAll(/<priority>\s*([^<]+?)\s*<\/priority>/gi)].map((m) => parseFloat(m[1]));
  const badPri = priorities.filter((p) => isNaN(p) || p < 0 || p > 1);
  if (badPri.length) issues.push(badPri.length + ' <priority> value(s) fall outside 0.0–1.0.');
  const isIndex = /<sitemapindex[\s>]/i.test(s);
  return { count: urls.length, urls, issues, isIndex, lastmodCount: lastmods.length };
}
function b11Schema(text) {
  const s = String(text).trim();
  const blocks = [];
  const scriptRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(s)) !== null) blocks.push(m[1].trim());
  if (!blocks.length && s) blocks.push(s);
  const results = [];
  for (const block of blocks) {
    let data;
    try { data = JSON.parse(block); } catch (e) { results.push({ ok: false, error: e.message }); continue; }
    const nodes = Array.isArray(data) ? data : (Array.isArray(data['@graph']) ? data['@graph'] : [data]);
    const warnings = [];
    if (!Array.isArray(data) && !data['@context']) warnings.push('Missing "@context" — add "https://schema.org".');
    const types = [];
    for (const node of nodes) {
      const t = node && node['@type'];
      if (!t) { warnings.push('A node has no "@type".'); continue; }
      types.push(Array.isArray(t) ? t.join('/') : t);
      const type = Array.isArray(t) ? t[0] : t;
      const need = { FAQPage: ['mainEntity'], Article: ['headline'], NewsArticle: ['headline'], BlogPosting: ['headline'],
        Product: ['name'], Recipe: ['name'], Event: ['name', 'startDate'], Organization: ['name'],
        LocalBusiness: ['name'], Person: ['name'], BreadcrumbList: ['itemListElement'],
        WebApplication: ['name'], SoftwareApplication: ['name'], VideoObject: ['name', 'uploadDate'],
        JobPosting: ['title', 'description', 'datePosted'], Course: ['name', 'description'] }[type] || [];
      for (const k of need) if (node[k] == null) warnings.push(type + ' is missing recommended property "' + k + '".');
      if (type === 'FAQPage' && Array.isArray(node.mainEntity)) {
        node.mainEntity.forEach((q, i) => {
          if (!q || q['@type'] !== 'Question' || !q.name) warnings.push('FAQ item ' + (i + 1) + ' needs "@type": "Question" and a "name".');
          else if (!q.acceptedAnswer || !q.acceptedAnswer.text) warnings.push('FAQ item ' + (i + 1) + ' is missing acceptedAnswer.text.');
        });
      }
    }
    results.push({ ok: true, types, warnings });
  }
  return results;
}
const b11MfReturns = (invested, current, years) => {
  const gain = current - invested;
  const absPct = invested > 0 ? gain / invested * 100 : 0;
  const cagr = invested > 0 && current > 0 && years > 0 ? (Math.pow(current / invested, 1 / years) - 1) * 100 : 0;
  return { gain, absPct, cagr };
};
const b11LeaveEncash = (monthlyBasicDa, days, divisor) => monthlyBasicDa / divisor * days;
function b11Esi(gross, wageLimit) {
  const covered = gross <= wageLimit;
  return { covered, employee: covered ? gross * 0.0075 : 0, employer: covered ? gross * 0.0325 : 0,
    total: covered ? gross * 0.04 : 0 };
}
function b11ProfTax(state, gross, female, february) {
  if (state === 'mh') {
    if (female && gross <= 25000) return 0;
    if (!female && gross <= 7500) return 0;
    if (!female && gross <= 10000) return 175;
    return february ? 300 : 200;
  }
  if (state === 'ka') return gross >= 25000 ? 200 : 0;
  if (state === 'wb') {
    if (gross <= 10000) return 0;
    if (gross <= 15000) return 110;
    if (gross <= 25000) return 130;
    if (gross <= 40000) return 150;
    return 200;
  }
  if (state === 'gj') {
    if (gross < 6000) return 0;
    if (gross < 9000) return 80;
    if (gross < 12000) return 150;
    return 200;
  }
  return 0;
}
function b11Depreciation(cost, salvage, life, method, ratePct) {
  const rows = [];
  let book = cost;
  for (let year = 1; year <= life; year++) {
    let dep;
    if (method === 'wdv') dep = book * ratePct / 100;
    else dep = (cost - salvage) / life;
    if (book - dep < salvage) dep = Math.max(0, book - salvage);
    book -= dep;
    rows.push({ year, dep, book });
    if (book <= salvage) break;
  }
  return rows;
}
function b11Eoq(demand, orderCost, holdingPerUnit) {
  const eoq = Math.sqrt(2 * demand * orderCost / holdingPerUnit);
  const orders = demand / eoq;
  return { eoq, orders, cycleDays: 365 / orders,
    orderingCost: orders * orderCost, holdingCost: eoq / 2 * holdingPerUnit,
    totalCost: orders * orderCost + eoq / 2 * holdingPerUnit };
}
function b11Construction(areaSqft, ratePerSqft) {
  const total = areaSqft * ratePerSqft;
  return { total, materials: total * 0.60, labour: total * 0.25, fittings: total * 0.10, misc: total * 0.05 };
}
function b11Tyre(code) {
  const m = String(code).trim().toUpperCase().match(/^(\d{3})\/(\d{2})\s*R\s*(\d{2}(?:\.\d)?)$/);
  if (!m) return null;
  const width = +m[1], aspect = +m[2], rimIn = +m[3];
  const sidewall = width * aspect / 100;
  const diameter = rimIn * 25.4 + 2 * sidewall;
  const circumference = Math.PI * diameter;
  return { width, aspect, rimIn, sidewall, diameter, circumference, revPerKm: 1000000 / circumference };
}
function b11Trip(o) {
  const fuelLitres = o.mileage > 0 ? o.distance / o.mileage : 0;
  const fuel = fuelLitres * o.fuelPrice;
  const food = o.foodPerDay * o.days * o.people;
  const stay = o.stayPerNight * o.nights;
  const total = fuel + o.toll + food + stay + o.other;
  return { fuelLitres, fuel, food, stay, total, perPerson: o.people > 0 ? total / o.people : total };
}
function b11Bp(sys, dia) {
  if (sys > 180 || dia > 120) return { cat: 'Hypertensive crisis range', note: 'Readings above 180/120 need urgent medical attention, especially with chest pain, breathlessness or vision changes. Recheck after resting quietly for 5 minutes and seek care if it stays this high.' };
  if (sys >= 140 || dia >= 90) return { cat: 'Stage 2 hypertension range', note: 'This is in the stage 2 range. One reading does not diagnose hypertension — confirm with repeated readings on different days and discuss with a doctor.' };
  if (sys >= 130 || dia >= 80) return { cat: 'Stage 1 hypertension range', note: 'This is in the stage 1 range. Lifestyle changes and a doctor visit are usually advised; confirm with repeated readings.' };
  if (sys >= 120 && dia < 80) return { cat: 'Elevated range', note: 'Systolic is slightly raised while diastolic is normal. Salt, weight, exercise, sleep and alcohol habits matter most at this stage.' };
  if (sys < 90 || dia < 60) return { cat: 'Low range', note: 'Below 90/60 is considered low. It can be normal for some people, but dizziness or fainting should be checked by a doctor.' };
  return { cat: 'Normal range', note: 'Below 120/80 is the normal range. Keep measuring occasionally — blood pressure changes with age, stress, caffeine and sleep.' };
}
function b11Whr(waist, hip, female) {
  const ratio = hip > 0 ? waist / hip : 0;
  const limit = female ? 0.85 : 0.90;
  const risk = ratio >= limit ? 'Above the WHO cut-off — higher central-obesity risk' : 'Within the WHO cut-off';
  return { ratio, limit, risk };
}
function b11TargetCgpa(currentCgpa, doneCredits, target, remainingCredits) {
  const neededPoints = target * (doneCredits + remainingCredits) - currentCgpa * doneCredits;
  const needed = remainingCredits > 0 ? neededPoints / remainingCredits : NaN;
  return { needed, possible: needed <= 10, alreadyThere: needed <= 0 };
}
const b11PercentileFromRank = (rank, total) => total > 0 ? (total - rank) / total * 100 : 0;
function b11ScorePercentile(scores, score) {
  if (!scores.length) return 0;
  const below = scores.filter((s) => s < score).length;
  const equal = scores.filter((s) => s === score).length;
  return (below + 0.5 * equal) / scores.length * 100;
}
function b11Negative(o) {
  const attempted = o.correct + o.wrong;
  const score = o.correct * o.marksPer - o.wrong * o.penalty;
  const max = o.totalQ * o.marksPer;
  return { attempted, unattempted: Math.max(0, o.totalQ - attempted), score, max,
    pct: max > 0 ? score / max * 100 : 0,
    accuracy: attempted > 0 ? o.correct / attempted * 100 : 0,
    lostToPenalty: o.wrong * o.penalty };
}
const b11Pad = (n, w) => String(n).padStart(w || 2, '0');
function b11ParseTime(t) {
  const m = String(t).trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/);
  if (!m) return null;
  return ((+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4].padEnd(3, '0'));
}
function b11FormatTime(ms, sep) {
  ms = Math.max(0, Math.round(ms));
  const h = Math.floor(ms / 3600000), mi = Math.floor(ms % 3600000 / 60000),
    s = Math.floor(ms % 60000 / 1000), milli = ms % 1000;
  return b11Pad(h) + ':' + b11Pad(mi) + ':' + b11Pad(s) + sep + b11Pad(milli, 3);
}
function b11SrtToVtt(srt) {
  const body = String(srt).replace(/\r\n?/g, '\n').trim()
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return 'WEBVTT\n\n' + body + '\n';
}
function b11VttToSrt(vtt) {
  let s = String(vtt).replace(/\r\n?/g, '\n').replace(/^WEBVTT[^\n]*\n/, '').trim();
  s = s.replace(/^(NOTE|STYLE|REGION)[\s\S]*?(?=\n\n|$)/gm, '').trim();
  const blocks = s.split(/\n{2,}/).filter(Boolean);
  const out = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti === -1) continue;
    const timing = lines[ti].replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2')
      .replace(/(\d{2}:\d{2})\.(\d{3})/g, '00:$1,$2').split(/\s+/).slice(0, 3).join(' ');
    const text = lines.slice(ti + 1).join('\n').replace(/<[^>]+>/g, '');
    out.push((out.length + 1) + '\n' + timing + '\n' + text);
  }
  return out.join('\n\n') + '\n';
}
function b11ShiftSrt(srt, shiftSeconds) {
  return String(srt).replace(/(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})/g,
    (all, a, b) => b11FormatTime(b11ParseTime(a) + shiftSeconds * 1000, ',') + ' --> ' +
      b11FormatTime(b11ParseTime(b) + shiftSeconds * 1000, ','));
}
function b11Transpose(text, semitones) {
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const flat = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
  const shiftNote = (n) => {
    const norm = flat[n] || n;
    const i = notes.indexOf(norm);
    return i === -1 ? n : notes[((i + semitones) % 12 + 12) % 12];
  };
  return String(text).replace(/(?<![A-Za-z])([A-G](?:#|b)?)((?:maj|min|m|dim|aug|sus[24]?|add\d+|\d+|°|ø)*)(?:\/([A-G](?:#|b)?))?(?![a-z])/g,
    (all, root, suffix, bass) => shiftNote(root) + (suffix || '') + (bass ? '/' + shiftNote(bass) : ''));
}
function b11CaptionBreak(text, maxChars) {
  const paras = String(text).split(/\n{2,}/);
  return paras.map((p) => {
    const words = p.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      if (line && (line + ' ' + w).length > maxChars) { lines.push(line); line = w; }
      else line = line ? line + ' ' + w : w;
    }
    if (line) lines.push(line);
    const cues = [];
    for (let i = 0; i < lines.length; i += 2) cues.push(lines.slice(i, i + 2).join('\n'));
    return cues.join('\n\n');
  }).join('\n\n');
}
const b11Emi = (p, annualRate, months) => {
  const r = annualRate / 1200;
  return r === 0 ? p / months : p * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
};
function b11Loan(p, annualRate, months, feePct) {
  const emi = b11Emi(p, annualRate, months);
  const fee = p * feePct / 100;
  return { emi, totalPaid: emi * months, interest: emi * months - p, fee,
    totalCost: emi * months + fee };
}
function b11GoldLoan(weightG, ratePerGram24k, karat, ltvPct, annualRate, months) {
  const value = weightG * ratePerGram24k * karat / 24;
  const eligible = value * ltvPct / 100;
  const emi = b11Emi(eligible, annualRate, months);
  return { value, eligible, emi, bulletInterest: eligible * annualRate / 100 * months / 12 };
}
const b11SimpleInterest = (p, ratePct, years) => ({ interest: p * ratePct * years / 100, total: p + p * ratePct * years / 100 });
// __PURE_END__

const b11Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any', min: '0' });
const b11Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };

const BATCH11 = [
  { id: 'heading-checker', cat: 'Developer', name: 'Heading Checker (H1–H6)', desc: 'Check a page\'s heading structure for SEO and accessibility problems.', page: 'heading-checker', run: (b) => {
      const t = b8Text(b, 'Paste page HTML (or just the heading tags)', '<h1>Best Shoes</h1>\n<h2>Running shoes</h2>', 8);
      t.value = '<h1>Best Running Shoes in India</h1>\n<h2>Top picks for beginners</h2>\n<h3>Budget shoes under ₹3,000</h3>\n<h2>How we tested</h2>\n<h4>Comfort scores</h4>';
      const out = b8Out(b);
      const render = () => {
        const r = b11Headings(t.value);
        const tree = r.list.map((h) => '  '.repeat(h.level - 1) + 'H' + h.level + '  ' + (h.text || '(empty)')).join('\n');
        out.textContent = (tree || 'No headings found yet.') + '\n\n' +
          (r.issues.length ? 'Issues to fix:\n• ' + r.issues.join('\n• ') : '✓ Structure looks good: one H1, no skipped levels, no duplicates.');
      };
      t.addEventListener('input', render);
      b.append(copyBtn(() => out.textContent));
      render();
    } },
  { id: 'sitemap-validator', cat: 'Developer', name: 'Sitemap Validator', desc: 'Validate sitemap.xml for duplicate, relative and broken URLs.', page: 'sitemap-validator', run: (b) => {
      const t = b8Text(b, 'Paste your sitemap.xml content', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset>…</urlset>', 8);
      t.value = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://example.com/</loc><lastmod>2026-12-01</lastmod></url>\n  <url><loc>https://example.com/about</loc></url>\n  <url><loc>https://example.com/about</loc></url>\n</urlset>';
      const out = b8Out(b);
      const render = () => {
        const r = b11Sitemap(t.value);
        out.textContent = (r.isIndex ? 'Sitemap index' : 'Sitemap') + ': ' + r.count + ' URL(s), ' + r.lastmodCount + ' with lastmod dates.\n\n' +
          (r.issues.length ? 'Issues to fix:\n• ' + r.issues.join('\n• ') : '✓ No problems found in the checks this tool runs.') +
          (r.urls.length ? '\n\nFirst URLs:\n' + r.urls.slice(0, 10).join('\n') + (r.urls.length > 10 ? '\n… and ' + (r.urls.length - 10) + ' more' : '') : '');
      };
      t.addEventListener('input', render);
      b.append(copyBtn(() => out.textContent));
      render();
    } },
  { id: 'schema-markup-validator', cat: 'Developer', name: 'Schema Markup Validator', desc: 'Check JSON-LD structured data for errors and missing properties.', page: 'schema-markup-validator', run: (b) => {
      const t = b8Text(b, 'Paste JSON-LD (with or without the script tag)', '{"@context":"https://schema.org","@type":"FAQPage",…}', 8);
      t.value = '{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Is delivery free?","acceptedAnswer":{"@type":"Answer","text":"Yes, above ₹499."}}]}';
      const out = b8Out(b);
      const render = () => {
        const results = b11Schema(t.value);
        out.textContent = results.map((r, i) => r.ok
          ? 'Block ' + (i + 1) + ': ✓ valid JSON — type(s): ' + (r.types.join(', ') || 'none') +
            (r.warnings.length ? '\nWarnings:\n• ' + r.warnings.join('\n• ') : '\nNo warnings from the checks this tool runs.')
          : 'Block ' + (i + 1) + ': ✗ invalid JSON — ' + r.error).join('\n\n') +
          '\n\nThis checks syntax and common required properties locally. For rich-result eligibility, also test in Google\'s Rich Results Test.';
      };
      t.addEventListener('input', render);
      b.append(copyBtn(() => out.textContent));
      render();
    } },
  { id: 'mutual-fund-returns-calculator', cat: 'Calculators', name: 'Mutual Fund Returns Calculator', desc: 'Absolute return and CAGR from invested amount, current value and years.', page: 'mutual-fund-returns-calculator', run: (b) => {
      const inv = b11Num(b, 'Total invested (₹)', 300000);
      const cur = b11Num(b, 'Current value (₹)', 452000);
      const yrs = b11Num(b, 'Time held (years)', 4);
      b11Calc(b, [inv, cur, yrs], (out) => {
        const r = b11MfReturns(num(inv.value), num(cur.value), num(yrs.value));
        out.textContent = 'Gain: ' + b6Money(r.gain) + '\nAbsolute return: ' + r.absPct.toFixed(2) + '%\nCAGR (annualised): ' + r.cagr.toFixed(2) + '% per year\n\n' +
          'CAGR is the fair way to compare funds held for different periods. For monthly SIPs, XIRR is more accurate because each instalment was invested on a different date. Past returns do not guarantee future returns.';
      });
    } },
  { id: 'leave-encashment-calculator', cat: 'Calculators', name: 'Leave Encashment Calculator', desc: 'Value of unused earned leave from basic pay plus DA.', page: 'leave-encashment-calculator', run: (b) => {
      const pay = b11Num(b, 'Monthly basic pay + DA (₹)', 45000);
      const days = b11Num(b, 'Unused leave days to encash', 18);
      const divisor = b5Select(b, 'Divisor your company uses', [['30', '30 (most common)'], ['26', '26 (some companies)']], '30');
      b11Calc(b, [pay, days, divisor], (out) => {
        const amt = b11LeaveEncash(num(pay.value), num(days.value), +divisor.value);
        out.textContent = 'Leave encashment: ' + b6Money(amt) + '\nPer day value: ' + b6Money(num(pay.value) / +divisor.value) +
          '\n\nFormula: (basic + DA) ÷ ' + divisor.value + ' × leave days. Encashment during service is usually taxable; at retirement, exemption limits apply under income-tax rules — check with your payroll team.';
      });
    } },
  { id: 'esi-calculator', cat: 'Calculators', name: 'ESI Calculator', desc: 'Employee and employer ESI contribution at 0.75% and 3.25%.', page: 'esi-calculator', run: (b) => {
      const gross = b11Num(b, 'Monthly gross wages (₹)', 18000);
      const limit = b5Select(b, 'Wage limit', [['21000', '₹21,000 (general)'], ['25000', '₹25,000 (persons with disability)']], '21000');
      b11Calc(b, [gross, limit], (out) => {
        const r = b11Esi(num(gross.value), +limit.value);
        out.textContent = r.covered
          ? 'Covered under ESI (wages within the limit).\nEmployee contribution (0.75%): ' + b6Money(r.employee) + ' per month\nEmployer contribution (3.25%): ' + b6Money(r.employer) + ' per month\nTotal to ESIC: ' + b6Money(r.total) + ' per month (' + b6Money(r.total * 12) + ' per year)\nTake-home after ESI deduction: ' + b6Money(num(gross.value) - r.employee)
          : 'Gross wages are above the ₹' + (+limit.value).toLocaleString('en-IN') + ' limit, so ESI contribution is generally not payable for this employee (coverage can continue till the end of the contribution period if wages crossed the limit mid-period).';
      });
    } },
  { id: 'professional-tax-calculator', cat: 'Calculators', name: 'Professional Tax Calculator', desc: 'Monthly professional tax for Maharashtra, Karnataka, West Bengal and Gujarat.', page: 'professional-tax-calculator', run: (b) => {
      const state = b5Select(b, 'State', [['mh', 'Maharashtra'], ['ka', 'Karnataka'], ['wb', 'West Bengal'], ['gj', 'Gujarat']], 'mh');
      const gross = b11Num(b, 'Monthly gross salary (₹)', 60000);
      const female = b5Select(b, 'Employee', [['m', 'Male'], ['f', 'Female (Maharashtra exemption up to ₹25,000)']], 'm');
      b11Calc(b, [state, gross, female], (out) => {
        const monthly = b11ProfTax(state.value, num(gross.value), female.value === 'f', false);
        const feb = b11ProfTax(state.value, num(gross.value), female.value === 'f', true);
        const yearly = monthly * 11 + feb;
        out.textContent = 'Professional tax: ' + b6Money(monthly) + ' per month' +
          (feb !== monthly ? ' (' + b6Money(feb) + ' in February)' : '') +
          '\nYearly total at this salary: ' + b6Money(yearly) +
          '\n\nSlabs change by state notification — confirm the current slab with your payroll team before filing. Some states (like Delhi and Haryana) do not levy professional tax.';
      });
    } },
  { id: 'depreciation-calculator', cat: 'Calculators', name: 'Depreciation Calculator', desc: 'Straight-line and written-down-value depreciation, year by year.', page: 'depreciation-calculator', run: (b) => {
      const cost = b11Num(b, 'Asset cost (₹)', 500000);
      const salvage = b11Num(b, 'Salvage / scrap value (₹)', 50000);
      const life = b11Num(b, 'Useful life (years)', 5);
      const method = b5Select(b, 'Method', [['slm', 'Straight line (equal every year)'], ['wdv', 'Written down value (percentage of book value)']], 'slm');
      const rate = b11Num(b, 'WDV rate (% per year, only for WDV)', 40);
      b11Calc(b, [cost, salvage, life, method, rate], (out) => {
        const rows = b11Depreciation(num(cost.value), num(salvage.value), Math.max(1, Math.round(num(life.value))), method.value, num(rate.value));
        out.textContent = rows.map((r) => 'Year ' + r.year + ': depreciation ' + b6Money(r.dep) + ' · book value ' + b6Money(r.book)).join('\n') +
          '\n\nTotal depreciation: ' + b6Money(num(cost.value) - rows[rows.length - 1].book) +
          '. Income-tax depreciation follows Income-tax Act blocks and rates, which can differ from this book calculation.';
      });
    } },
  { id: 'eoq-calculator', cat: 'Business', name: 'EOQ Calculator', desc: 'Economic order quantity, order cycle and total inventory cost.', page: 'eoq-calculator', run: (b) => {
      const demand = b11Num(b, 'Annual demand (units)', 12000);
      const order = b11Num(b, 'Cost per order (₹)', 800);
      const holding = b11Num(b, 'Holding cost per unit per year (₹)', 24);
      b11Calc(b, [demand, order, holding], (out) => {
        const r = b11Eoq(num(demand.value), num(order.value), num(holding.value));
        out.textContent = 'Economic order quantity: ' + Math.round(r.eoq).toLocaleString('en-IN') + ' units per order\nOrders per year: ' + r.orders.toFixed(1) +
          '\nOrder every: ' + Math.round(r.cycleDays) + ' days\nAnnual ordering cost: ' + b6Money(r.orderingCost) +
          '\nAnnual holding cost: ' + b6Money(r.holdingCost) + '\nTotal relevant cost: ' + b6Money(r.totalCost) +
          '\n\nEOQ balances ordering cost against storage cost. Add safety stock separately for demand or delivery delays.';
      });
    } },
  { id: 'construction-cost-calculator', cat: 'Calculators', name: 'Construction Cost Calculator', desc: 'Estimate home construction cost from built-up area and rate per sq ft.', page: 'construction-cost-calculator', run: (b) => {
      const area = b11Num(b, 'Built-up area (sq ft)', 1500);
      const rate = b11Num(b, 'Construction rate (₹ per sq ft)', 2000);
      b11Calc(b, [area, rate], (out) => {
        const r = b11Construction(num(area.value), num(rate.value));
        out.textContent = 'Estimated construction cost: ' + b6Money(r.total) +
          '\n\nRough split:\n• Materials (~60%): ' + b6Money(r.materials) +
          '\n• Labour (~25%): ' + b6Money(r.labour) +
          '\n• Fittings and finishing (~10%): ' + b6Money(r.fittings) +
          '\n• Miscellaneous (~5%): ' + b6Money(r.misc) +
          '\n\nRates vary a lot by city and finish level (basic homes often ₹1,600–2,200/sq ft, premium higher). Land, approvals, compound wall and interiors are extra.';
      });
    } },
  { id: 'tyre-size-calculator', cat: 'Calculators', name: 'Tyre Size Calculator', desc: 'Compare two tyre sizes: diameter, circumference and speedometer error.', page: 'tyre-size-calculator', run: (b) => {
      const a = b5Field(b, 'Current tyre size', { type: 'text', value: '205/55 R16' });
      const c = b5Field(b, 'New tyre size', { type: 'text', value: '225/45 R17' });
      b11Calc(b, [a, c], (out) => {
        const t1 = b11Tyre(a.value), t2 = b11Tyre(c.value);
        if (!t1 || !t2) { out.textContent = 'Enter sizes like 205/55 R16 — width / sidewall % R rim inches, as printed on the tyre sidewall.'; return; }
        const diff = (t2.diameter - t1.diameter) / t1.diameter * 100;
        const speedAt100 = 100 * t2.diameter / t1.diameter;
        out.textContent = 'Current: diameter ' + t1.diameter.toFixed(1) + ' mm · circumference ' + t1.circumference.toFixed(0) + ' mm · ' + t1.revPerKm.toFixed(0) + ' rev/km' +
          '\nNew: diameter ' + t2.diameter.toFixed(1) + ' mm · circumference ' + t2.circumference.toFixed(0) + ' mm · ' + t2.revPerKm.toFixed(0) + ' rev/km' +
          '\nDiameter difference: ' + (diff >= 0 ? '+' : '') + diff.toFixed(2) + '%' +
          '\nWhen the speedometer shows 100 km/h, actual speed ≈ ' + speedAt100.toFixed(1) + ' km/h.' +
          '\n\nStaying within about ±3% of the original diameter is the usual guidance. Check load index, speed rating and wheel-arch clearance before changing size.';
      });
    } },
  { id: 'trip-cost-calculator', cat: 'Calculators', name: 'Trip Cost Calculator', desc: 'Fuel, toll, food and stay for a road trip, split per person.', page: 'trip-cost-calculator', run: (b) => {
      const dist = b11Num(b, 'Total distance, both ways (km)', 800);
      const mileage = b11Num(b, 'Vehicle mileage (km per litre)', 16);
      const fuelPrice = b11Num(b, 'Fuel price (₹ per litre)', 105);
      const toll = b11Num(b, 'Tolls and parking total (₹)', 1200);
      const days = b11Num(b, 'Trip days', 3);
      const food = b11Num(b, 'Food per person per day (₹)', 700);
      const nights = b11Num(b, 'Hotel nights', 2);
      const stay = b11Num(b, 'Stay per night, whole group (₹)', 2500);
      const other = b11Num(b, 'Other costs (₹)', 1000);
      const people = b11Num(b, 'People sharing', 4);
      b11Calc(b, [dist, mileage, fuelPrice, toll, days, food, nights, stay, other, people], (out) => {
        const r = b11Trip({ distance: num(dist.value), mileage: num(mileage.value), fuelPrice: num(fuelPrice.value),
          toll: num(toll.value), days: num(days.value), foodPerDay: num(food.value), nights: num(nights.value),
          stayPerNight: num(stay.value), other: num(other.value), people: Math.max(1, num(people.value)) });
        out.textContent = 'Fuel: ' + r.fuelLitres.toFixed(1) + ' litres = ' + b6Money(r.fuel) +
          '\nFood: ' + b6Money(r.food) + ' · Stay: ' + b6Money(r.stay) +
          '\nTotal trip cost: ' + b6Money(r.total) + '\nPer person: ' + b6Money(r.perPerson) +
          '\n\nAdd a buffer for detours, AC mileage drop and price changes on the way.';
      });
    } },
  { id: 'blood-pressure-checker', cat: 'Calculators', name: 'Blood Pressure Checker', desc: 'See which category your systolic/diastolic reading falls into.', page: 'blood-pressure-checker', run: (b) => {
      const sys = b11Num(b, 'Systolic — top number (mmHg)', 118);
      const dia = b11Num(b, 'Diastolic — bottom number (mmHg)', 76);
      b11Calc(b, [sys, dia], (out) => {
        const r = b11Bp(num(sys.value), num(dia.value));
        out.textContent = num(sys.value) + '/' + num(dia.value) + ' mmHg — ' + r.cat + '\n\n' + r.note +
          '\n\nCategories follow the ACC/AHA ranges. This tool only labels a reading; it does not diagnose or treat anything. Measure seated, rested, with the cuff at heart level.';
      });
    } },
  { id: 'waist-hip-ratio-calculator', cat: 'Calculators', name: 'Waist–Hip Ratio Calculator', desc: 'Waist-to-hip ratio with WHO cut-offs for central obesity risk.', page: 'waist-hip-ratio-calculator', run: (b) => {
      const waist = b11Num(b, 'Waist circumference (cm)', 86);
      const hip = b11Num(b, 'Hip circumference (cm)', 98);
      const sex = b5Select(b, 'Sex', [['m', 'Male'], ['f', 'Female']], 'm');
      b11Calc(b, [waist, hip, sex], (out) => {
        const r = b11Whr(num(waist.value), num(hip.value), sex.value === 'f');
        out.textContent = 'Waist–hip ratio: ' + r.ratio.toFixed(2) + '\nWHO cut-off for ' + (sex.value === 'f' ? 'women' : 'men') + ': ' + r.limit.toFixed(2) +
          '\n' + r.risk + '.\n\nMeasure the waist at the navel level and hips at the widest point, tape snug but not tight. Ratio complements BMI because it shows where fat is stored.';
      });
    } },
  { id: 'meditation-timer', cat: 'Productivity', name: 'Meditation Timer', desc: 'A calm countdown with a gentle bell at the start and end.', page: 'meditation-timer', run: (b) => {
      const mins = b5Select(b, 'Session length', [['5', '5 minutes'], ['10', '10 minutes'], ['15', '15 minutes'], ['20', '20 minutes'], ['30', '30 minutes'], ['45', '45 minutes'], ['60', '60 minutes']], '10');
      const bellEvery = b5Select(b, 'Interval bell', [['0', 'No interval bell'], ['5', 'Every 5 minutes'], ['10', 'Every 10 minutes']], '0');
      const out = b8Out(b);
      let timer = null, remaining = 0, audio = null;
      const bell = () => {
        try {
          audio = audio || new (window.AudioContext || window.webkitAudioContext)();
          const o = audio.createOscillator(), g = audio.createGain();
          o.frequency.value = 528; o.type = 'sine';
          g.gain.setValueAtTime(0.25, audio.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 2.5);
          o.connect(g); g.connect(audio.destination);
          o.start(); o.stop(audio.currentTime + 2.5);
        } catch (e) { /* sound is optional */ }
      };
      const show = () => { out.textContent = 'Time remaining: ' + b11Pad(Math.floor(remaining / 60)) + ':' + b11Pad(remaining % 60) + '\nSit comfortably, breathe naturally, and return attention to the breath when the mind wanders.'; };
      const stop = () => { if (timer) clearInterval(timer); timer = null; };
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
          stop(); remaining = +mins.value * 60; bell(); show();
          timer = setInterval(() => {
            remaining--;
            if (+bellEvery.value && remaining > 0 && remaining % (+bellEvery.value * 60) === 0) bell();
            if (remaining <= 0) { stop(); remaining = 0; bell(); out.textContent = 'Session complete. Open your eyes slowly. 🙏'; return; }
            show();
          }, 1000);
        } }, 'Start meditation'),
        el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Paused. Press Start to begin a fresh session.'; } }, 'Stop'), out);
      out.textContent = 'Choose a length and press Start. A soft bell marks the beginning and the end — keep this tab open.';
    } },
  { id: 'target-cgpa-calculator', cat: 'Education', name: 'Target CGPA Calculator', desc: 'Find the SGPA you need in remaining semesters to hit a target CGPA.', page: 'target-cgpa-calculator', run: (b) => {
      const cur = b11Num(b, 'Current CGPA (out of 10)', 7.8);
      const done = b11Num(b, 'Credits completed so far', 80);
      const target = b11Num(b, 'Target CGPA', 8.5);
      const left = b11Num(b, 'Credits remaining', 80);
      b11Calc(b, [cur, done, target, left], (out) => {
        const r = b11TargetCgpa(num(cur.value), num(done.value), num(target.value), num(left.value));
        out.textContent = r.alreadyThere
          ? 'You are already at or above the target even before the remaining credits — maintain your current pace to stay there.'
          : 'You need an average SGPA of ' + r.needed.toFixed(2) + ' across the remaining ' + num(left.value) + ' credits.\n' +
            (r.possible ? 'That is achievable — plan subject-wise: protect high-credit subjects first, since they move the CGPA most.'
              : 'That is above 10, so the target is not reachable in the remaining credits. The highest CGPA still possible is ' +
                ((num(cur.value) * num(done.value) + 10 * num(left.value)) / (num(done.value) + num(left.value))).toFixed(2) + '.');
      });
    } },
  { id: 'percentile-calculator', cat: 'Education', name: 'Percentile Calculator', desc: 'Percentile from rank, or from your score against a list of scores.', page: 'percentile-calculator', run: (b) => {
      const rank = b11Num(b, 'Your rank', 450);
      const total = b11Num(b, 'Total candidates', 100000);
      const score = b11Num(b, 'Your score (for list mode)', 72);
      const list = b8Text(b, 'Score list, comma or space separated (optional)', '55, 61, 72, 80, 72, 90', 3);
      list.value = '42, 55, 61, 66, 72, 72, 78, 80, 85, 90';
      b11Calc(b, [rank, total, score, list], (out) => {
        const scores = (list.value.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
        out.textContent = 'From rank: ' + b11PercentileFromRank(num(rank.value), num(total.value)).toFixed(2) + ' percentile' +
          ' (rank ' + num(rank.value).toLocaleString('en-IN') + ' of ' + num(total.value).toLocaleString('en-IN') + ')\n' +
          (scores.length ? 'From score list: ' + b11ScorePercentile(scores, num(score.value)).toFixed(1) + ' percentile among ' + scores.length + ' scores' : '') +
          '\n\nPercentile is not percentage: 99 percentile means you scored better than about 99% of candidates. Exams like CAT normalise scores across shifts, so official percentiles can differ slightly.';
      });
    } },
  { id: 'negative-marking-calculator', cat: 'Education', name: 'Negative Marking Calculator', desc: 'Final score with negative marking for JEE, NEET, SSC and similar exams.', page: 'negative-marking-calculator', run: (b) => {
      const totalQ = b11Num(b, 'Total questions', 100);
      const correct = b11Num(b, 'Correct answers', 62);
      const wrong = b11Num(b, 'Wrong answers', 18);
      const marks = b11Num(b, 'Marks per correct answer', 4);
      const penalty = b11Num(b, 'Negative marks per wrong answer', 1);
      b11Calc(b, [totalQ, correct, wrong, marks, penalty], (out) => {
        const r = b11Negative({ totalQ: num(totalQ.value), correct: num(correct.value), wrong: num(wrong.value),
          marksPer: num(marks.value), penalty: num(penalty.value) });
        out.textContent = 'Final score: ' + r.score + ' / ' + r.max + ' (' + r.pct.toFixed(1) + '%)' +
          '\nAttempted: ' + r.attempted + ' · Unattempted: ' + r.unattempted +
          '\nAccuracy: ' + r.accuracy.toFixed(1) + '% of attempted' +
          '\nMarks lost to negative marking: ' + r.lostToPenalty +
          '\n\nGuessing is worth it only when you can eliminate options: with +' + num(marks.value) + '/−' + num(penalty.value) +
          ', a blind guess among 4 options breaks even only if your chance of being right beats ' +
          (num(penalty.value) / (num(marks.value) + num(penalty.value)) * 100).toFixed(0) + '%.';
      });
    } },
  { id: 'srt-to-vtt-converter', cat: 'Creator', name: 'SRT to VTT Converter', desc: 'Convert SubRip subtitles to WebVTT for HTML5 video players.', page: 'srt-to-vtt-converter', run: (b) => {
      const t = b8Text(b, 'Paste SRT subtitles', '1\n00:00:01,000 --> 00:00:04,000\nHello world', 8);
      t.value = '1\n00:00:01,000 --> 00:00:04,500\nWelcome to the channel.\n\n2\n00:00:05,000 --> 00:00:08,000\nToday we learn subtitles.';
      const out = b8Out(b);
      const render = () => { out.textContent = t.value.trim() ? b11SrtToVtt(t.value) : 'Paste SRT content above.'; };
      t.addEventListener('input', render);
      b.append(copyBtn(() => b11SrtToVtt(t.value)),
        el('button', { type: 'button', onclick: () => download(new Blob([b11SrtToVtt(t.value)], { type: 'text/vtt;charset=utf-8' }), 'subtitles.vtt') }, 'Download .vtt file'));
      render();
    } },
  { id: 'vtt-to-srt-converter', cat: 'Creator', name: 'VTT to SRT Converter', desc: 'Convert WebVTT subtitles to SRT for editors and uploads.', page: 'vtt-to-srt-converter', run: (b) => {
      const t = b8Text(b, 'Paste WebVTT subtitles', 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello world', 8);
      t.value = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.500\nWelcome to the channel.\n\n00:00:05.000 --> 00:00:08.000\nToday we learn subtitles.';
      const out = b8Out(b);
      const render = () => { out.textContent = t.value.trim() ? b11VttToSrt(t.value) : 'Paste VTT content above.'; };
      t.addEventListener('input', render);
      b.append(copyBtn(() => b11VttToSrt(t.value)),
        el('button', { type: 'button', onclick: () => download(new Blob([b11VttToSrt(t.value)], { type: 'text/plain;charset=utf-8' }), 'subtitles.srt') }, 'Download .srt file'));
      render();
    } },
  { id: 'subtitle-shifter', cat: 'Creator', name: 'Subtitle Shifter', desc: 'Shift SRT subtitle timing forward or backward by seconds.', page: 'subtitle-shifter', run: (b) => {
      const t = b8Text(b, 'Paste SRT subtitles', '1\n00:00:01,000 --> 00:00:04,000\nHello world', 8);
      t.value = '1\n00:00:10,000 --> 00:00:13,500\nThis line appears ten seconds in.';
      const shift = b5Field(b, 'Shift by seconds (negative = earlier, e.g. -2.5)', { type: 'number', value: '2.5', step: '0.1' });
      const out = b8Out(b);
      const render = () => { out.textContent = b11ShiftSrt(t.value, num(shift.value)); };
      b6Listen([t, shift], render);
      b.append(copyBtn(() => b11ShiftSrt(t.value, num(shift.value))),
        el('button', { type: 'button', onclick: () => download(new Blob([b11ShiftSrt(t.value, num(shift.value))], { type: 'text/plain;charset=utf-8' }), 'subtitles-shifted.srt') }, 'Download shifted .srt'));
      render();
    } },
  { id: 'chord-transposer', cat: 'Creator', name: 'Chord Transposer', desc: 'Transpose song chords up or down by semitones, instantly.', page: 'chord-transposer', run: (b) => {
      const t = b8Text(b, 'Chords or chord sheet (chords in capitals work best)', 'C  Am  F  G', 6);
      t.value = 'C          Am\nTum hi ho, ab tum hi ho\nF          G\nZindagi ab tum hi ho';
      const semis = b5Select(b, 'Transpose by', [['-6', '−6 semitones'], ['-5', '−5'], ['-4', '−4'], ['-3', '−3'], ['-2', '−2 (whole step down)'], ['-1', '−1'], ['1', '+1'], ['2', '+2 (whole step up)'], ['3', '+3'], ['4', '+4'], ['5', '+5'], ['6', '+6 (tritone)']], '2');
      const out = b8Out(b);
      const render = () => { out.textContent = b11Transpose(t.value, +semis.value); };
      b6Listen([t, semis], render);
      b.append(copyBtn(() => b11Transpose(t.value, +semis.value)));
      render();
    } },
  { id: 'caption-line-breaker', cat: 'Creator', name: 'Caption Line Breaker', desc: 'Break captions into short readable lines for Reels and Shorts.', page: 'caption-line-breaker', run: (b) => {
      const t = b8Text(b, 'Caption text (blank line = new caption)', 'Type the words you want on screen…', 6);
      t.value = 'This one small habit changed my mornings completely and it takes only five minutes every single day.';
      const width = b5Select(b, 'Characters per line', [['24', '24 (big bold Shorts text)'], ['32', '32 (Reels / Shorts)'], ['42', '42 (standard subtitles)']], '32');
      const out = b8Out(b);
      const render = () => { out.textContent = b11CaptionBreak(t.value, +width.value); };
      b6Listen([t, width], render);
      b.append(copyBtn(() => b11CaptionBreak(t.value, +width.value)));
      render();
    } },
  { id: 'resize-image-to-200kb', cat: 'Images', name: 'Resize Image to 200 KB', desc: 'Shrink a photo under 200 KB for forms and uploads.', page: 'resize-image-to-200kb', run: (b) => b4TargetKb(b, 200) },
  { id: 'resize-image-to-500kb', cat: 'Images', name: 'Resize Image to 500 KB', desc: 'Compress a photo under 500 KB while keeping it clear.', page: 'resize-image-to-500kb', run: (b) => b4TargetKb(b, 500) },
  { id: 'resize-image-to-1mb', cat: 'Images', name: 'Resize Image to 1 MB', desc: 'Bring a large photo under 1 MB (1,024 KB) for email and portals.', page: 'resize-image-to-1mb', run: (b) => b4TargetKb(b, 1024) },
  { id: 'personal-loan-emi-calculator', cat: 'Calculators', name: 'Personal Loan EMI Calculator', desc: 'EMI, total interest and processing-fee cost of a personal loan.', page: 'personal-loan-emi-calculator', run: (b) => {
      const p = b11Num(b, 'Loan amount (₹)', 300000);
      const rate = b11Num(b, 'Interest rate (% per year)', 13);
      const months = b11Num(b, 'Tenure (months)', 36);
      const fee = b11Num(b, 'Processing fee (% of loan)', 2);
      b11Calc(b, [p, rate, months, fee], (out) => {
        const r = b11Loan(num(p.value), num(rate.value), Math.max(1, num(months.value)), num(fee.value));
        out.textContent = 'Monthly EMI: ' + b6Money(r.emi) +
          '\nTotal interest: ' + b6Money(r.interest) +
          '\nProcessing fee: ' + b6Money(r.fee) + ' (plus GST on the fee)' +
          '\nTotal cost of the loan: ' + b6Money(r.totalCost) +
          '\n\nPersonal loans are unsecured, so rates are higher than home or gold loans. Compare the total cost, not just the EMI — a longer tenure lowers the EMI but raises total interest.';
      });
    } },
  { id: 'gold-loan-calculator', cat: 'Calculators', name: 'Gold Loan Calculator', desc: 'Eligible gold loan amount from weight, purity and LTV, with EMI.', page: 'gold-loan-calculator', run: (b) => {
      const weight = b11Num(b, 'Gold weight (grams)', 20);
      const rateG = b11Num(b, 'Today\'s 24K gold rate (₹ per gram)', 7800);
      const karat = b5Select(b, 'Purity', [['22', '22 karat (most jewellery)'], ['24', '24 karat'], ['18', '18 karat'], ['14', '14 karat']], '22');
      const ltv = b11Num(b, 'Loan-to-value the lender offers (%)', 75);
      const rate = b11Num(b, 'Interest rate (% per year)', 11);
      const months = b11Num(b, 'Tenure (months)', 12);
      b11Calc(b, [weight, rateG, karat, ltv, rate, months], (out) => {
        const r = b11GoldLoan(num(weight.value), num(rateG.value), +karat.value, num(ltv.value), num(rate.value), Math.max(1, num(months.value)));
        out.textContent = 'Gold value at entered rate: ' + b6Money(r.value) +
          '\nEligible loan at ' + num(ltv.value) + '% LTV: ' + b6Money(r.eligible) +
          '\nEMI option: ' + b6Money(r.emi) + ' per month' +
          '\nBullet repayment interest for the full tenure: ' + b6Money(r.bulletInterest) + ' (pay interest + principal at the end)' +
          '\n\nEnter today\'s rate from your jeweller or bank. Stones and making charges are not counted in gold value, and lenders cap LTV by RBI rules.';
      });
    } },
  { id: 'simple-interest-calculator', cat: 'Calculators', name: 'Simple Interest Calculator', desc: 'Simple interest and maturity amount for loans and deposits.', page: 'simple-interest-calculator', run: (b) => {
      const p = b11Num(b, 'Principal (₹)', 100000);
      const rate = b11Num(b, 'Rate (% per year)', 8);
      const years = b11Num(b, 'Time (years)', 3);
      b11Calc(b, [p, rate, years], (out) => {
        const r = b11SimpleInterest(num(p.value), num(rate.value), num(years.value));
        const compound = num(p.value) * Math.pow(1 + num(rate.value) / 100, num(years.value));
        out.textContent = 'Simple interest: ' + b6Money(r.interest) + '\nTotal amount: ' + b6Money(r.total) +
          '\nInterest per year: ' + b6Money(num(p.value) * num(rate.value) / 100) +
          '\n\nFor comparison, yearly compounding at the same rate would give ' + b6Money(compound) +
          ' — the gap grows with time, which is why compounding matters for savings.';
      });
    } },
  { id: 'home-loan-emi-calculator', cat: 'Calculators', name: 'Home Loan EMI Calculator', desc: 'Home loan EMI, total interest and the share of your income it takes.', page: 'home-loan-emi-calculator', run: (b) => {
      const p = b11Num(b, 'Home loan amount (₹)', 4000000);
      const rate = b11Num(b, 'Interest rate (% per year)', 8.7);
      const years = b11Num(b, 'Tenure (years)', 20);
      const income = b11Num(b, 'Monthly take-home income (₹, optional)', 90000);
      b11Calc(b, [p, rate, years, income], (out) => {
        const months = Math.max(1, Math.round(num(years.value) * 12));
        const r = b11Loan(num(p.value), num(rate.value), months, 0);
        const share = num(income.value) > 0 ? r.emi / num(income.value) * 100 : 0;
        out.textContent = 'Monthly EMI: ' + b6Money(r.emi) +
          '\nTotal interest over ' + num(years.value) + ' years: ' + b6Money(r.interest) +
          '\nTotal repayment: ' + b6Money(r.totalPaid) +
          (share ? '\nEMI is ' + share.toFixed(0) + '% of your take-home income' + (share > 40 ? ' — above the ~40% level lenders and planners usually treat as comfortable.' : ' — within the ~40% level usually treated as comfortable.') : '') +
          '\n\nEven a small rate difference or a part-prepayment in the early years saves lakhs, because early EMIs are mostly interest. Registration, stamp duty and insurance are extra.';
      });
    } },
];
TOOLS.push(...BATCH11);
for (const t of BATCH11) SLUGS[t.id] = t.page;

// ---------- batch 12 tools ----------
// __PURE_START__
const b12CmToFeet = (cm) => {
  const totalInches = cm / 2.54;
  const feet = Math.floor(totalInches / 12);
  return { feetDecimal: cm / 30.48, feet, inches: totalInches - feet * 12, totalInches };
};
const b12KgToLbs = (kg) => {
  const lbs = kg * 2.2046226218;
  const whole = Math.floor(lbs);
  return { lbs, whole, ounces: (lbs - whole) * 16 };
};
const b12CToF = (c) => c * 9 / 5 + 32;
const b12FToC = (f) => (f - 32) * 5 / 9;
const b12InchToCm = (inch) => inch * 2.54;
const b12Acre = (acres) => ({ sqft: acres * 43560, sqyd: acres * 4840,
  hectares: acres * 0.40468564224, sqm: acres * 4046.8564224 });
const b12Emi = (p, annualRate, months) => {
  const r = annualRate / 1200;
  return r === 0 ? p / months : p * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
};
function b12Prepay(p, annualRate, months, extraMonthly, lump, lumpMonth) {
  const r = annualRate / 1200;
  const emi = b12Emi(p, annualRate, months);
  const simulate = (extra, lumpAmt) => {
    let bal = p, interest = 0, m = 0;
    while (bal > 0.005 && m < months + 600) {
      m++;
      const i = bal * r;
      interest += i;
      let pay = emi + extra - i;
      if (lumpAmt && m === lumpMonth) pay += lumpAmt;
      bal -= Math.min(pay, bal);
    }
    return { months: m, interest };
  };
  const base = simulate(0, 0);
  const fast = simulate(extraMonthly, lump);
  return { emi, baseMonths: base.months, baseInterest: base.interest,
    newMonths: fast.months, newInterest: fast.interest,
    monthsSaved: base.months - fast.months, interestSaved: base.interest - fast.interest };
}
function b12CardEmi(amount, annualRate, months, feePct) {
  const emi = b12Emi(amount, annualRate, months);
  const fee = amount * feePct / 100;
  return { emi, interest: emi * months - amount, fee, total: emi * months + fee };
}
const b12WorkingCapital = (ca, cl) => ({ wc: ca - cl, ratio: cl > 0 ? ca / cl : NaN });
const b12CurrentRatio = (ca, inventory, cl) => ({
  current: cl > 0 ? ca / cl : NaN, quick: cl > 0 ? (ca - inventory) / cl : NaN });
const b12DebtEquity = (debt, equity) => equity !== 0 ? debt / equity : NaN;
function b12Ebitda(netProfit, interest, tax, depreciation, amortisation, revenue) {
  const ebitda = netProfit + interest + tax + depreciation + amortisation;
  return { ebitda, margin: revenue > 0 ? ebitda / revenue * 100 : NaN };
}
function b12Tax(amount, ratePct, mode) {
  if (mode === 'remove') {
    const net = amount / (1 + ratePct / 100);
    return { net, tax: amount - net, gross: amount };
  }
  const tax = amount * ratePct / 100;
  return { net: amount, tax, gross: amount + tax };
}
function b12GoldMaking(weightG, ratePerGram24k, karat, makingPct, wastagePct, gstPct) {
  const goldValue = weightG * ratePerGram24k * karat / 24;
  const making = goldValue * makingPct / 100;
  const wastage = goldValue * wastagePct / 100;
  const subtotal = goldValue + making + wastage;
  const gst = subtotal * gstPct / 100;
  return { goldValue, making, wastage, subtotal, gst, total: subtotal + gst };
}
const b12Nsc = (p, ratePct, years) => {
  const maturity = p * Math.pow(1 + ratePct / 100, years || 5);
  return { maturity, interest: maturity - p };
};
function b12Ssy(yearlyDeposit, ratePct, depositYears, totalYears) {
  const dy = depositYears || 15, ty = totalYears || 21;
  let balance = 0;
  for (let y = 1; y <= ty; y++) {
    if (y <= dy) balance += yearlyDeposit;
    balance *= (1 + ratePct / 100);
  }
  const deposits = yearlyDeposit * dy;
  return { deposits, maturity: balance, interest: balance - deposits };
}
const B12_IBAN_LENGTHS = { GB: 22, DE: 22, FR: 27, AE: 23, SA: 24, CH: 21, NL: 18,
  ES: 24, IT: 27, BE: 16, IE: 22, QA: 29, KW: 30, PK: 24, SG: 0, AU: 0 };
function b12Iban(input) {
  const s = String(input).replace(/[\s-]/g, '').toUpperCase();
  const formatted = s.replace(/(.{4})/g, '$1 ').trim();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{4,30}$/.test(s)) {
    return { valid: false, formatted, reason: 'An IBAN starts with a 2-letter country code and 2 check digits, followed by the account number (letters and digits only).' };
  }
  const country = s.slice(0, 2);
  const expected = B12_IBAN_LENGTHS[country];
  if (expected === 0) return { valid: false, formatted, country, reason: country + ' does not use IBAN — ask the bank for the local account format (for example BSB + account number in Australia).' };
  if (expected && s.length !== expected) {
    return { valid: false, formatted, country, reason: 'A ' + country + ' IBAN is ' + expected + ' characters; this one is ' + s.length + '.' };
  }
  const rearranged = s.slice(4) + s.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of code) remainder = (remainder * 10 + (+digit)) % 97;
  }
  const valid = remainder === 1;
  return { valid, formatted, country,
    reason: valid ? 'Length and mod-97 check digits are correct.' :
      'Check digits do not match — a character is likely mistyped. Re-copy the IBAN from the source document.' };
}
function b12Isbn(input) {
  const s = String(input).replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (10 - i) * (s[i] === 'X' ? 10 : +s[i]);
    const valid = sum % 11 === 0;
    let isbn13 = null;
    if (valid) {
      const core = '978' + s.slice(0, 9);
      let t = 0;
      for (let i = 0; i < 12; i++) t += (+core[i]) * (i % 2 ? 3 : 1);
      isbn13 = core + ((10 - t % 10) % 10);
    }
    return { valid, type: 'ISBN-10', isbn13 };
  }
  if (/^\d{13}$/.test(s)) {
    let t = 0;
    for (let i = 0; i < 13; i++) t += (+s[i]) * (i % 2 ? 3 : 1);
    return { valid: t % 10 === 0, type: 'ISBN-13', isbn13: s,
      prefixOk: s.startsWith('978') || s.startsWith('979') };
  }
  return { valid: false, type: null, reason: 'Enter 10 or 13 characters (digits, hyphens allowed; ISBN-10 may end in X).' };
}
function b12Apa(o) {
  const authors = String(o.authors || '').split('\n').map((a) => a.trim()).filter(Boolean);
  let authorStr = '';
  if (authors.length === 1) authorStr = authors[0];
  else if (authors.length > 1) {
    authorStr = authors.slice(0, -1).join(', ') + ', & ' + authors[authors.length - 1];
  }
  const year = '(' + (o.year || 'n.d.') + ').';
  const title = String(o.title || '').trim();
  const sentenceTitle = title ? title.charAt(0).toUpperCase() + title.slice(1) : '';
  if (o.type === 'journal') {
    let out = authorStr + ' ' + year + ' ' + sentenceTitle + '. *' + (o.source || '') + '*';
    if (o.volume) out += ', *' + o.volume + '*';
    if (o.issue) out += '(' + o.issue + ')';
    if (o.pages) out += ', ' + o.pages;
    out += '.';
    if (o.doi) out += ' https://doi.org/' + String(o.doi).replace(/^https?:\/\/doi\.org\//, '');
    return out;
  }
  if (o.type === 'website') {
    let out = authorStr + ' ' + year + ' *' + sentenceTitle + '*. ' + (o.source || '') + '.';
    if (o.url) out += ' ' + o.url;
    return out;
  }
  let out = authorStr + ' ' + year + ' *' + sentenceTitle + '*.';
  if (o.source) out += ' ' + o.source + '.';
  return out;
}
const b12TimesTable = (n, upto) =>
  Array.from({ length: upto }, (_, i) => n + ' × ' + (i + 1) + ' = ' + n * (i + 1));
function b12Rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function b12Worksheet(op, count, min, max, seed) {
  const rand = b12Rng(seed || 1);
  const pick = () => min + Math.floor(rand() * (max - min + 1));
  const out = [];
  for (let i = 0; i < count; i++) {
    let a = pick(), b = pick(), q, ans;
    if (op === 'add') { q = a + ' + ' + b; ans = a + b; }
    else if (op === 'sub') { if (b > a) [a, b] = [b, a]; q = a + ' − ' + b; ans = a - b; }
    else if (op === 'mul') { q = a + ' × ' + b; ans = a * b; }
    else { b = Math.max(2, b); ans = a; q = (a * b) + ' ÷ ' + b; }
    out.push({ q, a: ans });
  }
  return out;
}
function b12Scramble(word, seed) {
  const rand = b12Rng(seed || 7);
  const letters = String(word).split('');
  if (letters.length < 2) return word;
  for (let attempt = 0; attempt < 10; attempt++) {
    const arr = letters.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    if (arr.join('') !== word) return arr.join('');
  }
  return letters.slice().reverse().join('');
}
function b12Anagrams(word) {
  const s = String(word).toLowerCase().replace(/[^a-z]/g, '');
  if (!s || s.length > 8) return [];
  const results = new Set();
  const used = new Array(s.length).fill(false);
  const build = (prefix) => {
    if (prefix.length === s.length) { results.add(prefix); return; }
    for (let i = 0; i < s.length; i++) {
      if (used[i]) continue;
      used[i] = true; build(prefix + s[i]); used[i] = false;
    }
  };
  build('');
  return [...results].sort();
}
const B12_ELEMENTS = { H: 1.008, He: 4.003, Li: 6.94, Be: 9.012, B: 10.81, C: 12.011,
  N: 14.007, O: 15.999, F: 18.998, Ne: 20.18, Na: 22.99, Mg: 24.305, Al: 26.982,
  Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078,
  Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38,
  Br: 79.904, Ag: 107.868, Sn: 118.71, I: 126.904, Ba: 137.327, Au: 196.967,
  Hg: 200.592, Pb: 207.2 };
function b12MolarMass(formula) {
  const s = String(formula).replace(/\s/g, '');
  let pos = 0;
  const counts = {};
  const parseNumber = () => {
    let n = '';
    while (pos < s.length && /\d/.test(s[pos])) n += s[pos++];
    return n ? parseInt(n, 10) : 1;
  };
  const parseGroup = (multiplier) => {
    while (pos < s.length && s[pos] !== ')') {
      if (s[pos] === '(') {
        pos++;
        const start = pos;
        let depth = 1;
        while (pos < s.length && depth > 0) {
          if (s[pos] === '(') depth++;
          else if (s[pos] === ')') depth--;
          pos++;
        }
        const inner = s.slice(start, pos - 1);
        const mult = parseNumber();
        const sub = b12MolarMass(inner);
        if (sub.error) throw new Error(sub.error);
        for (const [el, c] of Object.entries(sub.counts)) {
          counts[el] = (counts[el] || 0) + c * mult * multiplier;
        }
      } else if (/[A-Z]/.test(s[pos])) {
        let el = s[pos++];
        if (pos < s.length && /[a-z]/.test(s[pos])) el += s[pos++];
        if (!(el in B12_ELEMENTS)) throw new Error('Unknown element symbol: ' + el);
        counts[el] = (counts[el] || 0) + parseNumber() * multiplier;
      } else {
        throw new Error('Unexpected character "' + s[pos] + '" in formula.');
      }
    }
  };
  try {
    if (!s) return { error: 'Enter a formula like H2SO4 or Ca(OH)2.' };
    parseGroup(1);
    if (pos < s.length) return { error: 'Unbalanced brackets in formula.' };
  } catch (e) { return { error: e.message }; }
  let total = 0;
  const parts = Object.entries(counts).map(([el, c]) => {
    const mass = B12_ELEMENTS[el] * c;
    total += mass;
    return { el, count: c, mass };
  });
  return { total, counts, parts };
}
function b12Ph(mode, value) {
  let ph, h;
  if (mode === 'conc') { h = value; ph = -Math.log10(value); }
  else { ph = value; h = Math.pow(10, -value); }
  const kind = ph < 6.95 ? 'Acidic' : ph > 7.05 ? 'Alkaline (basic)' : 'Neutral';
  return { ph, poh: 14 - ph, h, oh: Math.pow(10, -(14 - ph)), kind };
}
function b12Led(supplyV, ledV, currentMa, seriesCount) {
  const headroom = supplyV - ledV * (seriesCount || 1);
  const amps = currentMa / 1000;
  if (headroom <= 0 || amps <= 0) return { error: 'Supply voltage must be higher than the total LED forward voltage.' };
  const ohms = headroom / amps;
  const e12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
  let standard = null;
  for (let decade = 1; decade <= 100000 && !standard; decade *= 10) {
    for (const v of e12) if (v * decade >= ohms) { standard = v * decade; break; }
  }
  const actualMa = headroom / standard * 1000;
  const watts = headroom * (actualMa / 1000);
  const rating = watts <= 0.125 ? '1/4 W (0.25 W)' : watts <= 0.25 ? '1/2 W (0.5 W)' :
    watts <= 0.5 ? '1 W' : '2 W or higher';
  return { ohms, standard, actualMa, watts, rating };
}
function b12DewPoint(tempC, rhPct) {
  const a = 17.27, b = 237.7;
  const alpha = Math.log(rhPct / 100) + a * tempC / (b + tempC);
  const dew = b * alpha / (a - alpha);
  const saturation = 6.112 * Math.exp(a * tempC / (b + tempC));
  const absHumidity = 216.7 * (rhPct / 100 * saturation) / (273.15 + tempC);
  return { dew, absHumidity };
}
// __PURE_END__

const b12Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any' });
const b12Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };

const BATCH12 = [
  { id: 'signature-resize-to-10kb', cat: 'Images', name: 'Signature Resize to 10 KB', desc: 'Shrink a signature scan under 10 KB for exam forms.', page: 'signature-resize-to-10kb', run: (b) => b4TargetKb(b, 10) },
  { id: 'signature-resize-to-20kb', cat: 'Images', name: 'Signature Resize to 20 KB', desc: 'Shrink a signature scan under 20 KB for exam forms.', page: 'signature-resize-to-20kb', run: (b) => b4TargetKb(b, 20) },
  { id: 'cm-to-feet-converter', cat: 'Calculators', name: 'Cm to Feet Converter', desc: 'Convert centimetres to feet and inches for height entries.', page: 'cm-to-feet-converter', run: (b) => {
      const cm = b12Num(b, 'Length (cm)', 170);
      b12Calc(b, [cm], (out) => {
        const r = b12CmToFeet(num(cm.value));
        out.textContent = b6Fmt(num(cm.value)) + ' cm = ' + r.feetDecimal.toFixed(2) + ' feet\n' +
          '= ' + r.feet + ' feet ' + r.inches.toFixed(1) + ' inches (' + r.feet + '′' + Math.round(r.inches) + '″ rounded)\n' +
          '= ' + r.totalInches.toFixed(2) + ' inches total\n\n1 foot = 30.48 cm exactly. For height on forms, feet + inches is the format usually asked.';
      });
    } },
  { id: 'kg-to-lbs-converter', cat: 'Calculators', name: 'Kg to Lbs Converter', desc: 'Convert kilograms to pounds and ounces, and back.', page: 'kg-to-lbs-converter', run: (b) => {
      const kg = b12Num(b, 'Weight (kg)', 70);
      const lbsIn = b12Num(b, 'Or weight in pounds (lb) — converted back to kg', 154);
      b12Calc(b, [kg, lbsIn], (out) => {
        const r = b12KgToLbs(num(kg.value));
        out.textContent = b6Fmt(num(kg.value)) + ' kg = ' + r.lbs.toFixed(2) + ' lb (' + r.whole + ' lb ' + r.ounces.toFixed(1) + ' oz)\n' +
          b6Fmt(num(lbsIn.value)) + ' lb = ' + (num(lbsIn.value) * 0.45359237).toFixed(2) + ' kg\n\n1 kg = 2.20462 lb; 1 lb = 0.45359237 kg exactly.';
      });
    } },
  { id: 'celsius-to-fahrenheit-converter', cat: 'Calculators', name: 'Celsius to Fahrenheit Converter', desc: 'Convert °C to °F and back, with weather and fever references.', page: 'celsius-to-fahrenheit-converter', run: (b) => {
      const c = b12Num(b, 'Temperature (°C)', 37);
      const f = b12Num(b, 'Or temperature in °F — converted back to °C', 98.6);
      b12Calc(b, [c, f], (out) => {
        out.textContent = b6Fmt(num(c.value)) + '°C = ' + b12CToF(num(c.value)).toFixed(1) + '°F\n' +
          b6Fmt(num(f.value)) + '°F = ' + b12FToC(num(f.value)).toFixed(1) + '°C\n\n' +
          'Quick references: 0°C = 32°F (freezing) · 20°C = 68°F (room) · 37°C = 98.6°F (body) · 100°C = 212°F (boiling).\nFormula: °F = °C × 9/5 + 32.';
      });
    } },
  { id: 'inch-to-cm-converter', cat: 'Calculators', name: 'Inch to Cm Converter', desc: 'Convert inches to centimetres and millimetres, and back.', page: 'inch-to-cm-converter', run: (b) => {
      const inch = b12Num(b, 'Length (inches)', 6);
      const cmIn = b12Num(b, 'Or length in cm — converted back to inches', 15);
      b12Calc(b, [inch, cmIn], (out) => {
        const cm = b12InchToCm(num(inch.value));
        out.textContent = b6Fmt(num(inch.value)) + ' inches = ' + cm.toFixed(2) + ' cm (' + (cm * 10).toFixed(1) + ' mm)\n' +
          b6Fmt(num(cmIn.value)) + ' cm = ' + (num(cmIn.value) / 2.54).toFixed(2) + ' inches\n\n1 inch = 2.54 cm exactly. Fractions as decimals: ½ = 0.5, ¼ = 0.25, ¾ = 0.75.';
      });
    } },
  { id: 'acre-to-square-feet-converter', cat: 'Calculators', name: 'Acre to Square Feet Converter', desc: 'Acres to square feet, gaj, hectares and square metres.', page: 'acre-to-square-feet-converter', run: (b) => {
      const acres = b12Num(b, 'Area (acres)', 1);
      const sqftIn = b12Num(b, 'Or area in square feet — converted back to acres', 43560);
      b12Calc(b, [acres, sqftIn], (out) => {
        const r = b12Acre(num(acres.value));
        out.textContent = b6Fmt(num(acres.value)) + ' acre(s) =\n• ' + b6Fmt(r.sqft, 0) + ' square feet\n• ' +
          b6Fmt(r.sqyd, 0) + ' square yards (gaj)\n• ' + r.hectares.toFixed(4) + ' hectares\n• ' + b6Fmt(r.sqm, 0) + ' square metres\n\n' +
          b6Fmt(num(sqftIn.value), 0) + ' sq ft = ' + (num(sqftIn.value) / 43560).toFixed(4) + ' acres.\n1 acre = 43,560 sq ft exactly.';
      });
    } },
  { id: 'loan-prepayment-calculator', cat: 'Calculators', name: 'Loan Prepayment Calculator', desc: 'Interest and time saved by extra EMI or a lump-sum prepayment.', page: 'loan-prepayment-calculator', run: (b) => {
      const p = b12Num(b, 'Outstanding loan amount (₹)', 3000000);
      const rate = b12Num(b, 'Interest rate (% per year)', 8.7);
      const years = b12Num(b, 'Remaining tenure (years)', 15);
      const extra = b12Num(b, 'Extra payment every month (₹)', 5000);
      const lump = b12Num(b, 'One-time lump sum (₹, optional)', 0);
      const lumpMonth = b12Num(b, 'Lump sum paid in month number', 12);
      b12Calc(b, [p, rate, years, extra, lump, lumpMonth], (out) => {
        const r = b12Prepay(num(p.value), num(rate.value), Math.max(1, Math.round(num(years.value) * 12)),
          num(extra.value), num(lump.value), Math.max(1, Math.round(num(lumpMonth.value))));
        out.textContent = 'Current EMI: ' + b6Money(r.emi) +
          '\nWithout prepayment: ' + r.baseMonths + ' months, interest ' + b6Money(r.baseInterest) +
          '\nWith your extra payments: ' + r.newMonths + ' months, interest ' + b6Money(r.newInterest) +
          '\n\nYou save ' + b6Money(r.interestSaved) + ' in interest and finish ' + r.monthsSaved + ' months early.' +
          '\nAssumes the EMI stays the same and extra money reduces principal. Check your loan agreement for prepayment charges.';
      });
    } },
  { id: 'credit-card-emi-calculator', cat: 'Calculators', name: 'Credit Card EMI Calculator', desc: 'Monthly instalment and true cost of converting a card purchase to EMI.', page: 'credit-card-emi-calculator', run: (b) => {
      const amt = b12Num(b, 'Purchase amount (₹)', 60000);
      const rate = b12Num(b, 'EMI interest rate (% per year)', 16);
      const months = b5Select(b, 'Tenure', [['3', '3 months'], ['6', '6 months'], ['9', '9 months'], ['12', '12 months'], ['18', '18 months'], ['24', '24 months']], '12');
      const fee = b12Num(b, 'Processing fee (% of amount)', 1.5);
      b12Calc(b, [amt, rate, months, fee], (out) => {
        const r = b12CardEmi(num(amt.value), num(rate.value), +months.value, num(fee.value));
        out.textContent = 'Monthly EMI: ' + b6Money(r.emi) + ' × ' + months.value + ' months' +
          '\nTotal interest: ' + b6Money(r.interest) +
          '\nProcessing fee: ' + b6Money(r.fee) + ' (plus GST on fee and interest)' +
          '\nTotal you pay: ' + b6Money(r.total) + ' for a ' + b6Money(num(amt.value)) + ' purchase' +
          '\n\nFor "no-cost EMI", the interest is usually offset by a discount you give up — compare the total payable with paying in full.';
      });
    } },
  { id: 'working-capital-calculator', cat: 'Business', name: 'Working Capital Calculator', desc: 'Net working capital from current assets and current liabilities.', page: 'working-capital-calculator', run: (b) => {
      const ca = b12Num(b, 'Total current assets (₹)', 1800000);
      const cl = b12Num(b, 'Total current liabilities (₹)', 1100000);
      b12Calc(b, [ca, cl], (out) => {
        const r = b12WorkingCapital(num(ca.value), num(cl.value));
        out.textContent = 'Net working capital: ' + b6Money(r.wc) +
          '\nCurrent ratio: ' + r.ratio.toFixed(2) + ' : 1' +
          '\n\n' + (r.wc < 0 ? 'Negative working capital: short-term bills exceed short-term assets. Unless your business collects cash before paying suppliers, this needs attention.'
            : r.ratio < 1.2 ? 'Positive but thin. A current ratio of 1.5–2 is a common comfort zone for lenders.'
            : r.ratio <= 2.5 ? 'In the commonly comfortable range (current ratio 1.5–2).'
            : 'Very high — check for idle cash, slow inventory or receivables that could be put to work.');
      });
    } },
  { id: 'current-ratio-calculator', cat: 'Business', name: 'Current Ratio Calculator', desc: 'Current ratio and quick (acid-test) ratio with interpretation.', page: 'current-ratio-calculator', run: (b) => {
      const ca = b12Num(b, 'Current assets (₹)', 1800000);
      const inv = b12Num(b, 'Inventory inside current assets (₹)', 700000);
      const cl = b12Num(b, 'Current liabilities (₹)', 1100000);
      b12Calc(b, [ca, inv, cl], (out) => {
        const r = b12CurrentRatio(num(ca.value), num(inv.value), num(cl.value));
        out.textContent = 'Current ratio: ' + r.current.toFixed(2) + ' : 1' +
          '\nQuick (acid-test) ratio: ' + r.quick.toFixed(2) + ' : 1' +
          '\n\nCurrent ratio 1.5–2 and quick ratio around 1 are common benchmarks. ' +
          (r.quick < 1 ? 'Your quick ratio is below 1: without selling inventory, short-term assets do not cover short-term bills.'
            : 'Your quick ratio covers short-term bills even without selling inventory.') +
          ' Benchmarks vary by industry — compare with similar businesses.';
      });
    } },
  { id: 'debt-to-equity-calculator', cat: 'Business', name: 'Debt to Equity Ratio Calculator', desc: 'Leverage ratio from total debt and shareholders’ equity.', page: 'debt-to-equity-calculator', run: (b) => {
      const debt = b12Num(b, 'Total debt / total liabilities (₹)', 2500000);
      const equity = b12Num(b, 'Shareholders’ equity (₹)', 2000000);
      b12Calc(b, [debt, equity], (out) => {
        const r = b12DebtEquity(num(debt.value), num(equity.value));
        out.textContent = 'Debt-to-equity ratio: ' + r.toFixed(2) + ' : 1' +
          '\nDebt is ' + (num(debt.value) / (num(debt.value) + num(equity.value)) * 100).toFixed(0) + '% of total capital (debt + equity).' +
          '\n\n' + (r < 0 ? 'Negative equity — liabilities exceed assets, a serious warning sign.'
            : r < 1 ? 'Conservative leverage for most industries.'
            : r <= 2 ? 'Moderate-to-high leverage; common in capital-heavy industries, watched closely by lenders.'
            : 'High leverage. Banks and NBFCs run higher by nature; for other businesses this raises repayment risk.') +
          ' State whether you used total liabilities or only interest-bearing debt when comparing.';
      });
    } },
  { id: 'ebitda-calculator', cat: 'Business', name: 'EBITDA Calculator', desc: 'EBITDA and margin from net profit, interest, tax and depreciation.', page: 'ebitda-calculator', run: (b) => {
      const np = b12Num(b, 'Net profit (₹)', 1200000);
      const interest = b12Num(b, 'Interest expense (₹)', 400000);
      const tax = b12Num(b, 'Tax expense (₹)', 350000);
      const dep = b12Num(b, 'Depreciation (₹)', 300000);
      const amort = b12Num(b, 'Amortisation (₹)', 50000);
      const rev = b12Num(b, 'Revenue (₹, for margin)', 15000000);
      b12Calc(b, [np, interest, tax, dep, amort, rev], (out) => {
        const r = b12Ebitda(num(np.value), num(interest.value), num(tax.value), num(dep.value), num(amort.value), num(rev.value));
        out.textContent = 'EBITDA: ' + b6Money(r.ebitda) +
          (isNaN(r.margin) ? '' : '\nEBITDA margin: ' + r.margin.toFixed(1) + '% of revenue') +
          '\n\nEBITDA = net profit + interest + tax + depreciation + amortisation. It compares core operating performance across companies with different loans, tax and asset ages — but it is not cash flow: working capital and capex still need funding.';
      });
    } },
  { id: 'sales-tax-calculator', cat: 'Business', name: 'Sales Tax Calculator', desc: 'Add sales tax to a price or extract it from a total, at any rate.', page: 'sales-tax-calculator', run: (b) => {
      const amt = b12Num(b, 'Amount', 100);
      const rate = b12Num(b, 'Combined sales tax rate (%)', 8.25);
      const mode = b5Select(b, 'Calculation', [['add', 'Add tax to this price'], ['remove', 'Remove tax from this total']], 'add');
      b12Calc(b, [amt, rate, mode], (out) => {
        const r = b12Tax(num(amt.value), num(rate.value), mode.value);
        out.textContent = 'Price before tax: ' + r.net.toFixed(2) +
          '\nSales tax (' + num(rate.value) + '%): ' + r.tax.toFixed(2) +
          '\nTotal with tax: ' + r.gross.toFixed(2) +
          '\n\nUS sales tax combines state, county and city rates — enter the combined rate where the sale happens.';
      });
    } },
  { id: 'vat-calculator', cat: 'Business', name: 'VAT Calculator', desc: 'Add or remove VAT at any rate — UK, EU, UAE and more.', page: 'vat-calculator', run: (b) => {
      const amt = b12Num(b, 'Amount', 120);
      const rate = b12Num(b, 'VAT rate (%)', 20);
      const mode = b5Select(b, 'Calculation', [['remove', 'This amount includes VAT (extract it)'], ['add', 'Add VAT to this net amount']], 'remove');
      b12Calc(b, [amt, rate, mode], (out) => {
        const r = b12Tax(num(amt.value), num(rate.value), mode.value);
        out.textContent = 'Net amount: ' + r.net.toFixed(2) +
          '\nVAT (' + num(rate.value) + '%): ' + r.tax.toFixed(2) +
          '\nGross amount: ' + r.gross.toFixed(2) +
          '\n\nCommon rates: UK 20%, UAE 5%, EU standard rates about 17–27%. Confirm the current rate for your country and product.';
      });
    } },
  { id: 'gold-making-charges-calculator', cat: 'Calculators', name: 'Gold Making Charges Calculator', desc: 'Jewellery bill breakdown: gold value, making, wastage and GST.', page: 'gold-making-charges-calculator', run: (b) => {
      const weight = b12Num(b, 'Jewellery weight (grams)', 10);
      const rateG = b12Num(b, 'Today’s 24K gold rate (₹ per gram)', 7800);
      const karat = b5Select(b, 'Purity', [['22', '22 karat (most jewellery)'], ['24', '24 karat'], ['18', '18 karat'], ['14', '14 karat']], '22');
      const making = b12Num(b, 'Making charges (% of gold value)', 12);
      const wastage = b12Num(b, 'Wastage (% if quoted, else 0)', 0);
      const gst = b12Num(b, 'GST (%)', 3);
      b12Calc(b, [weight, rateG, karat, making, wastage, gst], (out) => {
        const r = b12GoldMaking(num(weight.value), num(rateG.value), +karat.value, num(making.value), num(wastage.value), num(gst.value));
        out.textContent = 'Gold value: ' + b6Money(r.goldValue) +
          '\nMaking charges: ' + b6Money(r.making) +
          (r.wastage ? '\nWastage: ' + b6Money(r.wastage) : '') +
          '\nSubtotal: ' + b6Money(r.subtotal) +
          '\nGST (' + num(gst.value) + '%): ' + b6Money(r.gst) +
          '\nTotal payable: ' + b6Money(r.total) +
          '\nEffective price per gram: ' + b6Money(r.total / Math.max(0.001, num(weight.value))) +
          '\n\nEnter today’s rate from your jeweller. Compare shops on total price for the same weight and purity — making-charge percentages alone can mislead. Stones are charged separately.';
      });
    } },
  { id: 'nsc-calculator', cat: 'Calculators', name: 'NSC Calculator', desc: 'National Savings Certificate maturity value after 5 years.', page: 'nsc-calculator', run: (b) => {
      const p = b12Num(b, 'Investment amount (₹)', 150000);
      const rate = b12Num(b, 'NSC interest rate (% per year)', 7.7);
      b12Calc(b, [p, rate], (out) => {
        const r = b12Nsc(num(p.value), num(rate.value), 5);
        out.textContent = 'Maturity value after 5 years: ' + b6Money(r.maturity) +
          '\nTotal interest: ' + b6Money(r.interest) +
          '\n\nInterest compounds annually and is paid at maturity. Rates are revised by the government — enter the current NSC rate from India Post. NSC qualifies for 80C up to ₹1.5 lakh a year in the old tax regime; interest is taxable.';
      });
    } },
  { id: 'ssy-calculator', cat: 'Calculators', name: 'SSY Calculator', desc: 'Sukanya Samriddhi maturity from yearly deposits over 15 years.', page: 'ssy-calculator', run: (b) => {
      const yearly = b12Num(b, 'Deposit every year (₹)', 100000);
      const rate = b12Num(b, 'SSY interest rate (% per year)', 8.2);
      b12Calc(b, [yearly, rate], (out) => {
        const r = b12Ssy(num(yearly.value), num(rate.value), 15, 21);
        out.textContent = 'Total deposits (15 years): ' + b6Money(r.deposits) +
          '\nEstimated interest: ' + b6Money(r.interest) +
          '\nEstimated maturity (21st year): ' + b6Money(r.maturity) +
          '\n\nAssumes one deposit at the start of each year and a constant rate — SSY rates are revised quarterly, and interest is calculated monthly on balances, so the actual maturity will differ somewhat. Deposits are capped at ₹1.5 lakh a year.';
      });
    } },
  { id: 'iban-validator', cat: 'Business', name: 'IBAN Validator', desc: 'Check IBAN country, length and mod-97 check digits locally.', page: 'iban-validator', run: (b) => {
      const t = b5Field(b, 'IBAN', { type: 'text', value: 'GB29 NWBK 6016 1331 9268 19' });
      b12Calc(b, [t], (out) => {
        const r = b12Iban(t.value);
        out.textContent = (r.valid ? '✓ Valid IBAN format' : '✗ Not a valid IBAN') +
          (r.country ? ' · country: ' + r.country : '') +
          '\nFormatted: ' + r.formatted + '\n' + r.reason +
          '\n\nThis checks structure and check digits only — it cannot confirm the account exists or belongs to your payee. The IBAN is never sent anywhere.';
      });
    } },
  { id: 'isbn-validator', cat: 'Education', name: 'ISBN Validator', desc: 'Validate ISBN-10 and ISBN-13 check digits; convert 10 to 13.', page: 'isbn-validator', run: (b) => {
      const t = b5Field(b, 'ISBN', { type: 'text', value: '978-0-13-468599-1' });
      b12Calc(b, [t], (out) => {
        const r = b12Isbn(t.value);
        out.textContent = r.type
          ? (r.valid ? '✓ Valid ' + r.type + ' check digit' : '✗ Invalid ' + r.type + ' check digit — a digit is mistyped') +
            (r.isbn13 ? '\nISBN-13: ' + r.isbn13 : '') +
            (r.type === 'ISBN-13' && !r.prefixOk ? '\nNote: ISBN-13 normally starts with 978 or 979.' : '') +
            '\n\nA correct check digit proves the number is well-formed, not that the book exists.'
          : '✗ ' + r.reason;
      });
    } },
  { id: 'apa-citation-generator', cat: 'Education', name: 'APA Citation Generator', desc: 'APA 7th edition references for books, journals and websites.', page: 'apa-citation-generator', run: (b) => {
      const type = b5Select(b, 'Source type', [['journal', 'Journal article'], ['book', 'Book'], ['website', 'Website']], 'journal');
      const authors = b8Text(b, 'Authors — one per line, as Surname, Initials', 'Sharma, R. K.', 3);
      authors.value = 'Sharma, R. K.\nPatel, A.';
      const year = b5Field(b, 'Year', { type: 'text', value: '2024' });
      const title = b5Field(b, 'Article / book / page title', { type: 'text', value: 'Effects of sleep on memory in students' });
      const source = b5Field(b, 'Journal name / publisher / website name', { type: 'text', value: 'Journal of Learning Research' });
      const volume = b5Field(b, 'Volume (journal only)', { type: 'text', value: '12' });
      const issue = b5Field(b, 'Issue (journal only)', { type: 'text', value: '3' });
      const pages = b5Field(b, 'Pages (journal only)', { type: 'text', value: '45–61' });
      const doi = b5Field(b, 'DOI or URL (optional)', { type: 'text', value: '10.1000/xyz123' });
      const out = b8Out(b);
      const render = () => {
        out.textContent = b12Apa({ type: type.value, authors: authors.value, year: year.value,
          title: title.value, source: source.value, volume: volume.value, issue: issue.value,
          pages: pages.value, doi: doi.value, url: doi.value }) +
          '\n\nText between *asterisks* should be italic in your reference list (APA 7th). Sentence-case the title as shown.';
      };
      b6Listen([type, authors, year, title, source, volume, issue, pages, doi], render);
      b.append(copyBtn(() => out.textContent.split('\n\n')[0]));
      render();
    } },
  { id: 'multiplication-table-generator', cat: 'Education', name: 'Multiplication Table Generator', desc: 'Multiplication table for any number, ready to copy or download.', page: 'multiplication-table-generator', run: (b) => {
      const n = b12Num(b, 'Table of', 17);
      const upto = b5Select(b, 'Up to', [['10', '× 10'], ['12', '× 12'], ['20', '× 20'], ['50', '× 50'], ['100', '× 100']], '20');
      const out = b8Out(b);
      const render = () => { out.textContent = b12TimesTable(num(n.value), +upto.value).join('\n'); };
      b6Listen([n, upto], render);
      b.append(copyBtn(() => out.textContent),
        el('button', { type: 'button', onclick: () => download(new Blob([out.textContent], { type: 'text/plain;charset=utf-8' }), 'table-of-' + num(n.value) + '.txt') }, 'Download table'));
      render();
    } },
  { id: 'math-worksheet-generator', cat: 'Education', name: 'Math Worksheet Generator', desc: 'Printable practice questions with a separate answer key.', page: 'math-worksheet-generator', run: (b) => {
      const op = b5Select(b, 'Operation', [['add', 'Addition'], ['sub', 'Subtraction'], ['mul', 'Multiplication'], ['div', 'Division (whole answers)']], 'mul');
      const count = b5Select(b, 'Questions', [['10', '10'], ['20', '20'], ['30', '30'], ['50', '50']], '20');
      const min = b12Num(b, 'Smallest number', 3);
      const max = b12Num(b, 'Largest number', 12);
      const out = b8Out(b);
      let sheet = [];
      const gen = () => {
        sheet = b12Worksheet(op.value, +count.value, Math.max(0, num(min.value)),
          Math.max(num(min.value) + 1, num(max.value)), Math.floor(Math.random() * 1e9));
        out.textContent = sheet.map((s, i) => (i + 1) + '.  ' + s.q + ' = ____').join('\n');
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate new worksheet'),
        el('button', { type: 'button', onclick: () => download(new Blob(
          ['Math Worksheet\n\n' + sheet.map((s, i) => (i + 1) + '.  ' + s.q + ' = ____').join('\n')],
          { type: 'text/plain;charset=utf-8' }), 'math-worksheet.txt') }, 'Download worksheet'),
        el('button', { type: 'button', onclick: () => download(new Blob(
          ['Answer Key\n\n' + sheet.map((s, i) => (i + 1) + '.  ' + s.q + ' = ' + s.a).join('\n')],
          { type: 'text/plain;charset=utf-8' }), 'math-worksheet-answers.txt') }, 'Download answer key'));
      b6Listen([op, count, min, max], gen);
      gen();
    } },
  { id: 'word-scramble-generator', cat: 'Text', name: 'Word Scramble Generator', desc: 'Scramble word lists into unscramble puzzles, or list anagrams.', page: 'word-scramble-generator', run: (b) => {
      const t = b8Text(b, 'Words — one per line', 'apple\nbanana', 6);
      t.value = 'elephant\nguitar\nrainbow\npencil\nmountain';
      const mode = b5Select(b, 'Mode', [['scramble', 'Scramble each word (puzzle)'], ['anagram', 'All anagram arrangements (up to 8 letters)']], 'scramble');
      const out = b8Out(b);
      const render = () => {
        const words = t.value.split('\n').map((w) => w.trim()).filter(Boolean);
        if (mode.value === 'anagram') {
          out.textContent = words.map((w) => {
            const all = b12Anagrams(w);
            return w + ': ' + (all.length ? all.length + ' arrangements — ' + all.slice(0, 40).join(', ') +
              (all.length > 40 ? ' …' : '') : 'too long (max 8 letters)');
          }).join('\n\n');
        } else {
          const seed = Math.floor(Math.random() * 1e9);
          out.textContent = words.map((w, i) => (i + 1) + '.  ' +
            b12Scramble(w, seed + i * 31).split('').join(' ').toUpperCase()).join('\n') +
            '\n\nAnswers: ' + words.join(', ');
        }
      };
      b6Listen([t, mode], render);
      b.append(el('button', { type: 'button', onclick: render }, 'Scramble again'), copyBtn(() => out.textContent));
      render();
    } },
  { id: 'molar-mass-calculator', cat: 'Calculators', name: 'Molar Mass Calculator', desc: 'Molar mass from a chemical formula, with element breakdown.', page: 'molar-mass-calculator', run: (b) => {
      const t = b5Field(b, 'Chemical formula', { type: 'text', value: 'H2SO4' });
      b12Calc(b, [t], (out) => {
        const r = b12MolarMass(t.value);
        out.textContent = r.error ? '✗ ' + r.error :
          'Molar mass of ' + t.value.trim() + ': ' + r.total.toFixed(2) + ' g/mol\n\n' +
          r.parts.map((p) => '• ' + p.el + ' × ' + p.count + ' = ' + p.mass.toFixed(2) + ' g/mol').join('\n') +
          '\n\nUse brackets for groups, e.g. Ca(OH)2 or Al2(SO4)3. Atomic weights are standard textbook values.';
      });
    } },
  { id: 'ph-calculator', cat: 'Calculators', name: 'pH Calculator', desc: 'pH, pOH and concentration conversions for acids and bases.', page: 'ph-calculator', run: (b) => {
      const mode = b5Select(b, 'I know the…', [['conc', 'Hydrogen-ion concentration [H+] in mol/L'], ['ph', 'pH value']], 'conc');
      const val = b5Field(b, 'Value (scientific notation allowed, e.g. 1e-3)', { type: 'text', value: '0.001' });
      b12Calc(b, [mode, val], (out) => {
        const v = parseFloat(val.value);
        if (isNaN(v) || (mode.value === 'conc' && v <= 0)) {
          out.textContent = 'Enter a positive concentration like 0.001 or 2.5e-5, or switch mode and enter a pH value.';
          return;
        }
        const r = b12Ph(mode.value, v);
        out.textContent = 'pH: ' + r.ph.toFixed(2) + ' — ' + r.kind +
          '\npOH: ' + r.poh.toFixed(2) +
          '\n[H+]: ' + r.h.toExponential(2) + ' mol/L' +
          '\n[OH−]: ' + r.oh.toExponential(2) + ' mol/L' +
          '\n\npH = −log10[H+]; each step is a tenfold change in acidity. Neutral is pH 7 at 25°C.';
      });
    } },
  { id: 'led-resistor-calculator', cat: 'Calculators', name: 'LED Resistor Calculator', desc: 'Series resistor value and wattage for LED circuits.', page: 'led-resistor-calculator', run: (b) => {
      const supply = b12Num(b, 'Supply voltage (V)', 5);
      const ledV = b12Num(b, 'LED forward voltage (V)', 2.0);
      const ma = b12Num(b, 'Desired LED current (mA)', 20);
      const count = b12Num(b, 'LEDs in series', 1);
      b12Calc(b, [supply, ledV, ma, count], (out) => {
        const r = b12Led(num(supply.value), num(ledV.value), num(ma.value), Math.max(1, Math.round(num(count.value))));
        out.textContent = r.error ? '✗ ' + r.error :
          'Exact resistance: ' + r.ohms.toFixed(1) + ' Ω' +
          '\nUse standard value: ' + r.standard + ' Ω (E12, next value up)' +
          '\nActual LED current: ' + r.actualMa.toFixed(1) + ' mA' +
          '\nPower in resistor: ' + r.watts.toFixed(2) + ' W — use a ' + r.rating + ' resistor' +
          '\n\nTypical forward voltages: red 2.0 V, yellow/green 2.1 V, blue/white 3.2 V. Most 5 mm LEDs are happy at 10–20 mA.';
      });
    } },
  { id: 'dew-point-calculator', cat: 'Calculators', name: 'Dew Point Calculator', desc: 'Dew point and absolute humidity from temperature and humidity.', page: 'dew-point-calculator', run: (b) => {
      const temp = b12Num(b, 'Air temperature (°C)', 30);
      const rh = b12Num(b, 'Relative humidity (%)', 70);
      b12Calc(b, [temp, rh], (out) => {
        const clamped = Math.min(100, Math.max(1, num(rh.value)));
        const r = b12DewPoint(num(temp.value), clamped);
        out.textContent = 'Dew point: ' + r.dew.toFixed(1) + '°C (' + b12CToF(r.dew).toFixed(1) + '°F)' +
          '\nAbsolute humidity: ' + r.absHumidity.toFixed(1) + ' g/m³' +
          '\n\n' + (r.dew < 10 ? 'Dry and comfortable air.' :
            r.dew < 16 ? 'Comfortable for most people.' :
            r.dew < 21 ? 'Muggy — you will feel the humidity.' :
            'Oppressive humidity; condensation forms easily on cool surfaces.') +
          ' Surfaces colder than ' + r.dew.toFixed(1) + '°C will collect condensation.';
      });
    } },
];
TOOLS.push(...BATCH12);
for (const t of BATCH12) SLUGS[t.id] = t.page;
PDF_TOOLS.push(
  ['Compress PDF to 2 MB', 'Shrink a PDF under 2 MB for portals.', 'tools/compress-pdf-to-2mb.html'],
  ['Compress PDF to 5 MB', 'Shrink a PDF under 5 MB for email.', 'tools/compress-pdf-to-5mb.html']);
// ---------- batch 13 tools ----------
// __PURE_START__
const b13MphToKmh = (mph) => mph * 1.609344;
const b13KmhToMph = (kmh) => kmh / 1.609344;
const b13FToC = (f) => (f - 32) * 5 / 9;
const b13CToF = (c) => c * 9 / 5 + 32;
const b13FToK = (f) => (f - 32) * 5 / 9 + 273.15;
const b13LbsToKg = (lb) => lb * 0.45359237;
const b13KgToLbs = (kg) => kg / 0.45359237;
function b13FeetToCm(feet, inches) {
  const totalInches = feet * 12 + inches;
  return { totalInches, cm: totalInches * 2.54, metres: totalInches * 0.0254 };
}
const b13LitreToGallon = (l) => ({ us: l / 3.785411784, imperial: l / 4.54609, ml: l * 1000 });
const b13GallonToLitre = (g) => ({ us: g * 3.785411784, imperial: g * 4.54609 });
const b13SqftToAcre = (sqft) => ({ acres: sqft / 43560, sqyd: sqft / 9, sqm: sqft * 0.09290304, hectares: sqft / 107639.104 });
const b13MileToKm = (mi) => mi * 1.609344;
const b13KmToMile = (km) => km / 1.609344;

function b13BalanceTransfer(balance, currentApr, newApr, promoMonths, feePct, monthlyPayment) {
  const simulate = (startBalance, aprForMonth) => {
    let bal = startBalance, interest = 0, m = 0;
    while (bal > 0.005 && m < 600) {
      m++;
      const i = bal * aprForMonth(m) / 1200;
      interest += i;
      const principal = monthlyPayment - i;
      if (principal <= 0) return { months: Infinity, interest, stuck: true };
      bal -= Math.min(principal, bal);
    }
    return { months: m, interest, stuck: bal > 0.005 };
  };
  const fee = balance * feePct / 100;
  const stay = simulate(balance, () => currentApr);
  const move = simulate(balance + fee, (m) => (m <= promoMonths ? newApr : currentApr));
  return { fee, stayMonths: stay.months, stayInterest: stay.interest,
    moveMonths: move.months, moveInterest: move.interest,
    saved: stay.interest - move.interest - fee, stuck: stay.stuck || move.stuck };
}
function b13InvoiceDiscount(amount, discountPct, daysEarly) {
  const discount = amount * discountPct / 100;
  const effectiveAnnual = discountPct > 0 && discountPct < 100 && daysEarly > 0
    ? (discountPct / (100 - discountPct)) * (365 / daysEarly) * 100 : NaN;
  return { discount, payNow: amount - discount, effectiveAnnual };
}
function b13InventoryTurnover(cogs, beginning, ending) {
  const avg = (beginning + ending) / 2;
  const turnover = avg > 0 ? cogs / avg : NaN;
  return { avg, turnover, days: turnover > 0 ? 365 / turnover : NaN, weeks: turnover > 0 ? 52 / turnover : NaN };
}
function b13GrossProfit(revenue, cogs, expenses) {
  const gross = revenue - cogs;
  const net = gross - expenses;
  return { gross, grossMargin: revenue !== 0 ? gross / revenue * 100 : NaN,
    markup: cogs !== 0 ? gross / cogs * 100 : NaN, net,
    netMargin: revenue !== 0 ? net / revenue * 100 : NaN };
}
function b13ChitFund(monthly, members, commissionPct, discountPct) {
  const pot = monthly * members;
  const totalPaid = monthly * members;
  const commission = pot * commissionPct / 100;
  const discountAmount = pot * discountPct / 100;
  const prize = pot - discountAmount - commission;
  const dividendPerMonth = members > 0 ? discountAmount / members : 0;
  const totalDividend = dividendPerMonth * members;
  return { pot, durationMonths: members, totalPaid, commission, prize,
    dividendPerMonth, totalDividend, netCost: totalPaid - prize - totalDividend };
}
function b13Kvp(amount, ratePct, years) {
  const maturity = amount * Math.pow(1 + ratePct / 100, years);
  const doublingMonths = ratePct > 0 ? Math.log(2) / Math.log(1 + ratePct / 100) * 12 : NaN;
  return { maturity, interest: maturity - amount, doublingMonths };
}
function b13CarpetArea(area, mode, wallPct, loadingPct) {
  let carpet, builtUp, superBuiltUp;
  if (mode === 'carpet') {
    carpet = area;
    builtUp = carpet * (1 + wallPct / 100);
    superBuiltUp = carpet * (1 + loadingPct / 100);
  } else if (mode === 'builtup') {
    builtUp = area;
    carpet = builtUp / (1 + wallPct / 100);
    superBuiltUp = carpet * (1 + loadingPct / 100);
  } else {
    superBuiltUp = area;
    carpet = superBuiltUp / (1 + loadingPct / 100);
    builtUp = carpet * (1 + wallPct / 100);
  }
  return { carpet, builtUp, superBuiltUp,
    carpetSqm: carpet * 0.09290304, efficiency: superBuiltUp > 0 ? carpet / superBuiltUp * 100 : NaN };
}
function b13Foreclosure(outstanding, annualRate, remainingMonths, chargePct, gstPct) {
  const r = annualRate / 1200;
  const emi = remainingMonths > 0
    ? (r === 0 ? outstanding / remainingMonths
      : outstanding * r * Math.pow(1 + r, remainingMonths) / (Math.pow(1 + r, remainingMonths) - 1)) : 0;
  const futureInterest = Math.max(0, emi * remainingMonths - outstanding);
  const charge = outstanding * chargePct / 100;
  const gst = charge * gstPct / 100;
  return { emi, futureInterest, charge, gst, totalPayable: outstanding + charge + gst,
    netBenefit: futureInterest - charge - gst };
}
function b13Cholesterol(total, hdl, ldl, triglycerides) {
  return { totalHdl: hdl > 0 ? total / hdl : NaN, ldlHdl: hdl > 0 ? ldl / hdl : NaN,
    tgHdl: hdl > 0 ? triglycerides / hdl : NaN, nonHdl: total - hdl,
    estimatedLdl: total - hdl - triglycerides / 5 };
}
const b13FastingEnd = (startMs, hours) => startMs + hours * 3600000;
function b13FastingStage(elapsedHours) {
  if (elapsedHours < 4) return 'Digesting your last meal; blood sugar is settling.';
  if (elapsedHours < 12) return 'Blood sugar and insulin are falling; the body is switching to stored fuel.';
  if (elapsedHours < 18) return 'Fat burning is increasing and ketones start to rise for many people.';
  if (elapsedHours < 24) return 'Ketones are usually higher and autophagy may increase — this varies a lot by person.';
  return 'A long fast. Break it gently, hydrate, and stop if you feel unwell.';
}
function b13ParseQuiz(text) {
  const quiz = [], errors = [];
  String(text).split(/\r?\n/).forEach((line, idx) => {
    const t = line.trim();
    if (!t) return;
    const parts = t.split('|').map((s) => s.trim());
    if (parts.length < 3 || !parts[0] || !parts[1]) {
      errors.push('Line ' + (idx + 1) + ' needs: Question | Correct answer | Wrong answer');
      return;
    }
    quiz.push({ question: parts[0], correct: parts[1], options: parts.slice(1) });
  });
  return { quiz, errors };
}
function b13ScoreQuiz(quiz, answers) {
  let score = 0;
  const results = quiz.map((q, i) => {
    const ok = answers[i] === q.correct;
    if (ok) score++;
    return { question: q.question, correct: q.correct, given: answers[i] || '', ok };
  });
  return { score, total: quiz.length, pct: quiz.length ? score / quiz.length * 100 : 0, results };
}
function b13RevisionPlan(topics, startMs, intervals) {
  const gaps = intervals && intervals.length ? intervals : [1, 3, 7, 14, 30];
  const entries = [];
  topics.map((t) => String(t).trim()).filter(Boolean).forEach((topic, i) => {
    const learnMs = startMs + i * 86400000;
    entries.push({ topic, label: 'Learn', dateMs: learnMs });
    gaps.forEach((g) => entries.push({ topic, label: 'Revise +' + g + 'd', dateMs: learnMs + g * 86400000 }));
  });
  return entries.sort((a, b) => a.dateMs - b.dateMs || a.topic.localeCompare(b.topic));
}
function b13MakeBios(name, role, interests, tone) {
  const n = (name || 'Your Name').trim(), r = (role || 'creator').trim();
  const list = String(interests || '').split(',').map((s) => s.trim()).filter(Boolean);
  const joined = list.length ? list.join(' · ') : 'learning every day';
  const first = list[0] || 'new ideas';
  const byTone = {
    professional: [
      n + ' | ' + r + '. Focused on ' + joined + '. Open to collaborations.',
      r + ' helping people with ' + first + '. Based on honest work and steady progress.',
      n + ' — ' + r + '. ' + joined + '. Let us connect.',
    ],
    friendly: [
      'Hi, I am ' + n + '! ' + r + ' by day, ' + first + ' fan always. Say hello 👋',
      n + ' here — into ' + joined + '. Sharing the journey, one post at a time.',
      'Just ' + n + ', a ' + r + ' who loves ' + joined + '.',
    ],
    short: [
      n + ' | ' + r,
      r + ' · ' + joined,
      n + ' — ' + first + ' first.',
    ],
  };
  return (byTone[tone] || byTone.professional).concat(
    [n + ' | ' + r + ' | ' + joined]);
}
function b13FormatLyrics(text, stripTags, capitalise) {
  let lines = String(text).replace(/\r\n/g, '\n').split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim());
  if (stripTags) lines = lines.filter((l) => !/^\[[^\]]*\]$/.test(l) && !/^\([^)]*\)$/.test(l));
  if (capitalise) lines = lines.map((l) => l ? l.charAt(0).toUpperCase() + l.slice(1) : l);
  const out = [];
  for (const l of lines) {
    if (!l && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  const cleaned = out.join('\n');
  return { text: cleaned, lines: out.filter(Boolean).length,
    words: cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0 };
}
const b13Luhn = (digits) => {
  let sum = 0, dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return digits.length > 0 && sum % 10 === 0;
};
function b13CreditCard(input) {
  const s = String(input).replace(/[\s-]/g, '');
  const formatted = s.replace(/(.{4})/g, '$1 ').trim();
  if (!/^\d{13,19}$/.test(s)) return { valid: false, formatted, brand: 'Unknown', reason: 'A card number is 13–19 digits. Check for missing or extra digits.' };
  let brand = 'Unknown';
  if (/^4/.test(s)) brand = 'Visa';
  else if (/^(5[1-5]|2[2-7])/.test(s)) brand = 'Mastercard';
  else if (/^3[47]/.test(s)) brand = 'American Express';
  else if (/^(60|65|81|82|508)/.test(s)) brand = 'RuPay';
  else if (/^(6011|65|64[4-9])/.test(s)) brand = 'Discover';
  else if (/^3[0689]/.test(s)) brand = 'Diners Club';
  else if (/^35/.test(s)) brand = 'JCB';
  const valid = b13Luhn(s);
  return { valid, formatted, brand, last4: s.slice(-4),
    reason: valid ? 'Luhn checksum passes and the prefix matches ' + brand + '. This checks format only — it cannot confirm the card exists, is active, or has funds.'
      : 'Luhn checksum fails, so a digit is mistyped or the number is not a real card number format.' };
}
function b13Imei(input) {
  const s = String(input).replace(/[\s-]/g, '');
  if (!/^\d{15}$/.test(s)) return { valid: false, reason: 'An IMEI is exactly 15 digits. Dial *#06# on the phone to see it.' };
  const valid = b13Luhn(s);
  return { valid, tac: s.slice(0, 8), serial: s.slice(8, 14), checkDigit: s[14],
    reason: valid ? 'Luhn checksum passes. TAC ' + s.slice(0, 8) + ' identifies the device model range. This cannot confirm the phone is genuine, unlocked or not blacklisted.'
      : 'Luhn checksum fails — one or more digits are mistyped.' };
}
function b13Issn(input) {
  const s = String(input).replace(/[\s-]/g, '').toUpperCase();
  if (!/^\d{7}[\dX]$/.test(s)) return { valid: false, reason: 'An ISSN is 8 characters: 7 digits plus a check digit (0–9 or X), usually written 1234-5678.' };
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += (s.charCodeAt(i) - 48) * (8 - i);
  const check = (11 - (sum % 11)) % 11;
  const expected = check === 10 ? 'X' : String(check);
  const valid = s[7] === expected;
  return { valid, formatted: s.slice(0, 4) + '-' + s.slice(4), expected,
    reason: valid ? 'Check digit is correct.' : 'Check digit should be ' + expected + ', not ' + s[7] + '.' };
}
function b13Swift(input) {
  const s = String(input).replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s)) {
    return { valid: false, reason: 'A SWIFT/BIC code is 8 or 11 characters: 4-letter bank, 2-letter country, 2-character location, optional 3-character branch. Example: SBININBBXXX.' };
  }
  return { valid: true, bank: s.slice(0, 4), country: s.slice(4, 6), location: s.slice(6, 8),
    branch: s.length === 11 ? s.slice(8) : '(head office)',
    reason: 'Format is valid. This cannot confirm the bank or branch exists — confirm the code with the receiving bank before sending money.' };
}
function b13Subnet(ip, cidr) {
  const parts = String(ip).trim().split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || +p > 255)) {
    return { error: 'Enter a valid IPv4 address, for example 192.168.1.10.' };
  }
  if (!Number.isInteger(cidr) || cidr < 0 || cidr > 32) return { error: 'CIDR prefix must be a whole number from 0 to 32.' };
  const addr = parts.reduce((a, p) => ((a << 8) | (+p)) >>> 0, 0);
  const mask = cidr === 0 ? 0 : (0xFFFFFFFF << (32 - cidr)) >>> 0;
  const network = (addr & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const toIp = (n) => [24, 16, 8, 0].map((sh) => (n >>> sh) & 255).join('.');
  const total = Math.pow(2, 32 - cidr);
  const usable = cidr >= 31 ? total : total - 2;
  const first = cidr >= 31 ? network : network + 1;
  const last = cidr >= 31 ? broadcast : broadcast - 1;
  const priv = /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  return { network: toIp(network), broadcast: toIp(broadcast), mask: toIp(mask),
    wildcard: toIp(~mask >>> 0), total, usable, firstHost: toIp(first >>> 0), lastHost: toIp(last >>> 0),
    isPrivate: priv, cidr };
}
function b13FormatMac(bytes, format) {
  const hex = bytes.map((b) => (b & 255).toString(16).padStart(2, '0').toUpperCase());
  if (format === 'hyphen') return hex.join('-');
  if (format === 'dot') return hex[0] + hex[1] + '.' + hex[2] + hex[3] + '.' + hex[4] + hex[5];
  if (format === 'plain') return hex.join('');
  return hex.join(':');
}
const B13_CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function b13Crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = B13_CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0').toUpperCase();
}
function b13Mla(o) {
  const author = (o.author || '').trim().replace(/\.$/, '');
  const title = (o.title || '').trim().replace(/\.$/, '');
  const container = (o.container || '').trim().replace(/\.$/, '');
  const publisher = (o.publisher || '').trim().replace(/\.$/, '');
  const year = (o.year || '').trim();
  const pages = (o.pages || '').trim();
  const url = (o.url || '').trim().replace(/^https?:\/\//, '');
  const head = (author ? author + '. ' : '');
  if (o.type === 'journal') {
    let s = head + '"' + title + '." *' + container + '*';
    if (o.volume) s += ', vol. ' + o.volume;
    if (o.issue) s += ', no. ' + o.issue;
    if (year) s += ', ' + year;
    if (pages) s += ', pp. ' + pages;
    if (url) s += ', ' + url;
    return s + '.';
  }
  if (o.type === 'website') {
    let s = head + '"' + title + '." *' + container + '*';
    if (year) s += ', ' + year;
    if (url) s += ', ' + url;
    return s + '.';
  }
  let s = head + '*' + title + '*.';
  if (publisher) s += ' ' + publisher + (year ? ', ' + year : '') + '.';
  else if (year) s += ' ' + year + '.';
  return s;
}
function b13ParseExif(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 4 || view.getUint16(0) !== 0xFFD8) {
    return { error: 'This is not a JPEG file. EXIF data in this tool is read from JPEG photos; PNG and WebP usually carry little or no EXIF.' };
  }
  let offset = 2;
  while (offset + 4 <= buffer.byteLength) {
    const marker = view.getUint16(offset);
    const length = view.getUint16(offset + 2);
    if (marker === 0xFFE1 && offset + 10 <= buffer.byteLength &&
        view.getUint32(offset + 4) === 0x45786966) {
      return b13ReadTiff(buffer, offset + 10);
    }
    if ((marker & 0xFF00) !== 0xFF00 || length < 2) break;
    offset += 2 + length;
  }
  return { fields: {}, note: 'No EXIF block found — this JPEG has no camera metadata (it may already have been stripped, or it is a screenshot or edited image).' };
}
function b13ReadTiff(buffer, tiffStart) {
  const view = new DataView(buffer);
  const little = view.getUint16(tiffStart) === 0x4949;
  const u16 = (o) => view.getUint16(o, little);
  const u32 = (o) => view.getUint32(o, little);
  const fields = {};
  const typeSize = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const readValue = (entry) => {
    const type = u16(entry + 2), count = u32(entry + 4);
    const size = (typeSize[type] || 1) * count;
    const at = size <= 4 ? entry + 8 : tiffStart + u32(entry + 8);
    if (at + size > buffer.byteLength) return null;
    if (type === 2) {
      let s = '';
      for (let i = 0; i < count - 1; i++) s += String.fromCharCode(view.getUint8(at + i));
      return s.trim();
    }
    const nums = [];
    for (let i = 0; i < count; i++) {
      if (type === 3) nums.push(u16(at + i * 2));
      else if (type === 4) nums.push(u32(at + i * 4));
      else if (type === 5) { const d = u32(at + i * 8 + 4); nums.push(d ? u32(at + i * 8) / d : 0); }
      else if (type === 10) { const d = view.getInt32(at + i * 8 + 4, little); nums.push(d ? view.getInt32(at + i * 8, little) / d : 0); }
      else if (type === 9) nums.push(view.getInt32(at + i * 4, little));
      else nums.push(view.getUint8(at + i));
    }
    return count === 1 ? nums[0] : nums;
  };
  const names = { 0x010F: 'Camera make', 0x0110: 'Camera model', 0x0112: 'Orientation',
    0x0132: 'Date/time (file)', 0x013B: 'Artist', 0x0100: 'Image width (EXIF)',
    0x0101: 'Image height (EXIF)', 0x829A: 'Exposure time (s)', 0x829D: 'F-number',
    0x8827: 'ISO', 0x9003: 'Date/time taken', 0x920A: 'Focal length (mm)',
    0xA002: 'Pixel width', 0xA003: 'Pixel height', 0xA405: 'Focal length (35mm eq.)' };
  let gps = null;
  const walk = (dirOffset, depth, inGps) => {
    if (depth > 3 || dirOffset <= 0) return;
    const at = tiffStart + dirOffset;
    if (at + 2 > buffer.byteLength) return;
    const count = u16(at);
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > buffer.byteLength) break;
      const tag = u16(entry);
      if (tag === 0x8769 || tag === 0x8825) {
        if (tag === 0x8825) gps = {};
        walk(u32(entry + 8), depth + 1, tag === 0x8825);
        continue;
      }
      const value = readValue(entry);
      if (value == null || value === '') continue;
      if (inGps && gps && [1, 2, 3, 4, 6].includes(tag)) { gps[tag] = value; continue; }
      if (names[tag]) fields[names[tag]] = Array.isArray(value) ? value.join(', ') : value;
    }
  };
  try { walk(u32(tiffStart + 4), 0); } catch (e) { return { fields, note: 'EXIF block was partly unreadable: ' + e.message }; }
  if (gps && Array.isArray(gps[2]) && Array.isArray(gps[4])) {
    const dec = (a) => a[0] + a[1] / 60 + a[2] / 3600;
    let lat = dec(gps[2]), lon = dec(gps[4]);
    if (gps[1] === 'S') lat = -lat;
    if (gps[3] === 'W') lon = -lon;
    fields['GPS location'] = lat.toFixed(6) + ', ' + lon.toFixed(6);
  }
  return { fields, note: Object.keys(fields).length ? '' : 'EXIF block present but no readable camera fields were found.' };
}
// __PURE_END__

const b13Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any' });
const b13Text = (b, label, value, placeholder) => b5Field(b, label, { type: 'text', value: value || '', placeholder: placeholder || '' });
const b13Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };
const b13Area = (b, label, rows, placeholder, value) => {
  const t = el('textarea', { rows: String(rows || 6), placeholder: placeholder || '' });
  if (value) t.value = value;
  b.append(el('label', {}, label), t);
  return t;
};

const BATCH13 = [
  { id: 'mph-to-kmh-converter', cat: 'Calculators', name: 'MPH to KM/H Converter', desc: 'Convert miles per hour to kilometres per hour and back.', page: 'mph-to-kmh-converter', run: (b) => {
      const mph = b13Num(b, 'Speed (mph)', 60);
      const kmh = b13Num(b, 'Or speed in km/h — converted back to mph', 100);
      b13Calc(b, [mph, kmh], (out) => {
        out.textContent = b6Fmt(num(mph.value)) + ' mph = ' + b13MphToKmh(num(mph.value)).toFixed(2) + ' km/h\n' +
          b6Fmt(num(kmh.value)) + ' km/h = ' + b13KmhToMph(num(kmh.value)).toFixed(2) + ' mph\n\n' +
          '1 mph = 1.609344 km/h exactly. Common limits: 30 mph = 48 km/h · 60 mph = 97 km/h · 70 mph = 113 km/h.';
      });
    } },
  { id: 'fahrenheit-to-celsius-converter', cat: 'Calculators', name: 'Fahrenheit to Celsius Converter', desc: 'Convert °F to °C and Kelvin, with fever and weather references.', page: 'fahrenheit-to-celsius-converter', run: (b) => {
      const f = b13Num(b, 'Temperature (°F)', 98.6);
      const c = b13Num(b, 'Or temperature in °C — converted back to °F', 37);
      b13Calc(b, [f, c], (out) => {
        out.textContent = b6Fmt(num(f.value)) + '°F = ' + b13FToC(num(f.value)).toFixed(2) + '°C (' + b13FToK(num(f.value)).toFixed(2) + ' K)\n' +
          b6Fmt(num(c.value)) + '°C = ' + b13CToF(num(c.value)).toFixed(2) + '°F\n\n' +
          'References: 32°F = 0°C freezing · 68°F = 20°C room · 98.6°F = 37°C body · 100.4°F = 38°C fever threshold · 212°F = 100°C boiling.\nFormula: °C = (°F − 32) × 5/9.';
      });
    } },
  { id: 'lbs-to-kg-converter', cat: 'Calculators', name: 'LBS to KG Converter', desc: 'Convert pounds to kilograms and stone, and back.', page: 'lbs-to-kg-converter', run: (b) => {
      const lb = b13Num(b, 'Weight (lb)', 154);
      const kg = b13Num(b, 'Or weight in kg — converted back to lb', 70);
      b13Calc(b, [lb, kg], (out) => {
        const kilos = b13LbsToKg(num(lb.value));
        out.textContent = b6Fmt(num(lb.value)) + ' lb = ' + kilos.toFixed(2) + ' kg (' + Math.floor(num(lb.value) / 14) + ' stone ' + (num(lb.value) % 14).toFixed(1) + ' lb)\n' +
          b6Fmt(num(kg.value)) + ' kg = ' + b13KgToLbs(num(kg.value)).toFixed(2) + ' lb\n\n1 lb = 0.45359237 kg exactly.';
      });
    } },
  { id: 'feet-to-cm-converter', cat: 'Calculators', name: 'Feet to CM Converter', desc: 'Convert feet and inches to centimetres and metres.', page: 'feet-to-cm-converter', run: (b) => {
      const feet = b13Num(b, 'Feet', 5);
      const inches = b13Num(b, 'Inches', 7);
      const cmIn = b13Num(b, 'Or length in cm — converted back to feet + inches', 170);
      b13Calc(b, [feet, inches, cmIn], (out) => {
        const r = b13FeetToCm(num(feet.value), num(inches.value));
        const totalIn = num(cmIn.value) / 2.54;
        out.textContent = b6Fmt(num(feet.value), 0) + ' ft ' + b6Fmt(num(inches.value)) + ' in = ' + r.cm.toFixed(2) + ' cm (' + r.metres.toFixed(3) + ' m, ' + r.totalInches.toFixed(1) + ' inches total)\n' +
          b6Fmt(num(cmIn.value)) + ' cm = ' + Math.floor(totalIn / 12) + ' ft ' + (totalIn % 12).toFixed(1) + ' in\n\n1 foot = 30.48 cm exactly; 1 inch = 2.54 cm exactly.';
      });
    } },
  { id: 'litre-to-gallon-converter', cat: 'Calculators', name: 'Litre to Gallon Converter', desc: 'Litres to US and imperial gallons, and back.', page: 'litre-to-gallon-converter', run: (b) => {
      const l = b13Num(b, 'Volume (litres)', 10);
      const g = b13Num(b, 'Or volume in gallons — converted back to litres', 5);
      b13Calc(b, [l, g], (out) => {
        const r = b13LitreToGallon(num(l.value)), back = b13GallonToLitre(num(g.value));
        out.textContent = b6Fmt(num(l.value)) + ' litres = ' + r.us.toFixed(3) + ' US gallons = ' + r.imperial.toFixed(3) + ' imperial gallons (' + b6Fmt(r.ml, 0) + ' ml)\n' +
          b6Fmt(num(g.value)) + ' US gallons = ' + back.us.toFixed(2) + ' litres · ' + b6Fmt(num(g.value)) + ' imperial gallons = ' + back.imperial.toFixed(2) + ' litres\n\n' +
          'US and imperial gallons differ: 1 US gallon = 3.785 L, 1 imperial gallon = 4.546 L. Fuel in the US uses US gallons; older UK figures use imperial.';
      });
    } },
  { id: 'square-feet-to-acre-converter', cat: 'Calculators', name: 'Square Feet to Acre Converter', desc: 'Square feet to acres, gaj, hectares and square metres.', page: 'square-feet-to-acre-converter', run: (b) => {
      const sqft = b13Num(b, 'Area (square feet)', 21780);
      const acres = b13Num(b, 'Or area in acres — converted back to square feet', 0.5);
      b13Calc(b, [sqft, acres], (out) => {
        const r = b13SqftToAcre(num(sqft.value));
        out.textContent = b6Fmt(num(sqft.value), 0) + ' sq ft =\n• ' + r.acres.toFixed(4) + ' acres\n• ' + b6Fmt(r.sqyd, 1) + ' square yards (gaj)\n• ' +
          b6Fmt(r.sqm, 1) + ' square metres\n• ' + r.hectares.toFixed(4) + ' hectares\n\n' +
          b6Fmt(num(acres.value)) + ' acre(s) = ' + b6Fmt(num(acres.value) * 43560, 0) + ' sq ft. 1 acre = 43,560 sq ft exactly.';
      });
    } },
  { id: 'mile-to-km-converter', cat: 'Calculators', name: 'Mile to KM Converter', desc: 'Convert miles to kilometres and back, with pace help.', page: 'mile-to-km-converter', run: (b) => {
      const mi = b13Num(b, 'Distance (miles)', 5);
      const km = b13Num(b, 'Or distance in km — converted back to miles', 10);
      b13Calc(b, [mi, km], (out) => {
        out.textContent = b6Fmt(num(mi.value)) + ' miles = ' + b13MileToKm(num(mi.value)).toFixed(3) + ' km (' + b6Fmt(b13MileToKm(num(mi.value)) * 1000, 0) + ' metres)\n' +
          b6Fmt(num(km.value)) + ' km = ' + b13KmToMile(num(km.value)).toFixed(3) + ' miles\n\n' +
          'Race distances: 5K = 3.11 miles · 10K = 6.21 miles · half marathon 21.1 km = 13.1 miles · marathon 42.2 km = 26.2 miles.\n1 mile = 1.609344 km exactly.';
      });
    } },
  { id: 'balance-transfer-savings-calculator', cat: 'Calculators', name: 'Balance Transfer Savings Calculator', desc: 'See if moving a card balance to a lower rate really saves money.', page: 'balance-transfer-savings-calculator', run: (b) => {
      const bal = b13Num(b, 'Card balance to transfer (₹)', 100000);
      const cur = b13Num(b, 'Current card APR (% per year)', 42);
      const promo = b13Num(b, 'New card offer APR (% per year)', 0);
      const months = b13Num(b, 'Offer period (months)', 6);
      const fee = b13Num(b, 'Transfer fee (% of balance)', 2);
      const pay = b13Num(b, 'You will pay every month (₹)', 10000);
      b13Calc(b, [bal, cur, promo, months, fee, pay], (out) => {
        const r = b13BalanceTransfer(num(bal.value), num(cur.value), num(promo.value),
          Math.max(0, Math.round(num(months.value))), num(fee.value), num(pay.value));
        out.textContent = r.stuck
          ? '✗ That monthly payment does not cover the interest, so the balance would not clear. Increase the monthly payment and try again.'
          : 'Staying put: clear in ' + r.stayMonths + ' months, interest ' + b6Money(r.stayInterest) +
            '\nTransferring: fee ' + b6Money(r.fee) + ', clear in ' + r.moveMonths + ' months, interest ' + b6Money(r.moveInterest) +
            '\n\n' + (r.saved > 0 ? 'You save about ' + b6Money(r.saved) + ' by transferring.' : 'Transferring costs about ' + b6Money(-r.saved) + ' more — the fee and short offer period eat the benefit.') +
            '\nAssumes no new spending on either card, the same monthly payment, and the rate returning to your current APR after the offer. Check the offer terms, including what happens if a payment is late.';
      });
    } },
  { id: 'invoice-discount-calculator', cat: 'Business', name: 'Invoice Discount Calculator', desc: 'Early-payment discount value and its true annualised rate.', page: 'invoice-discount-calculator', run: (b) => {
      const amt = b13Num(b, 'Invoice amount (₹)', 100000);
      const pct = b13Num(b, 'Discount for early payment (%)', 2);
      const days = b13Num(b, 'Days paid early', 20);
      b13Calc(b, [amt, pct, days], (out) => {
        const r = b13InvoiceDiscount(num(amt.value), num(pct.value), num(days.value));
        out.textContent = 'Discount: ' + b6Money(r.discount) + '\nPay now: ' + b6Money(r.payNow) + ' instead of ' + b6Money(num(amt.value)) +
          '\nEffective annualised rate of taking it: ' + (isFinite(r.effectiveAnnual) ? r.effectiveAnnual.toFixed(1) + '%' : '—') +
          '\n\nTerms like "2/10 net 30" mean 2% off if paid in 10 days instead of 30 — here that is 20 days early. If the annualised rate beats your borrowing cost, paying early usually wins.';
      });
    } },
  { id: 'inventory-turnover-calculator', cat: 'Business', name: 'Inventory Turnover Calculator', desc: 'Stock turnover ratio and days of inventory on hand.', page: 'inventory-turnover-calculator', run: (b) => {
      const cogs = b13Num(b, 'Cost of goods sold, per year (₹)', 2400000);
      const beg = b13Num(b, 'Opening inventory (₹)', 350000);
      const end = b13Num(b, 'Closing inventory (₹)', 450000);
      b13Calc(b, [cogs, beg, end], (out) => {
        const r = b13InventoryTurnover(num(cogs.value), num(beg.value), num(end.value));
        out.textContent = 'Average inventory: ' + b6Money(r.avg) +
          '\nInventory turnover: ' + (isFinite(r.turnover) ? r.turnover.toFixed(2) + ' times per year' : '—') +
          '\nDays inventory on hand: ' + (isFinite(r.days) ? r.days.toFixed(0) + ' days (' + r.weeks.toFixed(1) + ' weeks)' : '—') +
          '\n\nHigher turnover means stock moves faster and less cash sits on shelves — but too high can mean frequent stock-outs. Compare with businesses in the same trade, not across industries.';
      });
    } },
  { id: 'gross-profit-calculator', cat: 'Business', name: 'Gross Profit Calculator', desc: 'Gross and net profit, margins and markup from sales and costs.', page: 'gross-profit-calculator', run: (b) => {
      const rev = b13Num(b, 'Revenue / sales (₹)', 500000);
      const cogs = b13Num(b, 'Cost of goods sold (₹)', 320000);
      const exp = b13Num(b, 'Other expenses — rent, salaries, ads (₹)', 90000);
      b13Calc(b, [rev, cogs, exp], (out) => {
        const r = b13GrossProfit(num(rev.value), num(cogs.value), num(exp.value));
        out.textContent = 'Gross profit: ' + b6Money(r.gross) + ' (' + r.grossMargin.toFixed(1) + '% gross margin, ' + r.markup.toFixed(1) + '% markup on cost)' +
          '\nNet profit after expenses: ' + b6Money(r.net) + ' (' + r.netMargin.toFixed(1) + '% net margin)' +
          '\n\nMargin is profit as a share of the selling price; markup is profit as a share of cost. A 50% markup is a 33.3% margin — mixing them up is a common pricing mistake.';
      });
    } },
  { id: 'chit-fund-calculator', cat: 'Calculators', name: 'Chit Fund Calculator', desc: 'Estimate chit pot, prize, dividend and the true cost of a chit.', page: 'chit-fund-calculator', run: (b) => {
      const monthly = b13Num(b, 'Monthly instalment (₹)', 5000);
      const members = b13Num(b, 'Number of members (= months)', 20);
      const commission = b13Num(b, 'Foreman commission (% of pot)', 5);
      const discount = b13Num(b, 'Typical winning discount at auction (%)', 15);
      b13Calc(b, [monthly, members, commission, discount], (out) => {
        const r = b13ChitFund(num(monthly.value), Math.max(1, Math.round(num(members.value))), num(commission.value), num(discount.value));
        out.textContent = 'Chit pot (value): ' + b6Money(r.pot) + ' over ' + r.durationMonths + ' months' +
          '\nYou pay in total: ' + b6Money(r.totalPaid) +
          '\nPrize if you win at a ' + b6Fmt(num(discount.value)) + '% discount: about ' + b6Money(r.prize) +
          '\nDividend back to you: about ' + b6Money(r.dividendPerMonth) + ' per month (' + b6Money(r.totalDividend) + ' total, if discounts stay similar)' +
          '\nEstimated net cost of the chit: ' + b6Money(r.netCost) +
          '\n\nThis is a simplified estimate: real dividends change every auction, and winning early is like a loan while winning late is like saving. Only join registered chits and check the foreman’s licence.';
      });
    } },
  { id: 'kvp-calculator', cat: 'Calculators', name: 'KVP Calculator', desc: 'Kisan Vikas Patra maturity and doubling time at your rate.', page: 'kvp-calculator', run: (b) => {
      const amt = b13Num(b, 'Investment amount (₹)', 100000);
      const rate = b13Num(b, 'Interest rate (% per year) — verify current rate', 7.5);
      const years = b13Num(b, 'Years invested', 9.58);
      b13Calc(b, [amt, rate, years], (out) => {
        const r = b13Kvp(num(amt.value), num(rate.value), num(years.value));
        out.textContent = 'Maturity value: ' + b6Money(r.maturity) + '\nInterest earned: ' + b6Money(r.interest) +
          '\nMoney doubles in about ' + (isFinite(r.doublingMonths) ? Math.round(r.doublingMonths) + ' months (' + (r.doublingMonths / 12).toFixed(1) + ' years)' : '—') + ' at this rate.' +
          '\n\nKVP rates and the doubling period are set by the government and change over time — the rate is pre-filled only as an example. Verify the current rate and lock-in at the post office before investing. Interest is taxable.';
      });
    } },
  { id: 'carpet-area-calculator', cat: 'Calculators', name: 'Carpet Area Calculator', desc: 'Convert carpet, built-up and super built-up area with loading.', page: 'carpet-area-calculator', run: (b) => {
      const area = b13Num(b, 'Area you know (sq ft)', 1000);
      const mode = b5Select(b, 'That area is', [['super', 'Super built-up area'], ['carpet', 'Carpet area'], ['builtup', 'Built-up area']], 'super');
      const wall = b13Num(b, 'Walls add (% over carpet)', 10);
      const loading = b13Num(b, 'Loading factor (% over carpet)', 30);
      b13Calc(b, [area, mode, wall, loading], (out) => {
        const r = b13CarpetArea(num(area.value), mode.value, num(wall.value), num(loading.value));
        out.textContent = 'Carpet area (usable inside): ' + b6Fmt(r.carpet, 0) + ' sq ft (' + r.carpetSqm.toFixed(1) + ' sq m)' +
          '\nBuilt-up area (carpet + walls): ' + b6Fmt(r.builtUp, 0) + ' sq ft' +
          '\nSuper built-up area (with common areas): ' + b6Fmt(r.superBuiltUp, 0) + ' sq ft' +
          '\nCarpet efficiency: ' + r.efficiency.toFixed(0) + '% of super built-up' +
          '\n\nBuilders quote different bases, so compare flats on carpet area and price per carpet sq ft. Under RERA, agreements state carpet area — check that figure, not the brochure size.';
      });
    } },
  { id: 'loan-foreclosure-calculator', cat: 'Calculators', name: 'Loan Foreclosure Calculator', desc: 'Foreclosure charges, GST and interest saved by closing early.', page: 'loan-foreclosure-calculator', run: (b) => {
      const outAmt = b13Num(b, 'Outstanding principal (₹)', 1500000);
      const rate = b13Num(b, 'Interest rate (% per year)', 9);
      const months = b13Num(b, 'Remaining tenure (months)', 84);
      const charge = b13Num(b, 'Foreclosure charge (% of outstanding)', 2);
      const gst = b13Num(b, 'GST on charge (%)', 18);
      b13Calc(b, [outAmt, rate, months, charge, gst], (out) => {
        const r = b13Foreclosure(num(outAmt.value), num(rate.value), Math.max(0, Math.round(num(months.value))), num(charge.value), num(gst.value));
        out.textContent = 'Current EMI: about ' + b6Money(r.emi) +
          '\nInterest you would still pay: ' + b6Money(r.futureInterest) +
          '\nForeclosure charge: ' + b6Money(r.charge) + ' + GST ' + b6Money(r.gst) +
          '\nTotal to close the loan today: ' + b6Money(r.totalPayable) +
          '\n\n' + (r.netBenefit > 0 ? 'Closing now saves about ' + b6Money(r.netBenefit) + ' versus paying to the end, before counting what the lump sum could earn elsewhere.'
            : 'Charges outweigh the remaining interest by about ' + b6Money(-r.netBenefit) + ' — foreclosing now may not pay.') +
          '\nFloating-rate home loans to individuals usually have no foreclosure charge in India; fixed-rate and business loans often do. Confirm your exact charge and any part-payment rules with the lender.';
      });
    } },
  { id: 'cholesterol-ratio-calculator', cat: 'Calculators', name: 'Cholesterol Ratio Calculator', desc: 'Total/HDL, LDL/HDL and non-HDL from a lipid profile.', page: 'cholesterol-ratio-calculator', run: (b) => {
      const total = b13Num(b, 'Total cholesterol (mg/dL)', 200);
      const hdl = b13Num(b, 'HDL — good cholesterol (mg/dL)', 45);
      const ldl = b13Num(b, 'LDL — bad cholesterol (mg/dL)', 125);
      const tg = b13Num(b, 'Triglycerides (mg/dL)', 150);
      b13Calc(b, [total, hdl, ldl, tg], (out) => {
        const r = b13Cholesterol(num(total.value), num(hdl.value), num(ldl.value), num(tg.value));
        const band = (v, good, border) => v < good ? 'generally favourable' : v < border ? 'borderline' : 'higher risk range';
        out.textContent = 'Total / HDL ratio: ' + r.totalHdl.toFixed(2) + ' (' + band(r.totalHdl, 3.5, 5) + '; under 3.5 is often cited as favourable)' +
          '\nLDL / HDL ratio: ' + r.ldlHdl.toFixed(2) + ' (' + band(r.ldlHdl, 2.5, 3.5) + ')' +
          '\nTriglycerides / HDL ratio: ' + r.tgHdl.toFixed(2) +
          '\nNon-HDL cholesterol: ' + r.nonHdl.toFixed(0) + ' mg/dL (under 130 is a common target)' +
          '\n\nRatios add context but do not diagnose anything. Targets depend on age, diabetes, blood pressure and family history — discuss your report with a doctor, especially before changing any medicine.';
      });
    } },
  { id: 'intermittent-fasting-timer', cat: 'Productivity', name: 'Intermittent Fasting Timer', desc: 'Track a 16:8 or custom fast with end time and progress.', page: 'intermittent-fasting-timer', run: (b) => {
      const plan = b5Select(b, 'Plan', [['16', '16:8 — fast 16 hours'], ['14', '14:10 — fast 14 hours'], ['18', '18:6 — fast 18 hours'], ['20', '20:4 — fast 20 hours'], ['24', '24 hours (OMAD-style)']], '16');
      const start = b5Field(b, 'Fast started at', { type: 'datetime-local' });
      const out = b8Out(b);
      let timer = null;
      const fmtDT = (ms) => new Date(ms).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const render = () => {
        const startMs = start.value ? new Date(start.value).getTime() : NaN;
        if (!isFinite(startMs)) { out.textContent = 'Pick when your fast started, or press "Start now". Water, black tea and black coffee are usually allowed during a fast.'; return; }
        const hours = +plan.value, endMs = b13FastingEnd(startMs, hours), now = Date.now();
        const elapsedH = (now - startMs) / 3600000;
        const pct = Math.max(0, Math.min(100, elapsedH / hours * 100));
        const leftMs = endMs - now;
        const left = leftMs > 0 ? Math.floor(leftMs / 3600000) + 'h ' + Math.floor(leftMs % 3600000 / 60000) + 'm left' : 'Fast complete — eating window open 🎉';
        out.textContent = 'Started: ' + fmtDT(startMs) + '\nEnds: ' + fmtDT(endMs) +
          '\nProgress: ' + pct.toFixed(0) + '% (' + Math.max(0, elapsedH).toFixed(1) + ' of ' + hours + ' hours) — ' + left +
          '\n\n' + b13FastingStage(Math.max(0, elapsedH)) +
          '\nFasting is not for everyone — skip it if you are pregnant, underweight, diabetic on medication, or feel dizzy or unwell, and ask a doctor if unsure.';
      };
      const startNow = el('button', { class: 'primary', type: 'button', onclick: () => {
        const now = new Date();
        start.value = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        try { localStorage.setItem('yourtool_fast_start', start.value); localStorage.setItem('yourtool_fast_plan', plan.value); } catch (e) {}
        render();
      } }, 'Start now');
      b.append(startNow);
      try {
        const saved = localStorage.getItem('yourtool_fast_start');
        const savedPlan = localStorage.getItem('yourtool_fast_plan');
        if (saved) start.value = saved;
        if (savedPlan) plan.value = savedPlan;
      } catch (e) {}
      b6Listen([plan, start], () => {
        try { localStorage.setItem('yourtool_fast_start', start.value); localStorage.setItem('yourtool_fast_plan', plan.value); } catch (e) {}
        render();
      });
      render();
      timer = setInterval(render, 60000);
      const obs = new MutationObserver(() => { if (!document.body.contains(out)) { clearInterval(timer); obs.disconnect(); } });
      obs.observe(document.body, { childList: true, subtree: true });
    } },
  { id: 'quiz-maker', cat: 'Education', name: 'Quiz Maker', desc: 'Turn questions into a self-checking quiz you can take here.', page: 'quiz-maker', run: (b) => {
      const input = b13Area(b, 'One question per line: Question | Correct answer | Wrong answer | Wrong answer', 7,
        'Capital of France? | Paris | London | Berlin', 'Capital of France? | Paris | London | Berlin\nWater formula? | H2O | CO2 | O2\nLargest planet? | Jupiter | Saturn | Mars');
      const area = el('div');
      const out = b8Out(b);
      const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      let current = [];
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const { quiz, errors } = b13ParseQuiz(input.value);
        current = quiz;
        area.textContent = '';
        if (errors.length) { out.textContent = '✗ ' + errors.join('\n'); return; }
        if (!quiz.length) { out.textContent = 'Add at least one question line first.'; return; }
        quiz.forEach((q, qi) => {
          area.append(el('p', {}, (qi + 1) + '. ' + q.question));
          shuffle(q.options).forEach((opt) => {
            const radio = el('input', { type: 'radio', name: 'b13q' + qi, value: opt });
            const lab = el('label', {});
            lab.append(radio, document.createTextNode(' ' + opt));
            area.append(lab);
          });
        });
        out.textContent = quiz.length + ' question(s) ready. Pick answers, then check your score.';
      } }, 'Create quiz'), area, el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!current.length) { out.textContent = 'Create the quiz first.'; return; }
        const answers = current.map((q, qi) => {
          const picked = area.querySelector('input[name="b13q' + qi + '"]:checked');
          return picked ? picked.value : '';
        });
        const r = b13ScoreQuiz(current, answers);
        out.textContent = 'Score: ' + r.score + ' / ' + r.total + ' (' + r.pct.toFixed(0) + '%)\n' +
          r.results.map((x, i) => (x.ok ? '✓ ' : '✗ ') + (i + 1) + '. ' + x.question + (x.ok ? '' : ' — correct answer: ' + x.correct + (x.given ? ' (you picked ' + x.given + ')' : ' (not answered)'))).join('\n');
      } }, 'Check score'), out);
    } },
  { id: 'revision-planner', cat: 'Education', name: 'Revision Planner', desc: 'Spaced-repetition revision dates for your topics.', page: 'revision-planner', run: (b) => {
      const topics = b13Area(b, 'Topics, one per line (one learned per day, in order)', 6, 'Thermodynamics\nOptics\nOrganic reactions', 'Thermodynamics\nOptics\nOrganic reactions');
      const start = b5Field(b, 'Start learning on', { type: 'date' });
      start.value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const out = b8Out(b);
      const render = () => {
        const list = topics.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        if (!list.length || !start.value) { out.textContent = 'Add topics and a start date.'; return; }
        const entries = b13RevisionPlan(list, new Date(start.value + 'T00:00:00').getTime());
        const fmt = (ms) => new Date(ms).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
        out.textContent = entries.map((e) => fmt(e.dateMs) + ' — ' + e.label + ': ' + e.topic).join('\n') +
          '\n\nEach topic is revised 1, 3, 7, 14 and 30 days after learning it — short reviews at growing gaps beat one long re-read. Tick them off in your notebook or calendar.';
      };
      b6Listen([topics, start], render);
      render();
    } },
  { id: 'bio-generator', cat: 'Creator', name: 'Bio Generator', desc: 'Instagram and profile bio ideas from your name and interests.', page: 'bio-generator', run: (b) => {
      const name = b13Text(b, 'Your name', '', 'Aarav Sharma');
      const role = b13Text(b, 'What you do', '', 'student, singer, photographer…');
      const interests = b13Text(b, 'Interests, comma separated', '', 'music, travel, coding');
      const tone = b5Select(b, 'Tone', [['professional', 'Professional'], ['friendly', 'Friendly'], ['short', 'Short & simple']], 'friendly');
      const out = b8Out(b);
      const render = () => {
        const bios = b13MakeBios(name.value, role.value, interests.value, tone.value);
        out.textContent = bios.map((x, i) => (i + 1) + '. ' + x + '  (' + x.length + ' characters)').join('\n\n') +
          '\n\nInstagram bios allow 150 characters. Edit any line to sound like you — a specific detail beats a generic quote.';
      };
      b6Listen([name, role, interests, tone], render);
      b.append(copyBtn(() => out.textContent));
      render();
    } },
  { id: 'lyrics-formatter', cat: 'Creator', name: 'Lyrics Formatter', desc: 'Clean pasted lyrics: spacing, section tags and capitalisation.', page: 'lyrics-formatter', run: (b) => {
      const input = b13Area(b, 'Paste your lyrics', 10, '[Verse 1]\nline one…', '[Verse 1]\n  walking   through the rain\nand thinking of you\n\n\n[Chorus]\nwe will find our way home');
      const tags = b5Select(b, 'Section tags like [Chorus]', [['keep', 'Keep them'], ['strip', 'Remove them']], 'keep');
      const caps = b5Select(b, 'Capitalise first letter of each line', [['yes', 'Yes'], ['no', 'No, keep as typed']], 'yes');
      const out = b8Out(b);
      const render = () => {
        const r = b13FormatLyrics(input.value, tags.value === 'strip', caps.value === 'yes');
        out.textContent = r.text + '\n\n— ' + r.lines + ' lines, ' + r.words + ' words.';
      };
      b6Listen([input, tags, caps], render);
      b.append(copyBtn(() => b13FormatLyrics(input.value, tags.value === 'strip', caps.value === 'yes').text));
      render();
    } },
  { id: 'credit-card-validator', cat: 'Business', name: 'Credit Card Validator', desc: 'Check a card number format and brand with the Luhn test.', page: 'credit-card-validator', run: (b) => {
      const input = b13Text(b, 'Card number (checked locally, never sent)', '', '4111 1111 1111 1111');
      b13Calc(b, [input], (out) => {
        if (!input.value.trim()) { out.textContent = 'Type a card number to check its format. Try the test number 4111 1111 1111 1111. Nothing leaves your device — but still, never share a real card number with any website you do not trust.'; return; }
        const r = b13CreditCard(input.value);
        out.textContent = (r.valid ? '✓ Format valid' : '✗ Format invalid') + '\nNumber: ' + r.formatted + '\nBrand: ' + r.brand + '\n\n' + r.reason;
      });
    } },
  { id: 'imei-validator', cat: 'Developer', name: 'IMEI Validator', desc: 'Verify a 15-digit IMEI checksum and read its TAC code.', page: 'imei-validator', run: (b) => {
      const input = b13Text(b, 'IMEI number', '', '490154203237518');
      b13Calc(b, [input], (out) => {
        if (!input.value.trim()) { out.textContent = 'Type the 15-digit IMEI (dial *#06# on the phone). It is checked on your device only.'; return; }
        const r = b13Imei(input.value);
        out.textContent = (r.valid ? '✓ Valid IMEI format' : '✗ Invalid') + '\n\n' + r.reason +
          (r.valid ? '\nSerial part: ' + r.serial + ' · Check digit: ' + r.checkDigit : '');
      });
    } },
  { id: 'issn-validator', cat: 'Education', name: 'ISSN Validator', desc: 'Check a journal ISSN and its check digit.', page: 'issn-validator', run: (b) => {
      const input = b13Text(b, 'ISSN', '2049-3630', '1234-5678');
      b13Calc(b, [input], (out) => {
        if (!input.value.trim()) { out.textContent = 'Type an ISSN, for example 2049-3630.'; return; }
        const r = b13Issn(input.value);
        out.textContent = (r.valid ? '✓ Valid ISSN: ' + r.formatted : '✗ Invalid ISSN') + '\n\n' + r.reason +
          '\nAn ISSN identifies a journal or serial publication; books use ISBN instead.';
      });
    } },
  { id: 'swift-code-validator', cat: 'Business', name: 'SWIFT Code Validator', desc: 'Check a SWIFT/BIC code format and split bank, country, branch.', page: 'swift-code-validator', run: (b) => {
      const input = b13Text(b, 'SWIFT / BIC code', 'SBININBBXXX', 'HDFCINBBXXX');
      b13Calc(b, [input], (out) => {
        if (!input.value.trim()) { out.textContent = 'Type an 8 or 11 character SWIFT/BIC code.'; return; }
        const r = b13Swift(input.value);
        out.textContent = r.valid
          ? '✓ Valid format\nBank code: ' + r.bank + '\nCountry: ' + r.country + '\nLocation: ' + r.location + '\nBranch: ' + r.branch + '\n\n' + r.reason
          : '✗ Invalid\n\n' + r.reason;
      });
    } },
  { id: 'subnet-calculator', cat: 'Developer', name: 'Subnet Calculator', desc: 'Network, broadcast, mask and host range from IP and CIDR.', page: 'subnet-calculator', run: (b) => {
      const ip = b13Text(b, 'IPv4 address', '192.168.1.10');
      const cidr = b13Num(b, 'CIDR prefix (0–32)', 24, '1');
      b13Calc(b, [ip, cidr], (out) => {
        const r = b13Subnet(ip.value, Math.round(num(cidr.value)));
        out.textContent = r.error ? '✗ ' + r.error :
          'Network address: ' + r.network + '/' + r.cidr +
          '\nSubnet mask: ' + r.mask + '\nWildcard mask: ' + r.wildcard +
          '\nBroadcast address: ' + r.broadcast +
          '\nUsable hosts: ' + r.firstHost + ' – ' + r.lastHost +
          '\nTotal addresses: ' + b6Fmt(r.total, 0) + ' · Usable: ' + b6Fmt(r.usable, 0) +
          '\nAddress type: ' + (r.isPrivate ? 'Private (RFC 1918) — used inside home/office networks' : 'Public range') +
          (r.cidr >= 31 ? '\n/31 and /32 are special: no separate network/broadcast reservation.' : '');
      });
    } },
  { id: 'mac-address-generator', cat: 'Developer', name: 'MAC Address Generator', desc: 'Generate random locally-administered MAC addresses.', page: 'mac-address-generator', run: (b) => {
      const count = b13Num(b, 'How many', 5, '1');
      const format = b5Select(b, 'Format', [['colon', 'AA:BB:CC:DD:EE:FF'], ['hyphen', 'AA-BB-CC-DD-EE-FF'], ['dot', 'AABB.CCDD.EEFF'], ['plain', 'AABBCCDDEEFF']], 'colon');
      const out = b8Out(b);
      const gen = () => {
        const n = Math.max(1, Math.min(100, Math.round(num(count.value, 5))));
        const lines = [];
        for (let i = 0; i < n; i++) {
          const bytes = new Uint8Array(6);
          crypto.getRandomValues(bytes);
          bytes[0] = (bytes[0] & 0xFC) | 0x02;
          lines.push(b13FormatMac(Array.from(bytes), format.value));
        }
        out.textContent = lines.join('\n') +
          '\n\nThese are locally-administered unicast addresses (the x2/x6/xA/xE second digit), safe for lab VMs and testing. Do not clone a real device’s MAC on a network you do not manage.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate'), copyBtn(() => out.textContent.split('\n\n')[0]), out);
      gen();
    } },
  { id: 'crc32-calculator', cat: 'Developer', name: 'CRC32 Calculator', desc: 'CRC32 checksum of text or a file, computed locally.', page: 'crc32-calculator', run: (b) => {
      const input = b13Area(b, 'Text', 4, 'Type or paste text…', '123456789');
      const file = el('input', { type: 'file' });
      b.append(el('label', {}, 'Or pick a file (read on your device only)'), file);
      const out = b8Out(b);
      const renderText = () => {
        const bytes = new TextEncoder().encode(input.value);
        out.textContent = 'CRC32: ' + b13Crc32(bytes) + '\nBytes: ' + bytes.length +
          '\n\nCRC32 detects accidental corruption; it is not a security hash. For tamper-proof checks use SHA-256.';
      };
      b6Listen([input], renderText);
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        out.textContent = 'Reading ' + f.name + '…';
        try {
          const buf = new Uint8Array(await f.arrayBuffer());
          out.textContent = 'File: ' + f.name + '\nSize: ' + b6Fmt(f.size, 0) + ' bytes\nCRC32: ' + b13Crc32(buf);
        } catch (e) { out.textContent = 'Could not read that file: ' + e.message; }
      });
      renderText();
    } },
  { id: 'mla-citation-generator', cat: 'Education', name: 'MLA Citation Generator', desc: 'MLA 9th edition citations for books, journals and websites.', page: 'mla-citation-generator', run: (b) => {
      const type = b5Select(b, 'Source type', [['book', 'Book'], ['journal', 'Journal article'], ['website', 'Website']], 'journal');
      const author = b13Text(b, 'Author (Last name, First name)', 'Sharma, Ritu');
      const title = b13Text(b, 'Title of article / chapter / page', 'Effects of Sleep on Memory');
      const container = b13Text(b, 'Journal / website name (or leave blank for a book)', 'Journal of Learning Research');
      const publisher = b13Text(b, 'Publisher (books only)', '');
      const volume = b13Text(b, 'Volume (journals)', '12');
      const issue = b13Text(b, 'Issue (journals)', '3');
      const year = b13Text(b, 'Year', '2024');
      const pages = b13Text(b, 'Pages', '45-61');
      const url = b13Text(b, 'DOI or URL (optional)', '');
      const out = b8Out(b);
      const render = () => {
        out.textContent = b13Mla({ type: type.value, author: author.value, title: title.value,
          container: container.value, publisher: publisher.value, volume: volume.value,
          issue: issue.value, year: year.value, pages: pages.value, url: url.value }) +
          '\n\nAsterisks mark italics — italicise those parts in your document. MLA uses title case for titles and lists up to two authors in full; for three or more, use the first author plus "et al." Always match your teacher’s style guide.';
      };
      b6Listen([type, author, title, container, publisher, volume, issue, year, pages, url], render);
      b.append(copyBtn(() => out.textContent.split('\n\n')[0]), out);
      render();
    } },
  { id: 'exif-viewer', cat: 'Images', name: 'EXIF Viewer', desc: 'See camera, date and GPS metadata hidden in a JPEG photo.', page: 'exif-viewer', run: (b) => {
      const f = b5ImageInput(b, 'JPEG photo');
      const out = el('output', {}, 'Pick a JPEG photo. Its metadata is read on your device — nothing is uploaded. Photos shared from phones often contain GPS location, so check before posting publicly.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      let lastFile = null;
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const file = f.files && f.files[0];
        if (!file) { out.textContent = 'Please pick a JPEG photo first.'; return; }
        lastFile = file;
        try {
          const buf = await file.arrayBuffer();
          const r = b13ParseExif(buf);
          let dims = '';
          try { const bmp = await createImageBitmap(file); dims = '\nDimensions: ' + bmp.width + ' × ' + bmp.height + ' px'; } catch (e) {}
          if (r.error) { out.textContent = '✗ ' + r.error + '\nFile: ' + file.name + ' (' + b6Fmt(file.size / 1024, 0) + ' KB)' + dims; return; }
          const lines = Object.entries(r.fields).map(([k, v]) => k + ': ' + v);
          out.textContent = 'File: ' + file.name + ' (' + b6Fmt(file.size / 1024, 0) + ' KB)' + dims +
            (lines.length ? '\n\n' + lines.join('\n') : '') + (r.note ? '\n\n' + r.note : '') +
            (r.fields['GPS location'] ? '\n\n⚠ This photo contains GPS coordinates. Use the button below to download a copy with metadata removed before sharing it publicly.' : '');
        } catch (e) { out.textContent = 'Could not read that file: ' + e.message; }
      } }, 'View EXIF data'), el('button', { type: 'button', onclick: async () => {
        const file = (f.files && f.files[0]) || lastFile;
        if (!file) { out.textContent = 'Pick a photo first.'; return; }
        try {
          const bmp = await createImageBitmap(file);
          const canvas = b5Canvas(bmp.width, bmp.height);
          canvas.getContext('2d').drawImage(bmp, 0, 0);
          canvas.toBlob((blob) => {
            if (!blob) { out.textContent = 'Could not create the cleaned copy.'; return; }
            download(blob, b5Base(file.name) + '-no-exif.jpg');
            img.src = URL.createObjectURL(blob);
            out.textContent = 'Done — a copy without EXIF metadata has downloaded. Re-encoding also removes GPS, camera and date details.';
          }, 'image/jpeg', 0.92);
        } catch (e) { out.textContent = 'Could not process that image: ' + e.message; }
      } }, 'Download copy without EXIF'), out, img);
    } },
];
TOOLS.push(...BATCH13);
for (const t of BATCH13) SLUGS[t.id] = t.page;
// ---------- batch 14 tools ----------
// __PURE_START__
const b14MetreToFeet = (m) => { const feet = m / 0.3048; const fi = Math.floor(feet); return { feet, feetInt: fi, inchesRem: (feet - fi) * 12, inches: m / 0.0254, cm: m * 100 }; };
const b14FeetToMetre = (ft) => ft * 0.3048;
const b14GramToKg = (g) => ({ kg: g / 1000, mg: g * 1000, lb: g / 453.59237, oz: g / 28.349523125 });
const b14KgToGram = (kg) => kg * 1000;
const b14MlToLitre = (ml) => ({ litre: ml / 1000, cl: ml / 10, cup: ml / 236.5882365, tbsp: ml / 14.7867648, tsp: ml / 4.92892159 });
const b14LitreToMl = (l) => l * 1000;
const b14KmhToMph = (kmh) => kmh / 1.609344;
const b14MphToKmh = (mph) => mph * 1.609344;
const b14GallonToLitre = (g) => ({ usLitre: g * 3.785411784, imperialLitre: g * 4.54609, usMl: g * 3785.411784 });
const b14LitreToGallon = (l) => ({ us: l / 3.785411784, imperial: l / 4.54609 });
function b14NetProfit(revenue, cogs, expenses, taxPct) {
  const gross = revenue - cogs;
  const preTax = gross - expenses;
  const tax = preTax > 0 ? preTax * taxPct / 100 : 0;
  const net = preTax - tax;
  const pct = (v) => revenue !== 0 ? v / revenue * 100 : NaN;
  return { gross, grossMargin: pct(gross), preTax, tax, net, netMargin: pct(net) };
}
function b14PlotArea(sqft) {
  return { sqft, gaj: sqft / 9, sqm: sqft * 0.09290304, acre: sqft / 43560,
    hectare: sqft / 107639.104, bighaBengal: sqft / 14400, bighaUp: sqft / 27000, bighaBihar: sqft / 27225 };
}
function b14GearRatio(driverTeeth, drivenTeeth, inputRpm, inputTorque) {
  const ratio = driverTeeth > 0 ? drivenTeeth / driverTeeth : NaN;
  return { ratio, outputRpm: ratio > 0 ? inputRpm / ratio : NaN,
    outputTorque: isFinite(ratio) ? inputTorque * ratio : NaN,
    speedChangePct: ratio > 0 ? (1 / ratio - 1) * 100 : NaN };
}
function b14FuelEfficiency(distanceKm, litres, pricePerLitre) {
  const kmpl = litres > 0 ? distanceKm / litres : NaN;
  const totalCost = litres * pricePerLitre;
  return { kmpl, litresPer100km: distanceKm > 0 ? litres / distanceKm * 100 : NaN,
    mpgUs: isFinite(kmpl) ? kmpl * 2.35214583 : NaN, mpgImperial: isFinite(kmpl) ? kmpl * 2.82480936 : NaN,
    totalCost, costPerKm: distanceKm > 0 ? totalCost / distanceKm : NaN };
}
function b14OmrScore(total, correct, wrong, marksPer, negative) {
  const attempted = correct + wrong;
  const score = correct * marksPer - wrong * negative;
  const max = total * marksPer;
  return { attempted, unattempted: total - attempted, score, max,
    pct: max !== 0 ? score / max * 100 : NaN, accuracy: attempted > 0 ? correct / attempted * 100 : NaN,
    valid: total >= 0 && correct >= 0 && wrong >= 0 && attempted <= total };
}
function b14ScriptTimer(text, wpm) {
  const words = (String(text).trim().match(/\S+/g) || []).length;
  const minutes = wpm > 0 ? words / wpm : NaN;
  const totalSec = isFinite(minutes) ? Math.round(minutes * 60) : NaN;
  return { words, chars: String(text).length, minutes, totalSec,
    clock: isFinite(totalSec) ? Math.floor(totalSec / 60) + ':' + String(totalSec % 60).padStart(2, '0') : '—',
    pages: words / 250 };
}
function b14Hashtags(text) {
  const tags = String(text).match(/#[\p{L}\p{N}_]+/gu) || [];
  const counts = {};
  for (const t of tags) { const k = t.toLowerCase(); counts[k] = (counts[k] || 0) + 1; }
  const unique = Object.keys(counts);
  return { tags, total: tags.length, unique: unique.length,
    duplicates: unique.filter((k) => counts[k] > 1), overInstagramLimit: tags.length > 30 };
}
function b14Micr(code) {
  const s = String(code).replace(/[\s-]/g, '');
  if (!/^\d{9}$/.test(s)) return { valid: false, error: 'A MICR code is exactly 9 digits. Count the digits and try again.' };
  return { valid: true, city: s.slice(0, 3), bank: s.slice(3, 6), branch: s.slice(6, 9),
    note: 'Format is correct: city ' + s.slice(0, 3) + ' · bank ' + s.slice(3, 6) + ' · branch ' + s.slice(6, 9) +
      '. This checks the 9-digit structure only — it cannot confirm the code belongs to a real branch.' };
}
function b14Bibliography(text, style) {
  const rows = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const p = line.split('|').map((x) => x.trim());
    return { author: p[0] || '', title: p[1] || '', source: p[2] || '', year: p[3] || '', extra: p[4] || '' };
  }).filter((r) => r.title || r.author);
  const fmt = (r) => {
    if (style === 'mla') return [r.author ? r.author + '.' : '', r.title ? '"' + r.title + '."' : '',
      r.source ? '*' + r.source + '*,' : '', r.year ? r.year + '.' : '', r.extra].filter(Boolean).join(' ');
    if (style === 'chicago') return [r.author ? r.author + '.' : '', r.title ? '"' + r.title + '."' : '',
      r.source, r.year ? '(' + r.year + ').' : '', r.extra].filter(Boolean).join(' ');
    return [r.author ? r.author + (r.year ? ' (' + r.year + ').' : '.') : (r.year ? '(' + r.year + ').' : ''),
      r.title ? r.title + '.' : '', r.source ? r.source + '.' : '', r.extra].filter(Boolean).join(' ');
  };
  return rows.map(fmt).sort((a, b) => a.localeCompare(b));
}
function b14Toc(text) {
  const counters = [0, 0, 0, 0, 0, 0];
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const m = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    const indent = m ? m[1].length - 1 : Math.min(5, Math.floor((line.length - line.trimStart().length) / 2));
    const title = m ? m[2].trim() : line.trim();
    counters[indent]++;
    for (let i = indent + 1; i < 6; i++) counters[i] = 0;
    const num = counters.slice(0, indent + 1).map((c) => c || 1).join('.');
    out.push('  '.repeat(indent) + num + '  ' + title);
  }
  return out;
}
function b14Maze(cols, rows, seed) {
  cols = Math.max(2, Math.min(60, Math.round(cols))); rows = Math.max(2, Math.min(60, Math.round(rows)));
  let s = (seed >>> 0) || 1;
  const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const cells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++)
    cells.push({ x, y, walls: [true, true, true, true], seen: false }); // N E S W
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows) ? null : cells[y * cols + x];
  const stack = [cells[0]]; cells[0].seen = true;
  const dirs = [[0, -1, 0, 2], [1, 0, 1, 3], [0, 1, 2, 0], [-1, 0, 3, 1]];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = dirs.map(([dx, dy, w, ow]) => ({ n: at(cur.x + dx, cur.y + dy), w, ow })).filter((o) => o.n && !o.n.seen);
    if (!options.length) { stack.pop(); continue; }
    const pick = options[Math.floor(rnd() * options.length)];
    cur.walls[pick.w] = false; pick.n.walls[pick.ow] = false; pick.n.seen = true; stack.push(pick.n);
  }
  // BFS solution from (0,0) to (cols-1, rows-1)
  const prev = new Map([[0, -1]]); const queue = [0];
  while (queue.length) {
    const i = queue.shift(); const c = cells[i];
    if (i === cells.length - 1) break;
    dirs.forEach(([dx, dy, w]) => {
      const n = at(c.x + dx, c.y + dy);
      if (n && !c.walls[w] && !prev.has(n.y * cols + n.x)) { prev.set(n.y * cols + n.x, i); queue.push(n.y * cols + n.x); }
    });
  }
  const solution = []; let cur = cells.length - 1;
  while (cur !== -1 && cur != null) { solution.unshift(cur); cur = prev.get(cur); }
  return { cols, rows, cells, solution };
}
function b14Hangman(word, guessed) {
  const w = String(word).toUpperCase();
  const set = new Set(String(guessed).toUpperCase().split(''));
  const masked = w.split('').map((ch) => (/[A-Z]/.test(ch) ? (set.has(ch) ? ch : '_') : ch)).join(' ');
  const wrong = [...set].filter((ch) => /[A-Z]/.test(ch) && !w.includes(ch));
  const won = w.split('').every((ch) => !/[A-Z]/.test(ch) || set.has(ch));
  return { masked, wrong, wrongCount: wrong.length, won, lost: wrong.length >= 6 && !won };
}
const b14ElementData = 'H Hydrogen 1.008;He Helium 4.003;Li Lithium 6.94;Be Beryllium 9.012;B Boron 10.81;C Carbon 12.011;N Nitrogen 14.007;O Oxygen 15.999;F Fluorine 18.998;Ne Neon 20.180;Na Sodium 22.990;Mg Magnesium 24.305;Al Aluminium 26.982;Si Silicon 28.085;P Phosphorus 30.974;S Sulfur 32.06;Cl Chlorine 35.45;Ar Argon 39.948;K Potassium 39.098;Ca Calcium 40.078;Sc Scandium 44.956;Ti Titanium 47.867;V Vanadium 50.942;Cr Chromium 51.996;Mn Manganese 54.938;Fe Iron 55.845;Co Cobalt 58.933;Ni Nickel 58.693;Cu Copper 63.546;Zn Zinc 65.38;Ga Gallium 69.723;Ge Germanium 72.630;As Arsenic 74.922;Se Selenium 78.971;Br Bromine 79.904;Kr Krypton 83.798;Rb Rubidium 85.468;Sr Strontium 87.62;Y Yttrium 88.906;Zr Zirconium 91.224;Nb Niobium 92.906;Mo Molybdenum 95.95;Tc Technetium 98;Ru Ruthenium 101.07;Rh Rhodium 102.91;Pd Palladium 106.42;Ag Silver 107.87;Cd Cadmium 112.41;In Indium 114.82;Sn Tin 118.71;Sb Antimony 121.76;Te Tellurium 127.60;I Iodine 126.90;Xe Xenon 131.29;Cs Caesium 132.91;Ba Barium 137.33;La Lanthanum 138.91;Ce Cerium 140.12;Pr Praseodymium 140.91;Nd Neodymium 144.24;Pm Promethium 145;Sm Samarium 150.36;Eu Europium 151.96;Gd Gadolinium 157.25;Tb Terbium 158.93;Dy Dysprosium 162.50;Ho Holmium 164.93;Er Erbium 167.26;Tm Thulium 168.93;Yb Ytterbium 173.05;Lu Lutetium 174.97;Hf Hafnium 178.49;Ta Tantalum 180.95;W Tungsten 183.84;Re Rhenium 186.21;Os Osmium 190.23;Ir Iridium 192.22;Pt Platinum 195.08;Au Gold 196.97;Hg Mercury 200.59;Tl Thallium 204.38;Pb Lead 207.2;Bi Bismuth 208.98;Po Polonium 209;At Astatine 210;Rn Radon 222;Fr Francium 223;Ra Radium 226;Ac Actinium 227;Th Thorium 232.04;Pa Protactinium 231.04;U Uranium 238.03;Np Neptunium 237;Pu Plutonium 244;Am Americium 243;Cm Curium 247;Bk Berkelium 247;Cf Californium 251;Es Einsteinium 252;Fm Fermium 257;Md Mendelevium 258;No Nobelium 259;Lr Lawrencium 266;Rf Rutherfordium 267;Db Dubnium 268;Sg Seaborgium 269;Bh Bohrium 270;Hs Hassium 277;Mt Meitnerium 278;Ds Darmstadtium 281;Rg Roentgenium 282;Cn Copernicium 285;Nh Nihonium 286;Fl Flerovium 289;Mc Moscovium 290;Lv Livermorium 293;Ts Tennessine 294;Og Oganesson 294';
const b14Elements = b14ElementData.split(';').map((row, i) => {
  const p = row.split(' '); return { z: i + 1, symbol: p[0], name: p[1], mass: parseFloat(p[2]) };
});
function b14ElementLookup(query) {
  const q = String(query).trim().toLowerCase();
  if (!q) return [];
  return b14Elements.filter((e) => String(e.z) === q || e.symbol.toLowerCase() === q || e.name.toLowerCase().includes(q));
}
function b14Dilution(c1, v1, c2) {
  const v2 = c2 > 0 ? c1 * v1 / c2 : NaN;
  return { v2, solventToAdd: isFinite(v2) ? v2 - v1 : NaN, factor: c2 > 0 ? c1 / c2 : NaN };
}
function b14Molarity(massG, molarMass, volumeL) {
  const moles = molarMass > 0 ? massG / molarMass : NaN;
  return { moles, molarity: volumeL > 0 && isFinite(moles) ? moles / volumeL : NaN,
    gramsPerLitre: volumeL > 0 ? massG / volumeL : NaN };
}
function b14Capacitor(code) {
  const m = /^(\d{2,3})([A-Z])?$/i.exec(String(code).trim());
  if (!m) return { error: 'Enter a 2 or 3 digit capacitor code, for example 104 or 473J.' };
  const digits = m[1]; let pf;
  if (digits.length === 2) pf = parseInt(digits, 10);
  else {
    const base = parseInt(digits.slice(0, 2), 10); const mult = parseInt(digits[2], 10);
    pf = mult === 8 ? base * 0.01 : mult === 9 ? base * 0.1 : base * Math.pow(10, mult);
  }
  const tol = { B: '±0.1 pF', C: '±0.25 pF', D: '±0.5%', F: '±1%', G: '±2%', J: '±5%', K: '±10%', M: '±20%', Z: '+80% / −20%' };
  return { pf, nf: pf / 1000, uf: pf / 1e6, tolerance: m[2] ? (tol[m[2].toUpperCase()] || 'unknown letter') : null };
}
function b14VoltageDivider(vin, r1, r2) {
  const total = r1 + r2;
  const current = total > 0 ? vin / total : NaN;
  return { vout: total > 0 ? vin * r2 / total : NaN, currentMa: isFinite(current) ? current * 1000 : NaN,
    powerMw: isFinite(current) ? vin * current * 1000 : NaN };
}
function b14Battery(mah, voltage, loadW, efficiencyPct) {
  const wh = mah / 1000 * voltage;
  const usable = wh * efficiencyPct / 100;
  return { wh, usableWh: usable, ah: mah / 1000, runtimeH: loadW > 0 ? usable / loadW : NaN };
}
function b14HeatIndex(tempC, rh) {
  const t = tempC * 9 / 5 + 32, r = Math.max(0, Math.min(100, rh));
  let hi = 0.5 * (t + 61 + (t - 68) * 1.2 + r * 0.094);
  if (hi >= 80) {
    hi = -42.379 + 2.04901523 * t + 10.14333127 * r - 0.22475541 * t * r - 0.00683783 * t * t
      - 0.05481717 * r * r + 0.00122874 * t * t * r + 0.00085282 * t * r * r - 0.00000199 * t * t * r * r;
    if (r < 13 && t >= 80 && t <= 112) hi -= ((13 - r) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
    if (r > 85 && t >= 80 && t <= 87) hi += ((r - 85) / 10) * ((87 - t) / 5);
  }
  const hiC = (hi - 32) * 5 / 9;
  const category = hiC < 27 ? 'Generally comfortable' : hiC < 32 ? 'Caution — fatigue possible with long exposure'
    : hiC < 41 ? 'Extreme caution — heat cramps and exhaustion possible'
    : hiC < 54 ? 'Danger — heatstroke likely with continued exposure' : 'Extreme danger — heatstroke imminent';
  return { hiC, hiF: hi, category };
}
function b14WindChill(tempC, kmh) {
  const v = Math.pow(Math.max(0, kmh), 0.16);
  const chill = 13.12 + 0.6215 * tempC - 11.37 * v + 0.3965 * tempC * v;
  return { chill, valid: tempC <= 10 && kmh > 4.8 };
}
function b14FreqWavelength(freqHz) {
  const c = 299792458;
  return { lambdaM: freqHz > 0 ? c / freqHz : NaN, periodS: freqHz > 0 ? 1 / freqHz : NaN };
}
function b14Projectile(speed, angleDeg, height) {
  const g = 9.81, a = angleDeg * Math.PI / 180;
  const vx = speed * Math.cos(a), vy = speed * Math.sin(a);
  const time = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, height))) / g;
  return { vx, vy, time, range: vx * time, maxHeight: Math.max(0, height) + vy * vy / (2 * g),
    impactSpeed: Math.sqrt(vx * vx + Math.pow(vy - g * time, 2)) };
}
function b14CropRect(srcW, srcH, aspect) {
  let w = srcW, h = srcW / aspect;
  if (h > srcH) { h = srcH; w = srcH * aspect; }
  return { x: (srcW - w) / 2, y: (srcH - h) / 2, w, h };
}
function b14ScannerValue(r, g, b, threshold, contrast) {
  let gray = 0.299 * r + 0.587 * g + 0.114 * b;
  gray = (gray - 128) * contrast + 128;
  if (threshold > 0) gray = gray >= threshold ? 255 : 0;
  return Math.max(0, Math.min(255, Math.round(gray)));
}
// __PURE_END__

const b14Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any' });
const b14Text = (b, label, value, placeholder) => b5Field(b, label, { type: 'text', value: value || '', placeholder: placeholder || '' });
const b14Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };
const b14Area = (b, label, rows, placeholder, value) => {
  const t = el('textarea', { rows: String(rows || 6), placeholder: placeholder || '' });
  if (value) t.value = value;
  b.append(el('label', {}, label), t);
  return t;
};

const BATCH14 = [
  { id: 'metre-to-feet-converter', cat: 'Calculators', name: 'Metre to Feet Converter', desc: 'Convert metres to feet and inches, and feet back to metres.', page: 'metre-to-feet-converter', run: (b) => {
      const m = b14Num(b, 'Length (metres)', 1.75);
      const ft = b14Num(b, 'Or length in feet — converted back to metres', 5.75);
      b14Calc(b, [m, ft], (out) => {
        const r = b14MetreToFeet(num(m.value));
        out.textContent = b6Fmt(num(m.value)) + ' m = ' + r.feet.toFixed(3) + ' ft (' + r.feetInt + ' ft ' + r.inchesRem.toFixed(1) + ' in, ' + r.inches.toFixed(1) + ' inches, ' + b6Fmt(r.cm, 1) + ' cm)\n' +
          b6Fmt(num(ft.value)) + ' ft = ' + b14FeetToMetre(num(ft.value)).toFixed(4) + ' m\n\n1 metre = 3.28084 feet; 1 foot is exactly 0.3048 m.';
      });
    } },
  { id: 'gram-to-kg-converter', cat: 'Calculators', name: 'Gram to KG Converter', desc: 'Convert grams to kilograms, pounds and ounces, and back.', page: 'gram-to-kg-converter', run: (b) => {
      const g = b14Num(b, 'Weight (grams)', 750);
      const kg = b14Num(b, 'Or weight in kg — converted back to grams', 2.5);
      b14Calc(b, [g, kg], (out) => {
        const r = b14GramToKg(num(g.value));
        out.textContent = b6Fmt(num(g.value)) + ' g = ' + r.kg.toFixed(4) + ' kg (' + b6Fmt(r.mg, 0) + ' mg, ' + r.lb.toFixed(3) + ' lb, ' + r.oz.toFixed(2) + ' oz)\n' +
          b6Fmt(num(kg.value)) + ' kg = ' + b6Fmt(b14KgToGram(num(kg.value)), 0) + ' g\n\nDivide grams by 1,000 to get kilograms.';
      });
    } },
  { id: 'ml-to-litre-converter', cat: 'Calculators', name: 'ML to Litre Converter', desc: 'Convert millilitres to litres, cups and spoons, and back.', page: 'ml-to-litre-converter', run: (b) => {
      const ml = b14Num(b, 'Volume (ml)', 750);
      const l = b14Num(b, 'Or volume in litres — converted back to ml', 1.5);
      b14Calc(b, [ml, l], (out) => {
        const r = b14MlToLitre(num(ml.value));
        out.textContent = b6Fmt(num(ml.value)) + ' ml = ' + r.litre.toFixed(4) + ' litres (' + r.cl.toFixed(1) + ' cl, ' + r.cup.toFixed(2) + ' US cups, ' + r.tbsp.toFixed(1) + ' tbsp, ' + r.tsp.toFixed(1) + ' tsp)\n' +
          b6Fmt(num(l.value)) + ' litres = ' + b6Fmt(b14LitreToMl(num(l.value)), 0) + ' ml\n\nDivide ml by 1,000 to get litres. Cup and spoon figures use US measures.';
      });
    } },
  { id: 'kmh-to-mph-converter', cat: 'Calculators', name: 'KM/H to MPH Converter', desc: 'Convert kilometres per hour to miles per hour and back.', page: 'kmh-to-mph-converter', run: (b) => {
      const kmh = b14Num(b, 'Speed (km/h)', 100);
      const mph = b14Num(b, 'Or speed in mph — converted back to km/h', 60);
      b14Calc(b, [kmh, mph], (out) => {
        out.textContent = b6Fmt(num(kmh.value)) + ' km/h = ' + b14KmhToMph(num(kmh.value)).toFixed(2) + ' mph\n' +
          b6Fmt(num(mph.value)) + ' mph = ' + b14MphToKmh(num(mph.value)).toFixed(2) + ' km/h\n\n' +
          'Common limits: 50 km/h = 31 mph · 80 km/h = 50 mph · 100 km/h = 62 mph · 120 km/h = 75 mph.';
      });
    } },
  { id: 'gallon-to-litre-converter', cat: 'Calculators', name: 'Gallon to Litre Converter', desc: 'Convert US and imperial gallons to litres, and back.', page: 'gallon-to-litre-converter', run: (b) => {
      const g = b14Num(b, 'Volume (gallons)', 5);
      const l = b14Num(b, 'Or volume in litres — converted back to gallons', 20);
      b14Calc(b, [g, l], (out) => {
        const r = b14GallonToLitre(num(g.value)), back = b14LitreToGallon(num(l.value));
        out.textContent = b6Fmt(num(g.value)) + ' US gallons = ' + r.usLitre.toFixed(3) + ' litres\n' +
          b6Fmt(num(g.value)) + ' imperial gallons = ' + r.imperialLitre.toFixed(3) + ' litres\n\n' +
          b6Fmt(num(l.value)) + ' litres = ' + back.us.toFixed(3) + ' US gallons = ' + back.imperial.toFixed(3) + ' imperial gallons\n\n' +
          'The two gallons differ: US = 3.785 L, imperial (UK) = 4.546 L. Check which one your source uses.';
      });
    } },
  { id: 'net-profit-calculator', cat: 'Business', name: 'Net Profit Calculator', desc: 'Gross profit, tax and net profit with margins from your figures.', page: 'net-profit-calculator', run: (b) => {
      const rev = b14Num(b, 'Revenue / sales (₹)', 1000000);
      const cogs = b14Num(b, 'Cost of goods sold (₹)', 600000);
      const exp = b14Num(b, 'Operating expenses — rent, salaries, ads (₹)', 250000);
      const tax = b14Num(b, 'Tax on profit (%)', 25);
      b14Calc(b, [rev, cogs, exp, tax], (out) => {
        const r = b14NetProfit(num(rev.value), num(cogs.value), num(exp.value), num(tax.value));
        out.textContent = 'Gross profit: ' + b6Money(r.gross) + ' (' + r.grossMargin.toFixed(1) + '% margin)\n' +
          'Profit before tax: ' + b6Money(r.preTax) + '\nTax: ' + b6Money(r.tax) + '\n' +
          'Net profit: ' + b6Money(r.net) + ' (' + r.netMargin.toFixed(1) + '% net margin)\n\n' +
          'A simple estimate from the figures you enter. Real accounts also include depreciation, interest and other income — your accountant\u2019s figure is the official one.';
      });
    } },
  { id: 'plot-area-converter', cat: 'Calculators', name: 'Plot Area Converter', desc: 'Convert plot area between sq ft, gaj, acre, hectare and bigha.', page: 'plot-area-converter', run: (b) => {
      const val = b14Num(b, 'Plot area', 1800);
      const unit = b5Select(b, 'Unit', [['sqft', 'Square feet'], ['gaj', 'Gaj / square yards'], ['sqm', 'Square metres'], ['acre', 'Acre'], ['hectare', 'Hectare']]);
      b14Calc(b, [val, unit], (out) => {
        const toSqft = { sqft: 1, gaj: 9, sqm: 10.7639104, acre: 43560, hectare: 107639.104 };
        const r = b14PlotArea(num(val.value) * toSqft[unit.value]);
        out.textContent = '• ' + b6Fmt(r.sqft, 1) + ' square feet\n• ' + b6Fmt(r.gaj, 1) + ' gaj (square yards)\n• ' +
          b6Fmt(r.sqm, 1) + ' square metres\n• ' + r.acre.toFixed(4) + ' acre\n• ' + r.hectare.toFixed(4) + ' hectare\n\n' +
          'Bigha differs by state: this plot is ' + r.bighaBengal.toFixed(3) + ' bigha (Bengal, 14,400 sq ft), ' +
          r.bighaUp.toFixed(3) + ' bigha (UP pucca, 27,000 sq ft) or ' + r.bighaBihar.toFixed(3) +
          ' bigha (Bihar, 27,225 sq ft). Confirm the local definition before any deal.';
      });
    } },
  { id: 'gear-ratio-calculator', cat: 'Calculators', name: 'Gear Ratio Calculator', desc: 'Gear ratio, output speed and torque from teeth counts.', page: 'gear-ratio-calculator', run: (b) => {
      const driver = b14Num(b, 'Driver gear teeth (input)', 20);
      const driven = b14Num(b, 'Driven gear teeth (output)', 60);
      const rpm = b14Num(b, 'Input speed (rpm)', 1500);
      const torque = b14Num(b, 'Input torque (Nm)', 10);
      b14Calc(b, [driver, driven, rpm, torque], (out) => {
        const r = b14GearRatio(num(driver.value), num(driven.value), num(rpm.value), num(torque.value));
        out.textContent = 'Gear ratio: ' + r.ratio.toFixed(3) + ' : 1\nOutput speed: ' + b6Fmt(r.outputRpm, 1) + ' rpm (' +
          (r.speedChangePct >= 0 ? '+' : '') + r.speedChangePct.toFixed(1) + '% vs input)\n' +
          'Output torque (ideal, before losses): ' + r.outputTorque.toFixed(2) + ' Nm\n\n' +
          'A bigger driven gear slows the output and multiplies torque; a smaller one does the reverse. Real gearboxes lose a few percent to friction.';
      });
    } },
  { id: 'fuel-efficiency-calculator', cat: 'Calculators', name: 'Fuel Efficiency Calculator', desc: 'Mileage in km/l, L/100km and mpg, plus cost per km.', page: 'fuel-efficiency-calculator', run: (b) => {
      const dist = b14Num(b, 'Distance travelled (km)', 450);
      const litres = b14Num(b, 'Fuel used (litres)', 30);
      const price = b14Num(b, 'Fuel price (₹ per litre)', 105);
      b14Calc(b, [dist, litres, price], (out) => {
        const r = b14FuelEfficiency(num(dist.value), num(litres.value), num(price.value));
        out.textContent = 'Mileage: ' + r.kmpl.toFixed(2) + ' km/l\nConsumption: ' + r.litresPer100km.toFixed(2) + ' litres per 100 km\n' +
          'In mpg: ' + r.mpgUs.toFixed(1) + ' mpg (US) · ' + r.mpgImperial.toFixed(1) + ' mpg (imperial)\n' +
          'Fuel cost: ' + b6Money(r.totalCost) + ' total, ₹' + r.costPerKm.toFixed(2) + ' per km\n\n' +
          'For a true figure, fill the tank, note the odometer, drive, then refill to full — litres added and km driven go in the boxes.';
      });
    } },
  { id: 'omr-score-calculator', cat: 'Education', name: 'OMR Score Calculator', desc: 'Exam score from correct and wrong answers with negative marking.', page: 'omr-score-calculator', run: (b) => {
      const total = b14Num(b, 'Total questions', 100);
      const correct = b14Num(b, 'Correct answers', 62);
      const wrong = b14Num(b, 'Wrong answers', 18);
      const marks = b14Num(b, 'Marks per correct answer', 4);
      const neg = b14Num(b, 'Negative marks per wrong answer', 1);
      b14Calc(b, [total, correct, wrong, marks, neg], (out) => {
        const r = b14OmrScore(num(total.value), num(correct.value), num(wrong.value), num(marks.value), num(neg.value));
        out.textContent = !r.valid ? '✗ Correct + wrong cannot be more than the total questions. Check the numbers.'
          : 'Your score: ' + b6Fmt(r.score, 2) + ' out of ' + b6Fmt(r.max, 0) + ' (' + r.pct.toFixed(1) + '%)\n' +
            'Attempted: ' + r.attempted + ' · Left blank: ' + r.unattempted + ' · Accuracy: ' + r.accuracy.toFixed(1) + '% of attempts\n\n' +
            'Blank answers score zero here — if your exam penalises blanks too, add them to the wrong count with that penalty instead.';
      });
    } },
  { id: 'script-timer', cat: 'Creator', name: 'Script Timer', desc: 'How long your video or speech script takes to read aloud.', page: 'script-timer', run: (b) => {
      const text = b14Area(b, 'Paste your script', 8, 'Paste the words you will speak…',
        'Welcome back to the channel. Today we are looking at five simple habits that make studying easier, and the first one takes less than two minutes a day.');
      const wpm = b5Select(b, 'Speaking pace', [['130', 'Slow and clear — 130 words/min'], ['150', 'Normal video pace — 150 words/min'], ['170', 'Fast — 170 words/min'], ['110', 'Presentation with pauses — 110 words/min']], '150');
      b14Calc(b, [text, wpm], (out) => {
        const r = b14ScriptTimer(text.value, num(wpm.value));
        out.textContent = r.words + ' words · about ' + r.clock + ' minutes:seconds at ' + wpm.value + ' words per minute\n' +
          'Roughly ' + r.pages.toFixed(1) + ' typed pages. Add time for pauses, B-roll and retakes — most creators record 1.5× the script time.';
      });
    } },
  { id: 'hashtag-counter', cat: 'Creator', name: 'Hashtag Counter', desc: 'Count hashtags in a caption and spot duplicates and overuse.', page: 'hashtag-counter', run: (b) => {
      const text = b14Area(b, 'Paste your caption', 6, 'Paste the caption with hashtags…',
        'Morning ride through the hills #travel #india #travel #bike #nature');
      b14Calc(b, [text], (out) => {
        const r = b14Hashtags(text.value);
        out.textContent = r.total + ' hashtags, ' + r.unique + ' unique' +
          (r.duplicates.length ? '\nDuplicates: ' + r.duplicates.join(', ') : '\nNo duplicates.') +
          (r.overInstagramLimit ? '\n⚠ Over Instagram\u2019s 30-hashtag limit — the extra ones are ignored or can block the caption.' : '\nWithin Instagram\u2019s 30-hashtag limit.') +
          (r.tags.length ? '\n\n' + r.tags.join(' ') : '');
      });
    } },
  { id: 'us-passport-photo-maker', cat: 'Images', name: 'US Passport Photo Maker', desc: 'Crop a photo to the US 2×2 inch passport size, 600×600 px.', page: 'us-passport-photo-maker', run: (b) => {
      const f = b5ImageInput(b, 'Your photo (face centred, plain background)');
      const zoom = b5Field(b, 'Zoom', { type: 'range', min: '60', max: '160', value: '100' });
      const out = el('output', {}, 'Pick a photo. It is centre-cropped to a square and saved at 600×600 px (2×2 inch at 300 dpi). Nothing is uploaded.');
      const canvas = b5Canvas(600, 600); const img = el('img', { alt: 'US passport photo preview' }); img.style.maxWidth = '220px';
      let bmp = null;
      const draw = () => {
        if (!bmp) return;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 600, 600);
        const rect = b14CropRect(bmp.width, bmp.height, 1);
        const z = num(zoom.value) / 100;
        const w = rect.w / z, h = rect.h / z;
        ctx.drawImage(bmp, rect.x + (rect.w - w) / 2, rect.y + (rect.h - h) / 2, w, h, 0, 0, 600, 600);
      };
      f.addEventListener('change', async () => { const r = await b5Bitmap(f, out); if (r) { bmp = r.bmp; draw(); out.textContent = 'Adjust zoom so your head fills most of the frame, then download. Check the official photo rules before submitting — background, glasses and expression rules still apply.'; } });
      zoom.addEventListener('input', draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!bmp) { out.textContent = 'Pick a photo first.'; return; }
        draw(); canvas.toBlob((blob) => { download(blob, 'us-passport-photo.jpg'); img.src = URL.createObjectURL(blob); out.textContent = 'Done — 600×600 px JPEG downloaded. Print at 2×2 inches without stretching.'; }, 'image/jpeg', 0.95);
      } }, 'Download 2×2 inch photo'), out, canvas, img);
    } },
  { id: 'document-scanner-effect', cat: 'Images', name: 'Document Scanner Effect', desc: 'Turn a photo of a page into a clean black-and-white scan.', page: 'document-scanner-effect', run: (b) => {
      const f = b5ImageInput(b, 'Photo of the document');
      const mode = b5Select(b, 'Effect', [['bw', 'Black & white (sharpest text)'], ['gray', 'Grayscale with contrast']]);
      const level = b5Field(b, 'Threshold / contrast strength', { type: 'range', min: '0', max: '100', value: '55' });
      const out = el('output', {}, 'Pick a photo of a page. Shadows become white and text turns crisp, like a scanner. Nothing is uploaded.');
      const canvas = b5Canvas(800, 1000); const img = el('img', { alt: 'Scanned document preview' }); img.style.maxWidth = '100%';
      let bmp = null;
      const draw = () => {
        if (!bmp) return;
        const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = data.data;
        const threshold = mode.value === 'bw' ? 80 + num(level.value) * 1.4 : 0;
        const contrast = mode.value === 'gray' ? 0.8 + num(level.value) / 50 : 1;
        for (let i = 0; i < d.length; i += 4) {
          const v = b14ScannerValue(d[i], d[i + 1], d[i + 2], threshold, contrast);
          d[i] = d[i + 1] = d[i + 2] = v;
        }
        ctx.putImageData(data, 0, 0);
      };
      f.addEventListener('change', async () => { const r = await b5Bitmap(f, out); if (r) { bmp = r.bmp; draw(); out.textContent = 'Adjust the slider until the text is clear and the background is white, then download.'; } });
      b6Listen([mode, level], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        if (!bmp) { out.textContent = 'Pick a photo first.'; return; }
        draw(); b5Save(canvas, 'scanned-document.png', out, img);
      } }, 'Download scan (PNG)'), out, canvas, img);
    } },
  { id: 'micr-code-validator', cat: 'Business', name: 'MICR Code Validator', desc: 'Check a 9-digit MICR code and split city, bank and branch parts.', page: 'micr-code-validator', run: (b) => {
      const code = b14Text(b, 'MICR code (9 digits, printed on the cheque leaf)', '110002001');
      b14Calc(b, [code], (out) => {
        const r = b14Micr(code.value);
        out.textContent = r.valid ? '✓ ' + r.note : '✗ ' + r.error;
      });
    } },
  { id: 'bibliography-generator', cat: 'Education', name: 'Bibliography Generator', desc: 'Sorted APA, MLA or Chicago bibliography from your source list.', page: 'bibliography-generator', run: (b) => {
      const text = b14Area(b, 'One source per line: Author | Title | Publisher or Journal | Year | Pages or URL', 7, '',
        'Sharma, Ritu | Effects of Sleep on Memory | Journal of Learning Research | 2024 | pp. 45-61\nKhan, Sara | Deep Work Habits | Pearson | 2020 |');
      const style = b5Select(b, 'Style', [['apa', 'APA 7th (simplified)'], ['mla', 'MLA 9th (simplified)'], ['chicago', 'Chicago (simplified)']]);
      const out = b14Calc(b, [text, style], (o) => {
        const rows = b14Bibliography(text.value, style.value);
        o.textContent = rows.length ? rows.join('\n\n') + '\n\nSorted alphabetically. Simplified styles — check your institution\u2019s exact format for DOIs, editions and multiple authors.' : 'Add at least one source line above.';
      });
      b.append(copyBtn(() => out.textContent));
    } },
  { id: 'table-of-contents-generator', cat: 'Text', name: 'Table of Contents Generator', desc: 'Numbered contents list from your headings, Markdown or plain.', page: 'table-of-contents-generator', run: (b) => {
      const text = b14Area(b, 'Headings — use # for levels, or indent with two spaces', 8, '',
        '# Introduction\n## Background\n## Aim of the study\n# Methodology\n## Data collection\n## Analysis\n# Results\n# Conclusion');
      const out = b14Calc(b, [text], (o) => {
        const rows = b14Toc(text.value);
        o.textContent = rows.length ? rows.join('\n') : 'Type your headings above — one per line.';
      });
      b.append(copyBtn(() => out.textContent), b7DownloadText('contents.txt', () => out.textContent));
    } },
  { id: 'handwriting-practice-sheet-generator', cat: 'Education', name: 'Handwriting Practice Sheet Generator', desc: 'Printable ruled sheet with faint trace-over letters and words.', page: 'handwriting-practice-sheet-generator', run: (b) => {
      const text = b14Text(b, 'Letters or words to practise', 'Aa Bb Cc Dd Ee Ff Gg');
      const size = b5Select(b, 'Letter size', [['64', 'Large (young children)'], ['44', 'Medium'], ['32', 'Small']], '44');
      const canvas = b5Canvas(1240, 1754);
      const out = el('output', {}, 'The sheet updates as you type. Download and print on A4, or practise on a tablet.');
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1240, 1754);
        const fs = num(size.value), rowH = fs * 2.1;
        ctx.font = fs + 'px Georgia, serif'; ctx.textBaseline = 'alphabetic';
        const words = (text.value.trim() || 'Aa Bb Cc').split(/\s+/);
        for (let y = 140, row = 0; y < 1680; y += rowH, row++) {
          ctx.strokeStyle = '#c9d6e3'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(70, y); ctx.lineTo(1170, y); ctx.stroke();
          ctx.strokeStyle = '#e8b4b8'; ctx.setLineDash([8, 8]);
          ctx.beginPath(); ctx.moveTo(70, y - fs * 0.72); ctx.lineTo(1170, y - fs * 0.72); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = row % 2 === 0 ? 'rgba(60,90,130,0.28)' : 'rgba(60,90,130,0.10)';
          let line = '';
          while (ctx.measureText(line).width < 1020) line += words.join('  ') + '  ';
          ctx.fillText(line.trim(), 80, y - 6);
        }
      };
      b6Listen([text, size], draw); draw();
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { draw(); b5Save(canvas, 'handwriting-practice.png', out, null); } }, 'Download practice sheet (A4 PNG)'), out, canvas);
    } },
  { id: 'maze-generator', cat: 'Games', name: 'Maze Generator', desc: 'Random printable mazes with an optional solution path.', page: 'maze-generator', run: (b) => {
      const cols = b14Num(b, 'Columns', 20);
      const rows = b14Num(b, 'Rows', 20);
      const showSolution = b5Select(b, 'Solution path', [['no', 'Hide solution'], ['yes', 'Show solution']]);
      const canvas = b5Canvas(900, 900);
      const out = el('output', {}, 'Every maze is solvable — enter at the top-left, exit at the bottom-right.');
      let seed = Math.floor(Math.random() * 1e9);
      const draw = () => {
        const maze = b14Maze(num(cols.value), num(rows.value), seed);
        const cell = Math.floor(880 / Math.max(maze.cols, maze.rows));
        canvas.width = cell * maze.cols + 20; canvas.height = cell * maze.rows + 20;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (showSolution.value === 'yes') {
          ctx.strokeStyle = '#e05252'; ctx.lineWidth = Math.max(2, cell / 5); ctx.beginPath();
          maze.solution.forEach((i, k) => {
            const c = maze.cells[i], x = 10 + c.x * cell + cell / 2, y = 10 + c.y * cell + cell / 2;
            if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
        ctx.strokeStyle = '#22303c'; ctx.lineWidth = 3; ctx.beginPath();
        for (const c of maze.cells) {
          const x = 10 + c.x * cell, y = 10 + c.y * cell;
          if (c.walls[0] && !(c.x === 0 && c.y === 0)) { ctx.moveTo(x, y); ctx.lineTo(x + cell, y); }
          if (c.walls[1]) { ctx.moveTo(x + cell, y); ctx.lineTo(x + cell, y + cell); }
          if (c.walls[2] && !(c.x === maze.cols - 1 && c.y === maze.rows - 1)) { ctx.moveTo(x, y + cell); ctx.lineTo(x + cell, y + cell); }
          if (c.walls[3]) { ctx.moveTo(x, y); ctx.lineTo(x, y + cell); }
        }
        ctx.stroke();
        ctx.fillStyle = '#1d7a4f'; ctx.font = 'bold ' + Math.max(12, cell * 0.6) + 'px sans-serif';
        ctx.fillText('S', 14, 10 + cell * 0.75);
        ctx.fillStyle = '#b03a3a';
        ctx.fillText('F', 10 + (maze.cols - 1) * cell + 4, 10 + maze.rows * cell - 4);
      };
      b6Listen([cols, rows, showSolution], draw); draw();
      b.append(el('button', { type: 'button', onclick: () => { seed = Math.floor(Math.random() * 1e9); draw(); } }, 'New maze'),
        el('button', { class: 'primary', type: 'button', onclick: () => { draw(); b5Save(canvas, 'maze.png', out, null); } }, 'Download maze (PNG)'), out, canvas);
    } },
  { id: 'hangman-game', cat: 'Games', name: 'Hangman Game', desc: 'Guess the hidden word letter by letter — six wrong guesses allowed.', page: 'hangman-game', run: (b) => {
      const words = ['ELEPHANT', 'COMPUTER', 'MOUNTAIN', 'LIBRARY', 'CRICKET', 'RAINBOW', 'PYRAMID', 'GUITAR', 'JOURNEY', 'DIAMOND', 'VOLCANO', 'BUTTERFLY', 'HARBOUR', 'KANGAROO', 'TELESCOPE', 'WATERFALL'];
      const out = el('output');
      const letters = el('div');
      let word = '', guessed = '';
      const render = () => {
        const r = b14Hangman(word, guessed);
        out.textContent = r.masked + '\nWrong guesses (' + r.wrongCount + '/6): ' + (r.wrong.join(', ') || 'none') +
          (r.won ? '\n🎉 You win! The word was ' + word + '.' : r.lost ? '\n💀 Out of guesses — the word was ' + word + '.' : '');
        [...letters.children].forEach((btn) => { btn.disabled = guessed.includes(btn.textContent) || r.won || r.lost; });
      };
      const start = () => { word = words[Math.floor(Math.random() * words.length)]; guessed = ''; render(); };
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((ch) => {
        const btn = el('button', { type: 'button', onclick: () => { if (!guessed.includes(ch)) { guessed += ch; render(); } } }, ch);
        btn.style.margin = '2px'; btn.style.minWidth = '2.2rem';
        letters.append(btn);
      });
      b.append(letters, el('button', { class: 'primary', type: 'button', onclick: start }, 'New word'), out);
      start();
    } },
  { id: 'periodic-table', cat: 'Education', name: 'Periodic Table — Element Lookup', desc: 'Search all 118 elements by name, symbol or atomic number.', page: 'periodic-table', run: (b) => {
      const q = b14Text(b, 'Search element (name, symbol or number)', 'Fe', 'e.g. oxygen, Au, 26');
      b14Calc(b, [q], (out) => {
        const found = b14ElementLookup(q.value);
        out.textContent = !q.value.trim() ? 'Type an element name, symbol or atomic number. All 118 elements are included.'
          : found.length ? found.map((e) => e.z + '. ' + e.name + ' (' + e.symbol + ') — atomic mass ≈ ' + e.mass + ' u').join('\n') +
            '\n\nMasses are standard atomic weights, rounded; bracketed-mass elements use their most stable isotope.'
          : 'No element matches "' + q.value + '". Try a name like iron, a symbol like Fe, or a number like 26.';
      });
    } },
  { id: 'dilution-calculator', cat: 'Education', name: 'Dilution Calculator', desc: 'C1V1 = C2V2 — final volume and solvent to add for any dilution.', page: 'dilution-calculator', run: (b) => {
      const c1 = b14Num(b, 'Starting concentration C1 (mol/L or %)', 5);
      const v1 = b14Num(b, 'Starting volume V1 (ml)', 10);
      const c2 = b14Num(b, 'Target concentration C2 (same unit as C1)', 0.5);
      b14Calc(b, [c1, v1, c2], (out) => {
        const r = b14Dilution(num(c1.value), num(v1.value), num(c2.value));
        out.textContent = !isFinite(r.v2) || r.v2 <= 0 ? 'Enter a target concentration above zero.'
          : 'Dilute to a final volume V2 of ' + b6Fmt(r.v2, 2) + ' ml\nAdd about ' + b6Fmt(Math.max(0, r.solventToAdd), 2) + ' ml of solvent\nDilution factor: ' + r.factor.toFixed(2) + '×\n\n' +
            (r.solventToAdd < 0 ? '⚠ The target is stronger than the starting solution — dilution alone cannot do that.\n' : '') +
            'Formula: C1 × V1 = C2 × V2. In the lab, add solvent to the mark in a volumetric flask rather than trusting added volumes exactly.';
      });
    } },
  { id: 'molarity-calculator', cat: 'Education', name: 'Molarity Calculator', desc: 'Moles and molarity from mass, molar mass and solution volume.', page: 'molarity-calculator', run: (b) => {
      const mass = b14Num(b, 'Mass of solute (grams)', 58.44);
      const mm = b14Num(b, 'Molar mass (g/mol) — NaCl is 58.44', 58.44);
      const vol = b14Num(b, 'Solution volume (litres)', 0.5);
      b14Calc(b, [mass, mm, vol], (out) => {
        const r = b14Molarity(num(mass.value), num(mm.value), num(vol.value));
        out.textContent = 'Moles of solute: ' + r.moles.toFixed(4) + ' mol\nMolarity: ' + r.molarity.toFixed(4) + ' mol/L (M)\n' +
          'Strength: ' + r.gramsPerLitre.toFixed(2) + ' grams per litre\n\nMolarity = moles ÷ litres of solution. Need a molar mass? The molar mass calculator on this site adds up any formula.';
      });
    } },
  { id: 'capacitor-code-decoder', cat: 'Developer', name: 'Capacitor Code Decoder', desc: 'Decode 104, 473J and other ceramic capacitor codes to µF.', page: 'capacitor-code-decoder', run: (b) => {
      const code = b14Text(b, 'Code printed on the capacitor', '104');
      b14Calc(b, [code], (out) => {
        const r = b14Capacitor(code.value);
        out.textContent = r.error ? '✗ ' + r.error
          : code.value.trim().toUpperCase() + ' = ' + b6Fmt(r.pf, 2) + ' pF = ' + b6Fmt(r.nf, 4) + ' nF = ' + b6Fmt(r.uf, 6) + ' µF' +
            (r.tolerance ? '\nTolerance: ' + r.tolerance : '') +
            '\n\nFirst two digits are the value, the third is the number of zeros in picofarads: 104 = 10 followed by 4 zeros = 100,000 pF = 0.1 µF.';
      });
    } },
  { id: 'voltage-divider-calculator', cat: 'Developer', name: 'Voltage Divider Calculator', desc: 'Output voltage, current and power for a two-resistor divider.', page: 'voltage-divider-calculator', run: (b) => {
      const vin = b14Num(b, 'Input voltage Vin (V)', 12);
      const r1 = b14Num(b, 'R1 — top resistor (Ω)', 10000);
      const r2 = b14Num(b, 'R2 — bottom resistor, output across it (Ω)', 4700);
      b14Calc(b, [vin, r1, r2], (out) => {
        const r = b14VoltageDivider(num(vin.value), num(r1.value), num(r2.value));
        out.textContent = 'Output voltage Vout: ' + r.vout.toFixed(3) + ' V\nDivider current: ' + r.currentMa.toFixed(3) + ' mA\nPower used: ' + r.powerMw.toFixed(2) + ' mW\n\n' +
          'Vout = Vin × R2 ÷ (R1 + R2), with nothing else connected. A real load in parallel with R2 pulls the voltage down — use a regulator or buffer for powering anything.';
      });
    } },
  { id: 'battery-capacity-calculator', cat: 'Calculators', name: 'Battery Capacity Calculator', desc: 'Watt-hours and runtime from mAh, voltage and your load.', page: 'battery-capacity-calculator', run: (b) => {
      const mah = b14Num(b, 'Battery capacity (mAh)', 20000);
      const volt = b14Num(b, 'Battery voltage (V)', 3.7);
      const load = b14Num(b, 'Load / device power (W)', 10);
      const eff = b14Num(b, 'Usable efficiency (%)', 85);
      b14Calc(b, [mah, volt, load, eff], (out) => {
        const r = b14Battery(num(mah.value), num(volt.value), num(load.value), num(eff.value));
        out.textContent = 'Energy: ' + r.wh.toFixed(1) + ' Wh (' + r.ah.toFixed(2) + ' Ah at ' + b6Fmt(num(volt.value)) + ' V)\n' +
          'Usable after losses: ' + r.usableWh.toFixed(1) + ' Wh\nRuntime at ' + b6Fmt(num(load.value)) + ' W: about ' +
          (isFinite(r.runtimeH) ? r.runtimeH.toFixed(2) + ' hours (' + Math.floor(r.runtimeH) + ' h ' + Math.round((r.runtimeH % 1) * 60) + ' min)' : '—') +
          '\n\nPower banks quote mAh at the 3.7 V cell voltage, so a 20,000 mAh bank holds about 74 Wh — not 100 Wh as the 5 V output suggests.';
      });
    } },
  { id: 'heat-index-calculator', cat: 'Calculators', name: 'Heat Index Calculator', desc: 'Feels-like temperature from heat and humidity, with risk level.', page: 'heat-index-calculator', run: (b) => {
      const temp = b14Num(b, 'Air temperature (°C)', 35);
      const rh = b14Num(b, 'Relative humidity (%)', 70);
      b14Calc(b, [temp, rh], (out) => {
        const r = b14HeatIndex(num(temp.value), num(rh.value));
        out.textContent = 'Feels like: ' + r.hiC.toFixed(1) + '°C (' + r.hiF.toFixed(0) + '°F)\nRisk: ' + r.category + '\n\n' +
          'Humidity slows sweat evaporation, so the same temperature feels far hotter. The heat index assumes shade and light wind — direct sun adds several degrees.';
      });
    } },
  { id: 'wind-chill-calculator', cat: 'Calculators', name: 'Wind Chill Calculator', desc: 'Feels-like cold from temperature and wind speed.', page: 'wind-chill-calculator', run: (b) => {
      const temp = b14Num(b, 'Air temperature (°C)', 0);
      const wind = b14Num(b, 'Wind speed (km/h)', 30);
      b14Calc(b, [temp, wind], (out) => {
        const r = b14WindChill(num(temp.value), num(wind.value));
        out.textContent = 'Feels like: ' + r.chill.toFixed(1) + '°C on exposed skin\n' +
          (r.valid ? '' : 'Note: wind chill is only defined at or below 10°C with wind above 4.8 km/h, so treat this figure as rough.\n') +
          '\nWind strips away the warm air layer next to skin. Cover exposed skin in strong cold wind — frostbite risk rises quickly below −25°C wind chill.';
      });
    } },
  { id: 'frequency-wavelength-calculator', cat: 'Education', name: 'Frequency to Wavelength Calculator', desc: 'Convert frequency to wavelength and back at the speed of light.', page: 'frequency-wavelength-calculator', run: (b) => {
      const freq = b14Num(b, 'Frequency', 100);
      const unit = b5Select(b, 'Frequency unit', [['1', 'Hz'], ['1000', 'kHz'], ['1000000', 'MHz'], ['1000000000', 'GHz']], '1000000');
      const lambda = b14Num(b, 'Or wavelength (metres) — converted back to frequency', 3);
      b14Calc(b, [freq, unit, lambda], (out) => {
        const hz = num(freq.value) * num(unit.value);
        const r = b14FreqWavelength(hz);
        const backHz = num(lambda.value) > 0 ? 299792458 / num(lambda.value) : NaN;
        out.textContent = b6Fmt(num(freq.value)) + ' ' + unit.options[unit.selectedIndex].text + ' → wavelength ' +
          (r.lambdaM >= 1 ? r.lambdaM.toFixed(3) + ' m' : r.lambdaM >= 0.01 ? (r.lambdaM * 100).toFixed(2) + ' cm' : (r.lambdaM * 1000).toFixed(2) + ' mm') +
          ', period ' + r.periodS.toExponential(2) + ' s\n' +
          b6Fmt(num(lambda.value)) + ' m wavelength → ' + (backHz >= 1e6 ? (backHz / 1e6).toFixed(3) + ' MHz' : b6Fmt(backHz, 0) + ' Hz') +
          '\n\nλ = c ÷ f with c = 299,792,458 m/s. A 100 MHz FM signal has a wavelength of about 3 m — which is why FM antennas are that long.';
      });
    } },
  { id: 'projectile-motion-calculator', cat: 'Education', name: 'Projectile Motion Calculator', desc: 'Range, flight time and peak height for a launched projectile.', page: 'projectile-motion-calculator', run: (b) => {
      const speed = b14Num(b, 'Launch speed (m/s)', 30);
      const angle = b14Num(b, 'Launch angle (degrees)', 45);
      const height = b14Num(b, 'Launch height above ground (m)', 0);
      b14Calc(b, [speed, angle, height], (out) => {
        const r = b14Projectile(num(speed.value), num(angle.value), num(height.value));
        out.textContent = 'Range: ' + r.range.toFixed(2) + ' m\nFlight time: ' + r.time.toFixed(2) + ' s\nPeak height: ' + r.maxHeight.toFixed(2) + ' m\n' +
          'Speed components: horizontal ' + r.vx.toFixed(2) + ' m/s, vertical ' + r.vy.toFixed(2) + ' m/s\nImpact speed: ' + r.impactSpeed.toFixed(2) + ' m/s\n\n' +
          'Ideal physics with g = 9.81 m/s² and no air resistance. From ground level, 45° gives the longest range.';
      });
    } },
];
TOOLS.push(...BATCH14);
for (const t of BATCH14) SLUGS[t.id] = t.page;
// ---------- batch 15 tools ----------
// __PURE_START__
function b15Atal(age, monthly, pension) {
  const years = 60 - age;
  const months = Math.max(0, Math.round(years * 12));
  const totalPaid = monthly * months;
  return { years, months, totalPaid, pensionYearly: pension * 12,
    breakEvenYears: pension > 0 ? totalPaid / (pension * 12) : NaN,
    valid: age >= 18 && age <= 40 && monthly > 0 && pension > 0 };
}
function b15Density(massG, volumeCm3) {
  const d = volumeCm3 > 0 ? massG / volumeCm3 : NaN;
  const materials = [['Cork / light wood', 0.24], ['Ice', 0.92], ['Water', 1.0], ['Plastic (typical)', 1.1],
    ['Glass', 2.5], ['Aluminium', 2.7], ['Iron / steel', 7.87], ['Copper', 8.96], ['Silver', 10.49],
    ['Lead', 11.34], ['Gold', 19.32]];
  let nearest = null;
  if (isFinite(d)) for (const [name, v] of materials)
    if (!nearest || Math.abs(v - d) < Math.abs(nearest[1] - d)) nearest = [name, v];
  return { gPerCm3: d, kgPerM3: d * 1000, specificGravity: d, floats: d < 1, nearest };
}
function b15Pendulum(lengthM, gravity) {
  const period = lengthM > 0 && gravity > 0 ? 2 * Math.PI * Math.sqrt(lengthM / gravity) : NaN;
  return { period, frequency: period > 0 ? 1 / period : NaN, swingsPerMinute: period > 0 ? 60 / period : NaN };
}
const b15PendulumLength = (period, gravity) => gravity * Math.pow(period / (2 * Math.PI), 2);
const b15PixelToCm = (px, dpi) => ({ cm: dpi > 0 ? px / dpi * 2.54 : NaN, mm: dpi > 0 ? px / dpi * 25.4 : NaN, inch: dpi > 0 ? px / dpi : NaN });
const b15CmToPixel = (cm, dpi) => ({ px: cm / 2.54 * dpi, inch: cm / 2.54 });
const b15KmToMile = (km) => ({ miles: km / 1.609344, metres: km * 1000, yards: km * 1093.6133 });
const b15MileToKm = (mi) => mi * 1.609344;
const b15OunceToGram = (oz) => ({ grams: oz * 28.349523125, kg: oz * 0.028349523125, lb: oz / 16 });
const b15GramToOunce = (g) => g / 28.349523125;
const b15CupToMl = (cups) => ({ ml: cups * 236.5882365, metricMl: cups * 250, tbsp: cups * 16,
  tsp: cups * 48, litre: cups * 0.2365882365, floz: cups * 8 });
const b15MlToCup = (ml) => ml / 236.5882365;
function b15Transfer(sizeMB, mbps) {
  const seconds = mbps > 0 ? sizeMB * 8 / mbps : NaN;
  const fmt = (s) => {
    if (!isFinite(s)) return '—';
    if (s < 60) return s.toFixed(1) + ' seconds';
    if (s < 3600) return Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' sec';
    return Math.floor(s / 3600) + ' hr ' + Math.round((s % 3600) / 60) + ' min';
  };
  return { seconds, label: fmt(seconds),
    atSpeeds: [10, 25, 50, 100, 200, 500].map((s) => ({ mbps: s, label: fmt(sizeMB * 8 / s) })) };
}
function b15IpRange(ip, prefix) {
  const parts = String(ip).trim().split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255))
    return { error: 'Enter a valid IPv4 address, for example 192.168.1.10.' };
  prefix = Math.round(prefix);
  if (!(prefix >= 0 && prefix <= 32)) return { error: 'Prefix length must be between 0 and 32.' };
  const addr = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) >>> 0;
  const network = (addr & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const toIp = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  const total = Math.pow(2, 32 - prefix);
  const usable = prefix >= 31 ? total : total - 2;
  return { network: toIp(network), broadcast: toIp(broadcast), netmask: toIp(mask),
    first: toIp(prefix >= 31 ? network : network + 1), last: toIp(prefix >= 31 ? broadcast : broadcast - 1),
    total, usable, wildcard: toIp(~mask >>> 0) };
}
const b15Charsets = {
  alphanumeric: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  hex: '0123456789abcdef',
  symbols: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+[]{}',
};
function b15RandomString(length, charset, randFn) {
  length = Math.max(1, Math.min(512, Math.round(length) || 1));
  let out = '';
  for (let i = 0; i < length; i++) out += charset[randFn(charset.length)];
  return out;
}
const b15EntropyBits = (length, charsetSize) => length * Math.log2(charsetSize);
function b15Shuffle(arr, randFn) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randFn(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function b15BusinessNames(keyword, style, randFn) {
  const kw = String(keyword).trim().replace(/\s+/g, ' ');
  const cap = kw ? kw.charAt(0).toUpperCase() + kw.slice(1) : 'Nova';
  const pre = ['Nova', 'Prime', 'Bright', 'Swift', 'True', 'Grand', 'Urban', 'Pure', 'Smart', 'Apex', 'Blue', 'Golden'];
  const suf = { general: ['Works', 'Studio', 'Labs', 'Hub', 'Group', 'Solutions', 'Ventures', 'Collective'],
    tech: ['Tech', 'Soft', 'Systems', 'Digital', 'AI', 'Cloud', 'Bytes', 'Logic'],
    food: ['Kitchen', 'Cafe', 'Foods', 'Bites', 'Table', 'Spice', 'Bakes', 'Diner'],
    fashion: ['Style', 'Threads', 'Wardrobe', 'Atelier', 'Vogue', 'Wear', 'Closet', 'Label'],
    fitness: ['Fitness', 'Gym', 'Strength', 'Motion', 'Pulse', 'Form', 'Core', 'Athletics'] };
  const suffixes = suf[style] || suf.general;
  const names = [];
  for (const s of suffixes) names.push(cap + ' ' + s);
  for (const p of pre) names.push(p + ' ' + cap);
  for (const p of pre.slice(0, 6)) for (const s of suffixes.slice(0, 4)) names.push(p + cap + ' ' + s);
  names.push(cap + 'ly', cap + 'ora', cap + 'Nest', 'The ' + cap + ' Company', cap + ' & Co.');
  return b15Shuffle([...new Set(names)], randFn).slice(0, 24);
}
function b15Slogans(keyword, tone, randFn) {
  const kw = String(keyword).trim() || 'your brand';
  const cap = kw.charAt(0).toUpperCase() + kw.slice(1);
  const bank = {
    professional: [cap + ' — quality you can measure.', 'Built on trust. Delivered by ' + kw + '.',
      cap + ': done right, the first time.', 'Your goals, our craft — ' + kw + '.',
      cap + ' — where detail makes the difference.', 'Reliable by design: ' + kw + '.'],
    friendly: [cap + ' — made with care, for you.', 'Smile more with ' + kw + '.',
      cap + ': your everyday favourite.', 'Good days start with ' + kw + '.',
      cap + ' — small joys, delivered daily.', 'We make it simple. ' + cap + '.'],
    bold: [cap + '. No shortcuts.', 'Own the day with ' + kw + '.',
      cap + ' — built to stand out.', 'Stop settling. Start ' + kw + '.',
      cap + ': louder, prouder, better.', 'Dare more. ' + cap + '.'],
  };
  return b15Shuffle((bank[tone] || bank.professional).slice(), randFn);
}
function b15WifiNames(word, theme, randFn) {
  const w = String(word).trim();
  const cap = w ? w.charAt(0).toUpperCase() + w.slice(1) : 'Home';
  const bank = {
    funny: ['Pretty Fly for a Wi-Fi', 'Bill Wi the Science Fi', 'LAN Solo', 'The Promised LAN',
      'Wu-Tang LAN', 'It Hurts When IP', 'Drop It Like It’s Hotspot', 'Loading…', 'No Internet Access',
      'FBI Surveillance Van', 'Tell My Wi-Fi Love Her', 'This LAN Is My LAN'],
    home: [cap + ' Home', cap + ' Family Wi-Fi', cap + ' Residence', 'Home Sweet Home',
      cap + ' Nest', cap + ' House', 'The ' + cap + ' Network', cap + ' Living Room'],
    tech: [cap + '_5G', cap + '_Network', cap + '-Router', cap + '_WiFi',
      cap + '_Fibre', cap + '_Home_5GHz', cap + '_Mesh', cap + '_AP'],
  };
  const list = (bank[theme] || bank.home).slice();
  if (w && theme === 'funny') list.unshift(cap + '’s Wi-Fi', 'The ' + cap + ' Hotspot');
  return b15Shuffle(list, randFn).slice(0, 12);
}
const b15HashMatch = (computed, expected) => {
  const norm = (s) => String(s || '').replace(/[\s:]/g, '').toLowerCase();
  const e = norm(expected);
  return e ? norm(computed) === e : null;
};
const b15InvertPixel = (r, g, b) => [255 - r, 255 - g, 255 - b];
function b15CollageCells(count, layout, width, height, gap) {
  count = Math.max(1, Math.min(4, Math.round(count)));
  const cells = [];
  const cell = (x, y, w, h) => cells.push({ x, y, w, h });
  if (count === 1) cell(0, 0, width, height);
  else if (count === 2 && layout === 'stack') {
    const h = (height - gap) / 2; cell(0, 0, width, h); cell(0, h + gap, width, h);
  } else if (count === 2) {
    const w = (width - gap) / 2; cell(0, 0, w, height); cell(w + gap, 0, w, height);
  } else if (count === 3) {
    const w = (width - gap) / 2, h = (height - gap) / 2;
    cell(0, 0, w, height); cell(w + gap, 0, w, h); cell(w + gap, h + gap, w, h);
  } else {
    const w = (width - gap) / 2, h = (height - gap) / 2;
    cell(0, 0, w, h); cell(w + gap, 0, w, h); cell(0, h + gap, w, h); cell(w + gap, h + gap, w, h);
  }
  return cells;
}
function b15PolaroidLayout(width, height) {
  const side = Math.round(width * 0.06), top = Math.round(width * 0.06);
  const bottom = Math.round(height * 0.18);
  return { photo: { x: side, y: top, w: width - side * 2, h: height - top - bottom },
    captionY: height - Math.round(bottom * 0.42) };
}
const b15Initials = (name) => String(name).trim().split(/\s+/).filter(Boolean)
  .slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || 'Y';
function b15Crossword(entries) {
  const words = entries.map((e) => ({ word: String(e.word || '').toUpperCase().replace(/[^A-Z]/g, ''), clue: e.clue || '' }))
    .filter((e) => e.word.length >= 2).sort((a, b) => b.word.length - a.word.length);
  if (!words.length) return { rows: [], placed: [], unplaced: [] };
  const grid = new Map(); const key = (x, y) => x + ',' + y;
  const placed = [], unplaced = [];
  const canPlace = (word, x, y, dx, dy) => {
    let crossings = 0;
    for (let i = 0; i < word.length; i++) {
      const cx = x + dx * i, cy = y + dy * i, existing = grid.get(key(cx, cy));
      if (existing) { if (existing !== word[i]) return -1; crossings++; }
      else {
        // keep parallel words from touching side by side
        if (grid.has(key(cx + dy, cy + dx)) || grid.has(key(cx - dy, cy - dx))) return -1;
      }
    }
    if (grid.has(key(x - dx, y - dy)) || grid.has(key(x + dx * word.length, y + dy * word.length))) return -1;
    return crossings;
  };
  const place = (entry, x, y, dx, dy) => {
    for (let i = 0; i < entry.word.length; i++) grid.set(key(x + dx * i, y + dy * i), entry.word[i]);
    placed.push({ ...entry, x, y, dir: dx ? 'across' : 'down' });
  };
  place(words[0], 0, 0, 1, 0);
  for (const entry of words.slice(1)) {
    let best = null;
    for (const p of placed) {
      for (let i = 0; i < p.word.length; i++) {
        for (let j = 0; j < entry.word.length; j++) {
          if (p.word[i] !== entry.word[j]) continue;
          const dx = p.dir === 'across' ? 0 : 1, dy = p.dir === 'across' ? 1 : 0;
          const px = p.x + (p.dir === 'across' ? i : 0), py = p.y + (p.dir === 'across' ? 0 : i);
          const x = px - dx * j, y = py - dy * j;
          const score = canPlace(entry.word, x, y, dx, dy);
          if (score > 0 && (!best || score > best.score)) best = { x, y, dx, dy, score };
        }
      }
    }
    if (best) place(entry, best.x, best.y, best.dx, best.dy); else unplaced.push(entry.word);
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of grid.keys()) { const [x, y] = k.split(',').map(Number);
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const rows = [];
  for (let y = minY; y <= maxY; y++) {
    let row = '';
    for (let x = minX; x <= maxX; x++) row += grid.get(key(x, y)) || '·';
    rows.push(row);
  }
  for (const p of placed) { p.x -= minX; p.y -= minY; }
  return { rows, placed, unplaced };
}
const b15Capitals = [['India', 'New Delhi'], ['Japan', 'Tokyo'], ['France', 'Paris'], ['Germany', 'Berlin'],
  ['Italy', 'Rome'], ['Spain', 'Madrid'], ['Portugal', 'Lisbon'], ['United Kingdom', 'London'],
  ['Ireland', 'Dublin'], ['Netherlands', 'Amsterdam'], ['Belgium', 'Brussels'], ['Switzerland', 'Bern'],
  ['Austria', 'Vienna'], ['Poland', 'Warsaw'], ['Czech Republic', 'Prague'], ['Hungary', 'Budapest'],
  ['Greece', 'Athens'], ['Turkey', 'Ankara'], ['Russia', 'Moscow'], ['Ukraine', 'Kyiv'],
  ['Sweden', 'Stockholm'], ['Norway', 'Oslo'], ['Denmark', 'Copenhagen'], ['Finland', 'Helsinki'],
  ['Iceland', 'Reykjavik'], ['Canada', 'Ottawa'], ['United States', 'Washington, D.C.'], ['Mexico', 'Mexico City'],
  ['Brazil', 'Brasilia'], ['Argentina', 'Buenos Aires'], ['Chile', 'Santiago'], ['Peru', 'Lima'],
  ['Colombia', 'Bogota'], ['Egypt', 'Cairo'], ['Nigeria', 'Abuja'], ['Kenya', 'Nairobi'],
  ['South Africa', 'Pretoria'], ['Morocco', 'Rabat'], ['China', 'Beijing'], ['South Korea', 'Seoul'],
  ['Thailand', 'Bangkok'], ['Vietnam', 'Hanoi'], ['Indonesia', 'Jakarta'], ['Malaysia', 'Kuala Lumpur'],
  ['Singapore', 'Singapore'], ['Philippines', 'Manila'], ['Pakistan', 'Islamabad'], ['Bangladesh', 'Dhaka'],
  ['Nepal', 'Kathmandu'], ['Sri Lanka', 'Sri Jayawardenepura Kotte'], ['Australia', 'Canberra'],
  ['New Zealand', 'Wellington'], ['Iran', 'Tehran'], ['Iraq', 'Baghdad'], ['Saudi Arabia', 'Riyadh'],
  ['United Arab Emirates', 'Abu Dhabi'], ['Israel', 'Jerusalem'], ['Mongolia', 'Ulaanbaatar'],
  ['Kazakhstan', 'Astana'], ['Uzbekistan', 'Tashkent']];
function b15QuizQuestion(index, randFn) {
  const [country, capital] = b15Capitals[index % b15Capitals.length];
  const pool = b15Capitals.filter((c) => c[1] !== capital);
  const wrong = [];
  while (wrong.length < 3) {
    const pick = pool[randFn(pool.length)][1];
    if (!wrong.includes(pick)) wrong.push(pick);
  }
  return { country, answer: capital, options: b15Shuffle([capital, ...wrong], randFn) };
}
function b15ParseFormula(formula) {
  const counts = {}; let i = 0;
  const parseGroup = (stop) => {
    while (i < formula.length && formula[i] !== stop) {
      if (formula[i] === '(') {
        i++; const before = { ...counts }; parseGroup(')'); i++;
        let num = ''; while (i < formula.length && /\d/.test(formula[i])) num += formula[i++];
        const mult = num ? parseInt(num, 10) : 1;
        for (const el of Object.keys(counts)) {
          const added = counts[el] - (before[el] || 0);
          if (added) counts[el] = (before[el] || 0) + added * mult;
        }
      } else {
        const m = /^[A-Z][a-z]?/.exec(formula.slice(i));
        if (!m) throw new Error('Could not read "' + formula + '". Check element symbols like H, O, Ca, Fe.');
        i += m[0].length;
        let num = ''; while (i < formula.length && /\d/.test(formula[i])) num += formula[i++];
        counts[m[0]] = (counts[m[0]] || 0) + (num ? parseInt(num, 10) : 1);
      }
    }
  };
  parseGroup(null);
  if (!Object.keys(counts).length) throw new Error('Empty formula.');
  return counts;
}
function b15Balance(equation) {
  const sides = String(equation).split(/->|→|=/);
  if (sides.length !== 2) return { error: 'Write the equation with an arrow, for example H2 + O2 -> H2O.' };
  const splitSide = (s) => s.split('+').map((x) => x.trim().replace(/^\d+\s*/, '')).filter(Boolean);
  const left = splitSide(sides[0]), right = splitSide(sides[1]);
  if (!left.length || !right.length) return { error: 'Both sides of the equation need at least one substance.' };
  let compounds;
  try { compounds = [...left, ...right].map((f) => ({ formula: f, atoms: b15ParseFormula(f) })); }
  catch (e) { return { error: e.message }; }
  const elements = [...new Set(compounds.flatMap((c) => Object.keys(c.atoms)))];
  const n = compounds.length;
  // matrix rows = elements, cols = compounds (right side negative); solve M x = 0
  const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);
  const frac = (num, den) => { den = den || 1; if (den < 0) { num = -num; den = -den; }
    const g = gcd(num, den) || 1; return [num / g, den / g]; };
  const fadd = (a, b) => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
  const fmul = (a, b) => frac(a[0] * b[0], a[1] * b[1]);
  const fdiv = (a, b) => frac(a[0] * b[1], a[1] * b[0]);
  const rows = elements.map((el) => compounds.map((c, j) =>
    frac((c.atoms[el] || 0) * (j < left.length ? 1 : -1), 1)));
  const pivotCols = []; let r = 0;
  for (let col = 0; col < n && r < rows.length; col++) {
    let piv = -1;
    for (let i = r; i < rows.length; i++) if (rows[i][col][0] !== 0) { piv = i; break; }
    if (piv === -1) continue;
    [rows[r], rows[piv]] = [rows[piv], rows[r]];
    const pv = rows[r][col];
    rows[r] = rows[r].map((v) => fdiv(v, pv));
    for (let i = 0; i < rows.length; i++) {
      if (i === r || rows[i][col][0] === 0) continue;
      const factor = rows[i][col];
      rows[i] = rows[i].map((v, j) => fadd(v, fmul(frac(-factor[0], factor[1]), rows[r][j])));
    }
    pivotCols.push(col); r++;
  }
  const freeCols = [...Array(n).keys()].filter((c) => !pivotCols.includes(c));
  if (freeCols.length !== 1)
    return { error: freeCols.length === 0
      ? 'This equation cannot be balanced as written — check the formulas on both sides.'
      : 'This equation has more than one possible balance. Check for extra or missing substances.' };
  const free = freeCols[0];
  const solution = Array.from({ length: n }, () => frac(0, 1));
  solution[free] = frac(1, 1);
  pivotCols.forEach((col, i) => { solution[col] = frac(-rows[i][free][0], rows[i][free][1]); });
  if (solution.some((s) => s[0] <= 0))
    return { error: 'No positive balance exists — a substance is probably on the wrong side.' };
  let lcm = 1;
  for (const s of solution) lcm = lcm * s[1] / gcd(lcm, s[1]);
  let coeffs = solution.map((s) => s[0] * lcm / s[1]);
  let g = 0; for (const c of coeffs) g = gcd(g, c);
  if (g > 1) coeffs = coeffs.map((c) => c / g);
  const fmtSide = (list, offset) => list.map((f, i) =>
    (coeffs[offset + i] > 1 ? coeffs[offset + i] + ' ' : '') + f).join(' + ');
  return { coeffs, balanced: fmtSide(left, 0) + ' → ' + fmtSide(right, left.length), elements };
}
function b15Inductor(code) {
  const m = /^(\d{2,3})([A-Z])?$/i.exec(String(code).trim());
  if (!m) return { error: 'Enter a 3-digit inductor code, for example 101 or 472J.' };
  const digits = m[1]; let uh;
  if (digits.length === 2) uh = parseInt(digits, 10);
  else {
    const base = parseInt(digits.slice(0, 2), 10), mult = parseInt(digits[2], 10);
    uh = mult === 8 ? base * 0.01 : mult === 9 ? base * 0.1 : base * Math.pow(10, mult);
  }
  const tol = { F: '±1%', G: '±2%', J: '±5%', K: '±10%', M: '±20%' };
  return { uh, mh: uh / 1000, nh: uh * 1000, henry: uh / 1e6,
    tolerance: m[2] ? (tol[m[2].toUpperCase()] || 'unknown letter') : null };
}
const b15FormatDuration = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
};
const b15PickMime = (supported) => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  .find((t) => supported.includes(t)) || '';
function b15NoiseSamples(type, count, randFn) {
  const out = new Float32Array(count);
  let last = 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < count; i++) {
    const white = randFn() * 2 - 1;
    if (type === 'pink') {
      b0 = 0.99765 * b0 + white * 0.0990460;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      out[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    } else if (type === 'brown') {
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 3.5;
    } else out[i] = white * 0.7;
    out[i] = Math.max(-1, Math.min(1, out[i]));
  }
  return out;
}
function b15Quotation(items, taxPct, discountPct) {
  const lines = items.map((it) => ({ ...it, amount: it.qty * it.rate }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const discount = subtotal * (discountPct || 0) / 100;
  const taxable = subtotal - discount;
  const tax = taxable * (taxPct || 0) / 100;
  return { lines, subtotal, discount, taxable, tax, total: taxable + tax };
}
// __PURE_END__

const b15Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any' });
const b15Text = (b, label, value, placeholder) => b5Field(b, label, { type: 'text', value: value || '', placeholder: placeholder || '' });
const b15Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };
const b15Area = (b, label, rows, placeholder, value) => {
  const t = el('textarea', { rows: String(rows || 6), placeholder: placeholder || '' });
  if (value) t.value = value;
  b.append(el('label', {}, label), t);
  return t;
};
const b15Cover = (ctx, img, w, h) => {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale, dh = img.height * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
};
const b15Wrap = (ctx, text, maxWidth) => {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
};

const BATCH15 = [
  { id: 'atal-pension-calculator', cat: 'Calculators', name: 'Atal Pension Yojana Calculator', desc: 'Total contribution, pension and break-even age for APY.', page: 'atal-pension-calculator', run: (b) => {
      const age = b15Num(b, 'Your age when joining (18–40)', 25);
      const pension = b5Select(b, 'Monthly pension from age 60', [['1000', '₹1,000 / month'], ['2000', '₹2,000 / month'], ['3000', '₹3,000 / month'], ['4000', '₹4,000 / month'], ['5000', '₹5,000 / month']], '5000');
      const monthly = b15Num(b, 'Your monthly contribution (₹) — from the official APY chart for your age', 376);
      b15Calc(b, [age, pension, monthly], (out) => {
        const r = b15Atal(num(age.value), num(monthly.value), num(pension.value));
        if (!r.valid) { out.textContent = 'APY joining age is 18 to 40. Enter your age, the pension slab, and the monthly contribution from the official APY chart (your bank or the NPS Trust website).'; return; }
        out.textContent = 'You contribute for ' + r.years + ' years (' + r.months + ' monthly payments, until age 60).\n' +
          'Total you pay in: ' + b6Money(r.totalPaid) + '\n' +
          'Pension from age 60: ' + b6Money(num(pension.value)) + ' per month (' + b6Money(r.pensionYearly) + ' per year), for life.\n' +
          'Your own contributions are covered after about ' + r.breakEvenYears.toFixed(1) + ' years of pension — around age ' + (60 + r.breakEvenYears).toFixed(0) + '.\n\n' +
          'The monthly contribution depends on joining age and pension slab in the official APY chart — the example figure above must be replaced with your chart amount. After the subscriber and spouse, the accumulated corpus goes to the nominee, as per scheme rules. Verify current rules with your bank before enrolling.';
      });
    } },
  { id: 'density-calculator', cat: 'Calculators', name: 'Density Calculator', desc: 'Density from mass and volume, with material comparison.', page: 'density-calculator', run: (b) => {
      const mass = b15Num(b, 'Mass (grams)', 270);
      const vol = b15Num(b, 'Volume (cm³ or ml)', 100);
      b15Calc(b, [mass, vol], (out) => {
        const r = b15Density(num(mass.value), num(vol.value));
        if (!isFinite(r.gPerCm3)) { out.textContent = 'Enter mass and a volume above zero.'; return; }
        out.textContent = 'Density = ' + r.gPerCm3.toFixed(3) + ' g/cm³  (' + b6Fmt(r.kgPerM3, 0) + ' kg/m³)\n' +
          'Specific gravity: ' + r.specificGravity.toFixed(3) + ' — it would ' + (r.floats ? 'float' : 'sink') + ' in water.\n' +
          'Closest common material: ' + r.nearest[0] + ' (' + r.nearest[1] + ' g/cm³).\n\n' +
          'Density = mass ÷ volume. 1 ml of water weighs 1 g, so water is 1 g/cm³. For an irregular object, measure volume by water displacement in a measuring jug.';
      });
    } },
  { id: 'pendulum-calculator', cat: 'Education', name: 'Pendulum Calculator', desc: 'Period and frequency of a simple pendulum, any planet.', page: 'pendulum-calculator', run: (b) => {
      const len = b15Num(b, 'Pendulum length (metres)', 1);
      const planet = b5Select(b, 'Gravity', [['9.81', 'Earth (9.81 m/s²)'], ['1.62', 'Moon (1.62 m/s²)'], ['3.71', 'Mars (3.71 m/s²)'], ['24.79', 'Jupiter (24.79 m/s²)']]);
      const target = b15Num(b, 'Or target period (seconds) — length needed', 2);
      b15Calc(b, [len, planet, target], (out) => {
        const g = num(planet.value), r = b15Pendulum(num(len.value), g);
        out.textContent = 'Period (one full swing): ' + r.period.toFixed(3) + ' seconds\n' +
          'Frequency: ' + r.frequency.toFixed(3) + ' Hz (' + r.swingsPerMinute.toFixed(1) + ' swings per minute)\n' +
          'For a ' + b6Fmt(num(target.value)) + ' s period here, the length must be ' + b15PendulumLength(num(target.value), g).toFixed(3) + ' m.\n\n' +
          'T = 2π√(L/g). The period depends on length and gravity only — not on the bob’s mass. A 1 m pendulum on Earth takes almost exactly 2 seconds per swing.';
      });
    } },
  { id: 'pixel-to-cm-converter', cat: 'Calculators', name: 'Pixel to CM Converter', desc: 'Convert pixels to centimetres at any DPI, for print size.', page: 'pixel-to-cm-converter', run: (b) => {
      const w = b15Num(b, 'Width (pixels)', 2480);
      const h = b15Num(b, 'Height (pixels)', 3508);
      const dpi = b5Select(b, 'Resolution (DPI)', [['72', '72 DPI (screen)'], ['96', '96 DPI (Windows screen)'], ['150', '150 DPI (draft print)'], ['300', '300 DPI (photo print)'], ['600', '600 DPI (fine print)']], '300');
      b15Calc(b, [w, h, dpi], (out) => {
        const rw = b15PixelToCm(num(w.value), num(dpi.value)), rh = b15PixelToCm(num(h.value), num(dpi.value));
        out.textContent = b6Fmt(num(w.value), 0) + ' × ' + b6Fmt(num(h.value), 0) + ' px at ' + dpi.value + ' DPI prints at:\n' +
          rw.cm.toFixed(2) + ' × ' + rh.cm.toFixed(2) + ' cm  (' + rw.inch.toFixed(2) + ' × ' + rh.inch.toFixed(2) + ' inches)\n\n' +
          'cm = pixels ÷ DPI × 2.54. A4 at 300 DPI is 2480 × 3508 px, which is 21 × 29.7 cm.';
      });
    } },
  { id: 'cm-to-pixel-converter', cat: 'Calculators', name: 'CM to Pixel Converter', desc: 'Convert centimetres to pixels at any DPI for design work.', page: 'cm-to-pixel-converter', run: (b) => {
      const w = b15Num(b, 'Width (cm)', 21);
      const h = b15Num(b, 'Height (cm)', 29.7);
      const dpi = b5Select(b, 'Resolution (DPI)', [['72', '72 DPI (screen)'], ['96', '96 DPI (Windows screen)'], ['150', '150 DPI (draft print)'], ['300', '300 DPI (photo print)'], ['600', '600 DPI (fine print)']], '300');
      b15Calc(b, [w, h, dpi], (out) => {
        const rw = b15CmToPixel(num(w.value), num(dpi.value)), rh = b15CmToPixel(num(h.value), num(dpi.value));
        out.textContent = b6Fmt(num(w.value)) + ' × ' + b6Fmt(num(h.value)) + ' cm at ' + dpi.value + ' DPI needs:\n' +
          Math.round(rw.px) + ' × ' + Math.round(rh.px) + ' pixels  (' + rw.inch.toFixed(2) + ' × ' + rh.inch.toFixed(2) + ' inches)\n\n' +
          'pixels = cm ÷ 2.54 × DPI. A passport photo of 3.5 × 4.5 cm at 300 DPI is about 413 × 531 px.';
      });
    } },
  { id: 'km-to-mile-converter', cat: 'Calculators', name: 'KM to Mile Converter', desc: 'Convert kilometres to miles and yards, and miles back.', page: 'km-to-mile-converter', run: (b) => {
      const km = b15Num(b, 'Distance (kilometres)', 100);
      const mi = b15Num(b, 'Or distance in miles — converted back to km', 26.2);
      b15Calc(b, [km, mi], (out) => {
        const r = b15KmToMile(num(km.value));
        out.textContent = b6Fmt(num(km.value)) + ' km = ' + r.miles.toFixed(3) + ' miles (' + b6Fmt(r.metres, 0) + ' m, ' + b6Fmt(r.yards, 0) + ' yards)\n' +
          b6Fmt(num(mi.value)) + ' miles = ' + b15MileToKm(num(mi.value)).toFixed(3) + ' km\n\n' +
          'Divide km by 1.609344 to get miles. A marathon is 42.195 km, which is 26.2 miles.';
      });
    } },
  { id: 'ounce-to-gram-converter', cat: 'Calculators', name: 'Ounce to Gram Converter', desc: 'Convert ounces to grams, kilograms and pounds, and back.', page: 'ounce-to-gram-converter', run: (b) => {
      const oz = b15Num(b, 'Weight (ounces)', 8);
      const g = b15Num(b, 'Or weight in grams — converted back to ounces', 500);
      b15Calc(b, [oz, g], (out) => {
        const r = b15OunceToGram(num(oz.value));
        out.textContent = b6Fmt(num(oz.value)) + ' oz = ' + r.grams.toFixed(1) + ' grams (' + r.kg.toFixed(3) + ' kg, ' + r.lb.toFixed(3) + ' lb)\n' +
          b6Fmt(num(g.value)) + ' g = ' + b15GramToOunce(num(g.value)).toFixed(2) + ' oz\n\n' +
          'One ounce is 28.35 grams; 16 ounces make one pound. Gold and silver use troy ounces (31.1 g) instead — this tool uses the everyday ounce.';
      });
    } },
  { id: 'cup-to-ml-converter', cat: 'Calculators', name: 'Cup to ML Converter', desc: 'Convert cups to millilitres, spoons and litres for recipes.', page: 'cup-to-ml-converter', run: (b) => {
      const cups = b15Num(b, 'Cups', 2);
      const ml = b15Num(b, 'Or millilitres — converted back to cups', 500);
      b15Calc(b, [cups, ml], (out) => {
        const r = b15CupToMl(num(cups.value));
        out.textContent = b6Fmt(num(cups.value)) + ' US cups = ' + r.ml.toFixed(0) + ' ml (' + r.tbsp.toFixed(0) + ' tbsp, ' + r.tsp.toFixed(0) + ' tsp, ' + r.litre.toFixed(3) + ' litres, ' + r.floz.toFixed(1) + ' fl oz)\n' +
          'With a metric cup (250 ml) it would be ' + r.metricMl.toFixed(0) + ' ml.\n' +
          b6Fmt(num(ml.value)) + ' ml = ' + b15MlToCup(num(ml.value)).toFixed(2) + ' US cups\n\n' +
          'US recipes use a 237 ml cup; many Indian and Australian measures use 250 ml. Check which cup your recipe means before baking.';
      });
    } },
  { id: 'upload-time-calculator', cat: 'Calculators', name: 'Upload Time Calculator', desc: 'How long a file upload or download takes at your speed.', page: 'upload-time-calculator', run: (b) => {
      const size = b15Num(b, 'File size', 500);
      const unit = b5Select(b, 'Size unit', [['1', 'MB'], ['1024', 'GB'], ['0.0009765625', 'KB']]);
      const speed = b15Num(b, 'Connection speed (Mbps)', 50);
      b15Calc(b, [size, unit, speed], (out) => {
        const sizeMB = num(size.value) * num(unit.value);
        const r = b15Transfer(sizeMB, num(speed.value));
        out.textContent = 'At ' + b6Fmt(num(speed.value)) + ' Mbps this file takes about ' + r.label + '.\n\n' +
          'At other speeds:\n' + r.atSpeeds.map((s) => '• ' + s.mbps + ' Mbps — ' + s.label).join('\n') +
          '\n\nTime = file size × 8 ÷ speed, because speeds are in megabits and files in megabytes. Real transfers run slower than the headline speed, and upload speed is often much lower than download speed.';
      });
    } },
  { id: 'ip-range-calculator', cat: 'Developer', name: 'IP Range Calculator', desc: 'Network, broadcast and usable host range for any CIDR block.', page: 'ip-range-calculator', run: (b) => {
      const ip = b15Text(b, 'IP address', '192.168.1.10');
      const prefix = b15Num(b, 'Prefix length (/24 means 24)', 24);
      b15Calc(b, [ip, prefix], (out) => {
        const r = b15IpRange(ip.value, num(prefix.value));
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = 'Network address: ' + r.network + '/' + Math.round(num(prefix.value)) + '\n' +
          'Netmask: ' + r.netmask + '   Wildcard: ' + r.wildcard + '\n' +
          'Usable hosts: ' + r.first + ' – ' + r.last + '\n' +
          'Broadcast: ' + r.broadcast + '\n' +
          'Total addresses: ' + b6Fmt(r.total, 0) + '   Usable: ' + b6Fmt(r.usable, 0) + '\n\n' +
          'A /24 block has 256 addresses, 254 usable for devices. /31 and /32 are special cases used for point-to-point links and single hosts.';
      });
    } },
  { id: 'random-string-generator', cat: 'Developer', name: 'Random String Generator', desc: 'Random strings of any length for tokens, codes and testing.', page: 'random-string-generator', run: (b) => {
      const len = b15Num(b, 'Length', 24);
      const type = b5Select(b, 'Characters', [['alphanumeric', 'Letters + numbers'], ['letters', 'Letters only'], ['numbers', 'Numbers only'], ['hex', 'Hexadecimal (0-9, a-f)'], ['symbols', 'Letters, numbers + symbols']]);
      const count = b15Num(b, 'How many strings', 5);
      const out = b8Out(b);
      const gen = () => {
        const charset = b15Charsets[type.value];
        const n = Math.max(1, Math.min(100, Math.round(num(count.value)) || 1));
        const lines = [];
        for (let i = 0; i < n; i++) lines.push(b15RandomString(num(len.value), charset, b6Rand));
        out.textContent = lines.join('\n');
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate'), copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'business-name-generator', cat: 'Business', name: 'Business Name Generator', desc: 'Name ideas for a shop, startup or brand from one keyword.', page: 'business-name-generator', run: (b) => {
      const kw = b15Text(b, 'Keyword or your name', '', 'e.g. Aarav, Spice, Fit');
      const style = b5Select(b, 'Business type', [['general', 'General'], ['tech', 'Technology'], ['food', 'Food & cafe'], ['fashion', 'Fashion'], ['fitness', 'Fitness']]);
      const out = b8Out(b);
      const gen = () => {
        out.textContent = b15BusinessNames(kw.value || 'Nova', style.value, b6Rand).join('\n') +
          '\n\nIdeas only — check that a name is free to use (business registration, trademark and domain) before printing boards or packaging.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate names'), copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'slogan-generator', cat: 'Business', name: 'Slogan Generator', desc: 'Tagline ideas for a brand, shop or product in three tones.', page: 'slogan-generator', run: (b) => {
      const kw = b15Text(b, 'Brand or product name', '', 'e.g. FreshKart');
      const tone = b5Select(b, 'Tone', [['professional', 'Professional'], ['friendly', 'Friendly'], ['bold', 'Bold']]);
      const out = b8Out(b);
      const gen = () => { out.textContent = b15Slogans(kw.value, tone.value, b6Rand).join('\n'); };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate slogans'), copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'wifi-name-generator', cat: 'Creator', name: 'Wi-Fi Name Generator', desc: 'Funny, home and technical SSID name ideas for your router.', page: 'wifi-name-generator', run: (b) => {
      const word = b15Text(b, 'Your name or house word (optional)', '', 'e.g. Sharma');
      const theme = b5Select(b, 'Style', [['funny', 'Funny'], ['home', 'Home & family'], ['tech', 'Technical']]);
      const out = b8Out(b);
      const gen = () => {
        out.textContent = b15WifiNames(word.value, theme.value, b6Rand).join('\n') +
          '\n\nSet the name in your router’s Wi-Fi settings (SSID). Avoid putting your flat number or phone number in the name — neighbours can see it.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate names'), copyBtn(() => out.textContent));
      gen();
    } },
  { id: 'wifi-password-generator', cat: 'Security', name: 'Wi-Fi Password Generator', desc: 'Strong random Wi-Fi passwords with entropy strength shown.', page: 'wifi-password-generator', run: (b) => {
      const len = b15Num(b, 'Password length (12 or more recommended)', 16);
      const symbols = b5Select(b, 'Symbols', [['yes', 'Include symbols (!@#…)'], ['no', 'Letters + numbers only — easier to type on a TV']]);
      const out = b8Out(b);
      const gen = () => {
        const charset = symbols.value === 'yes' ? b15Charsets.symbols : b15Charsets.alphanumeric;
        const length = Math.max(8, Math.min(63, Math.round(num(len.value)) || 16));
        const lines = [];
        for (let i = 0; i < 5; i++) lines.push(b15RandomString(length, charset, b6Rand));
        const bits = b15EntropyBits(length, charset.length);
        out.textContent = lines.join('\n') + '\n\nStrength: about ' + bits.toFixed(0) + ' bits of entropy (' +
          (bits >= 80 ? 'very strong' : bits >= 60 ? 'strong' : 'use a longer password') + ').\n' +
          'Generated on this device with the browser’s secure random generator — nothing is sent anywhere. WPA2/WPA3 passwords can be up to 63 characters.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate passwords'), copyBtn(() => out.textContent.split('\n')[0]));
      gen();
    } },
  { id: 'file-hash-checker', cat: 'Security', name: 'File Hash Checker', desc: 'SHA-256 and other checksums of a file, compared with the expected hash.', page: 'file-hash-checker', run: (b) => {
      const file = el('input', { type: 'file' });
      b.append(el('label', {}, 'File to check'), file);
      const algo = b5Select(b, 'Algorithm', [['SHA-256', 'SHA-256'], ['SHA-1', 'SHA-1'], ['SHA-384', 'SHA-384'], ['SHA-512', 'SHA-512']]);
      const expected = b15Text(b, 'Expected hash (optional — paste to compare)', '', 'Paste the checksum from the download page');
      const out = el('output', {}, 'Pick a file. Its checksum is calculated on this device — the file is never uploaded.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const f = file.files && file.files[0];
        if (!f) { out.textContent = 'Please pick a file first.'; return; }
        out.textContent = 'Calculating ' + algo.value + ' for ' + f.name + ' (' + (f.size / 1024).toFixed(1) + ' KB)…';
        try {
          const digest = await crypto.subtle.digest(algo.value, await f.arrayBuffer());
          const hex = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
          const match = b15HashMatch(hex, expected.value);
          out.textContent = algo.value + ' of ' + f.name + ':\n' + hex +
            (match === null ? '\n\nPaste the expected hash above and calculate again to compare automatically.'
              : match ? '\n\n✓ MATCH — the file is identical to the expected checksum.'
              : '\n\n✗ NO MATCH — this file differs from the expected checksum. Download it again from the official source.');
        } catch (e) { out.textContent = 'Could not calculate the hash: ' + e.message; }
      } }, 'Calculate hash'), out, copyBtn(() => out.textContent));
    } },
  { id: 'image-invert-colors', cat: 'Images', name: 'Invert Image Colours', desc: 'Negative effect: invert every colour in a photo and download it.', page: 'image-invert-colors', run: (b) => {
      const f = b5ImageInput(b);
      const out = el('output', {}, 'Pick an image to invert its colours — white becomes black, blue becomes orange, like a film negative.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(f, out); if (!got) return;
        const { file, bmp } = got;
        const canvas = b5Canvas(bmp.width, bmp.height), ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        const data = ctx.getImageData(0, 0, bmp.width, bmp.height);
        const px = data.data;
        for (let i = 0; i < px.length; i += 4) {
          const inv = b15InvertPixel(px[i], px[i + 1], px[i + 2]);
          px[i] = inv[0]; px[i + 1] = inv[1]; px[i + 2] = inv[2];
        }
        ctx.putImageData(data, 0, 0);
        b5Save(canvas, b5Base(file.name) + '-inverted.png', out, img);
      } }, 'Invert & download'), out, img);
    } },
  { id: 'photo-collage-maker', cat: 'Images', name: 'Photo Collage Maker', desc: 'Combine up to 4 photos into one collage image.', page: 'photo-collage-maker', run: (b) => {
      const files = [1, 2, 3, 4].map((n) => b5ImageInput(b, 'Photo ' + n + (n > 2 ? ' (optional)' : '')));
      const layout = b5Select(b, 'Layout for 2 photos', [['side', 'Side by side'], ['stack', 'One above the other']]);
      const gap = b15Num(b, 'Gap between photos (px)', 12);
      const bg = b5Field(b, 'Background colour', { type: 'color', value: '#ffffff' });
      const out = el('output', {}, 'Pick 2 to 4 photos, then make the collage. Photos are centre-cropped to fit their cells.');
      const canvas = b5Canvas(1600, 1600);
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const picked = files.map((f) => f.files && f.files[0]).filter(Boolean);
        if (picked.length < 2) { out.textContent = 'Pick at least 2 photos.'; return; }
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bg.value; ctx.fillRect(0, 0, 1600, 1600);
        const cells = b15CollageCells(picked.length, layout.value, 1600, 1600, Math.max(0, num(gap.value)));
        for (let i = 0; i < picked.length; i++) {
          const bmp = await createImageBitmap(picked[i]);
          const c = cells[i];
          ctx.save(); ctx.beginPath(); ctx.rect(c.x, c.y, c.w, c.h); ctx.clip();
          const scale = Math.max(c.w / bmp.width, c.h / bmp.height);
          ctx.drawImage(bmp, c.x + (c.w - bmp.width * scale) / 2, c.y + (c.h - bmp.height * scale) / 2, bmp.width * scale, bmp.height * scale);
          ctx.restore();
        }
        out.textContent = 'Collage ready — 1600 × 1600 px. Download it below.';
      } }, 'Make collage'),
      el('button', { type: 'button', onclick: () => b9DownloadCanvas(canvas, 'collage.png') }, 'Download PNG'), out, canvas);
    } },
  { id: 'polaroid-photo-maker', cat: 'Images', name: 'Polaroid Photo Maker', desc: 'Classic white instant-photo frame with a handwritten-style caption.', page: 'polaroid-photo-maker', run: (b) => {
      const f = b5ImageInput(b);
      const caption = b15Text(b, 'Caption', 'Summer 2026');
      const out = el('output', {}, 'Pick a photo, write a caption, then download your polaroid-style print.');
      const canvas = b5Canvas(1200, 1440);
      const drawPlaceholder = () => {
        const ctx = canvas.getContext('2d'), lay = b15PolaroidLayout(1200, 1440);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, 1440);
        ctx.fillStyle = '#dfe7ea'; ctx.fillRect(lay.photo.x, lay.photo.y, lay.photo.w, lay.photo.h);
        ctx.fillStyle = '#33424a'; ctx.font = 'italic 54px Georgia, serif'; ctx.textAlign = 'center';
        ctx.fillText(caption.value || '', 600, lay.captionY);
      };
      drawPlaceholder();
      b6Listen([caption], drawPlaceholder);
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(f, out); if (!got) return;
        const ctx = canvas.getContext('2d'), lay = b15PolaroidLayout(1200, 1440);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, 1440);
        ctx.save(); ctx.beginPath(); ctx.rect(lay.photo.x, lay.photo.y, lay.photo.w, lay.photo.h); ctx.clip();
        const scale = Math.max(lay.photo.w / got.bmp.width, lay.photo.h / got.bmp.height);
        ctx.drawImage(got.bmp, lay.photo.x + (lay.photo.w - got.bmp.width * scale) / 2,
          lay.photo.y + (lay.photo.h - got.bmp.height * scale) / 2, got.bmp.width * scale, got.bmp.height * scale);
        ctx.restore();
        ctx.fillStyle = '#33424a'; ctx.font = 'italic 54px Georgia, serif'; ctx.textAlign = 'center';
        ctx.fillText(caption.value || '', 600, lay.captionY);
        b9DownloadCanvas(canvas, 'polaroid.png');
        out.textContent = 'Done — polaroid.png (1200 × 1440) has downloaded.';
      } }, 'Make & download polaroid'), out, canvas);
    } },
  { id: 'album-cover-maker', cat: 'Creator', name: 'Album Cover Maker', desc: 'Square song or album artwork with title, artist and your photo.', page: 'album-cover-maker', run: (b) => {
      const title = b15Text(b, 'Song / album title', 'Midnight City');
      const artist = b15Text(b, 'Artist name', 'Your Name');
      const bg = b5Field(b, 'Background colour', { type: 'color', value: '#14324f' });
      const fg = b5Field(b, 'Text colour', { type: 'color', value: '#ffffff' });
      const f = b5ImageInput(b, 'Background photo (optional)');
      const out = el('output', {}, 'Design your cover, then download a 2000 × 2000 px PNG — the size music platforms ask for.');
      const canvas = b5Canvas(2000, 2000);
      let bmp = null;
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bg.value; ctx.fillRect(0, 0, 2000, 2000);
        if (bmp) { b15Cover(ctx, bmp, 2000, 2000); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, 2000, 2000); }
        ctx.fillStyle = fg.value; ctx.textAlign = 'center';
        ctx.font = 'bold 190px Georgia, serif';
        const lines = b15Wrap(ctx, title.value || 'Untitled', 1700);
        lines.forEach((line, i) => ctx.fillText(line, 1000, 880 + i * 220 - (lines.length - 1) * 110));
        ctx.font = '90px Arial, sans-serif';
        ctx.fillText((artist.value || '').toUpperCase(), 1000, 1780);
      };
      draw();
      b6Listen([title, artist, bg, fg], draw);
      f.addEventListener('change', async () => { const got = await b5Bitmap(f, out); if (got) { bmp = got.bmp; draw(); } });
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { draw(); b9DownloadCanvas(canvas, 'album-cover.png'); out.textContent = 'Done — album-cover.png (2000 × 2000) has downloaded.'; } }, 'Download cover'), out, canvas);
    } },
  { id: 'book-cover-maker', cat: 'Creator', name: 'Book Cover Maker', desc: 'Ebook cover at 1600 × 2560 with title, subtitle and author.', page: 'book-cover-maker', run: (b) => {
      const title = b15Text(b, 'Book title', 'The Quiet Garden');
      const subtitle = b15Text(b, 'Subtitle (optional)', 'A story of second chances');
      const author = b15Text(b, 'Author name', 'Your Name');
      const bg = b5Field(b, 'Background colour', { type: 'color', value: '#f3ead8' });
      const fg = b5Field(b, 'Text colour', { type: 'color', value: '#243447' });
      const out = el('output', {}, 'Design your cover, then download a 1600 × 2560 px PNG — the size ebook stores recommend.');
      const canvas = b5Canvas(1600, 2560);
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bg.value; ctx.fillRect(0, 0, 1600, 2560);
        ctx.strokeStyle = fg.value; ctx.lineWidth = 6; ctx.strokeRect(70, 70, 1460, 2420);
        ctx.fillStyle = fg.value; ctx.textAlign = 'center';
        ctx.font = 'bold 170px Georgia, serif';
        const lines = b15Wrap(ctx, title.value || 'Untitled', 1300);
        lines.forEach((line, i) => ctx.fillText(line, 800, 760 + i * 200 - (lines.length - 1) * 100));
        if (subtitle.value) { ctx.font = 'italic 72px Georgia, serif';
          b15Wrap(ctx, subtitle.value, 1200).forEach((line, i) => ctx.fillText(line, 800, 760 + lines.length * 200 + 60 + i * 95)); }
        ctx.font = '84px Arial, sans-serif';
        ctx.fillText((author.value || '').toUpperCase(), 800, 2280);
      };
      draw();
      b6Listen([title, subtitle, author, bg, fg], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { draw(); b9DownloadCanvas(canvas, 'book-cover.png'); out.textContent = 'Done — book-cover.png (1600 × 2560) has downloaded.'; } }, 'Download cover'), out, canvas);
    } },
  { id: 'text-logo-maker', cat: 'Creator', name: 'Text Logo Maker', desc: 'Simple logo from your brand name, initials badge and colours.', page: 'text-logo-maker', run: (b) => {
      const name = b15Text(b, 'Brand name', 'FreshKart');
      const tagline = b15Text(b, 'Tagline (optional)', 'Groceries, delivered fresh');
      const badge = b5Select(b, 'Badge style', [['circle', 'Initials in a circle'], ['square', 'Initials in a rounded square'], ['none', 'Text only']]);
      const bg = b5Field(b, 'Badge colour', { type: 'color', value: '#0f5257' });
      const fg = b5Field(b, 'Text colour', { type: 'color', value: '#16323a' });
      const out = el('output', {}, 'Type your brand name and download a transparent-background PNG logo.');
      const canvas = b5Canvas(1600, 900);
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, 1600, 900);
        let textX = 800;
        if (badge.value !== 'none') {
          ctx.fillStyle = bg.value;
          if (badge.value === 'circle') { ctx.beginPath(); ctx.arc(800, 300, 190, 0, Math.PI * 2); ctx.fill(); }
          else { ctx.beginPath(); ctx.roundRect(610, 110, 380, 380, 70); ctx.fill(); }
          ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = 'bold 190px Arial, sans-serif';
          ctx.fillText(b15Initials(name.value), 800, 372);
        }
        ctx.fillStyle = fg.value; ctx.textAlign = 'center';
        ctx.font = 'bold 150px Arial, sans-serif';
        ctx.fillText(name.value || 'Your Brand', textX, badge.value === 'none' ? 430 : 700);
        if (tagline.value) { ctx.font = '56px Arial, sans-serif';
          ctx.fillText(tagline.value, textX, badge.value === 'none' ? 540 : 800); }
      };
      draw();
      b6Listen([name, tagline, badge, bg, fg], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { draw(); b9DownloadCanvas(canvas, 'logo.png'); out.textContent = 'Done — logo.png (1600 × 900, transparent) has downloaded.'; } }, 'Download logo'), out, canvas);
    } },
  { id: 'monogram-maker', cat: 'Creator', name: 'Monogram Maker', desc: 'Initials monogram in a ring, diamond or plain style.', page: 'monogram-maker', run: (b) => {
      const letters = b15Text(b, 'Initials (1–3 letters)', 'GK');
      const style = b5Select(b, 'Frame', [['ring', 'Double ring'], ['diamond', 'Diamond'], ['plain', 'No frame']]);
      const bg = b5Field(b, 'Background colour', { type: 'color', value: '#ffffff' });
      const fg = b5Field(b, 'Letter colour', { type: 'color', value: '#8a6d2f' });
      const out = el('output', {}, 'Enter initials for invitations, gifts, profile pictures or a personal brand mark.');
      const canvas = b5Canvas(1200, 1200);
      const draw = () => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bg.value; ctx.fillRect(0, 0, 1200, 1200);
        ctx.strokeStyle = fg.value; ctx.fillStyle = fg.value; ctx.textAlign = 'center';
        if (style.value === 'ring') {
          ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(600, 600, 470, 0, Math.PI * 2); ctx.stroke();
          ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(600, 600, 420, 0, Math.PI * 2); ctx.stroke();
        } else if (style.value === 'diamond') {
          ctx.lineWidth = 8; ctx.beginPath();
          ctx.moveTo(600, 90); ctx.lineTo(1110, 600); ctx.lineTo(600, 1110); ctx.lineTo(90, 600); ctx.closePath(); ctx.stroke();
        }
        const text = (letters.value || 'G').toUpperCase().slice(0, 3);
        ctx.font = 'bold ' + (text.length > 2 ? 340 : 430) + 'px Georgia, serif';
        ctx.fillText(text, 600, text.length > 2 ? 720 : 750);
      };
      draw();
      b6Listen([letters, style, bg, fg], draw);
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => { draw(); b9DownloadCanvas(canvas, 'monogram.png'); out.textContent = 'Done — monogram.png (1200 × 1200) has downloaded.'; } }, 'Download monogram'), out, canvas);
    } },
  { id: 'crossword-generator', cat: 'Games', name: 'Crossword Generator', desc: 'Turn your word list into a crossword grid with clues.', page: 'crossword-generator', run: (b) => {
      const words = b15Area(b, 'Words, one per line — add a clue after | if you like', 8, 'CRICKET | Bat and ball game\nINDIA | Country of the Taj Mahal', 'CRICKET | Bat and ball game\nINDIA | Country of the Taj Mahal\nSCHOOL | Where students learn\nBOOK | You read it\nTEACHER | Guides the class\nEXAM | Test at term end');
      const out = el('output', {}, 'Press generate to build the grid.');
      const grid = el('pre', {}); grid.style.fontFamily = 'monospace'; grid.style.fontSize = '1.3rem'; grid.style.letterSpacing = '.35em'; grid.style.overflowX = 'auto';
      let lastText = '';
      const gen = () => {
        const entries = words.value.split(/\r?\n/).map((line) => {
          const p = line.split('|'); return { word: (p[0] || '').trim(), clue: (p[1] || '').trim() };
        }).filter((e) => e.word);
        const r = b15Crossword(entries);
        if (!r.rows.length) { out.textContent = 'Enter at least one word of 2 or more letters.'; grid.textContent = ''; return; }
        grid.textContent = r.rows.join('\n');
        const blank = r.rows.map((row) => row.replace(/[A-Z]/g, '□')).join('\n');
        const clues = r.placed.map((p) => p.word + ' (' + p.dir + ')' + (p.clue ? ' — ' + p.clue : '')).join('\n');
        lastText = 'Crossword (answer key)\n' + r.rows.join('\n') + '\n\nBlank grid\n' + blank + '\n\nWords\n' + clues;
        out.textContent = 'Placed ' + r.placed.length + ' of ' + entries.length + ' words.' +
          (r.unplaced.length ? ' Could not fit: ' + r.unplaced.join(', ') + ' — add words that share letters with the others.' : '') +
          '\n\nWords:\n' + clues + '\n\nDownload gives the answer key, a blank grid to print, and the word list.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate crossword'),
        b7DownloadText('crossword.txt', () => lastText), grid, out);
      gen();
    } },
  { id: 'capital-city-quiz', cat: 'Games', name: 'Capital City Quiz', desc: 'Ten-question world capitals quiz with instant scoring.', page: 'capital-city-quiz', run: (b) => {
      const order = b15Shuffle(b15Capitals.map((_, i) => i), b6Rand).slice(0, 10);
      let pos = 0, score = 0, answered = false;
      const out = el('output');
      const optionsBox = el('div');
      const show = () => {
        answered = false;
        if (pos >= order.length) {
          out.textContent = 'Quiz finished! You scored ' + score + ' out of ' + order.length + '.' +
            (score === order.length ? ' Perfect — every capital correct.' : score >= 7 ? ' Strong geography.' : ' Good practice — try again for a new set.');
          optionsBox.textContent = '';
          optionsBox.append(el('button', { class: 'primary', type: 'button', onclick: () => {
            order.splice(0, order.length, ...b15Shuffle(b15Capitals.map((_, i) => i), b6Rand).slice(0, 10));
            pos = 0; score = 0; show();
          } }, 'Play again'));
          return;
        }
        const q = b15QuizQuestion(order[pos], b6Rand);
        out.textContent = 'Question ' + (pos + 1) + ' of ' + order.length + ' · Score ' + score + '\nWhat is the capital of ' + q.country + '?';
        optionsBox.textContent = '';
        for (const opt of q.options) {
          optionsBox.append(el('button', { type: 'button', onclick: () => {
            if (answered) return; answered = true;
            const right = opt === q.answer;
            if (right) score++;
            out.textContent = (right ? '✓ Correct! ' : '✗ Not quite. ') + 'The capital of ' + q.country + ' is ' + q.answer + '. Score ' + score + '/' + (pos + 1) + '.';
            optionsBox.append(el('button', { class: 'primary', type: 'button', onclick: () => { pos++; show(); } },
              pos + 1 >= order.length ? 'See result' : 'Next question'));
          } }, opt));
        }
      };
      b.append(out, optionsBox);
      show();
    } },
  { id: 'chemical-equation-balancer', cat: 'Education', name: 'Chemical Equation Balancer', desc: 'Balance equations with brackets, like Ca(OH)2 + HCl -> CaCl2 + H2O.', page: 'chemical-equation-balancer', run: (b) => {
      const eq = b15Text(b, 'Equation', 'C3H8 + O2 -> CO2 + H2O', 'e.g. Fe + O2 -> Fe2O3');
      b15Calc(b, [eq], (out) => {
        const r = b15Balance(eq.value);
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = 'Balanced: ' + r.balanced + '\nCoefficients: ' + r.coeffs.join(', ') +
          '\nElements involved: ' + r.elements.join(', ') + '\n\n' +
          'Use -> or = between the sides and + between substances. Brackets work too: Ca(OH)2 + HCl -> CaCl2 + H2O. Existing coefficients in your input are ignored and worked out fresh.';
      });
    } },
  { id: 'inductor-code-decoder', cat: 'Education', name: 'Inductor Code Decoder', desc: 'Read 3-digit inductor codes like 101 and 472J in µH and mH.', page: 'inductor-code-decoder', run: (b) => {
      const code = b15Text(b, 'Inductor code', '472J', 'e.g. 101, 223, 472J');
      b15Calc(b, [code], (out) => {
        const r = b15Inductor(code.value);
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = 'Inductance: ' + b6Fmt(r.uh) + ' µH  (' + b6Fmt(r.mh) + ' mH, ' + b6Fmt(r.nh, 0) + ' nH)' +
          (r.tolerance ? '\nTolerance: ' + r.tolerance : '') +
          '\n\nThe first two digits are the value and the third is the multiplier (zeros to add), in microhenries: 101 = 100 µH, 472 = 4,700 µH = 4.7 mH. A multiplier of 8 or 9 means ×0.01 or ×0.1 for small values.';
      });
    } },
  { id: 'voice-recorder', cat: 'Productivity', name: 'Voice Recorder', desc: 'Record from your microphone and download the audio file.', page: 'voice-recorder', run: (b) => {
      const out = el('output', {}, 'Press record and allow microphone access. Recording happens on this device — nothing is uploaded.');
      const audio = el('audio', { controls: '' }); audio.style.display = 'block'; audio.style.marginTop = '.6rem';
      let recorder = null, chunks = [], startedAt = 0, timer = null, stream = null;
      const startBtn = el('button', { class: 'primary', type: 'button' }, '● Start recording');
      const stopBtn = el('button', { type: 'button' }, '■ Stop');
      startBtn.onclick = async () => {
        if (recorder && recorder.state === 'recording') return;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (e) { out.textContent = 'Microphone access was not allowed: ' + e.message; return; }
        const supported = typeof MediaRecorder !== 'undefined'
          ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].filter((t) => MediaRecorder.isTypeSupported(t)) : [];
        const mime = b15PickMime(supported);
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        chunks = [];
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = () => {
          clearInterval(timer);
          if (stream) stream.getTracks().forEach((t) => t.stop());
          const type = recorder.mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type });
          audio.src = URL.createObjectURL(blob);
          const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          out.textContent = 'Recorded ' + b15FormatDuration((Date.now() - startedAt) / 1000) + ' (' + (blob.size / 1024).toFixed(1) + ' KB). Play it below or download it.';
          b.append(el('button', { type: 'button', onclick: () => download(blob, 'voice-recording.' + ext) }, 'Download recording'));
        };
        recorder.start();
        startedAt = Date.now();
        out.textContent = 'Recording… 0:00';
        timer = setInterval(() => { out.textContent = 'Recording… ' + b15FormatDuration((Date.now() - startedAt) / 1000); }, 500);
      };
      stopBtn.onclick = () => { if (recorder && recorder.state === 'recording') recorder.stop(); };
      b.append(startBtn, stopBtn, out, audio);
    } },
  { id: 'white-noise-generator', cat: 'Creator', name: 'White Noise Generator', desc: 'White, pink and brown noise for focus and sleep, with timer.', page: 'white-noise-generator', run: (b) => {
      const type = b5Select(b, 'Noise type', [['white', 'White noise — bright, like TV static'], ['pink', 'Pink noise — softer, like steady rain'], ['brown', 'Brown noise — deep, like a waterfall']], 'pink');
      const volume = b5Field(b, 'Volume', { type: 'range', min: '1', max: '100', value: '40' });
      const minutes = b15Num(b, 'Auto-stop after minutes (0 = keep playing)', 30);
      const out = el('output', {}, 'Press play. Sound is generated live in your browser — no audio file is downloaded or streamed.');
      let ctx = null, source = null, gain = null, stopTimer = null;
      const stop = () => {
        if (source) { try { source.stop(); } catch (e) {} source = null; }
        if (stopTimer) { clearTimeout(stopTimer); stopTimer = null; }
      };
      const playBtn = el('button', { class: 'primary', type: 'button', onclick: () => {
        stop();
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const seconds = 4, rate = ctx.sampleRate;
        const buffer = ctx.createBuffer(1, rate * seconds, rate);
        buffer.copyToChannel(b15NoiseSamples(type.value, rate * seconds, Math.random), 0);
        source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true;
        gain = ctx.createGain(); gain.gain.value = num(volume.value) / 100 * 0.5;
        source.connect(gain); gain.connect(ctx.destination);
        source.start();
        const mins = num(minutes.value);
        out.textContent = 'Playing ' + type.value + ' noise' + (mins > 0 ? ' — will stop in ' + mins + ' minutes.' : '.') +
          ' Keep the volume comfortable; loud noise for long periods can harm hearing.';
        if (mins > 0) stopTimer = setTimeout(() => { stop(); out.textContent = 'Stopped after ' + mins + ' minutes.'; }, mins * 60000);
      } }, '▶ Play');
      const stopBtn = el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Stopped.'; } }, '■ Stop');
      volume.addEventListener('input', () => { if (gain) gain.gain.value = num(volume.value) / 100 * 0.5; });
      b.append(playBtn, stopBtn, out);
    } },
  { id: 'quotation-maker', cat: 'Business', name: 'Quotation Maker', desc: 'Itemised price quotation with tax and discount, ready to send.', page: 'quotation-maker', run: (b) => {
      const from = b15Text(b, 'Your business name', '', 'e.g. Sharma Electricals');
      const client = b15Text(b, 'Client name', '', 'e.g. Hotel Sunrise');
      const items = b15Area(b, 'Items, one per line: Item | quantity | rate', 6, 'LED panel light | 20 | 850', 'LED panel light | 20 | 850\nInstallation labour | 1 | 3000');
      const tax = b15Num(b, 'Tax / GST (%)', 18);
      const discount = b15Num(b, 'Discount (%)', 0);
      const validDays = b15Num(b, 'Valid for (days)', 15);
      const out = b8Out(b);
      const render = () => {
        const parsed = items.value.split(/\r?\n/).map((line) => {
          const p = line.split('|').map((x) => x.trim());
          return { name: p[0] || '', qty: num(p[1], 1), rate: num(p[2], 0) };
        }).filter((it) => it.name);
        const r = b15Quotation(parsed, num(tax.value), num(discount.value));
        const lines = ['QUOTATION', 'From: ' + (from.value || '—'), 'To: ' + (client.value || '—'),
          'Date: ' + new Date().toLocaleDateString('en-IN') + ' · Valid for ' + Math.round(num(validDays.value)) + ' days', ''];
        r.lines.forEach((l, i) => lines.push((i + 1) + '. ' + l.name + ' — ' + l.qty + ' × ' + b6Money(l.rate) + ' = ' + b6Money(l.amount)));
        lines.push('', 'Subtotal: ' + b6Money(r.subtotal));
        if (r.discount) lines.push('Discount: −' + b6Money(r.discount));
        if (r.tax) lines.push('Tax (' + num(tax.value) + '%): ' + b6Money(r.tax));
        lines.push('TOTAL: ' + b6Money(r.total), '', 'Thank you for your enquiry. Prices are as quoted above; please confirm to proceed.');
        out.textContent = lines.join('\n');
      };
      b6Listen([from, client, items, tax, discount, validDays], render);
      render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('quotation.txt', () => out.textContent), out);
    } },
];
TOOLS.push(...BATCH15);
for (const t of BATCH15) SLUGS[t.id] = t.page;
// ---------- batch 16 tools ----------
// __PURE_START__
function b16Semester(startISO, weeks, subjects) {
  const start = new Date(startISO + 'T00:00:00Z');
  if (isNaN(start) || !(weeks > 0)) return { error: 'Enter a valid start date and number of weeks.' };
  const end = new Date(start.getTime() + (Math.round(weeks) * 7 - 1) * 86400000);
  const weeklyHours = subjects.reduce((s, x) => s + (x.hours || 0), 0);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10),
    weeks: Math.round(weeks), weeklyHours, totalHours: weeklyHours * Math.round(weeks),
    perSubject: subjects.map((x) => ({ name: x.name, weekly: x.hours, total: x.hours * Math.round(weeks) })) };
}
const b16MmToInch = (mm) => ({ inch: mm / 25.4, cm: mm / 10, feet: mm / 304.8 });
const b16InchToMm = (inch) => inch * 25.4;
const b16YardToMetre = (yd) => ({ metre: yd * 0.9144, cm: yd * 91.44, feet: yd * 3, km: yd * 0.0009144 });
const b16MetreToYard = (m) => m / 0.9144;
const b16StoneToKg = (st) => ({ kg: st * 6.35029318, lb: st * 14, grams: st * 6350.29318 });
const b16KgToStone = (kg) => ({ stone: Math.floor(kg / 6.35029318), lbRemainder: (kg / 6.35029318 % 1) * 14, stoneDecimal: kg / 6.35029318 });
const b16Kelvin = (k) => ({ celsius: k - 273.15, fahrenheit: (k - 273.15) * 9 / 5 + 32 });
const b16CelsiusToKelvin = (c) => c + 273.15;
function b16Lux(lumens, areaM2, targetLux) {
  const lux = areaM2 > 0 ? lumens / areaM2 : NaN;
  return { lux, footCandles: lux * 0.092903, lumensNeeded: (targetLux || 0) * areaM2 };
}
function b16Decibel(powerRatio, voltageRatio) {
  return { powerDb: powerRatio > 0 ? 10 * Math.log10(powerRatio) : NaN,
    voltageDb: voltageRatio > 0 ? 20 * Math.log10(voltageRatio) : NaN };
}
const b16AddDb = (levels) => 10 * Math.log10(levels.reduce((s, l) => s + Math.pow(10, l / 10), 0));
function b16Dof(focalMm, fNumber, distanceM, cocMm) {
  const f = focalMm, N = fNumber, s = distanceM * 1000, c = cocMm || 0.029;
  if (!(f > 0 && N > 0 && s > f)) return { error: 'Enter focal length, f-number and a focus distance beyond the focal length.' };
  const hyperfocal = f * f / (N * c) + f;
  const near = s * (hyperfocal - f) / (hyperfocal + s - 2 * f);
  const far = s >= hyperfocal ? Infinity : s * (hyperfocal - f) / (hyperfocal - s);
  return { hyperfocalM: hyperfocal / 1000, nearM: near / 1000, farM: far === Infinity ? Infinity : far / 1000,
    totalM: far === Infinity ? Infinity : (far - near) / 1000 };
}
const b16ShufflePick = (bank, count, rand) => {
  const arr = [...bank];
  for (let i = arr.length - 1; i > 0; i--) { const j = rand(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr.slice(0, Math.min(count, arr.length));
};
const b16WordBank = {
  nature: 'river mountain forest ocean meadow valley glacier desert island waterfall breeze thunder meadowlark willow cedar harbor lagoon canyon prairie tundra monsoon horizon ember frost bloom petal stone cloud rain snow wind wave shore cliff cave lake pond fern moss oak pine rose tulip lotus jasmine marigold sunflower'.split(' '),
  ideas: 'journey wonder courage harmony balance rhythm melody canvas puzzle compass lantern mirror garden bridge castle voyage treasure secret whisper echo dream memory future past present moment infinity paradox quest riddle legend myth fable poem story chapter verse chorus anthem signal beacon anchor sailor captain wizard dragon phoenix unicorn'.split(' '),
  everyday: 'kitchen bicycle notebook pencil window doorway staircase market festival wedding birthday holiday picnic coffee breakfast dinner recipe garden party music dance theatre cinema library school college office station airport village city street bridge tunnel tower clock calendar letter parcel ticket wallet umbrella blanket pillow candle lantern basket bottle'.split(' '),
};
function b16PickWords(category, count, rand) {
  return b16ShufflePick(b16WordBank[category] || b16WordBank.ideas, count, rand);
}
const b16BabyBank = {
  girl: [['Aanya', 'graceful'], ['Aarohi', 'musical note'], ['Anaya', 'without a superior'], ['Diya', 'lamp'], ['Ira', 'earth'], ['Kavya', 'poetry'], ['Meera', 'devotee of Krishna'], ['Myra', 'beloved'], ['Navya', 'new'], ['Pari', 'fairy'], ['Riya', 'singer'], ['Saanvi', 'goddess Lakshmi'], ['Sara', 'princess'], ['Tara', 'star'], ['Vanya', 'gracious gift'], ['Zara', 'blooming flower'], ['Aisha', 'alive'], ['Kiara', 'bright'], ['Naina', 'eyes'], ['Priya', 'beloved']],
  boy: [['Aarav', 'peaceful sound'], ['Advait', 'unique'], ['Arjun', 'bright, shining'], ['Dev', 'divine'], ['Ishaan', 'sun'], ['Kabir', 'great'], ['Krishna', 'dark, all-attractive'], ['Laksh', 'aim'], ['Manav', 'human'], ['Nirvaan', 'liberation'], ['Om', 'sacred syllable'], ['Pranav', 'sacred syllable Om'], ['Reyansh', 'ray of light'], ['Rohan', 'ascending'], ['Shaurya', 'bravery'], ['Vihaan', 'dawn'], ['Vivaan', 'full of life'], ['Yash', 'fame'], ['Aditya', 'sun'], ['Kunal', 'lotus']],
  unisex: [['Ari', 'lion'], ['Dev', 'divine'], ['Harsh', 'joy'], ['Kiran', 'ray of light'], ['Noor', 'light'], ['Rumi', 'poet name'], ['Samar', 'evening conversation'], ['Shanaya', 'first ray of sun'], ['Tejas', 'radiance'], ['Veer', 'brave']],
};
function b16BabyNames(gender, letter, rand, count) {
  let bank = b16BabyBank[gender] || b16BabyBank.girl;
  if (letter) bank = bank.filter(([n]) => n.toLowerCase().startsWith(letter.toLowerCase()));
  return b16ShufflePick(bank, count || 10, rand);
}
const b16PetBank = {
  dog: 'Buddy Rocky Bruno Max Charlie Cooper Milo Teddy Sheru Moti Raja Simba Leo Oscar Coco Bella Luna Daisy Ruby Rosie Molly Pepper Biscuit Waffles Peanut Shadow Tiger Chotu Golu Tommy Jimmy'.split(' '),
  cat: 'Milo Luna Oliver Leo Bella Simba Chloe Lily Max Coco Oreo Pepper Misty Shadow Smokey Ginger Pumpkin Mittens Willow Ivy Ruby Felix Oscar Charlie Kitty Munni Billu Sheru'.split(' '),
  bird: 'Mithu Rio Sky Sunny Kiwi Mango Coco Pearl Ruby Angel Tweety Chirpy Sonu Chotu Raja Rani Piku Zazu Blu Echo Willow'.split(' '),
  fish: 'Bubbles Goldie Nemo Dory Finn Coral Pearl Splash Sunny Ruby Azure Comet Flash Neptune Wave Pebble Sunny Mango Kiwi'.split(' '),
};
function b16PetNames(type, letter, rand, count) {
  let bank = [...new Set(b16PetBank[type] || b16PetBank.dog)];
  if (letter) bank = bank.filter((n) => n.toLowerCase().startsWith(letter.toLowerCase()));
  return b16ShufflePick(bank, count || 12, rand);
}
function b16TeamNames(keyword, style, rand, count) {
  const word = (keyword || 'Champions').trim().replace(/\s+/g, ' ') || 'Champions';
  const pools = {
    fierce: ['Warriors', 'Titans', 'Strikers', 'Blazers', 'Hunters', 'Storm', 'Thunder', 'Raptors', 'Vipers', 'Legends'],
    fun: ['Banana Squad', 'Snack Attack', 'Couch Potatoes', 'Oops We Did It', 'No Idea', 'Ctrl Alt Defeat', 'Quiz-teama Aguilera', 'Risky Quizness', 'Tequila Mockingbird', 'Win Or Booze'],
    professional: ['United', 'Collective', 'Works', 'Labs', 'Partners', 'Group', 'Alliance', 'Ventures', 'Studio', 'Network'],
  };
  const pool = pools[style] || pools.fierce;
  const out = [], seen = new Set(); let guard = 0;
  while (out.length < Math.min(count || 12, pool.length * 3) && guard++ < 500) {
    const suffix = pool[rand(pool.length)];
    const form = rand(3);
    const name = style === 'fun' && form === 2 ? suffix : form === 0 ? word + ' ' + suffix : form === 1 ? 'The ' + word + ' ' + suffix : suffix + ' of ' + word;
    if (!seen.has(name)) { seen.add(name); out.push(name); }
  }
  return out;
}
function b16GroupDuplicates(files) {
  const byHash = {};
  for (const f of files) { (byHash[f.hash] = byHash[f.hash] || []).push(f); }
  const groups = Object.values(byHash).filter((g) => g.length > 1)
    .map((g) => ({ files: g, size: g[0].size, wasted: g[0].size * (g.length - 1) }))
    .sort((a, b) => b.wasted - a.wasted);
  return { groups, duplicateFiles: groups.reduce((s, g) => s + g.files.length - 1, 0),
    wastedBytes: groups.reduce((s, g) => s + g.wasted, 0) };
}
function b16FrameLayout(w, h, framePct) {
  const f = Math.round(Math.min(w, h) * framePct / 100);
  return { frame: f, inner: { x: f, y: f, w: w - 2 * f, h: h - 2 * f } };
}
const b16ColorDistance = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
function b16BgBlend(pixel, fromColor, toColor, tolerance) {
  const d = b16ColorDistance(pixel, fromColor);
  if (d >= tolerance) return pixel;
  const t = tolerance > 0 ? d / tolerance : 0; // 0 = fully replace, 1 = keep original
  return [0, 1, 2].map((i) => Math.round(toColor[i] * (1 - t) + pixel[i] * t));
}
const b16TriviaBank = [
  ['Which planet is known as the Red Planet?', 'Mars', ['Venus', 'Jupiter', 'Mercury']],
  ['What is the chemical symbol for gold?', 'Au', ['Ag', 'Gd', 'Go']],
  ['How many sides does a hexagon have?', '6', ['5', '7', '8']],
  ['Who wrote the Indian national anthem?', 'Rabindranath Tagore', ['Bankim Chandra Chattopadhyay', 'Sarojini Naidu', 'Subhas Chandra Bose']],
  ['What is the largest ocean on Earth?', 'Pacific Ocean', ['Atlantic Ocean', 'Indian Ocean', 'Arctic Ocean']],
  ['Which gas do plants absorb for photosynthesis?', 'Carbon dioxide', ['Oxygen', 'Nitrogen', 'Hydrogen']],
  ['In which year did India gain independence?', '1947', ['1950', '1942', '1935']],
  ['What is the square root of 144?', '12', ['14', '16', '11']],
  ['Which organ pumps blood through the body?', 'Heart', ['Liver', 'Lung', 'Kidney']],
  ['What is the capital of Australia?', 'Canberra', ['Sydney', 'Melbourne', 'Perth']],
  ['How many minutes are there in 2.5 hours?', '150', ['120', '140', '160']],
  ['Which instrument measures temperature?', 'Thermometer', ['Barometer', 'Altimeter', 'Hygrometer']],
  ['What is H2O commonly known as?', 'Water', ['Salt', 'Hydrogen peroxide', 'Oxygen']],
  ['Which continent is the Sahara Desert on?', 'Africa', ['Asia', 'Australia', 'South America']],
  ['How many players of one football team are on the field?', '11', ['9', '10', '12']],
  ['What force keeps us on the ground?', 'Gravity', ['Magnetism', 'Friction', 'Inertia']],
  ['Which is the smallest prime number?', '2', ['1', '3', '0']],
  ['What is the main language of Brazil?', 'Portuguese', ['Spanish', 'French', 'Italian']],
  ['Which metal is liquid at room temperature?', 'Mercury', ['Iron', 'Copper', 'Aluminium']],
  ['How many continents are there?', '7', ['5', '6', '8']],
  ['What do bees produce?', 'Honey', ['Milk', 'Silk', 'Wax candles']],
  ['Which bird is a symbol of peace?', 'Dove', ['Eagle', 'Owl', 'Peacock']],
  ['What is 15% of 200?', '30', ['20', '25', '35']],
  ['Which river flows through Egypt?', 'Nile', ['Amazon', 'Danube', 'Euphrates']],
];
function b16TriviaQuestion(index, rand) {
  const [q, answer, wrong] = b16TriviaBank[index % b16TriviaBank.length];
  const options = [answer, ...wrong];
  for (let i = options.length - 1; i > 0; i--) { const j = rand(i + 1); [options[i], options[j]] = [options[j], options[i]]; }
  return { question: q, answer, options };
}
function b16Rainfall(mm, areaM2, runoffPct) {
  const litres = mm * areaM2; // 1 mm over 1 m² = 1 litre
  const harvested = litres * (runoffPct == null ? 100 : runoffPct) / 100;
  return { litres, cubicMetres: litres / 1000, gallons: litres * 0.264172, harvestedLitres: harvested };
}
const b16PickVideoMime = (supported) => ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4']
  .find((m) => supported.includes(m)) || '';
const b16ConcatSamples = (parts) => {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Float32Array(total); let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
};
function b16EncodeWav(channels, sampleRate) {
  const nCh = channels.length, frames = channels[0].length;
  const bytes = 44 + frames * nCh * 2;
  const buf = new ArrayBuffer(bytes), view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF'); view.setUint32(4, bytes - 8, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, nCh, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * nCh * 2, true); view.setUint16(32, nCh * 2, true);
  view.setUint16(34, 16, true); writeStr(36, 'data'); view.setUint32(40, frames * nCh * 2, true);
  let off = 44;
  for (let i = 0; i < frames; i++) for (let c = 0; c < nCh; c++) {
    const s = Math.max(-1, Math.min(1, channels[c][i] || 0));
    view.setInt16(off, s < 0 ? s * 32768 : s * 32767, true); off += 2;
  }
  return new Uint8Array(buf);
}
const b16SpeedDuration = (durationSec, speed) => speed > 0 ? durationSec / speed : NaN;
function b16Resample(samples, speed) {
  if (!(speed > 0)) return new Float32Array(0);
  const outLen = Math.max(1, Math.floor(samples.length / speed));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * speed, lo = Math.floor(pos), hi = Math.min(samples.length - 1, lo + 1);
    out[i] = samples[lo] + (samples[hi] - samples[lo]) * (pos - lo);
  }
  return out;
}
const b16StepMs = (bpm) => bpm > 0 ? 60000 / bpm / 4 : NaN; // 16th notes
const b16Chords = {
  C: [-1, 3, 2, 0, 1, 0], D: [-1, -1, 0, 2, 3, 2], E: [0, 2, 2, 1, 0, 0],
  F: [1, 3, 3, 2, 1, 1], G: [3, 2, 0, 0, 0, 3], A: [-1, 0, 2, 2, 2, 0],
  Am: [-1, 0, 2, 2, 1, 0], Dm: [-1, -1, 0, 2, 3, 1], Em: [0, 2, 2, 0, 0, 0],
  G7: [3, 2, 0, 0, 0, 1], Cadd9: [-1, 3, 2, 0, 3, 3], Dsus4: [-1, -1, 0, 2, 3, 3],
};
const b16NoteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function b16ChordNotes(frets) {
  const openMidi = [40, 45, 50, 55, 59, 64]; // E A D G B e
  return frets.map((f, i) => f < 0 ? '×' : b16NoteNames[(openMidi[i] + f) % 12]);
}
const b16NoteFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
function b16FreqToNote(freq) {
  if (!(freq > 0)) return null;
  const midiFloat = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(midiFloat);
  return { midi, name: b16NoteNames[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1),
    cents: Math.round((midiFloat - midi) * 100), exactFreq: b16NoteFreq(midi) };
}
function b16Tempo(bpm) {
  if (!(bpm > 0)) return null;
  const beatMs = 60000 / bpm;
  return { beatMs, barMs: beatMs * 4, halfMs: beatMs / 2, quarterMs: beatMs,
    eighthMs: beatMs / 2, dottedEighthMs: beatMs * 0.75, sixteenthMs: beatMs / 4, hz: bpm / 60 };
}
function b16TapBpm(times) {
  if (!times || times.length < 2) return NaN;
  const span = times[times.length - 1] - times[0];
  return span > 0 ? (times.length - 1) * 60000 / span : NaN;
}
function b16VideoSize(videoMbps, audioKbps, minutes) {
  const totalMbps = videoMbps + (audioKbps || 0) / 1000;
  const megabytes = totalMbps * minutes * 60 / 8;
  return { megabytes, gigabytes: megabytes / 1000, perHourGB: totalMbps * 3600 / 8 / 1000 };
}
const b16SafeArea = (w, h, safeW, safeH) => ({ x: (w - safeW) / 2, y: (h - safeH) / 2, w: safeW, h: safeH });
function b16GstInvoice(items, intraState) {
  const lines = items.map((it) => {
    const taxable = it.qty * it.rate;
    const gst = taxable * (it.gstPct || 0) / 100;
    return { ...it, taxable, gst, cgst: intraState ? gst / 2 : 0, sgst: intraState ? gst / 2 : 0,
      igst: intraState ? 0 : gst, total: taxable + gst };
  });
  const taxable = lines.reduce((s, l) => s + l.taxable, 0);
  const gst = lines.reduce((s, l) => s + l.gst, 0);
  const grand = taxable + gst;
  return { lines, taxable, gst, cgst: intraState ? gst / 2 : 0, sgst: intraState ? gst / 2 : 0,
    igst: intraState ? 0 : gst, grandTotal: grand, roundedTotal: Math.round(grand),
    roundOff: Math.round(grand) - grand };
}
function b16LeaveLetter(f) {
  return ['To,', f.to || 'The Manager', f.org || '', '', 'Subject: Application for leave from ' + (f.from || '—') + ' to ' + (f.toDate || '—'), '',
    'Respected Sir/Madam,', '',
    'I, ' + (f.name || '—') + (f.role ? ', ' + f.role : '') + ', request leave from ' + (f.from || '—') + ' to ' + (f.toDate || '—') +
      (f.days ? ' (' + f.days + ' day(s))' : '') + ' due to ' + (f.reason || 'personal reasons') + '.',
    'I will complete my pending work before leaving and hand over anything urgent to my team. I will be reachable on ' + (f.contact || 'my usual number') + ' in case of an emergency.',
    '', 'Kindly grant me leave for the above period. I shall be grateful.', '',
    'Yours sincerely,', f.name || '—', f.contact || ''].filter((l) => l !== '').join('\n');
}
function b16ResignationLetter(f) {
  return ['To,', f.to || 'The Manager', f.org || '', '', 'Subject: Resignation from the position of ' + (f.role || '—'), '',
    'Respected Sir/Madam,', '',
    'I, ' + (f.name || '—') + ', am writing to resign from my position as ' + (f.role || '—') +
      (f.org ? ' at ' + f.org : '') + '. My last working day will be ' + (f.lastDay || '—') +
      (f.notice ? ', completing my notice period of ' + f.notice : '') + '.',
    'Thank you for the opportunities for professional and personal growth that you have provided me. I have enjoyed working with the team and appreciate the support I received.',
    'I will do everything I can to ensure a smooth handover of my responsibilities before my last day.',
    '', 'Yours sincerely,', f.name || '—', f.contact || ''].filter((l) => l !== '').join('\n');
}
// __PURE_END__

const b16Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any' });
const b16Text = (b, label, value, placeholder) => b5Field(b, label, { type: 'text', value: value || '', placeholder: placeholder || '' });
const b16Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };
const b16Area = (b, label, rows, placeholder, value) => {
  const t = el('textarea', { rows: String(rows || 6), placeholder: placeholder || '' });
  if (value) t.value = value;
  b.append(el('label', {}, label), t);
  return t;
};
const b16Rand = (max) => { const buf = new Uint32Array(1); crypto.getRandomValues(buf); return buf[0] % max; };
const b16HexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function b16DrawCover(ctx, img, w, h) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale, dh = img.height * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
function b16Gradient(ctx, w, h, from, to) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, from); g.addColorStop(1, to);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}
async function b16DecodeAudio(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  return { ctx, buffer };
}
const b16Channels = (buffer) => Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));

const BATCH16 = [
  { id: 'semester-planner', cat: 'Education', name: 'Semester Planner', desc: 'Plan semester weeks, subjects and weekly study hours.', page: 'semester-planner', run: (b) => {
      const start = b5Field(b, 'Semester start date', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      const weeks = b16Num(b, 'Number of teaching weeks', 16);
      const subjects = b16Area(b, 'Subjects, one per line: Subject | study hours per week', 6, 'Data Structures | 6', 'Data Structures | 6\nOperating Systems | 4\nMaths | 4\nComputer Networks | 3');
      const out = b8Out(b);
      const render = () => {
        const parsed = subjects.value.split(/\r?\n/).map((line) => {
          const p = line.split('|').map((x) => x.trim());
          return { name: p[0] || '', hours: num(p[1], 0) };
        }).filter((s) => s.name);
        const r = b16Semester(start.value, num(weeks.value), parsed);
        if (r.error) { out.textContent = r.error; return; }
        const lines = ['Semester: ' + r.start + ' to ' + r.end + ' (' + r.weeks + ' weeks)',
          'Planned study: ' + r.weeklyHours + ' hours/week · ' + r.totalHours + ' hours in the semester', ''];
        r.perSubject.forEach((s) => lines.push('• ' + s.name + ' — ' + s.weekly + ' h/week, ' + s.total + ' h total'));
        lines.push('', 'Tip: keep the last week for revision only, and move one subject earlier if exams start right after week ' + r.weeks + '.');
        out.textContent = lines.join('\n');
      };
      b6Listen([start, weeks, subjects], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('semester-plan.txt', () => out.textContent), out);
    } },
  { id: 'mm-to-inch-converter', cat: 'Calculators', name: 'MM to Inch Converter', desc: 'Convert millimetres to inches, cm and feet instantly.', page: 'mm-to-inch-converter', run: (b) => {
      const mm = b16Num(b, 'Millimetres (mm)', 25.4);
      const inch = b16Num(b, 'Or inches (in)', 1);
      const out = b8Out(b);
      const render = (fromMm) => {
        if (fromMm) inch.value = b6Fmt(b16MmToInch(num(mm.value)).inch, 4);
        else mm.value = b6Fmt(b16InchToMm(num(inch.value)), 2);
        const r = b16MmToInch(num(mm.value));
        out.textContent = b6Fmt(num(mm.value)) + ' mm = ' + b6Fmt(r.inch, 4) + ' inches\n= ' + b6Fmt(r.cm) + ' cm\n= ' + b6Fmt(r.feet, 4) + ' feet';
      };
      mm.addEventListener('input', () => render(true));
      inch.addEventListener('input', () => render(false));
      render(true); b.append(out);
    } },
  { id: 'yard-to-metre-converter', cat: 'Calculators', name: 'Yard to Metre Converter', desc: 'Convert yards to metres, feet and kilometres.', page: 'yard-to-metre-converter', run: (b) => {
      const yd = b16Num(b, 'Yards (yd)', 100);
      const m = b16Num(b, 'Or metres (m)', 91.44);
      const out = b8Out(b);
      const render = (fromYd) => {
        if (fromYd) m.value = b6Fmt(b16YardToMetre(num(yd.value)).metre, 3);
        else yd.value = b6Fmt(b16MetreToYard(num(m.value)), 3);
        const r = b16YardToMetre(num(yd.value));
        out.textContent = b6Fmt(num(yd.value)) + ' yards = ' + b6Fmt(r.metre, 3) + ' metres\n= ' + b6Fmt(r.feet) + ' feet\n= ' + b6Fmt(r.km, 4) + ' km';
      };
      yd.addEventListener('input', () => render(true));
      m.addEventListener('input', () => render(false));
      render(true); b.append(out);
    } },
  { id: 'stone-to-kg-converter', cat: 'Calculators', name: 'Stone to KG Converter', desc: 'Convert stones to kilograms and pounds, and back.', page: 'stone-to-kg-converter', run: (b) => {
      const st = b16Num(b, 'Stone (st)', 10);
      const kg = b16Num(b, 'Or kilograms (kg)', 63.5);
      const out = b8Out(b);
      const render = (fromSt) => {
        if (fromSt) kg.value = b6Fmt(b16StoneToKg(num(st.value)).kg, 2);
        else st.value = b6Fmt(b16KgToStone(num(kg.value)).stoneDecimal, 3);
        const r = b16StoneToKg(num(st.value));
        const back = b16KgToStone(num(kg.value));
        out.textContent = b6Fmt(num(st.value)) + ' stone = ' + b6Fmt(r.kg, 2) + ' kg = ' + b6Fmt(r.lb, 1) + ' lb\n' +
          b6Fmt(num(kg.value)) + ' kg = ' + back.stone + ' stone ' + b6Fmt(back.lbRemainder, 1) + ' lb';
      };
      st.addEventListener('input', () => render(true));
      kg.addEventListener('input', () => render(false));
      render(true); b.append(out);
    } },
  { id: 'kelvin-converter', cat: 'Calculators', name: 'Kelvin Converter', desc: 'Convert Kelvin to Celsius and Fahrenheit, and back.', page: 'kelvin-converter', run: (b) => {
      const k = b16Num(b, 'Kelvin (K)', 300);
      const c = b16Num(b, 'Or Celsius (°C)', 26.85);
      const out = b8Out(b);
      const render = (fromK) => {
        if (fromK) c.value = b6Fmt(b16Kelvin(num(k.value)).celsius, 2);
        else k.value = b6Fmt(b16CelsiusToKelvin(num(c.value)), 2);
        const r = b16Kelvin(num(k.value));
        out.textContent = b6Fmt(num(k.value)) + ' K = ' + b6Fmt(r.celsius, 2) + ' °C = ' + b6Fmt(r.fahrenheit, 2) + ' °F' +
          (num(k.value) < 0 ? '\nNote: temperatures below 0 K do not exist.' : '');
      };
      k.addEventListener('input', () => render(true));
      c.addEventListener('input', () => render(false));
      render(true); b.append(out);
    } },
  { id: 'lux-calculator', cat: 'Calculators', name: 'Lux Calculator', desc: 'Light level in lux from lumens and room area.', page: 'lux-calculator', run: (b) => {
      const lumens = b16Num(b, 'Total light output (lumens)', 4000);
      const area = b16Num(b, 'Room area (m²)', 12);
      const target = b16Num(b, 'Target brightness (lux)', 300);
      b16Calc(b, [lumens, area, target], (out) => {
        const r = b16Lux(num(lumens.value), num(area.value), num(target.value));
        out.textContent = 'Brightness: ' + b6Fmt(r.lux, 0) + ' lux (' + b6Fmt(r.footCandles, 1) + ' foot-candles)\n' +
          'For ' + b6Fmt(num(target.value), 0) + ' lux in this room you need about ' + b6Fmt(r.lumensNeeded, 0) + ' lumens in total.\n' +
          'Guide: living room 100–300 lux, kitchen/study 300–500 lux, detailed work 500–1,000 lux. Real results vary with wall colour and fitting losses.';
      });
    } },
  { id: 'decibel-calculator', cat: 'Calculators', name: 'Decibel Calculator', desc: 'dB from power or voltage ratio; add noise levels.', page: 'decibel-calculator', run: (b) => {
      const power = b16Num(b, 'Power ratio (P2 ÷ P1)', 10);
      const voltage = b16Num(b, 'Voltage ratio (V2 ÷ V1)', 2);
      const levels = b16Text(b, 'Add sound levels (dB, comma separated)', '80, 80', '80, 80');
      b16Calc(b, [power, voltage, levels], (out) => {
        const r = b16Decibel(num(power.value), num(voltage.value));
        const parsed = levels.value.split(/[,\s]+/).map((x) => parseFloat(x)).filter((x) => isFinite(x));
        out.textContent = 'Power ratio → ' + b6Fmt(r.powerDb, 2) + ' dB\nVoltage ratio → ' + b6Fmt(r.voltageDb, 2) + ' dB' +
          (parsed.length ? '\nCombined level of ' + parsed.join(' + ') + ' dB = ' + b6Fmt(b16AddDb(parsed), 2) + ' dB' : '') +
          '\nRemember: doubling power adds about 3 dB; two equal 80 dB sources make about 83 dB, not 160 dB.';
      });
    } },
  { id: 'depth-of-field-calculator', cat: 'Creator', name: 'Depth of Field Calculator', desc: 'Near, far and hyperfocal distance for your lens.', page: 'depth-of-field-calculator', run: (b) => {
      const focal = b16Num(b, 'Focal length (mm)', 50);
      const fnum = b16Num(b, 'Aperture (f-number)', 2.8);
      const dist = b16Num(b, 'Focus distance (metres)', 3);
      const sensor = b5Select(b, 'Sensor', [['0.029', 'Full frame'], ['0.019', 'APS-C (Canon)'], ['0.020', 'APS-C (Nikon/Sony)'], ['0.015', 'Micro Four Thirds'], ['0.005', 'Phone (approx.)']], '0.029');
      b16Calc(b, [focal, fnum, dist, sensor], (out) => {
        const r = b16Dof(num(focal.value), num(fnum.value), num(dist.value), num(sensor.value));
        if (r.error) { out.textContent = r.error; return; }
        const fmtM = (v) => v === Infinity ? 'infinity' : b6Fmt(v, 2) + ' m';
        out.textContent = 'Sharp from ' + fmtM(r.nearM) + ' to ' + fmtM(r.farM) + ' (depth ' + fmtM(r.totalM) + ')\n' +
          'Hyperfocal distance: ' + fmtM(r.hyperfocalM) + ' — focus there and everything from half that distance to infinity is acceptably sharp.';
      });
    } },
  { id: 'random-word-generator', cat: 'Text', name: 'Random Word Generator', desc: 'Random words for games, prompts and brainstorming.', page: 'random-word-generator', run: (b) => {
      const cat = b5Select(b, 'Category', [['ideas', 'Ideas & stories'], ['nature', 'Nature'], ['everyday', 'Everyday things']], 'ideas');
      const count = b16Num(b, 'How many words', 10);
      const out = b8Out(b);
      const gen = () => { out.textContent = b16PickWords(cat.value, Math.max(1, Math.min(30, Math.round(num(count.value, 10)))), b16Rand).join(', '); };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate words'), copyBtn(() => out.textContent), out);
      gen();
    } },
  { id: 'baby-name-generator', cat: 'Text', name: 'Baby Name Generator', desc: 'Baby name ideas with meanings, filter by letter.', page: 'baby-name-generator', run: (b) => {
      const gender = b5Select(b, 'Names for', [['girl', 'Girl'], ['boy', 'Boy'], ['unisex', 'Unisex']], 'girl');
      const letter = b16Text(b, 'Starting letter (optional)', '', 'e.g. A');
      const out = b8Out(b);
      const gen = () => {
        const names = b16BabyNames(gender.value, letter.value.trim().slice(0, 1), b16Rand, 10);
        out.textContent = names.length ? names.map(([n, m]) => n + ' — ' + m).join('\n')
          : 'No names in our list start with that letter. Try another letter or clear the filter.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate names'), copyBtn(() => out.textContent), out);
      gen();
    } },
  { id: 'pet-name-generator', cat: 'Text', name: 'Pet Name Generator', desc: 'Name ideas for dogs, cats, birds and fish.', page: 'pet-name-generator', run: (b) => {
      const type = b5Select(b, 'Pet', [['dog', 'Dog'], ['cat', 'Cat'], ['bird', 'Bird'], ['fish', 'Fish']], 'dog');
      const letter = b16Text(b, 'Starting letter (optional)', '', 'e.g. B');
      const out = b8Out(b);
      const gen = () => {
        const names = b16PetNames(type.value, letter.value.trim().slice(0, 1), b16Rand, 12);
        out.textContent = names.length ? names.join(', ') : 'No names in our list start with that letter. Try another letter or clear the filter.';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate names'), copyBtn(() => out.textContent), out);
      gen();
    } },
  { id: 'team-name-generator', cat: 'Text', name: 'Team Name Generator', desc: 'Team names for sports, quizzes and office groups.', page: 'team-name-generator', run: (b) => {
      const keyword = b16Text(b, 'Your word (place, company or mascot)', '', 'e.g. Jaipur');
      const style = b5Select(b, 'Style', [['fierce', 'Fierce / sports'], ['fun', 'Funny'], ['professional', 'Professional']], 'fierce');
      const out = b8Out(b);
      const gen = () => { out.textContent = b16TeamNames(keyword.value, style.value, b16Rand, 12).join('\n'); };
      b.append(el('button', { class: 'primary', type: 'button', onclick: gen }, 'Generate names'), copyBtn(() => out.textContent), out);
      gen();
    } },
  { id: 'duplicate-file-finder', cat: 'Files', name: 'Duplicate File Finder', desc: 'Find exact duplicate files by content hash, locally.', page: 'duplicate-file-finder', run: (b) => {
      const file = el('input', { type: 'file', multiple: 'multiple' });
      const out = el('output', {}, 'Pick several files. Each file is hashed (SHA-256) on your device — nothing is uploaded, and nothing is deleted for you.');
      b.append(el('label', {}, 'Files to check'), file,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const files = [...file.files];
          if (files.length < 2) { out.textContent = 'Pick at least two files to compare.'; return; }
          out.textContent = 'Hashing ' + files.length + ' files…';
          const hashed = [];
          for (const f of files) {
            const digest = await crypto.subtle.digest('SHA-256', await f.arrayBuffer());
            hashed.push({ name: f.name, size: f.size, hash: [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('') });
          }
          const r = b16GroupDuplicates(hashed);
          if (!r.groups.length) { out.textContent = 'No exact duplicates found among ' + files.length + ' files. Files that merely look similar will not match — only identical content does.'; return; }
          const lines = [r.duplicateFiles + ' duplicate file(s) wasting ' + (r.wastedBytes / 1024).toFixed(1) + ' KB:', ''];
          r.groups.forEach((g, i) => {
            lines.push('Group ' + (i + 1) + ' (' + (g.size / 1024).toFixed(1) + ' KB each):');
            g.files.forEach((f) => lines.push('  • ' + f.name));
          });
          lines.push('', 'Delete the extra copies yourself after checking — this tool never deletes anything.');
          out.textContent = lines.join('\n');
        } }, 'Find duplicates'), out);
    } },
  { id: 'photo-frame-maker', cat: 'Images', name: 'Photo Frame Maker', desc: 'Add a classic, black, gold or white frame to a photo.', page: 'photo-frame-maker', run: (b) => {
      const file = b5ImageInput(b);
      const style = b5Select(b, 'Frame style', [['white', 'White gallery frame'], ['black', 'Black frame'], ['gold', 'Gold frame'], ['wood', 'Wood-tone frame']], 'white');
      const thickness = b5Field(b, 'Frame thickness', { type: 'range', min: '2', max: '20', value: '8' });
      const caption = b16Text(b, 'Caption (optional)', '', 'e.g. Goa, December 2026');
      const out = el('output', {}, 'Pick a photo, choose a frame, then download the framed image.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      const colors = { white: '#ffffff', black: '#1a1a1a', gold: '#c9a227', wood: '#8a5a33' };
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(file, out); if (!got) return;
        const { bmp } = got;
        const layout = b16FrameLayout(bmp.width, bmp.height, num(thickness.value));
        const captionH = caption.value.trim() ? Math.round(bmp.height * 0.09) : 0;
        const canvas = b5Canvas(bmp.width, bmp.height + captionH), ctx = canvas.getContext('2d');
        ctx.fillStyle = colors[style.value]; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bmp, layout.inner.x, layout.inner.y, layout.inner.w, layout.inner.h);
        if (style.value === 'gold') { ctx.strokeStyle = '#8a6d14'; ctx.lineWidth = Math.max(2, layout.frame / 8); ctx.strokeRect(layout.inner.x, layout.inner.y, layout.inner.w, layout.inner.h); }
        if (captionH) {
          ctx.fillStyle = style.value === 'black' ? '#ffffff' : '#222222';
          ctx.font = '600 ' + Math.round(captionH * 0.45) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(caption.value.trim(), canvas.width / 2, bmp.height + captionH / 2);
        }
        canvas.toBlob((blob) => {
          download(blob, 'framed-photo.jpg');
          img.src = URL.createObjectURL(blob);
          out.textContent = 'Done: ' + canvas.width + '×' + canvas.height + 'px framed photo downloaded.';
        }, 'image/jpeg', 0.92);
      } }, 'Add frame & download'), out, img);
    } },
  { id: 'background-color-changer', cat: 'Images', name: 'Background Color Changer', desc: 'Replace a plain photo background with any colour.', page: 'background-color-changer', run: (b) => {
      const file = b5ImageInput(b);
      const toColor = b5Field(b, 'New background colour', { type: 'color', value: '#dbeafe' });
      const tolerance = b5Field(b, 'Tolerance (higher replaces more)', { type: 'range', min: '10', max: '180', value: '60' });
      const out = el('output', {}, 'Works best when the original background is one plain colour (white wall, studio backdrop). The background colour is sampled from the top-left corner of your photo.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const got = await b5Bitmap(file, out); if (!got) return;
        const { bmp } = got;
        const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
        const canvas = b5Canvas(w, h), ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h), d = imageData.data;
        const from = [d[0], d[1], d[2]], to = b16HexToRgb(toColor.value), tol = num(tolerance.value);
        for (let i = 0; i < d.length; i += 4) {
          const blended = b16BgBlend([d[i], d[i + 1], d[i + 2]], from, to, tol);
          d[i] = blended[0]; d[i + 1] = blended[1]; d[i + 2] = blended[2];
        }
        ctx.putImageData(imageData, 0, 0);
        canvas.toBlob((blob) => {
          download(blob, 'new-background.jpg');
          img.src = URL.createObjectURL(blob);
          out.textContent = 'Done. If edges look rough, lower the tolerance; if patches of old background remain, raise it. Busy backgrounds will not separate cleanly with this simple method.';
        }, 'image/jpeg', 0.92);
      } }, 'Change background & download'), out, img);
    } },
  { id: 'trivia-quiz', cat: 'Games', name: 'Trivia Quiz', desc: 'Ten general-knowledge questions with instant scoring.', page: 'trivia-quiz', run: (b) => {
      const out = el('output', {}, 'Ten questions, four options each. Press start when ready.');
      const optionsBox = el('div', { class: 'row' });
      let order = [], idx = 0, score = 0;
      const showQuestion = () => {
        if (idx >= order.length) {
          out.textContent = 'Quiz finished! You scored ' + score + ' out of ' + order.length + '.' +
            (score === order.length ? ' Perfect score.' : score >= 7 ? ' Great general knowledge.' : ' Press start to play again with new questions.');
          optionsBox.textContent = '';
          return;
        }
        const q = b16TriviaQuestion(order[idx], b16Rand);
        out.textContent = 'Question ' + (idx + 1) + ' of ' + order.length + ' · Score ' + score + '\n' + q.question;
        optionsBox.textContent = '';
        for (const opt of q.options) {
          optionsBox.append(el('button', { type: 'button', onclick: () => {
            if (opt === q.answer) score++;
            else out.textContent = 'Not quite — the answer was ' + q.answer + '.';
            idx++;
            setTimeout(showQuestion, opt === q.answer ? 150 : 1100);
          } }, opt));
        }
      };
      const startBtn = el('button', { class: 'primary', type: 'button', onclick: () => {
        order = [...b16TriviaBank.keys()];
        for (let i = order.length - 1; i > 0; i--) { const j = b16Rand(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
        order = order.slice(0, 10); idx = 0; score = 0;
        showQuestion();
      } }, 'Start quiz');
      b.append(startBtn, out, optionsBox);
    } },
  { id: 'rainfall-calculator', cat: 'Calculators', name: 'Rainfall Calculator', desc: 'Litres of rain on your roof or plot, for harvesting.', page: 'rainfall-calculator', run: (b) => {
      const mm = b16Num(b, 'Rainfall (mm)', 50);
      const area = b16Num(b, 'Roof / plot area (m²)', 100);
      const runoff = b16Num(b, 'Collection efficiency (%)', 80);
      b16Calc(b, [mm, area, runoff], (out) => {
        const r = b16Rainfall(num(mm.value), num(area.value), num(runoff.value));
        out.textContent = 'Rain falling on the area: ' + b6Fmt(r.litres, 0) + ' litres (' + b6Fmt(r.cubicMetres, 2) + ' m³, ' + b6Fmt(r.gallons, 0) + ' gallons)\n' +
          'Realistically harvestable at ' + b6Fmt(num(runoff.value), 0) + '% efficiency: about ' + b6Fmt(r.harvestedLitres, 0) + ' litres.\n' +
          'Rule of thumb: 1 mm of rain on 1 m² is exactly 1 litre.';
      });
    } },
  { id: 'screen-recorder', cat: 'Creator', name: 'Screen Recorder', desc: 'Record your screen locally and download the video.', page: 'screen-recorder', run: (b) => {
      const out = el('output', {}, 'Your browser will ask which screen, window or tab to share. The recording stays on your device — nothing is uploaded. Only record people with their permission.');
      const video = el('video', { controls: 'controls' }); video.style.maxWidth = '100%';
      let recorder = null, stream = null, chunks = [], startedAt = 0, timer = null;
      const startBtn = el('button', { class: 'primary', type: 'button', onclick: async () => {
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } catch (e) { out.textContent = 'Screen sharing was cancelled or is not supported in this browser.'; return; }
        const supported = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4']
          .filter((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
        const mime = b16PickVideoMime(supported);
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        chunks = [];
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = () => {
          clearInterval(timer);
          stream.getTracks().forEach((t) => t.stop());
          const type = recorder.mimeType || 'video/webm';
          const blob = new Blob(chunks, { type });
          video.src = URL.createObjectURL(blob);
          const ext = type.includes('mp4') ? 'mp4' : 'webm';
          out.textContent = 'Recorded ' + Math.round((Date.now() - startedAt) / 1000) + ' seconds (' + (blob.size / 1048576).toFixed(1) + ' MB). Preview below or download it.';
          b.append(el('button', { type: 'button', onclick: () => download(blob, 'screen-recording.' + ext) }, 'Download recording'));
        };
        stream.getVideoTracks()[0].addEventListener('ended', () => { if (recorder.state === 'recording') recorder.stop(); });
        recorder.start();
        startedAt = Date.now();
        out.textContent = 'Recording… 0s — press Stop when finished.';
        timer = setInterval(() => { out.textContent = 'Recording… ' + Math.round((Date.now() - startedAt) / 1000) + 's'; }, 500);
      } }, '● Start recording');
      const stopBtn = el('button', { type: 'button', onclick: () => { if (recorder && recorder.state === 'recording') recorder.stop(); } }, '■ Stop');
      b.append(startBtn, stopBtn, out, video);
    } },
  { id: 'audio-joiner', cat: 'Creator', name: 'Audio Joiner', desc: 'Join audio files into one WAV, in your browser.', page: 'audio-joiner', run: (b) => {
      const file = el('input', { type: 'file', accept: 'audio/*', multiple: 'multiple' });
      const out = el('output', {}, 'Pick two or more audio files; they are joined in the order shown by your file picker and downloaded as one WAV file.');
      b.append(el('label', {}, 'Audio files (in joining order)'), file,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const files = [...file.files];
          if (files.length < 2) { out.textContent = 'Pick at least two audio files to join.'; return; }
          out.textContent = 'Joining ' + files.length + ' files…';
          try {
            const decoded = [];
            for (const f of files) decoded.push((await b16DecodeAudio(f)).buffer);
            const channels = Math.max(...decoded.map((d) => d.numberOfChannels));
            const sampleRate = decoded[0].sampleRate;
            const joined = [];
            for (let c = 0; c < channels; c++) {
              joined.push(b16ConcatSamples(decoded.map((d) =>
                d.getChannelData(Math.min(c, d.numberOfChannels - 1)))));
            }
            const wav = b16EncodeWav(joined, sampleRate);
            const seconds = joined[0].length / sampleRate;
            download(new Blob([wav], { type: 'audio/wav' }), 'joined-audio.wav');
            out.textContent = 'Done: ' + files.length + ' files joined into ' + seconds.toFixed(1) + ' seconds of audio (' + (wav.length / 1048576).toFixed(1) + ' MB WAV). WAV is uncompressed, so the file is larger than MP3.';
          } catch (e) { out.textContent = 'Could not read one of those files: ' + e.message; }
        } }, 'Join & download WAV'), out);
    } },
  { id: 'audio-speed-changer', cat: 'Creator', name: 'Audio Speed Changer', desc: 'Speed up or slow down audio and download as WAV.', page: 'audio-speed-changer', run: (b) => {
      const file = el('input', { type: 'file', accept: 'audio/*' });
      const speed = b5Select(b, 'New speed', [['0.5', '0.5× (half speed)'], ['0.75', '0.75×'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2× (double speed)']], '1.5');
      const out = el('output', {}, 'Pick an audio file and a speed. Note: changing speed this way also changes pitch — faster sounds higher, slower sounds deeper.');
      b.append(el('label', {}, 'Audio file'), file,
        el('button', { class: 'primary', type: 'button', onclick: async () => {
          const f = file.files[0];
          if (!f) { out.textContent = 'Please pick an audio file first.'; return; }
          out.textContent = 'Processing…';
          try {
            const { buffer } = await b16DecodeAudio(f);
            const factor = num(speed.value, 1);
            const channels = b16Channels(buffer).map((ch) => b16Resample(ch, factor));
            const wav = b16EncodeWav(channels, buffer.sampleRate);
            download(new Blob([wav], { type: 'audio/wav' }), 'audio-' + factor + 'x.wav');
            out.textContent = 'Done: ' + buffer.duration.toFixed(1) + 's → ' + b16SpeedDuration(buffer.duration, factor).toFixed(1) + 's at ' + factor + '× speed.';
          } catch (e) { out.textContent = 'Could not read that file: ' + e.message; }
        } }, 'Change speed & download'), out);
    } },
  { id: 'drum-machine', cat: 'Creator', name: 'Drum Machine', desc: '16-step drum sequencer with kick, snare, hat, clap.', page: 'drum-machine', run: (b) => {
      const rows = [['Kick', [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0]],
        ['Snare', [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0]],
        ['Hi-hat', [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0]],
        ['Clap', [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,1,0]]];
      const bpm = b16Num(b, 'Tempo (BPM)', 120);
      const out = el('output', {}, 'Tap steps to toggle them, then press play. Sounds are synthesised live in your browser.');
      let ctx = null, timer = null, step = 0;
      const gridBox = el('div', {});
      const buttons = rows.map(([name, pattern]) => {
        const rowEl = el('div', { class: 'row' });
        rowEl.append(el('span', {}, name + ' '));
        const btns = pattern.map((on, i) => {
          const btn = el('button', { type: 'button', 'aria-pressed': String(!!on) }, on ? '●' : '○');
          btn.onclick = () => { pattern[i] = pattern[i] ? 0 : 1; btn.textContent = pattern[i] ? '●' : '○'; btn.setAttribute('aria-pressed', String(!!pattern[i])); };
          rowEl.append(btn);
          return btn;
        });
        gridBox.append(rowEl);
        return btns;
      });
      const playSound = (kind, t) => {
        const gain = ctx.createGain(); gain.connect(ctx.destination);
        if (kind === 0) { // kick
          const osc = ctx.createOscillator(); osc.type = 'sine';
          osc.frequency.setValueAtTime(150, t); osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
          gain.gain.setValueAtTime(0.9, t); gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
          osc.connect(gain); osc.start(t); osc.stop(t + 0.26);
        } else { // noise-based snare / hat / clap
          const len = Math.floor(ctx.sampleRate * (kind === 2 ? 0.05 : 0.18));
          const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
          const data = buffer.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
          const src = ctx.createBufferSource(); src.buffer = buffer;
          const filter = ctx.createBiquadFilter();
          filter.type = kind === 2 ? 'highpass' : 'bandpass';
          filter.frequency.value = kind === 2 ? 7000 : kind === 3 ? 1200 : 1800;
          gain.gain.value = kind === 2 ? 0.25 : 0.5;
          src.connect(filter); filter.connect(gain); src.start(t);
        }
      };
      const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
      const playBtn = el('button', { class: 'primary', type: 'button', onclick: () => {
        stop();
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        step = 0;
        const tick = () => {
          rows.forEach(([, pattern], r) => { if (pattern[step]) playSound(r, ctx.currentTime); });
          step = (step + 1) % 16;
        };
        tick();
        timer = setInterval(tick, b16StepMs(Math.max(40, Math.min(240, num(bpm.value, 120)))));
        out.textContent = 'Playing at ' + num(bpm.value, 120) + ' BPM. Edit steps while it plays, or press stop.';
      } }, '▶ Play');
      const stopBtn = el('button', { type: 'button', onclick: () => { stop(); out.textContent = 'Stopped.'; } }, '■ Stop');
      const clearBtn = el('button', { type: 'button', onclick: () => {
        rows.forEach(([, pattern], r) => pattern.forEach((_, i) => { pattern[i] = 0; buttons[r][i].textContent = '○'; }));
      } }, 'Clear pattern');
      b.append(gridBox, playBtn, stopBtn, clearBtn, out);
    } },
  { id: 'guitar-chord-chart', cat: 'Creator', name: 'Guitar Chord Chart', desc: 'Finger diagrams and notes for common guitar chords.', page: 'guitar-chord-chart', run: (b) => {
      const chord = b5Select(b, 'Chord', Object.keys(b16Chords).map((c) => [c, c]), 'G');
      const out = b8Out(b);
      const canvas = b5Canvas(360, 360);
      const draw = () => {
        const frets = b16Chords[chord.value];
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 360, 360);
        ctx.strokeStyle = '#333333'; ctx.lineWidth = 2;
        const x0 = 60, y0 = 70, dx = 48, dy = 48;
        for (let s = 0; s < 6; s++) { ctx.beginPath(); ctx.moveTo(x0 + s * dx, y0); ctx.lineTo(x0 + s * dx, y0 + 5 * dy); ctx.stroke(); }
        for (let f = 0; f <= 5; f++) { ctx.beginPath(); ctx.moveTo(x0, y0 + f * dy); ctx.lineTo(x0 + 5 * dx, y0 + f * dy); ctx.stroke(); }
        ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 5 * dx, y0); ctx.stroke(); // nut
        ctx.fillStyle = '#0f5257'; ctx.font = '700 34px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(chord.value, 180, 42);
        ctx.font = '600 24px system-ui, sans-serif';
        frets.forEach((f, s) => {
          const x = x0 + s * dx;
          if (f < 0) { ctx.fillStyle = '#b91c1c'; ctx.fillText('×', x, y0 - 12); }
          else if (f === 0) { ctx.fillStyle = '#0f5257'; ctx.fillText('○', x, y0 - 12); }
          else {
            ctx.fillStyle = '#0f5257';
            ctx.beginPath(); ctx.arc(x, y0 + (f - 0.5) * dy, 16, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffffff'; ctx.font = '700 18px system-ui, sans-serif';
            ctx.fillText(String(f), x, y0 + (f - 0.5) * dy + 6);
            ctx.font = '600 24px system-ui, sans-serif';
          }
        });
        const labels = ['E', 'A', 'D', 'G', 'B', 'e'];
        ctx.fillStyle = '#333333'; ctx.font = '600 20px system-ui, sans-serif';
        labels.forEach((label, s) => ctx.fillText(label, x0 + s * dx, y0 + 5 * dy + 34));
        out.textContent = chord.value + ' chord — strings E A D G B e: ' +
          frets.map((f) => f < 0 ? '×' : String(f)).join(' ') +
          '\nNotes played: ' + b16ChordNotes(frets).join(' ') +
          '\nNumbers on dots are frets; ○ = open string, × = do not play.';
      };
      chord.addEventListener('change', draw);
      b.append(canvas, out);
      draw();
    } },
  { id: 'note-frequency-calculator', cat: 'Creator', name: 'Note Frequency Calculator', desc: 'Frequency of any note, and nearest note for a Hz.', page: 'note-frequency-calculator', run: (b) => {
      const note = b5Select(b, 'Note', b16NoteNames.map((n, i) => [String(60 + i), n + '4']), '69');
      const freq = b16Num(b, 'Or frequency (Hz)', 440);
      const out = b8Out(b);
      const renderNote = () => {
        const midi = num(note.value, 69);
        const f = b16NoteFreq(midi);
        out.textContent = b16NoteNames[midi % 12] + '4 = ' + b6Fmt(f, 2) + ' Hz\nOne octave up: ' + b6Fmt(f * 2, 2) + ' Hz · one octave down: ' + b6Fmt(f / 2, 2) + ' Hz';
      };
      const renderFreq = () => {
        const r = b16FreqToNote(num(freq.value));
        out.textContent = r ? b6Fmt(num(freq.value), 2) + ' Hz is closest to ' + r.name + ' (' + b6Fmt(r.exactFreq, 2) + ' Hz), ' +
          (r.cents === 0 ? 'exactly in tune.' : Math.abs(r.cents) + ' cents ' + (r.cents > 0 ? 'sharp.' : 'flat.'))
          : 'Enter a frequency above zero.';
      };
      note.addEventListener('change', renderNote);
      freq.addEventListener('input', renderFreq);
      renderNote(); b.append(out);
    } },
  { id: 'tempo-calculator', cat: 'Creator', name: 'Tempo Calculator', desc: 'BPM to delay times, plus tap-tempo measuring.', page: 'tempo-calculator', run: (b) => {
      const bpm = b16Num(b, 'Tempo (BPM)', 120);
      const out = b8Out(b);
      const render = () => {
        const r = b16Tempo(num(bpm.value));
        out.textContent = r ? 'One beat: ' + b6Fmt(r.beatMs, 0) + ' ms · one 4/4 bar: ' + b6Fmt(r.barMs, 0) + ' ms\n' +
          'Delay times — quarter: ' + b6Fmt(r.quarterMs, 0) + ' ms, dotted eighth: ' + b6Fmt(r.dottedEighthMs, 0) +
          ' ms, eighth: ' + b6Fmt(r.eighthMs, 0) + ' ms, sixteenth: ' + b6Fmt(r.sixteenthMs, 0) + ' ms'
          : 'Enter a tempo above zero.';
      };
      bpm.addEventListener('input', render); render();
      let taps = [];
      const tapBtn = el('button', { class: 'primary', type: 'button', onclick: () => {
        const now = Date.now();
        if (taps.length && now - taps[taps.length - 1] > 2500) taps = [];
        taps.push(now);
        if (taps.length > 8) taps = taps.slice(-8);
        const measured = b16TapBpm(taps);
        if (isFinite(measured)) { bpm.value = String(Math.round(measured)); render(); }
        out.textContent += '\nTap tempo: ' + taps.length + ' tap(s)' + (isFinite(measured) ? ' → ' + Math.round(measured) + ' BPM' : ' — keep tapping in time.');
      } }, 'Tap tempo');
      b.append(tapBtn, out);
    } },
  { id: 'video-file-size-calculator', cat: 'Creator', name: 'Video File Size Calculator', desc: 'File size from bitrate and duration, before you export.', page: 'video-file-size-calculator', run: (b) => {
      const bitrate = b16Num(b, 'Video bitrate (Mbps)', 16);
      const audio = b16Num(b, 'Audio bitrate (kbps)', 192);
      const minutes = b16Num(b, 'Duration (minutes)', 10);
      b16Calc(b, [bitrate, audio, minutes], (out) => {
        const r = b16VideoSize(num(bitrate.value), num(audio.value), num(minutes.value));
        out.textContent = 'Estimated file size: ' + b6Fmt(r.megabytes, 0) + ' MB (' + b6Fmt(r.gigabytes, 2) + ' GB)\n' +
          'That is about ' + b6Fmt(r.perHourGB, 2) + ' GB per hour at these settings.\n' +
          'Guide: 1080p uploads often use 8–16 Mbps, 4K 35–68 Mbps. Actual exports vary with variable bitrate.';
      });
    } },
  { id: 'youtube-banner-maker', cat: 'Creator', name: 'YouTube Banner Maker', desc: '2560×1440 channel banner with safe-area text.', page: 'youtube-banner-maker', run: (b) => {
      const file = b5ImageInput(b, 'Background photo (optional)');
      const title = b16Text(b, 'Channel name', 'Your Channel', 'Your Channel');
      const subtitle = b16Text(b, 'Tagline', 'New videos every week', 'New videos every week');
      const from = b5Field(b, 'Gradient start', { type: 'color', value: '#0f5257' });
      const to = b5Field(b, 'Gradient end', { type: 'color', value: '#123a6d' });
      const out = el('output', {}, 'Exports at 2560×1440. Your text is kept inside the 1235×338 safe area that shows on every device.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const canvas = b5Canvas(2560, 1440), ctx = canvas.getContext('2d');
        b16Gradient(ctx, 2560, 1440, from.value, to.value);
        if (file.files[0]) {
          const bmp = await createImageBitmap(file.files[0]);
          b16DrawCover(ctx, bmp, 2560, 1440);
          ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, 2560, 1440);
        }
        const safe = b16SafeArea(2560, 1440, 1235, 338);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
        ctx.font = '800 130px system-ui, sans-serif';
        ctx.fillText(title.value || 'Your Channel', 1280, safe.y + 150, safe.w - 40);
        ctx.font = '500 56px system-ui, sans-serif';
        ctx.fillText(subtitle.value || '', 1280, safe.y + 245, safe.w - 40);
        canvas.toBlob((blob) => {
          download(blob, 'youtube-banner.png');
          img.src = URL.createObjectURL(blob);
          out.textContent = 'Done: 2560×1440 banner downloaded. Upload it in YouTube Studio under Customisation → Branding.';
        }, 'image/png');
      } }, 'Make banner & download'), out, img);
    } },
  { id: 'instagram-post-maker', cat: 'Creator', name: 'Instagram Post Maker', desc: '1080×1080 post image with headline and photo.', page: 'instagram-post-maker', run: (b) => {
      const file = b5ImageInput(b, 'Photo (optional)');
      const headline = b16Text(b, 'Headline', 'Your headline here', 'Your headline here');
      const sub = b16Text(b, 'Sub-text', '@yourhandle', '@yourhandle');
      const from = b5Field(b, 'Gradient start', { type: 'color', value: '#833ab4' });
      const to = b5Field(b, 'Gradient end', { type: 'color', value: '#fd1d1d' });
      const out = el('output', {}, 'Exports a square 1080×1080 PNG, the standard Instagram feed size.');
      const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const canvas = b5Canvas(1080, 1080), ctx = canvas.getContext('2d');
        b16Gradient(ctx, 1080, 1080, from.value, to.value);
        if (file.files[0]) {
          const bmp = await createImageBitmap(file.files[0]);
          b16DrawCover(ctx, bmp, 1080, 1080);
          ctx.fillStyle = 'rgba(0,0,0,0.40)'; ctx.fillRect(0, 0, 1080, 1080);
        }
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
        const words = (headline.value || '').split(/\s+/).filter(Boolean);
        const lines = []; let line = '';
        ctx.font = '800 84px system-ui, sans-serif';
        for (const w of words) {
          const test = line ? line + ' ' + w : w;
          if (ctx.measureText(test).width > 900 && line) { lines.push(line); line = w; } else line = test;
        }
        if (line) lines.push(line);
        const startY = 540 - (lines.length - 1) * 52;
        lines.forEach((l, i) => ctx.fillText(l, 540, startY + i * 104));
        ctx.font = '500 44px system-ui, sans-serif';
        ctx.fillText(sub.value || '', 540, 980);
        canvas.toBlob((blob) => {
          download(blob, 'instagram-post.png');
          img.src = URL.createObjectURL(blob);
          out.textContent = 'Done: 1080×1080 post downloaded.';
        }, 'image/png');
      } }, 'Make post & download'), out, img);
    } },
  { id: 'gst-invoice-maker', cat: 'Business', name: 'GST Invoice Maker', desc: 'GST invoice with CGST/SGST or IGST split, itemised.', page: 'gst-invoice-maker', run: (b) => {
      const from = b16Text(b, 'Your business name & GSTIN', '', 'Sharma Traders, GSTIN 10ABCDE1234F1Z5');
      const client = b16Text(b, 'Client name & GSTIN', '', 'Hotel Sunrise, GSTIN …');
      const place = b5Select(b, 'Supply type', [['intra', 'Within same state (CGST + SGST)'], ['inter', 'Different state (IGST)']], 'intra');
      const items = b16Area(b, 'Items, one per line: Item | quantity | rate ₹ | GST %', 6, 'LED panel | 20 | 850 | 18', 'LED panel light | 20 | 850 | 18\nInstallation labour | 1 | 3000 | 18');
      const out = b8Out(b);
      const render = () => {
        const parsed = items.value.split(/\r?\n/).map((line) => {
          const p = line.split('|').map((x) => x.trim());
          return { name: p[0] || '', qty: num(p[1], 1), rate: num(p[2], 0), gstPct: num(p[3], 0) };
        }).filter((it) => it.name);
        const r = b16GstInvoice(parsed, place.value === 'intra');
        const lines = ['TAX INVOICE', 'From: ' + (from.value || '—'), 'To: ' + (client.value || '—'),
          'Date: ' + new Date().toLocaleDateString('en-IN'), ''];
        r.lines.forEach((l, i) => lines.push((i + 1) + '. ' + l.name + ' — ' + l.qty + ' × ' + b6Money(l.rate) +
          ' = ' + b6Money(l.taxable) + ' + GST ' + l.gstPct + '% (' + b6Money(l.gst) + ')'));
        lines.push('', 'Taxable value: ' + b6Money(r.taxable));
        if (place.value === 'intra') lines.push('CGST: ' + b6Money(r.cgst), 'SGST: ' + b6Money(r.sgst));
        else lines.push('IGST: ' + b6Money(r.igst));
        lines.push('TOTAL: ' + b6Money(r.roundedTotal) + (Math.abs(r.roundOff) > 0.004 ? ' (rounded, round-off ₹' + r.roundOff.toFixed(2) + ')' : ''),
          '', 'This is a simple format helper, not tax advice. Check GST rates, HSN codes and place-of-supply rules for your business before issuing.');
        out.textContent = lines.join('\n');
      };
      b6Listen([from, client, place, items], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('gst-invoice.txt', () => out.textContent), out);
    } },
  { id: 'leave-application-generator', cat: 'Business', name: 'Leave Application Generator', desc: 'Polite leave application for office or school.', page: 'leave-application-generator', run: (b) => {
      const name = b16Text(b, 'Your name', '', 'e.g. Gopal Kumar');
      const role = b16Text(b, 'Your role / class', '', 'e.g. Sales Executive, or Class 10-B');
      const to = b16Text(b, 'Addressed to', 'The Manager', 'The Manager / The Principal');
      const org = b16Text(b, 'Company / school', '', 'e.g. ABC Pvt Ltd');
      const fromDate = b5Field(b, 'Leave from', { type: 'date' });
      const toDate = b5Field(b, 'Leave to', { type: 'date' });
      const reason = b16Text(b, 'Reason', 'a family function at home', 'e.g. a family function at home');
      const contact = b16Text(b, 'Contact number', '', 'e.g. 98XXXXXXXX');
      const out = b8Out(b);
      const render = () => {
        let days = '';
        if (fromDate.value && toDate.value) {
          const diff = Math.round((new Date(toDate.value) - new Date(fromDate.value)) / 86400000) + 1;
          if (diff > 0) days = String(diff);
        }
        out.textContent = b16LeaveLetter({ name: name.value, role: role.value, to: to.value, org: org.value,
          from: fromDate.value, toDate: toDate.value, days, reason: reason.value, contact: contact.value });
      };
      b6Listen([name, role, to, org, fromDate, toDate, reason, contact], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('leave-application.txt', () => out.textContent), out);
    } },
  { id: 'resignation-letter-generator', cat: 'Business', name: 'Resignation Letter Generator', desc: 'Professional resignation letter with notice period.', page: 'resignation-letter-generator', run: (b) => {
      const name = b16Text(b, 'Your name', '', 'e.g. Gopal Kumar');
      const role = b16Text(b, 'Your position', '', 'e.g. Sales Executive');
      const to = b16Text(b, 'Addressed to', 'The Manager', 'The Manager');
      const org = b16Text(b, 'Company', '', 'e.g. ABC Pvt Ltd');
      const lastDay = b5Field(b, 'Last working day', { type: 'date' });
      const notice = b16Text(b, 'Notice period', '30 days', 'e.g. 30 days');
      const contact = b16Text(b, 'Contact', '', 'phone or email');
      const out = b8Out(b);
      const render = () => {
        out.textContent = b16ResignationLetter({ name: name.value, role: role.value, to: to.value, org: org.value,
          lastDay: lastDay.value, notice: notice.value, contact: contact.value });
      };
      b6Listen([name, role, to, org, lastDay, notice, contact], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('resignation-letter.txt', () => out.textContent), out);
    } },
];
TOOLS.push(...BATCH16);
for (const t of BATCH16) SLUGS[t.id] = t.page;

// ---------- batch 17 tools ----------
// __PURE_START__
function b17CoverCrop(sw, sh, tw, th) {
  if (!(sw > 0 && sh > 0 && tw > 0 && th > 0)) return { error: 'Pick an image first.' };
  const scale = Math.max(tw / sw, th / sh);
  const cw = tw / scale, ch = th / scale;
  return { x: (sw - cw) / 2, y: (sh - ch) / 2, w: cw, h: ch, scale };
}
function b17Lumen(lux, areaM2, efficacy) {
  const lumens = Math.max(0, lux) * Math.max(0, areaM2);
  return { lumens, watts: efficacy > 0 ? lumens / efficacy : NaN,
    bulbs800: lumens / 800, bulbs1600: lumens / 1600, footCandles: lux * 0.092903 };
}
const b17ShutterFmt = (t) => {
  if (!isFinite(t) || t <= 0) return '—';
  if (t >= 1) return (Math.round(t * 10) / 10) + ' s';
  const den = 1 / t;
  const std = [2, 4, 8, 15, 30, 60, 125, 250, 500, 1000, 2000, 4000, 8000];
  let best = std[0];
  for (const s of std) if (Math.abs(Math.log2(s / den)) < Math.abs(Math.log2(best / den))) best = s;
  return '1/' + best + ' s';
};
function b17Exposure(fNumber, shutterSec, iso) {
  if (!(fNumber > 0 && shutterSec > 0 && iso > 0)) return { error: 'Enter aperture, shutter speed and ISO.' };
  const ev = Math.log2(fNumber * fNumber / shutterSec);
  const ev100 = ev - Math.log2(iso / 100);
  const equivalents = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22].map((n) => ({
    f: n, shutter: n * n / Math.pow(2, ev) }));
  return { ev, ev100, equivalents };
}
function b17PrintSize(pxW, pxH, dpi) {
  if (!(pxW > 0 && pxH > 0 && dpi > 0)) return { error: 'Enter pixel size and DPI.' };
  const wIn = pxW / dpi, hIn = pxH / dpi;
  return { wIn, hIn, wCm: wIn * 2.54, hCm: hIn * 2.54, megapixels: pxW * pxH / 1e6,
    dpiFor: (targetWIn) => targetWIn > 0 ? pxW / targetWIn : NaN };
}
const b17Base32Decode = (str) => {
  const clean = String(str || '').toUpperCase().replace(/[\s=-]+/g, '');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return out.length ? new Uint8Array(out) : null;
};
const b17Base32Encode = (bytes) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
};
function b17HotpFromHash(hash, digits) {
  const offset = hash[hash.length - 1] & 0x0f;
  const binary = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) |
    (hash[offset + 2] << 8) | hash[offset + 3];
  return String(binary % Math.pow(10, digits || 6)).padStart(digits || 6, '0');
}
const b17Flags = [
  ['India', '🇮🇳'], ['Japan', '🇯🇵'], ['Brazil', '🇧🇷'], ['Canada', '🇨🇦'], ['Australia', '🇦🇺'],
  ['France', '🇫🇷'], ['Germany', '🇩🇪'], ['Italy', '🇮🇹'], ['Spain', '🇪🇸'], ['Portugal', '🇵🇹'],
  ['United Kingdom', '🇬🇧'], ['United States', '🇺🇸'], ['Mexico', '🇲🇽'], ['Argentina', '🇦🇷'],
  ['Chile', '🇨🇱'], ['Peru', '🇵🇪'], ['Egypt', '🇪🇬'], ['Nigeria', '🇳🇬'], ['Kenya', '🇰🇪'],
  ['South Africa', '🇿🇦'], ['Morocco', '🇲🇦'], ['Turkey', '🇹🇷'], ['Greece', '🇬🇷'], ['Sweden', '🇸🇪'],
  ['Norway', '🇳🇴'], ['Finland', '🇫🇮'], ['Denmark', '🇩🇰'], ['Netherlands', '🇳🇱'], ['Belgium', '🇧🇪'],
  ['Switzerland', '🇨🇭'], ['Austria', '🇦🇹'], ['Poland', '🇵🇱'], ['Ukraine', '🇺🇦'], ['Russia', '🇷🇺'],
  ['China', '🇨🇳'], ['South Korea', '🇰🇷'], ['Thailand', '🇹🇭'], ['Vietnam', '🇻🇳'], ['Indonesia', '🇮🇩'],
  ['Malaysia', '🇲🇾'], ['Singapore', '🇸🇬'], ['Philippines', '🇵🇭'], ['Pakistan', '🇵🇰'],
  ['Bangladesh', '🇧🇩'], ['Nepal', '🇳🇵'], ['Sri Lanka', '🇱🇰'], ['Bhutan', '🇧🇹'],
  ['New Zealand', '🇳🇿'], ['Ireland', '🇮🇪'], ['Iceland', '🇮🇸']];
function b17FlagQuestion(index, rand) {
  const answer = b17Flags[index % b17Flags.length];
  const opts = [answer[0]];
  while (opts.length < 4) {
    const cand = b17Flags[rand(b17Flags.length)][0];
    if (!opts.includes(cand)) opts.push(cand);
  }
  for (let i = opts.length - 1; i > 0; i--) { const j = rand(i + 1); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { flag: answer[1], answer: answer[0], options: opts };
}
const b17Rgb332 = (r, g, b) => ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6);
function b17GifPalette() {
  const pal = [];
  for (let i = 0; i < 256; i++) {
    const r = (i >> 5) & 7, g = (i >> 2) & 7, b = i & 3;
    pal.push(Math.round(r * 255 / 7), Math.round(g * 255 / 7), Math.round(b * 255 / 3));
  }
  return pal;
}
function b17GifLzw(indices) {
  const out = [];
  let cur = 0, curBits = 0;
  const emit = (code, size) => {
    cur |= code << curBits; curBits += size;
    while (curBits >= 8) { out.push(cur & 0xff); cur >>= 8; curBits -= 8; }
  };
  let dict = new Map(), next = 258, codeSize = 9;
  const reset = () => { dict = new Map(); next = 258; codeSize = 9; };
  emit(256, codeSize);
  let prefix = [indices[0]];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const joined = prefix.concat(k);
    const key = joined.join(',');
    if (dict.has(key) || joined.length === 1) { prefix = joined; continue; }
    emit(prefix.length === 1 ? prefix[0] : dict.get(prefix.join(',')), codeSize);
    if (next < 4096) {
      dict.set(key, next++);
      if (next - 1 >= (1 << codeSize) && codeSize < 12) codeSize++;
    } else { emit(256, codeSize); reset(); }
    prefix = [k];
  }
  emit(prefix.length === 1 ? prefix[0] : dict.get(prefix.join(',')), codeSize);
  emit(257, codeSize);
  if (curBits > 0) out.push(cur & 0xff);
  return out;
}
function b17GifEncode(frames, w, h, delayCs) {
  const bytes = [];
  const pushStr = (s) => { for (const ch of s) bytes.push(ch.charCodeAt(0)); };
  const push16 = (v) => bytes.push(v & 0xff, (v >> 8) & 0xff);
  pushStr('GIF89a'); push16(w); push16(h);
  bytes.push(0xf7, 0, 0);
  bytes.push(...b17GifPalette());
  bytes.push(0x21, 0xff, 11); pushStr('NETSCAPE2.0');
  bytes.push(3, 1, 0, 0, 0);
  for (const frame of frames) {
    bytes.push(0x21, 0xf9, 4, 0, delayCs & 0xff, (delayCs >> 8) & 0xff, 0, 0);
    bytes.push(0x2c); push16(0); push16(0); push16(w); push16(h); bytes.push(0);
    bytes.push(8);
    const data = b17GifLzw(frame);
    for (let i = 0; i < data.length; i += 255) {
      const chunk = data.slice(i, i + 255);
      bytes.push(chunk.length, ...chunk);
    }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}
const b17Binaural = (baseHz, beatHz) => ({
  left: baseHz - beatHz / 2, right: baseHz + beatHz / 2, beat: beatHz });
function b17AudioSize(kbps, minutes) {
  const bytes = Math.max(0, kbps) * 1000 / 8 * Math.max(0, minutes) * 60;
  return { bytes, megabytes: bytes / 1e6, mebibytes: bytes / 1048576 };
}
function b17WavSize(sampleRate, bits, channels, minutes) {
  const bytes = sampleRate * (bits / 8) * channels * minutes * 60 + 44;
  return { bytes, megabytes: bytes / 1e6, mebibytes: bytes / 1048576 };
}
function b17SheetLayout(sheetW, sheetH, photoW, photoH, margin, gap) {
  const cols = Math.max(0, Math.floor((sheetW - 2 * margin + gap) / (photoW + gap)));
  const rows = Math.max(0, Math.floor((sheetH - 2 * margin + gap) / (photoH + gap)));
  const usedW = cols ? cols * photoW + (cols - 1) * gap : 0;
  const usedH = rows ? rows * photoH + (rows - 1) * gap : 0;
  return { cols, rows, count: cols * rows,
    startX: (sheetW - usedW) / 2, startY: (sheetH - usedH) / 2 };
}
const b17Code = (rand, len) => {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < (len || 8); i++) out += chars[rand(chars.length)];
  return out;
};
function b17DocTotals(items, taxPct) {
  const lines = items.map((it) => ({ ...it, amount: it.qty * it.rate }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = subtotal * (taxPct || 0) / 100;
  return { lines, subtotal, tax, total: subtotal + tax };
}
const b17Money = (n) => 'Rs. ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function b17Proforma(f) {
  const t = b17DocTotals(f.items, f.taxPct);
  const lines = ['PROFORMA INVOICE', '',
    'Seller: ' + f.seller, 'Buyer: ' + f.buyer,
    'Proforma No: ' + f.number, 'Date: ' + f.date, 'Valid until: ' + f.validUntil, '',
    'Items:'];
  t.lines.forEach((l, i) => lines.push((i + 1) + '. ' + l.name + ' — ' + l.qty + ' × ' + b17Money(l.rate) + ' = ' + b17Money(l.amount)));
  lines.push('', 'Subtotal: ' + b17Money(t.subtotal));
  if (f.taxPct) lines.push('Tax (' + f.taxPct + '%): ' + b17Money(t.tax));
  lines.push('Total: ' + b17Money(t.total), '',
    'Payment terms: ' + f.terms, '',
    'Note: This is a proforma (estimate) document, not a tax invoice. Confirm prices, taxes and delivery terms before payment.');
  return lines.join('\n');
}
function b17PurchaseOrder(f) {
  const t = b17DocTotals(f.items, f.taxPct);
  const lines = ['PURCHASE ORDER', '',
    'Buyer: ' + f.buyer, 'Supplier: ' + f.supplier,
    'PO No: ' + f.number, 'Date: ' + f.date, 'Delivery expected by: ' + f.deliveryBy,
    'Delivery address: ' + f.address, '', 'Items:'];
  t.lines.forEach((l, i) => lines.push((i + 1) + '. ' + l.name + ' — ' + l.qty + ' × ' + b17Money(l.rate) + ' = ' + b17Money(l.amount)));
  lines.push('', 'Subtotal: ' + b17Money(t.subtotal));
  if (f.taxPct) lines.push('Tax (' + f.taxPct + '%): ' + b17Money(t.tax));
  lines.push('Total: ' + b17Money(t.total), '',
    'Please confirm acceptance, price and delivery date in writing before dispatch.');
  return lines.join('\n');
}
function b17OfferLetter(f) {
  return ['OFFER LETTER (template)', '',
    f.company, 'Date: ' + f.date, '',
    'Dear ' + f.candidate + ',', '',
    'We are pleased to offer you the position of ' + f.role + ' at ' + f.company +
      ', starting on ' + f.joining + '. Your annual cost to company (CTC) will be ' + f.ctc +
      ', payable as per company policy.', '',
    'This offer is subject to verification of your documents and acceptance of the company\u2019s policies. ' +
      'Please sign and return a copy of this letter by ' + f.acceptBy + ' to confirm your acceptance.', '',
    'We look forward to welcoming you to the team.', '',
    'Sincerely,', f.signatory, f.company, '',
    'Accepted by: ______________________    Date: ____________', '',
    'Note: Blank template only — have your HR/legal team review the final letter before issuing it.'].join('\n');
}
function b17AgeDiff(iso1, iso2) {
  const a = new Date(iso1 + 'T00:00:00Z'), b = new Date(iso2 + 'T00:00:00Z');
  if (isNaN(a) || isNaN(b)) return { error: 'Enter both dates of birth.' };
  const [older, younger] = a <= b ? [a, b] : [b, a];
  let years = younger.getUTCFullYear() - older.getUTCFullYear();
  let months = younger.getUTCMonth() - older.getUTCMonth();
  let days = younger.getUTCDate() - older.getUTCDate();
  if (days < 0) {
    months--;
    const prevMonthDays = new Date(Date.UTC(younger.getUTCFullYear(), younger.getUTCMonth(), 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) { years--; months += 12; }
  const totalDays = Math.round((younger - older) / 86400000);
  return { years, months, days, totalDays, totalWeeks: Math.floor(totalDays / 7),
    approxYears: totalDays / 365.2425, firstIsOlder: a < b, same: totalDays === 0 };
}
const b17ZodiacSigns = [
  ['Capricorn', 1, 19, 'Earth', 'Disciplined, patient and ambitious.'],
  ['Aquarius', 2, 18, 'Air', 'Original, independent and humanitarian.'],
  ['Pisces', 3, 20, 'Water', 'Compassionate, artistic and intuitive.'],
  ['Aries', 4, 19, 'Fire', 'Bold, energetic and pioneering.'],
  ['Taurus', 5, 20, 'Earth', 'Reliable, patient and practical.'],
  ['Gemini', 6, 20, 'Air', 'Curious, adaptable and communicative.'],
  ['Cancer', 7, 22, 'Water', 'Protective, intuitive and loyal.'],
  ['Leo', 8, 22, 'Fire', 'Confident, warm and expressive.'],
  ['Virgo', 9, 22, 'Earth', 'Analytical, kind and hardworking.'],
  ['Libra', 10, 22, 'Air', 'Diplomatic, fair and social.'],
  ['Scorpio', 11, 21, 'Water', 'Passionate, resourceful and determined.'],
  ['Sagittarius', 12, 21, 'Fire', 'Optimistic, honest and adventurous.'],
  ['Capricorn', 12, 31, 'Earth', 'Disciplined, patient and ambitious.']];
function b17Zodiac(month, day) {
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return { error: 'Enter a valid birth date.' };
  for (const [name, endMonth, endDay, element, traits] of b17ZodiacSigns) {
    if (month < endMonth || (month === endMonth && day <= endDay)) return { name, element, traits };
  }
  return { name: 'Capricorn', element: 'Earth', traits: b17ZodiacSigns[0][4] };
}
function b17MoonPhase(dateISO) {
  const synodic = 29.53058867;
  const knownNew = Date.UTC(2000, 0, 6, 18, 14);
  const d = new Date(dateISO + 'T12:00:00Z');
  if (isNaN(d)) return { error: 'Enter a date.' };
  let age = ((d - knownNew) / 86400000) % synodic;
  if (age < 0) age += synodic;
  const illumination = (1 - Math.cos(2 * Math.PI * age / synodic)) / 2;
  const names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
    'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
  const idx = Math.floor(((age / synodic) * 8 + 0.5)) % 8;
  return { ageDays: age, illumination, name: names[idx],
    daysToFull: age <= synodic / 2 ? synodic / 2 - age : synodic * 1.5 - age,
    daysToNew: synodic - age };
}
function b17SunTimes(dateISO, lat, lon, tzOffsetHours) {
  const d = new Date(dateISO + 'T12:00:00Z');
  if (isNaN(d) || !(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) {
    return { error: 'Enter a date, latitude (-90 to 90) and longitude (-180 to 180).' };
  }
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const doy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - start) / 86400000);
  const gamma = 2 * Math.PI / 365 * (doy - 1);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) -
    0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const latR = lat * Math.PI / 180;
  const cosHa = Math.cos(90.833 * Math.PI / 180) / (Math.cos(latR) * Math.cos(decl)) -
    Math.tan(latR) * Math.tan(decl);
  if (cosHa > 1) return { polar: 'night' };
  if (cosHa < -1) return { polar: 'day' };
  const ha = Math.acos(cosHa) * 180 / Math.PI;
  const wrap = (m) => ((m % 1440) + 1440) % 1440;
  const sunrise = wrap(720 - 4 * (lon + ha) - eqtime + tzOffsetHours * 60);
  const sunset = wrap(720 - 4 * (lon - ha) - eqtime + tzOffsetHours * 60);
  const noon = wrap(720 - 4 * lon - eqtime + tzOffsetHours * 60);
  return { sunriseMin: sunrise, sunsetMin: sunset, noonMin: noon,
    dayLengthMin: 8 * ha, declinationDeg: decl * 180 / Math.PI };
}
const b17FmtMinutes = (m) => {
  const total = Math.round(m);
  const hh = Math.floor(total / 60) % 24, mm = total % 60;
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return h12 + ':' + String(mm).padStart(2, '0') + ' ' + suffix;
};
const b17Zones = [
  ['Delhi, India', 'Asia/Kolkata'], ['London, UK', 'Europe/London'],
  ['New York, USA', 'America/New_York'], ['Los Angeles, USA', 'America/Los_Angeles'],
  ['Toronto, Canada', 'America/Toronto'], ['Sydney, Australia', 'Australia/Sydney'],
  ['Tokyo, Japan', 'Asia/Tokyo'], ['Singapore', 'Asia/Singapore'],
  ['Dubai, UAE', 'Asia/Dubai'], ['Paris, France', 'Europe/Paris'],
  ['Berlin, Germany', 'Europe/Berlin'], ['São Paulo, Brazil', 'America/Sao_Paulo']];
const b17ClockFmt = (ms) => {
  if (ms <= 0) return '0:00.0';
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60), s = totalSec - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
};
function b17TabataPlan(workSec, restSec, rounds, sets, setRestSec) {
  const phases = [];
  for (let set = 1; set <= sets; set++) {
    for (let round = 1; round <= rounds; round++) {
      phases.push({ label: 'Work', seconds: workSec, set, round });
      if (!(set === sets && round === rounds)) {
        phases.push({ label: round === rounds ? 'Set rest' : 'Rest',
          seconds: round === rounds ? setRestSec : restSec, set, round });
      }
    }
  }
  return { phases, totalSec: phases.reduce((s, p) => s + p.seconds, 0) };
}
function b17PhaseAt(plan, elapsedSec) {
  let acc = 0;
  for (let i = 0; i < plan.phases.length; i++) {
    const p = plan.phases[i];
    if (elapsedSec < acc + p.seconds) {
      return { index: i, phase: p, remainingInPhase: acc + p.seconds - elapsedSec,
        remainingTotal: plan.totalSec - elapsedSec };
    }
    acc += p.seconds;
  }
  return { done: true, remainingTotal: 0 };
}
function b17DmsToDecimal(deg, min, sec, hemisphere) {
  const sign = /[SW]/i.test(hemisphere || '') ? -1 : 1;
  return sign * (Math.abs(deg) + Math.abs(min) / 60 + Math.abs(sec) / 3600);
}
function b17DecimalToDms(value, isLat) {
  const hemi = isLat ? (value < 0 ? 'S' : 'N') : (value < 0 ? 'W' : 'E');
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return { deg, min, sec, hemi,
    text: deg + '° ' + min + '′ ' + sec.toFixed(2) + '″ ' + hemi };
}
function b17RentSplit(rent, people, mode) {
  const weights = people.map((p) => mode === 'days' ? Math.max(0, p.days || 0)
    : mode === 'income' ? Math.max(0, p.income || 0) : 1);
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  if (!(rent >= 0) || !people.length || totalWeight <= 0) {
    return { error: 'Enter the rent and at least one person with a positive weight.' };
  }
  const shares = people.map((p, i) => ({ name: p.name, share: Math.round(rent * weights[i] / totalWeight) }));
  const diff = Math.round(rent) - shares.reduce((s, x) => s + x.share, 0);
  shares[0].share += diff;
  return { shares, total: shares.reduce((s, x) => s + x.share, 0) };
}
// __PURE_END__

const b17Num = (b, label, value, step) => b5Field(b, label, { type: 'number', value: String(value), step: step || 'any' });
const b17Text = (b, label, value, placeholder) => b5Field(b, label, { type: 'text', value: value || '', placeholder: placeholder || '' });
const b17Calc = (b, fields, render) => { const out = b8Out(b); b6Listen(fields, () => render(out)); render(out); return out; };
const b17Area = (b, label, rows, placeholder, value) => {
  const t = el('textarea', { rows: String(rows || 5), placeholder: placeholder || '' });
  if (value) t.value = value;
  b.append(el('label', {}, label), t);
  return t;
};
const b17Rand = (max) => { const buf = new Uint32Array(1); crypto.getRandomValues(buf); return buf[0] % max; };
const b17ParseItems = (text) => text.split(/\r?\n/).map((line) => {
  const p = line.split('|').map((x) => x.trim());
  return { name: p[0] || '', qty: num(p[1], 1), rate: num(p[2], 0) };
}).filter((it) => it.name);
function b17CanvasDownload(b, canvas, filename, out, message) {
  const img = el('img', { class: 'preview', alt: '' }); img.style.maxWidth = '100%';
  canvas.toBlob((blob) => {
    if (!blob) { out.textContent = 'Could not create the image in this browser.'; return; }
    download(blob, filename);
    img.src = URL.createObjectURL(blob);
    out.textContent = message;
  }, 'image/png');
  b.append(img);
}
function b17CoverTool(b, cfg) {
  const file = b5ImageInput(b, 'Background photo (optional)');
  const title = b17Text(b, cfg.titleLabel, cfg.title, cfg.title);
  const subtitle = b17Text(b, cfg.subtitleLabel, cfg.subtitle, cfg.subtitle);
  const from = b5Field(b, 'Gradient start', { type: 'color', value: cfg.from || '#0f5257' });
  const to = b5Field(b, 'Gradient end', { type: 'color', value: cfg.to || '#123a6d' });
  const out = el('output', {}, cfg.note);
  b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
    const canvas = b5Canvas(cfg.w, cfg.h), ctx = canvas.getContext('2d');
    b16Gradient(ctx, cfg.w, cfg.h, from.value, to.value);
    if (file.files[0]) {
      const bmp = await createImageBitmap(file.files[0]);
      b16DrawCover(ctx, bmp, cfg.w, cfg.h);
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, cfg.w, cfg.h);
    }
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    const titleSize = Math.round(Math.min(cfg.w, cfg.h * 2.2) * 0.085);
    ctx.font = '800 ' + titleSize + 'px system-ui, sans-serif';
    ctx.fillText(title.value || cfg.title, cfg.w / 2, cfg.h / 2 - titleSize * 0.15, cfg.w * 0.88);
    ctx.font = '500 ' + Math.round(titleSize * 0.45) + 'px system-ui, sans-serif';
    ctx.fillText(subtitle.value || '', cfg.w / 2, cfg.h / 2 + titleSize * 0.75, cfg.w * 0.88);
    b17CanvasDownload(b, canvas, cfg.filename, out,
      'Done: ' + cfg.w + '×' + cfg.h + ' image downloaded. ' + cfg.doneNote);
  } }, cfg.button), out);
}
const b17Beep = (freq, ms) => {
  try {
    const ctx = b17Beep.ctx || (b17Beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = freq || 880; gain.gain.value = 0.15;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + (ms || 200) / 1000);
  } catch (e) { /* sound is optional */ }
};

const BATCH17 = [
  { id: 'pan-card-photo-resizer', cat: 'Images', name: 'PAN Card Photo Resizer', desc: 'Resize photo or signature to PAN application size and KB limit.', page: 'pan-card-photo-resizer', run: (b) => {
      const file = b5ImageInput(b, 'Photo or signature image');
      const preset = b5Select(b, 'Size preset', [['213x213', 'Photo 213×213 px (common PAN portal size)'],
        ['400x200', 'Signature 400×200 px'], ['350x450', 'Photo 350×450 px'], ['custom', 'Custom size below']], '213x213');
      const width = b17Num(b, 'Custom width (px)', 213);
      const height = b17Num(b, 'Custom height (px)', 213);
      const maxKb = b17Num(b, 'Maximum file size (KB)', 50);
      const out = el('output', {}, 'Your image is centre-cropped to the exact pixel size and compressed under the KB limit. Always confirm the current size and KB rules on the official PAN portal before uploading — requirements can change.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!file.files[0]) { out.textContent = 'Please pick an image first.'; return; }
        let tw = num(width.value, 213), th = num(height.value, 213);
        if (preset.value !== 'custom') { const p = preset.value.split('x'); tw = +p[0]; th = +p[1]; }
        const bmp = await createImageBitmap(file.files[0]);
        const crop = b17CoverCrop(bmp.width, bmp.height, tw, th);
        const canvas = b5Canvas(tw, th), ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, tw, th);
        ctx.drawImage(bmp, crop.x, crop.y, crop.w, crop.h, 0, 0, tw, th);
        const limit = Math.max(5, num(maxKb.value, 50)) * 1024;
        let lo = 0.1, hi = 0.95, best = null;
        for (let i = 0; i < 8; i++) {
          const q = (lo + hi) / 2;
          const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
          if (!blob) break;
          if (blob.size <= limit) { best = blob; lo = q; } else hi = q;
        }
        if (!best) best = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.1));
        download(best, 'pan-photo-' + tw + 'x' + th + '.jpg');
        out.textContent = 'Done: ' + tw + '×' + th + ' px JPG, ' + (best.size / 1024).toFixed(1) + ' KB' +
          (best.size > limit ? ' — still above your limit; try a smaller pixel size or a plainer background.' : ', under your ' + num(maxKb.value, 50) + ' KB limit.');
      } }, 'Resize & download JPG'), out);
    } },
  { id: 'lumen-calculator', cat: 'Calculators', name: 'Lumen Calculator', desc: 'Lumens and LED watts needed for a room brightness.', page: 'lumen-calculator', run: (b) => {
      const lux = b17Num(b, 'Target brightness (lux)', 300);
      const area = b17Num(b, 'Room area (m²)', 12);
      const efficacy = b5Select(b, 'Bulb type', [['100', 'LED (about 100 lm/W)'], ['80', 'LED budget (80 lm/W)'],
        ['60', 'CFL (60 lm/W)'], ['15', 'Incandescent (15 lm/W)']], '100');
      b17Calc(b, [lux, area, efficacy], (out) => {
        const r = b17Lumen(num(lux.value), num(area.value), num(efficacy.value));
        out.textContent = 'You need about ' + b6Fmt(r.lumens, 0) + ' lumens in total for ' + b6Fmt(num(lux.value), 0) +
          ' lux (' + b6Fmt(r.footCandles, 1) + ' foot-candles) over ' + b6Fmt(num(area.value)) + ' m².\n' +
          'That is roughly ' + b6Fmt(r.watts, 0) + ' W of the selected bulb type, or ' +
          b6Fmt(r.bulbs800, 1) + ' × 800-lumen bulbs / ' + b6Fmt(r.bulbs1600, 1) + ' × 1,600-lumen bulbs.\n' +
          'Guide: living room 100–300 lux, kitchen/study 300–500 lux, detailed work 500–1,000 lux. Add about 20% extra for dark walls and fitting losses.';
      });
    } },
  { id: 'exposure-calculator', cat: 'Creator', name: 'Exposure Calculator', desc: 'Exposure value and equivalent aperture/shutter pairs.', page: 'exposure-calculator', run: (b) => {
      const fnum = b5Select(b, 'Aperture', [1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16, 22].map((n) => [String(n), 'f/' + n]), '2.8');
      const shutter = b5Select(b, 'Shutter speed', [['2', '2 s'], ['1', '1 s'], ['0.5', '1/2 s'], ['0.25', '1/4 s'],
        ['0.125', '1/8 s'], ['0.0667', '1/15 s'], ['0.0333', '1/30 s'], ['0.0167', '1/60 s'], ['0.008', '1/125 s'],
        ['0.004', '1/250 s'], ['0.002', '1/500 s'], ['0.001', '1/1000 s'], ['0.0005', '1/2000 s']], '0.008');
      const iso = b5Select(b, 'ISO', [100, 200, 400, 800, 1600, 3200, 6400].map((n) => [String(n), 'ISO ' + n]), '100');
      b17Calc(b, [fnum, shutter, iso], (out) => {
        const r = b17Exposure(num(fnum.value), num(shutter.value), num(iso.value));
        if (r.error) { out.textContent = r.error; return; }
        const lines = ['Exposure value: EV ' + b6Fmt(r.ev, 1) + ' at ISO ' + iso.value +
          ' (EV100 = ' + b6Fmt(r.ev100, 1) + ')', '', 'Same exposure at other apertures (same ISO):'];
        r.equivalents.forEach((e) => lines.push('f/' + e.f + ' → ' + b17ShutterFmt(e.shutter)));
        lines.push('', 'Wider aperture (smaller f-number) blurs the background more; faster shutter freezes motion. Doubling ISO adds one stop of light but more noise.');
        out.textContent = lines.join('\n');
      });
    } },
  { id: 'print-size-calculator', cat: 'Images', name: 'Print Size Calculator', desc: 'Print inches/cm from pixels and DPI; DPI for a target size.', page: 'print-size-calculator', run: (b) => {
      const pxW = b17Num(b, 'Image width (pixels)', 4000);
      const pxH = b17Num(b, 'Image height (pixels)', 3000);
      const dpi = b5Select(b, 'Print quality (DPI)', [['300', '300 DPI — photo quality'], ['200', '200 DPI — good'],
        ['150', '150 DPI — acceptable'], ['72', '72 DPI — screen only']], '300');
      const target = b17Num(b, 'Or target print width (inches)', 12);
      b17Calc(b, [pxW, pxH, dpi, target], (out) => {
        const r = b17PrintSize(num(pxW.value), num(pxH.value), num(dpi.value));
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = b6Fmt(num(pxW.value), 0) + '×' + b6Fmt(num(pxH.value), 0) + ' px (' + b6Fmt(r.megapixels, 1) +
          ' MP) at ' + dpi.value + ' DPI prints at:\n' + b6Fmt(r.wIn, 2) + ' × ' + b6Fmt(r.hIn, 2) + ' inches\n= ' +
          b6Fmt(r.wCm, 1) + ' × ' + b6Fmt(r.hCm, 1) + ' cm\n' +
          'For a ' + b6Fmt(num(target.value)) + '-inch-wide print this image gives ' + b6Fmt(r.dpiFor(num(target.value)), 0) +
          ' DPI' + (r.dpiFor(num(target.value)) >= 200 ? ' — sharp enough for close viewing.' : ' — soft at close range; fine for posters viewed from a distance.');
      });
    } },
  { id: 'totp-generator', cat: 'Security', name: 'TOTP Generator', desc: 'Time-based one-time codes from a Base32 secret, offline.', page: 'totp-generator', run: (b) => {
      const secret = b5Field(b, 'Base32 secret key', { type: 'password', placeholder: 'e.g. JBSWY3DPEHPK3PXP', autocomplete: 'off' });
      const digits = b5Select(b, 'Code length', [['6', '6 digits'], ['8', '8 digits']], '6');
      const period = b17Num(b, 'Period (seconds)', 30);
      const out = el('output', {}, 'Paste the Base32 secret from your authenticator setup. The code is calculated on this device only — nothing is sent anywhere. Never share your secret key with anyone.');
      let timer = null;
      const generate = async () => {
        const keyBytes = b17Base32Decode(secret.value);
        if (!keyBytes) { out.textContent = 'That secret is not valid Base32. Check for typos — only letters A–Z and digits 2–7 are allowed.'; return; }
        const step = Math.max(5, Math.round(num(period.value, 30)));
        const counter = Math.floor(Date.now() / 1000 / step);
        const msg = new Uint8Array(8);
        let c = BigInt(counter);
        for (let i = 7; i >= 0; i--) { msg[i] = Number(c & 0xffn); c >>= 8n; }
        const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
        const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
        const remain = step - (Math.floor(Date.now() / 1000) % step);
        out.textContent = 'Code: ' + b17HotpFromHash(sig, num(digits.value, 6)) + '  (refreshes in ' + remain + ' s)';
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        generate();
        if (timer) clearInterval(timer);
        timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.contains && !document.contains(out)) { clearInterval(timer); return; }
          generate();
        }, 1000);
      } }, 'Generate code'),
      el('button', { type: 'button', onclick: () => {
        const bytes = new Uint8Array(20); crypto.getRandomValues(bytes);
        secret.value = b17Base32Encode(bytes);
        out.textContent = 'New random secret created above. Store it safely in your authenticator app — anyone with this secret can generate your codes.';
      } }, 'Create random secret'), out);
    } },
  { id: 'flags-quiz', cat: 'Games', name: 'Flags Quiz', desc: 'Guess the country from its flag, 10 questions.', page: 'flags-quiz', run: (b) => {
      const out = b8Out(b);
      const box = el('div', {});
      let order = [], pos = 0, score = 0, answered = false;
      const start = () => {
        order = b17Flags.map((_, i) => i);
        for (let i = order.length - 1; i > 0; i--) { const j = b17Rand(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
        order = order.slice(0, 10); pos = 0; score = 0; show();
      };
      const show = () => {
        answered = false; box.textContent = '';
        if (pos >= order.length) {
          out.textContent = 'Quiz finished! You scored ' + score + ' / ' + order.length + '.';
          box.append(el('button', { class: 'primary', type: 'button', onclick: start }, 'Play again'));
          return;
        }
        const q = b17FlagQuestion(order[pos], b17Rand);
        out.textContent = 'Question ' + (pos + 1) + ' of ' + order.length + ' · Score ' + score +
          '\n\n' + q.flag + '\nWhich country is this flag?';
        q.options.forEach((opt) => box.append(el('button', { type: 'button', onclick: (e) => {
          if (answered) return; answered = true;
          if (opt === q.answer) { score++; out.textContent = 'Correct! That is ' + q.answer + ' ' + q.flag + '\nScore ' + score; }
          else out.textContent = 'Not quite — that flag is ' + q.answer + ' ' + q.flag + '.\nScore ' + score;
          box.append(el('button', { class: 'primary', type: 'button', onclick: () => { pos++; show(); } },
            pos + 1 >= order.length ? 'See result' : 'Next flag'));
        } }, opt)));
      };
      b.append(box);
      start();
    } },
  { id: 'gif-maker', cat: 'Images', name: 'GIF Maker from Images', desc: 'Turn a set of images into a looping animated GIF.', page: 'gif-maker', run: (b) => {
      const file = el('input', { type: 'file', accept: 'image/*', multiple: '' });
      b.append(el('label', {}, 'Images (2–30, in order)'), file);
      const widthSel = b5Select(b, 'GIF width', [['320', '320 px'], ['480', '480 px'], ['240', '240 px']], '320');
      const fps = b17Num(b, 'Frames per second', 5);
      const out = el('output', {}, 'Pick images in the order they should play. Colours are reduced to a 256-colour palette, so photos may look slightly grainy — flat graphics and screenshots look best.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        const files = [...(file.files || [])].slice(0, 30);
        if (files.length < 2) { out.textContent = 'Please pick at least 2 images.'; return; }
        out.textContent = 'Building your GIF…';
        const w = num(widthSel.value, 320);
        const first = await createImageBitmap(files[0]);
        const h = Math.max(1, Math.round(w * first.height / first.width));
        const frames = [];
        for (const f of files) {
          const bmp = f === files[0] ? first : await createImageBitmap(f);
          const canvas = b5Canvas(w, h), ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
          b16DrawCover(ctx, bmp, w, h);
          const data = ctx.getImageData(0, 0, w, h).data;
          const indices = new Uint8Array(w * h);
          for (let i = 0; i < w * h; i++) indices[i] = b17Rgb332(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
          frames.push(indices);
        }
        const delayCs = Math.max(2, Math.round(100 / Math.max(1, num(fps.value, 5))));
        const gif = b17GifEncode(frames, w, h, delayCs);
        const blob = new Blob([gif], { type: 'image/gif' });
        download(blob, 'animated.gif');
        const img = el('img', { class: 'preview', alt: 'Your animated GIF' }); img.style.maxWidth = '100%';
        img.src = URL.createObjectURL(blob);
        b.append(img);
        out.textContent = 'Done: ' + w + '×' + h + ' GIF, ' + frames.length + ' frames, ' +
          (blob.size / 1024).toFixed(0) + ' KB, looping forever.';
      } }, 'Make GIF & download'), out);
    } },
  { id: 'binaural-beats-generator', cat: 'Creator', name: 'Binaural Beats Generator', desc: 'Two slightly different tones for headphones, left and right.', page: 'binaural-beats-generator', run: (b) => {
      const base = b17Num(b, 'Base frequency (Hz)', 200);
      const beat = b5Select(b, 'Beat frequency', [['2', '2 Hz — delta (deep rest)'], ['6', '6 Hz — theta (relaxation)'],
        ['10', '10 Hz — alpha (calm focus)'], ['18', '18 Hz — beta (alertness)'], ['40', '40 Hz — gamma']], '10');
      const volume = b5Field(b, 'Volume', { type: 'range', min: '1', max: '50', value: '12' });
      const out = b8Out(b);
      let nodes = null;
      const describe = () => {
        const r = b17Binaural(num(base.value, 200), num(beat.value, 10));
        out.textContent = 'Left ear: ' + b6Fmt(r.left, 1) + ' Hz · Right ear: ' + b6Fmt(r.right, 1) +
          ' Hz · Perceived beat: ' + r.beat + ' Hz.\nUse headphones — speakers mix the tones and the effect disappears. ' +
          'This is a sound generator, not a medical treatment; stop if it feels uncomfortable and keep the volume low.';
      };
      b6Listen([base, beat], describe); describe();
      b.append(el('button', { class: 'primary', type: 'button', onclick: (e) => {
        if (nodes) { nodes.forEach((n) => { try { n.stop(); } catch (err) {} }); nodes = null; e.target.textContent = 'Play'; return; }
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const r = b17Binaural(num(base.value, 200), num(beat.value, 10));
        const gain = ctx.createGain(); gain.gain.value = num(volume.value, 12) / 100;
        gain.connect(ctx.destination);
        nodes = [r.left, r.right].map((freq, i) => {
          const osc = ctx.createOscillator(); osc.frequency.value = freq;
          if (ctx.createStereoPanner) {
            const pan = ctx.createStereoPanner(); pan.pan.value = i === 0 ? -1 : 1;
            osc.connect(pan); pan.connect(gain);
          } else osc.connect(gain);
          osc.start(); return osc;
        });
        e.target.textContent = 'Stop';
      } }, 'Play'), out);
    } },
  { id: 'audio-file-size-calculator', cat: 'Creator', name: 'Audio File Size Calculator', desc: 'MP3/AAC and WAV file size from bitrate and duration.', page: 'audio-file-size-calculator', run: (b) => {
      const minutes = b17Num(b, 'Duration (minutes)', 4);
      const kbps = b5Select(b, 'Compressed bitrate', [['64', '64 kbps — voice/podcast'], ['128', '128 kbps — standard MP3'],
        ['192', '192 kbps — high quality'], ['256', '256 kbps — AAC'], ['320', '320 kbps — max MP3']], '128');
      const wav = b5Select(b, 'WAV format', [['44100,16,2', '44.1 kHz / 16-bit / stereo (CD)'],
        ['48000,24,2', '48 kHz / 24-bit / stereo'], ['44100,16,1', '44.1 kHz / 16-bit / mono']], '44100,16,2');
      b17Calc(b, [minutes, kbps, wav], (out) => {
        const c = b17AudioSize(num(kbps.value), num(minutes.value));
        const p = wav.value.split(',').map(Number);
        const w = b17WavSize(p[0], p[1], p[2], num(minutes.value));
        out.textContent = 'Compressed at ' + kbps.value + ' kbps: about ' + b6Fmt(c.megabytes, 2) + ' MB (' +
          b6Fmt(c.mebibytes, 2) + ' MiB)\nUncompressed WAV: about ' + b6Fmt(w.megabytes, 1) + ' MB (' +
          b6Fmt(w.mebibytes, 1) + ' MiB)\n' +
          'Per hour that is roughly ' + b6Fmt(b17AudioSize(num(kbps.value), 60).megabytes, 0) + ' MB compressed vs ' +
          b6Fmt(b17WavSize(p[0], p[1], p[2], 60).megabytes, 0) + ' MB WAV. Actual MP3/AAC sizes vary slightly with tags and variable bitrate.';
      });
    } },
  { id: 'facebook-cover-maker', cat: 'Creator', name: 'Facebook Cover Maker', desc: '1640×924 Facebook page/profile cover image.', page: 'facebook-cover-maker', run: (b) =>
      b17CoverTool(b, { w: 1640, h: 924, titleLabel: 'Page or profile name', title: 'Your Page',
        subtitleLabel: 'Tagline', subtitle: 'Welcome to our page', filename: 'facebook-cover.png',
        button: 'Make cover & download',
        note: 'Exports at 1640×924 (Facebook\u2019s recommended cover size). Keep important text near the centre — the profile picture overlaps the bottom-left on desktop.',
        doneNote: 'Upload it from your Facebook page or profile cover photo option.' }) },
  { id: 'linkedin-banner-maker', cat: 'Creator', name: 'LinkedIn Banner Maker', desc: '1584×396 LinkedIn profile background banner.', page: 'linkedin-banner-maker', run: (b) =>
      b17CoverTool(b, { w: 1584, h: 396, titleLabel: 'Headline text', title: 'Your Name — Your Role',
        subtitleLabel: 'Skills or tagline', subtitle: 'Skills · Projects · Experience', filename: 'linkedin-banner.png',
        button: 'Make banner & download',
        note: 'Exports at 1584×396 (LinkedIn\u2019s recommended banner size). Your profile photo overlaps the bottom-left, so keep text centred or right.',
        doneNote: 'Upload it on LinkedIn under your profile background photo.' }) },
  { id: 'podcast-cover-maker', cat: 'Creator', name: 'Podcast Cover Maker', desc: '3000×3000 podcast artwork for Spotify and Apple Podcasts.', page: 'podcast-cover-maker', run: (b) =>
      b17CoverTool(b, { w: 3000, h: 3000, titleLabel: 'Podcast title', title: 'Your Podcast',
        subtitleLabel: 'Host line', subtitle: 'with Your Name', filename: 'podcast-cover.png',
        button: 'Make cover & download',
        note: 'Exports at 3000×3000, the size Spotify and Apple Podcasts ask for. Keep the title short — it must stay readable as a tiny thumbnail.',
        doneNote: 'Upload it in your podcast host\u2019s artwork settings.' }) },
  { id: 'id-photo-sheet-maker', cat: 'Images', name: 'ID Photo Sheet Maker', desc: 'Tile passport/ID photos on an A4 or 4×6 sheet to print.', page: 'id-photo-sheet-maker', run: (b) => {
      const file = b5ImageInput(b, 'ID photo image');
      const sheet = b5Select(b, 'Sheet size', [['2480x3508', 'A4 at 300 DPI (2480×3508)'],
        ['1200x1800', '4×6 inch at 300 DPI (1200×1800)']], '1200x1800');
      const photo = b5Select(b, 'Photo size', [['413x531', '35×45 mm (India passport/ID)'],
        ['600x600', '2×2 inch (US passport)'], ['295x413', '25×35 mm']], '413x531');
      const out = el('output', {}, 'Your photo is centre-cropped to the ID size and tiled on the sheet with cutting gaps. Print at 100% scale (actual size), not "fit to page".');
      b.append(el('button', { class: 'primary', type: 'button', onclick: async () => {
        if (!file.files[0]) { out.textContent = 'Please pick your ID photo first.'; return; }
        const [sw, sh] = sheet.value.split('x').map(Number);
        const [pw, ph] = photo.value.split('x').map(Number);
        const layout = b17SheetLayout(sw, sh, pw, ph, 60, 30);
        const bmp = await createImageBitmap(file.files[0]);
        const crop = b17CoverCrop(bmp.width, bmp.height, pw, ph);
        const canvas = b5Canvas(sw, sh), ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, sw, sh);
        for (let r = 0; r < layout.rows; r++) for (let c = 0; c < layout.cols; c++) {
          const x = layout.startX + c * (pw + 30), y = layout.startY + r * (ph + 30);
          ctx.drawImage(bmp, crop.x, crop.y, crop.w, crop.h, x, y, pw, ph);
          ctx.strokeStyle = '#cccccc'; ctx.strokeRect(x, y, pw, ph);
        }
        b17CanvasDownload(b, canvas, 'id-photo-sheet.png', out,
          'Done: ' + layout.count + ' photos (' + layout.cols + '×' + layout.rows + ') on one sheet. Print at 100% and cut along the grey lines.');
      } }, 'Make sheet & download'), out);
    } },
  { id: 'shipping-label-maker', cat: 'Business', name: 'Shipping Label Maker', desc: 'Printable parcel label with from/to addresses and order ID.', page: 'shipping-label-maker', run: (b) => {
      const from = b17Area(b, 'From (sender name, address, phone)', 3, '', 'Your Store\nMG Road, Bengaluru 560001\nPhone: 98XXXXXXXX');
      const to = b17Area(b, 'To (receiver name, address, phone)', 3, '', 'Customer Name\nHouse 12, Sector 5, Delhi 110001\nPhone: 98XXXXXXXX');
      const order = b17Text(b, 'Order / AWB number', 'ORD-1001', 'ORD-1001');
      const note = b17Text(b, 'Handling note (optional)', 'FRAGILE — handle with care', 'FRAGILE');
      const out = el('output', {}, 'Creates a 1200×800 label image to print and paste on the parcel. This is your own address label — courier companies may still require their official AWB label.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const canvas = b5Canvas(1200, 800), ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, 800);
        ctx.strokeStyle = '#111111'; ctx.lineWidth = 6; ctx.strokeRect(20, 20, 1160, 760);
        ctx.fillStyle = '#111111'; ctx.textAlign = 'left';
        ctx.font = '700 34px system-ui, sans-serif'; ctx.fillText('FROM:', 60, 90);
        ctx.font = '400 32px system-ui, sans-serif';
        from.value.split(/\r?\n/).slice(0, 3).forEach((l, i) => ctx.fillText(l, 60, 140 + i * 42, 1080));
        ctx.beginPath(); ctx.moveTo(40, 290); ctx.lineTo(1160, 290); ctx.lineWidth = 3; ctx.stroke();
        ctx.font = '700 40px system-ui, sans-serif'; ctx.fillText('TO:', 60, 360);
        ctx.font = '600 44px system-ui, sans-serif';
        to.value.split(/\r?\n/).slice(0, 3).forEach((l, i) => ctx.fillText(l, 60, 425 + i * 54, 1080));
        ctx.font = '700 40px system-ui, sans-serif';
        ctx.fillText(order.value || '', 60, 650, 700);
        if (note.value) { ctx.fillStyle = '#b00020'; ctx.fillText(note.value, 60, 720, 1080); }
        b17CanvasDownload(b, canvas, 'shipping-label.png', out, 'Done: shipping label downloaded. Print it and paste it flat on the parcel.');
      } }, 'Make label & download'), out);
    } },
  { id: 'coupon-maker', cat: 'Business', name: 'Coupon Maker', desc: 'Discount coupon image with code and expiry date.', page: 'coupon-maker', run: (b) => {
      const shop = b17Text(b, 'Shop / brand name', 'Your Store', 'Your Store');
      const offer = b17Text(b, 'Offer', '20% OFF', '20% OFF');
      const detail = b17Text(b, 'Detail line', 'On all orders above Rs. 999', '');
      const code = b17Text(b, 'Coupon code', 'SAVE20', 'SAVE20');
      const expiry = b5Field(b, 'Valid until', { type: 'date', value: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) });
      const colour = b5Field(b, 'Coupon colour', { type: 'color', value: '#b45309' });
      const out = el('output', {}, 'Creates a 1200×600 coupon image for WhatsApp, Instagram or print. The code is just text on the image — set the same code up in your store so it actually works at checkout.');
      b.append(el('button', { type: 'button', onclick: () => { code.value = b17Code(b17Rand, 8); } }, 'Random code'),
      el('button', { class: 'primary', type: 'button', onclick: () => {
        const canvas = b5Canvas(1200, 600), ctx = canvas.getContext('2d');
        ctx.fillStyle = colour.value; ctx.fillRect(0, 0, 1200, 600);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.setLineDash([18, 14]);
        ctx.strokeRect(35, 35, 1130, 530); ctx.setLineDash([]);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
        ctx.font = '600 44px system-ui, sans-serif'; ctx.fillText(shop.value || '', 600, 130, 1050);
        ctx.font = '800 130px system-ui, sans-serif'; ctx.fillText(offer.value || '', 600, 290, 1050);
        ctx.font = '500 40px system-ui, sans-serif'; ctx.fillText(detail.value || '', 600, 360, 1050);
        ctx.font = '700 56px monospace'; ctx.fillText('Code: ' + (code.value || ''), 600, 460, 1050);
        ctx.font = '400 34px system-ui, sans-serif';
        ctx.fillText(expiry.value ? 'Valid until ' + expiry.value : '', 600, 525, 1050);
        b17CanvasDownload(b, canvas, 'coupon.png', out, 'Done: coupon image downloaded. Share it with your customers.');
      } }, 'Make coupon & download'), out);
    } },
  { id: 'event-ticket-maker', cat: 'Business', name: 'Event Ticket Maker', desc: 'Event ticket image with date, seat and serial number.', page: 'event-ticket-maker', run: (b) => {
      const event = b17Text(b, 'Event name', 'Annual Day 2026', 'Annual Day 2026');
      const when = b17Text(b, 'Date & time', '25 Dec 2026, 6:00 PM', '');
      const venue = b17Text(b, 'Venue', 'Main Auditorium', '');
      const seat = b17Text(b, 'Seat / entry', 'Row A · Seat 12', '');
      const colour = b5Field(b, 'Ticket colour', { type: 'color', value: '#0f5257' });
      const out = el('output', {}, 'Creates a 1400×600 ticket image with a random serial number. It is a printable design, not a secure ticket — for paid events, check serials against your own list at entry.');
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => {
        const serial = b17Code(b17Rand, 10);
        const canvas = b5Canvas(1400, 600), ctx = canvas.getContext('2d');
        ctx.fillStyle = colour.value; ctx.fillRect(0, 0, 1400, 600);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
        ctx.font = '800 84px system-ui, sans-serif'; ctx.fillText(event.value || '', 70, 150, 900);
        ctx.font = '500 46px system-ui, sans-serif';
        ctx.fillText(when.value || '', 70, 240, 900);
        ctx.fillText(venue.value || '', 70, 320, 900);
        ctx.fillText(seat.value || '', 70, 400, 900);
        ctx.setLineDash([12, 12]); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(1050, 30); ctx.lineTo(1050, 570); ctx.stroke(); ctx.setLineDash([]);
        ctx.save(); ctx.translate(1225, 300); ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center'; ctx.font = '700 52px monospace';
        ctx.fillText(serial, 0, 18); ctx.restore();
        ctx.font = '400 34px monospace'; ctx.fillText('Serial: ' + serial, 70, 520, 900);
        b17CanvasDownload(b, canvas, 'event-ticket.png', out, 'Done: ticket downloaded with serial ' + serial + '. Note the serial in your entry list.');
      } }, 'Make ticket & download'), out);
    } },
  { id: 'proforma-invoice-maker', cat: 'Business', name: 'Proforma Invoice Maker', desc: 'Proforma invoice with items, tax and payment terms.', page: 'proforma-invoice-maker', run: (b) => {
      const seller = b17Text(b, 'Seller (your business)', 'Your Business, City', '');
      const buyer = b17Text(b, 'Buyer', 'Customer Name, City', '');
      const number = b17Text(b, 'Proforma number', 'PI-001', '');
      const date = b5Field(b, 'Date', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      const valid = b5Field(b, 'Valid until', { type: 'date', value: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10) });
      const items = b17Area(b, 'Items, one per line: Name | quantity | rate', 5, '', 'LED Bulb 9W | 20 | 850\nInstallation | 1 | 3000');
      const tax = b17Num(b, 'Tax % (0 if none)', 18);
      const terms = b17Text(b, 'Payment terms', '50% advance, balance on delivery', '');
      const out = b8Out(b);
      const render = () => { out.textContent = b17Proforma({ seller: seller.value, buyer: buyer.value,
        number: number.value, date: date.value, validUntil: valid.value,
        items: b17ParseItems(items.value), taxPct: num(tax.value), terms: terms.value }); };
      b6Listen([seller, buyer, number, date, valid, items, tax, terms], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('proforma-invoice.txt', () => out.textContent), out);
    } },
  { id: 'purchase-order-maker', cat: 'Business', name: 'Purchase Order Maker', desc: 'Purchase order with supplier, items and delivery date.', page: 'purchase-order-maker', run: (b) => {
      const buyer = b17Text(b, 'Buyer (your business)', 'Your Business, City', '');
      const supplier = b17Text(b, 'Supplier', 'Supplier Name, City', '');
      const number = b17Text(b, 'PO number', 'PO-001', '');
      const date = b5Field(b, 'Date', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      const delivery = b5Field(b, 'Delivery expected by', { type: 'date', value: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) });
      const address = b17Text(b, 'Delivery address', 'Your address with PIN code', '');
      const items = b17Area(b, 'Items, one per line: Name | quantity | rate', 5, '', 'A4 Paper Rim | 10 | 320\nPrinter Ink | 2 | 650');
      const tax = b17Num(b, 'Tax % (0 if none)', 18);
      const out = b8Out(b);
      const render = () => { out.textContent = b17PurchaseOrder({ buyer: buyer.value, supplier: supplier.value,
        number: number.value, date: date.value, deliveryBy: delivery.value, address: address.value,
        items: b17ParseItems(items.value), taxPct: num(tax.value) }); };
      b6Listen([buyer, supplier, number, date, delivery, address, items, tax], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('purchase-order.txt', () => out.textContent), out);
    } },
  { id: 'offer-letter-generator', cat: 'Business', name: 'Offer Letter Generator', desc: 'Blank job offer letter template to review and issue.', page: 'offer-letter-generator', run: (b) => {
      const company = b17Text(b, 'Company name', 'Your Company Pvt Ltd', '');
      const candidate = b17Text(b, 'Candidate name', 'Candidate Name', '');
      const role = b17Text(b, 'Job title', 'Sales Executive', '');
      const ctc = b17Text(b, 'Annual CTC', 'Rs. 3,60,000 per annum', '');
      const joining = b5Field(b, 'Joining date', { type: 'date', value: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10) });
      const acceptBy = b5Field(b, 'Accept by', { type: 'date', value: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) });
      const signatory = b17Text(b, 'Signatory (name, title)', 'HR Manager', '');
      const out = b8Out(b);
      const render = () => { out.textContent = b17OfferLetter({ company: company.value, candidate: candidate.value,
        role: role.value, ctc: ctc.value, joining: joining.value, acceptBy: acceptBy.value,
        signatory: signatory.value, date: new Date().toISOString().slice(0, 10) }); };
      b6Listen([company, candidate, role, ctc, joining, acceptBy, signatory], render); render();
      b.append(copyBtn(() => out.textContent), b7DownloadText('offer-letter.txt', () => out.textContent), out);
    } },
  { id: 'age-difference-calculator', cat: 'Calculators', name: 'Age Difference Calculator', desc: 'Exact age gap between two people in years, months, days.', page: 'age-difference-calculator', run: (b) => {
      const name1 = b17Text(b, 'First person', 'Person 1', '');
      const dob1 = b5Field(b, 'First date of birth', { type: 'date', value: '2000-01-15' });
      const name2 = b17Text(b, 'Second person', 'Person 2', '');
      const dob2 = b5Field(b, 'Second date of birth', { type: 'date', value: '2003-06-20' });
      b17Calc(b, [name1, dob1, name2, dob2], (out) => {
        const r = b17AgeDiff(dob1.value, dob2.value);
        if (r.error) { out.textContent = r.error; return; }
        if (r.same) { out.textContent = 'Both were born on the same day — no age difference.'; return; }
        const older = r.firstIsOlder ? name1.value : name2.value;
        const younger = r.firstIsOlder ? name2.value : name1.value;
        out.textContent = older + ' is older than ' + younger + ' by:\n' +
          r.years + ' years, ' + r.months + ' months and ' + r.days + ' days\n' +
          '= ' + b6Fmt(r.totalDays, 0) + ' days (' + b6Fmt(r.totalWeeks, 0) + ' weeks, about ' +
          b6Fmt(r.approxYears, 2) + ' years).';
      });
    } },
  { id: 'zodiac-sign-finder', cat: 'Calculators', name: 'Zodiac Sign Finder', desc: 'Sun sign, element and traits from a birth date.', page: 'zodiac-sign-finder', run: (b) => {
      const dob = b5Field(b, 'Date of birth', { type: 'date', value: '2000-08-15' });
      b17Calc(b, [dob], (out) => {
        const p = (dob.value || '').split('-').map(Number);
        const r = b17Zodiac(p[1], p[2]);
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = 'Your sun sign is ' + r.name + ' (' + r.element + ' sign).\n' + r.traits +
          '\nDates near a sign boundary can fall in the neighbouring sign depending on birth year and time — treat this as a general guide, not a full birth chart.';
      });
    } },
  { id: 'moon-phase-calculator', cat: 'Calculators', name: 'Moon Phase Calculator', desc: 'Moon phase, age and illumination for any date.', page: 'moon-phase-calculator', run: (b) => {
      const date = b5Field(b, 'Date', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      b17Calc(b, [date], (out) => {
        const r = b17MoonPhase(date.value);
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = 'Moon phase: ' + r.name + '\nIllumination: ' + b6Fmt(r.illumination * 100, 1) +
          '% of the disc lit\nMoon age: ' + b6Fmt(r.ageDays, 1) + ' days since new moon\n' +
          'Next full moon in about ' + b6Fmt(r.daysToFull, 1) + ' days; next new moon in about ' +
          b6Fmt(r.daysToNew, 1) + ' days.\nCalculated from the average 29.53-day lunar cycle, so exact timings can differ by a few hours.';
      });
    } },
  { id: 'sunrise-sunset-calculator', cat: 'Calculators', name: 'Sunrise Sunset Calculator', desc: 'Sunrise, sunset and day length from date and coordinates.', page: 'sunrise-sunset-calculator', run: (b) => {
      const city = b5Select(b, 'City preset', [['28.6139,77.2090,5.5', 'Delhi'], ['19.0760,72.8777,5.5', 'Mumbai'],
        ['13.0827,80.2707,5.5', 'Chennai'], ['22.5726,88.3639,5.5', 'Kolkata'], ['12.9716,77.5946,5.5', 'Bengaluru'],
        ['51.5074,-0.1278,0', 'London (UTC; +1 in summer)'], ['40.7128,-74.0060,-5', 'New York (EST; -4 in summer)'],
        ['custom', 'Custom coordinates below']], '28.6139,77.2090,5.5');
      const date = b5Field(b, 'Date', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      const lat = b17Num(b, 'Latitude', 28.6139);
      const lon = b17Num(b, 'Longitude', 77.2090);
      const tz = b17Num(b, 'Time zone offset from UTC (hours)', 5.5);
      const out = b8Out(b);
      const render = () => {
        const r = b17SunTimes(date.value, num(lat.value), num(lon.value), num(tz.value));
        if (r.error) { out.textContent = r.error; return; }
        if (r.polar) { out.textContent = r.polar === 'day'
          ? 'The sun does not set on this date at this latitude (polar day).'
          : 'The sun does not rise on this date at this latitude (polar night).'; return; }
        out.textContent = 'Sunrise: ' + b17FmtMinutes(r.sunriseMin) + '\nSunset: ' + b17FmtMinutes(r.sunsetMin) +
          '\nSolar noon: ' + b17FmtMinutes(r.noonMin) + '\nDay length: ' +
          Math.floor(r.dayLengthMin / 60) + ' h ' + Math.round(r.dayLengthMin % 60) + ' min\n' +
          'Standard solar calculation for a flat horizon; hills, buildings and exact location shift real times by a few minutes. Adjust the UTC offset during daylight saving time.';
      };
      city.addEventListener('change', () => {
        if (city.value !== 'custom') {
          const p = city.value.split(',').map(Number);
          lat.value = p[0]; lon.value = p[1]; tz.value = p[2];
        }
        render();
      });
      b6Listen([date, lat, lon, tz], render); render();
      b.append(out);
    } },
  { id: 'world-clock', cat: 'Productivity', name: 'World Clock', desc: 'Current time in 12 major cities, updated every second.', page: 'world-clock', run: (b) => {
      const out = b8Out(b);
      const render = () => {
        const now = new Date();
        const lines = b17Zones.map(([city, zone]) => {
          const time = new Intl.DateTimeFormat('en-IN', { timeZone: zone, hour: 'numeric',
            minute: '2-digit', second: '2-digit', hour12: true }).format(now);
          const day = new Intl.DateTimeFormat('en-IN', { timeZone: zone, weekday: 'short',
            day: 'numeric', month: 'short' }).format(now);
          return city + ': ' + time + ' (' + day + ')';
        });
        out.textContent = lines.join('\n') + '\n\nTimes use your device clock and each city\u2019s official time zone rules, including daylight saving.';
      };
      render();
      const timer = setInterval(() => {
        if (typeof document !== 'undefined' && document.contains && !document.contains(out)) { clearInterval(timer); return; }
        render();
      }, 1000);
    } },
  { id: 'chess-clock', cat: 'Games', name: 'Chess Clock', desc: 'Two-player chess clock with increment and flag fall.', page: 'chess-clock', run: (b) => {
      const minutes = b17Num(b, 'Minutes per player', 10);
      const increment = b17Num(b, 'Increment per move (seconds)', 0);
      const out = b8Out(b);
      let times = [600000, 600000], active = -1, last = 0, timer = null, moves = [0, 0];
      const fmt = (ms) => ms <= 0 ? '0:00 — flag!' : b17ClockFmt(ms);
      const render = () => {
        out.textContent = 'White: ' + fmt(times[0]) + ' (' + moves[0] + ' moves)' +
          (active === 0 ? '  ◀ thinking' : '') + '\nBlack: ' + fmt(times[1]) + ' (' + moves[1] + ' moves)' +
          (active === 1 ? '  ◀ thinking' : '') +
          '\nTap your side after your move, like a real chess clock.';
      };
      const tick = () => {
        const now = Date.now();
        if (active >= 0) {
          times[active] -= now - last;
          if (times[active] <= 0) { times[active] = 0; active = -1; b17Beep(440, 600); clearInterval(timer); timer = null; }
        }
        last = now; render();
      };
      const press = (side) => {
        if (times[0] <= 0 || times[1] <= 0) return;
        if (active === -1 && moves[0] === 0 && moves[1] === 0 && side === 0) {
          active = 0; last = Date.now();
          if (!timer) timer = setInterval(tick, 100);
          render(); return;
        }
        if (active !== side) return;
        tick();
        times[side] += num(increment.value) * 1000;
        moves[side]++;
        active = 1 - side; last = Date.now(); render();
      };
      b.append(el('button', { class: 'primary', type: 'button', onclick: () => press(0) }, 'White — moved'),
        el('button', { class: 'primary', type: 'button', onclick: () => press(1) }, 'Black — moved'),
        el('button', { type: 'button', onclick: () => {
          times = [num(minutes.value, 10) * 60000, num(minutes.value, 10) * 60000];
          active = -1; moves = [0, 0];
          if (timer) { clearInterval(timer); timer = null; }
          render();
        } }, 'Reset clock'), out);
      times = [num(minutes.value, 10) * 60000, num(minutes.value, 10) * 60000];
      render();
    } },
  { id: 'tabata-timer', cat: 'Productivity', name: 'Tabata Timer', desc: 'Work/rest interval timer with sets and beeps.', page: 'tabata-timer', run: (b) => {
      const work = b17Num(b, 'Work (seconds)', 20);
      const rest = b17Num(b, 'Rest (seconds)', 10);
      const rounds = b17Num(b, 'Rounds per set', 8);
      const sets = b17Num(b, 'Sets', 1);
      const setRest = b17Num(b, 'Rest between sets (seconds)', 60);
      const out = b8Out(b);
      let plan = null, startedAt = 0, elapsedBefore = 0, timer = null, lastPhase = -1;
      const build = () => b17TabataPlan(Math.max(1, num(work.value, 20)), Math.max(0, num(rest.value, 10)),
        Math.max(1, Math.round(num(rounds.value, 8))), Math.max(1, Math.round(num(sets.value, 1))),
        Math.max(0, num(setRest.value, 60)));
      const describe = () => {
        const p = build();
        out.textContent = 'Classic Tabata: 20 s work / 10 s rest × 8 rounds.\nYour plan: ' +
          p.phases.filter((x) => x.label === 'Work').length + ' work intervals, total ' +
          Math.floor(p.totalSec / 60) + ' min ' + Math.round(p.totalSec % 60) + ' s. Press Start when ready.';
      };
      const tick = () => {
        const elapsed = elapsedBefore + (Date.now() - startedAt) / 1000;
        const at = b17PhaseAt(plan, elapsed);
        if (at.done) {
          clearInterval(timer); timer = null; elapsedBefore = 0;
          out.textContent = 'Workout complete. Well done!';
          b17Beep(1320, 500); return;
        }
        if (at.index !== lastPhase) { lastPhase = at.index; b17Beep(at.phase.label === 'Work' ? 990 : 660, 250); }
        out.textContent = at.phase.label.toUpperCase() + ' — ' + Math.ceil(at.remainingInPhase) + ' s\n' +
          'Set ' + at.phase.set + ' · Round ' + at.phase.round + '\nTotal remaining: ' +
          Math.floor(at.remainingTotal / 60) + ':' + String(Math.floor(at.remainingTotal % 60)).padStart(2, '0');
      };
      b6Listen([work, rest, rounds, sets, setRest], () => { if (!timer) describe(); });
      describe();
      b.append(el('button', { class: 'primary', type: 'button', onclick: (e) => {
        if (timer) {
          elapsedBefore += (Date.now() - startedAt) / 1000;
          clearInterval(timer); timer = null; e.target.textContent = 'Resume'; return;
        }
        if (!elapsedBefore) { plan = build(); lastPhase = -1; }
        startedAt = Date.now();
        timer = setInterval(tick, 200); tick();
        e.target.textContent = 'Pause';
      } }, 'Start'),
      el('button', { type: 'button', onclick: () => {
        if (timer) clearInterval(timer); timer = null; elapsedBefore = 0; describe();
      } }, 'Reset'), out);
    } },
  { id: 'coordinates-converter', cat: 'Calculators', name: 'Coordinates Converter', desc: 'Decimal degrees to DMS and back, for maps and GPS.', page: 'coordinates-converter', run: (b) => {
      const lat = b17Num(b, 'Latitude (decimal, e.g. 28.6139)', 28.6139);
      const lon = b17Num(b, 'Longitude (decimal, e.g. 77.2090)', 77.2090);
      const dms = b17Text(b, 'Or DMS pair (e.g. 28° 36′ 50″ N, 77° 12′ 32″ E)', '', '28 36 50 N, 77 12 32 E');
      b17Calc(b, [lat, lon, dms], (out) => {
        const la = b17DecimalToDms(num(lat.value), true);
        const lo = b17DecimalToDms(num(lon.value), false);
        let text = 'Decimal: ' + b6Fmt(num(lat.value), 6) + ', ' + b6Fmt(num(lon.value), 6) +
          '\nDMS: ' + la.text + ', ' + lo.text;
        const m = dms.value.match(/(\d+(?:\.\d+)?)[^\dNSWE]+(\d+(?:\.\d+)?)[^\dNSWE]+(\d+(?:\.\d+)?)\s*([NS])\D+(\d+(?:\.\d+)?)[^\dNSWE]+(\d+(?:\.\d+)?)[^\dNSWE]+(\d+(?:\.\d+)?)\s*([EW])/i);
        if (m) {
          const dLat = b17DmsToDecimal(+m[1], +m[2], +m[3], m[4]);
          const dLon = b17DmsToDecimal(+m[5], +m[6], +m[7], m[8]);
          text += '\n\nYour DMS as decimal: ' + b6Fmt(dLat, 6) + ', ' + b6Fmt(dLon, 6) +
            '\nPaste that pair into any maps app to see the point.';
        } else if (dms.value.trim()) {
          text += '\n\nCould not read that DMS pair — use the format: 28 36 50 N, 77 12 32 E';
        }
        out.textContent = text;
      });
    } },
  { id: 'rent-split-calculator', cat: 'Calculators', name: 'Rent Split Calculator', desc: 'Split rent equally, by days stayed, or by income.', page: 'rent-split-calculator', run: (b) => {
      const rent = b17Num(b, 'Total rent (Rs.)', 30000);
      const mode = b5Select(b, 'Split method', [['equal', 'Equal shares'], ['days', 'By days stayed'],
        ['income', 'By income']], 'equal');
      const people = b17Area(b, 'People, one per line: Name | days stayed | monthly income', 4, '',
        'Aarav | 30 | 60000\nMeera | 30 | 45000\nKabir | 15 | 30000');
      b17Calc(b, [rent, mode, people], (out) => {
        const parsed = people.value.split(/\r?\n/).map((line) => {
          const p = line.split('|').map((x) => x.trim());
          return { name: p[0] || '', days: num(p[1], 30), income: num(p[2], 0) };
        }).filter((p) => p.name);
        const r = b17RentSplit(num(rent.value), parsed, mode.value);
        if (r.error) { out.textContent = r.error; return; }
        out.textContent = r.shares.map((s) => s.name + ': Rs. ' + b6Fmt(s.share, 0)).join('\n') +
          '\nTotal: Rs. ' + b6Fmt(r.total, 0) +
          '\nShares are rounded to whole rupees and adjusted so they add up exactly.';
      });
    } },
];
TOOLS.push(...BATCH17);
for (const t of BATCH17) SLUGS[t.id] = t.page;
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
