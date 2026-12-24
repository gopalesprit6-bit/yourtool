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
