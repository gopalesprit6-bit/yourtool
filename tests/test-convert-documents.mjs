// Documents + spreadsheets conversion checks: every pair in
// SUPPORTED is run against a real fixture and the output is checked
// for the right magic bytes (and, for text outputs, the fixture's
// content). Fixtures are generated programmatically — .docx with the
// project's `docx` package, .xlsx/.xls/.doc/.odt/.epub with
// LibreOffice itself, .pptx with JSZip — so no binary fixtures are
// committed. Exits non-zero if any check fails.
//
//   node tests/test-convert-documents.mjs
//
// Skips gracefully (exit 0) on a machine without LibreOffice; on
// this VM soffice exists, so the conversions really run. Full run
// takes ~2 minutes: each LibreOffice call is ~1.5-2.5s.
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import JSZip from 'jszip';

const execFileAsync = promisify(execFile);
const fixturesDir = path.dirname(fileURLToPath(import.meta.url));

// --- LibreOffice presence: skip gracefully without it ---
let sofficeBin = '';
try {
  const { stdout } = await execFileAsync('which', ['soffice']);
  sofficeBin = stdout.trim().split('\n')[0] || '';
} catch {
  sofficeBin = '';
}
if (!sofficeBin) {
  console.log('SKIP  LibreOffice (soffice) not found — document conversions not tested');
  process.exit(0);
}
process.env.SOFFICE_BIN = sofficeBin;
const { SUPPORTED, convertFile } = await import('../server/converters/documents.js');

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}
function checkTrue(name, actual) {
  check(name, actual, true);
}

// --- Small helpers ---

const isPdf = (buf) => buf.subarray(0, 4).toString('latin1') === '%PDF';
const isZip = (buf) => buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
const isJpeg = (buf) => buf[0] === 0xff && buf[1] === 0xd8;
const textHas = (buf, needle) => buf.toString('utf8').includes(needle);

// One LibreOffice call for FIXTURE generation (not the module under
// test): fresh profile per call, output must exist and be non-empty.
let fixtureCounter = 0;
async function sofficeFixture(inputBuffer, fromExt, toExt, root) {
  const dir = path.join(root, `fx${fixtureCounter += 1}`);
  await mkdir(path.join(dir, 'out'), { recursive: true });
  const inputPath = path.join(dir, `input.${fromExt}`);
  await writeFile(inputPath, inputBuffer);
  await execFileAsync(
    sofficeBin,
    [
      '--headless',
      '--norestore',
      `-env:UserInstallation=file://${path.join(dir, 'profile')}`,
      '--convert-to',
      toExt,
      '--outdir',
      path.join(dir, 'out'),
      inputPath,
    ],
    { timeout: 120000, maxBuffer: 10 * 1024 * 1024 },
  );
  const out = await readFile(path.join(dir, 'out', `input.${toExt}`));
  if (!out.length) throw new Error(`fixture generation failed: ${fromExt} -> ${toExt}`);
  return out;
}

async function makeDocx() {
  const doc = new Document({
    sections: [{
      children: [
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('YourTool Test Document')] }),
        new Paragraph({ children: [new TextRun('Hello from YourTool. This is a test document for conversion.')] }),
        new Paragraph({ children: [new TextRun('Second paragraph with some more words to convert.')] }),
      ],
    }],
  });
  return Packer.toBuffer(doc);
}

// Minimal but valid .pptx, built with JSZip: two slides, each a
// textbox with one line of text. LibreOffice opens it (verified by
// the pptx -> pdf checks below), and PowerPoint's own schema is
// satisfied by the master/layout/theme parts.
function slideXml(text) {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="457200" y="274638"/><a:ext cx="8229600" cy="1143000"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="3200"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}

const PPTX_THEME =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements>' +
  '<a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
  '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2>' +
  '<a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1>' +
  '<a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3>' +
  '<a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5>' +
  '<a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink>' +
  '<a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme>' +
  '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
  '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
  '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
  '</a:fmtScheme></a:themeElements></a:theme>';

async function makePptx(slideTexts) {
  const zip = new JSZip();
  const slideOverrides = slideTexts
    .map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`)
    .join('');
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      slideOverrides +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
  );
  zip.file(
    'ppt/presentation.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      `<p:sldIdLst>${slideTexts.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst>` +
      '<p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
      slideTexts.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('') +
      '</Relationships>',
  );
  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
      '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
      '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="3200"/></a:lvl1pPr></p:titleStyle>' +
      '<p:bodyStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle>' +
      '<p:otherStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>',
  );
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>',
  );
  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">' +
      '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
  );
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>',
  );
  zip.file('ppt/theme/theme1.xml', PPTX_THEME);
  slideTexts.forEach((text, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, slideXml(text));
    zip.file(
      `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>',
    );
  });
  return zip.generateAsync({ type: 'nodebuffer' });
}

// --- Fixtures ---

const startedAt = Date.now();
const root = await mkdtemp(path.join(os.tmpdir(), 'yourtool-doc-test-'));
const workRoot = path.join(root, 'work');
await mkdir(workRoot, { recursive: true });

const txtBuf = Buffer.from('Hello from YourTool.\nThis is a plain text file.\nSecond line here.\n', 'utf8');
const mdBuf = Buffer.from(
  '# YourTool Test\n\nHello from **YourTool**. This is *markdown*.\n\n- item one\n- item two\n\n## Section Two\n\nA [link](https://example.com) and `code`.\n',
  'utf8',
);
const htmlBuf = Buffer.from(
  '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Test</title></head><body><h1>YourTool Test Page</h1><p>Hello from YourTool. This is an HTML page.</p><ul><li>item one</li><li>item two</li></ul></body></html>',
  'utf8',
);
const rtfBuf = Buffer.from(
  '{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0 Times New Roman;}}\n\\f0\\fs24 Hello from YourTool. This is an RTF document.\\par\nSecond RTF paragraph.\\par\n}\n',
  'utf8',
);
const csvBuf = Buffer.from('Name,Age,City\nGopal,21,Chandigarh\nMili,19,Patiala\n', 'utf8');
const jsonBuf = Buffer.from('[{"name":"Gopal","age":21,"city":"Chandigarh"},{"name":"Mili","age":19,"city":"Patiala"}]', 'utf8');
const xmlBuf = Buffer.from('<rows><row><name>Gopal</name><age>21</age><city>Chandigarh</city></row><row><name>Mili</name><age>19</age><city>Patiala</city></row></rows>', 'utf8');
const sqlBuf = Buffer.from("INSERT INTO people (name, age, city) VALUES ('Gopal', 21, 'Chandigarh'), ('Mili', 19, 'Patiala');\n", 'utf8');
const emlBuf = Buffer.from(
  'From: gopal@example.com\nTo: mili@example.com\nSubject: YourTool EML Test\nDate: Fri, 27 Nov 2026 10:00:00 +0530\nContent-Type: text/plain; charset="utf-8"\n\nHello Mili,\n\nThis is a test email body for conversion.\n\nRegards,\nGopal\n',
  'utf8',
);
const pdfBuf = await readFile(path.join(fixturesDir, 'fixtures', 'text-5page.pdf'));
const docxBuf = await makeDocx();
const xlsxBuf = await sofficeFixture(csvBuf, 'csv', 'xlsx', root);
const docBuf = await sofficeFixture(docxBuf, 'docx', 'doc', root);
const odtBuf = await sofficeFixture(docxBuf, 'docx', 'odt', root);
const epubBuf = await sofficeFixture(docxBuf, 'docx', 'epub', root);
const xlsBuf = await sofficeFixture(xlsxBuf, 'xlsx', 'xls', root);
const pptxBuf = await makePptx(['YourTool Slide One', 'YourTool Slide Two']);
const pptx1Buf = await makePptx(['YourTool Single Slide']);

check('fixtures: docx is a zip', isZip(docxBuf), true);
check('fixtures: xlsx is a zip', isZip(xlsxBuf), true);
check('fixtures: doc is OLE', docBuf.subarray(0, 4).toString('hex'), 'd0cf11e0');
check('fixtures: odt is a zip', isZip(odtBuf), true);
check('fixtures: epub is a zip', isZip(epubBuf), true);
check('fixtures: xls is OLE', xlsBuf.subarray(0, 4).toString('hex'), 'd0cf11e0');
check('fixtures: pptx is a zip', isZip(pptxBuf), true);
check('fixtures: pdf has 5-page magic', isPdf(pdfBuf), true);

// --- The conversion runner ---

// Converts via the module, checks magic bytes, and checks the
// module left no temp files behind in the workdir it was given.
async function convertOk(name, buffer, fromExt, toExt, magic, contentNeedle, overrides = {}) {
  const workdir = await mkdtemp(path.join(workRoot, 'w-'));
  let result;
  try {
    result = await convertFile({ buffer, fromExt, toExt, workdir });
  } catch (err) {
    check(`${name}: converts without throwing`, err.message, '(no error)');
    return null;
  }
  check(`${name}: output non-empty`, result.buffer.length > 0, true);
  check(`${name}: magic bytes`, magic(result.buffer), true);
  if (contentNeedle) check(`${name}: content kept`, textHas(result.buffer, contentNeedle), true);
  check(`${name}: filename`, result.filename, overrides.filename ?? `converted.${String(toExt).toLowerCase()}`);
  const expectedMime = overrides.mime ?? SUPPORTED.find((p) => p.from === String(fromExt).toLowerCase() && p.to === String(toExt).toLowerCase())?.mime;
  check(`${name}: mime`, result.mime, expectedMime);
  const leftovers = await readdir(workdir);
  check(`${name}: no temp files left`, leftovers.length, 0);
  return result;
}

async function convertThrows(name, buffer, fromExt, toExt, message) {
  const workdir = await mkdtemp(path.join(workRoot, 'w-'));
  let thrown = null;
  try {
    await convertFile({ buffer, fromExt, toExt, workdir });
  } catch (err) {
    thrown = err;
  }
  check(`${name}: throws`, thrown !== null, true);
  if (message) check(`${name}: error message`, thrown?.message, message);
  const leftovers = await readdir(workdir);
  check(`${name}: no temp files left after failure`, leftovers.length, 0);
}

// Pulls the text out of a PDF (round-trip checks below).
async function pdfTextHas(buffer, needle) {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer), disableWorker: true }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((item) => item.str || '').join(' ');
    page.cleanup();
  }
  return { pages: pdf.numPages, has: text.includes(needle) };
}

// A .pptx built in code must open in LibreOffice and come back as
// a PDF with the text still in it.
async function pptxRoundTrip(name, pptxBuffer, expectText, expectPages = 1) {
  const back = await sofficeFixture(pptxBuffer, 'pptx', 'pdf', root);
  check(`${name}: round-trips through LibreOffice`, isPdf(back), true);
  const info = await pdfTextHas(back, expectText);
  check(`${name}: round-trip has ${expectPages} page(s)`, info.pages, expectPages);
  check(`${name}: round-trip keeps text`, info.has, true);
}

// --- SUPPORTED list invariants ---
const keys = SUPPORTED.map((p) => `${p.from}>${p.to}`);
check('supported: no duplicate pairs', new Set(keys).size, keys.length);
check('supported: 72 pairs', SUPPORTED.length, 72);
check('supported: no epub input', SUPPORTED.some((p) => p.from === 'epub'), false);
check('supported: no mobi anywhere', SUPPORTED.some((p) => p.from === 'mobi' || p.to === 'mobi'), false);
check('supported: no msg anywhere', SUPPORTED.some((p) => p.from === 'msg' || p.to === 'msg'), false);
check('supported: pdf->docx offered in hub', SUPPORTED.some((p) => p.from === 'pdf' && p.to === 'docx'), true);
check('supported: all lowercase exts', SUPPORTED.every((p) => p.from === p.from.toLowerCase() && p.to === p.to.toLowerCase()), true);

// --- Documents ---
await convertOk('docx->pdf', docxBuf, 'docx', 'pdf', isPdf);
await convertOk('docx->txt', docxBuf, 'docx', 'txt', (b) => !isZip(b), 'YourTool');
await convertOk('docx->epub', docxBuf, 'docx', 'epub', isZip);
const docxPptx = await convertOk('docx->pptx', docxBuf, 'docx', 'pptx', isZip);
if (docxPptx) await pptxRoundTrip('docx->pptx', docxPptx.buffer, 'YourTool', 1);
await convertOk('docx->html', docxBuf, 'docx', 'html', (b) => !isZip(b), 'YourTool');
await convertOk('doc->pdf', docBuf, 'doc', 'pdf', isPdf);
await convertOk('doc->docx', docBuf, 'doc', 'docx', isZip);
await convertOk('doc->txt', docBuf, 'doc', 'txt', (b) => !isZip(b), 'YourTool');
await convertOk('doc->epub', docBuf, 'doc', 'epub', isZip);
const docPptx = await convertOk('doc->pptx', docBuf, 'doc', 'pptx', isZip);
if (docPptx) await pptxRoundTrip('doc->pptx', docPptx.buffer, 'YourTool', 1);
await convertOk('doc->html', docBuf, 'doc', 'html', (b) => !isZip(b), 'YourTool');
await convertOk('odt->pdf', odtBuf, 'odt', 'pdf', isPdf);
await convertOk('odt->docx', odtBuf, 'odt', 'docx', isZip);
await convertOk('odt->txt', odtBuf, 'odt', 'txt', (b) => !isZip(b), 'YourTool');
await convertOk('odt->epub', odtBuf, 'odt', 'epub', isZip);
const odtPptx = await convertOk('odt->pptx', odtBuf, 'odt', 'pptx', isZip);
if (odtPptx) await pptxRoundTrip('odt->pptx', odtPptx.buffer, 'YourTool', 1);
await convertOk('odt->html', odtBuf, 'odt', 'html', (b) => !isZip(b), 'YourTool');
await convertOk('rtf->pdf', rtfBuf, 'rtf', 'pdf', isPdf);
await convertOk('rtf->docx', rtfBuf, 'rtf', 'docx', isZip);
await convertOk('rtf->txt', rtfBuf, 'rtf', 'txt', (b) => !isZip(b), 'YourTool');
await convertOk('rtf->epub', rtfBuf, 'rtf', 'epub', isZip);
const rtfPptx = await convertOk('rtf->pptx', rtfBuf, 'rtf', 'pptx', isZip);
if (rtfPptx) await pptxRoundTrip('rtf->pptx', rtfPptx.buffer, 'YourTool', 1);
await convertOk('rtf->html', rtfBuf, 'rtf', 'html', (b) => !isZip(b), 'YourTool');
await convertOk('txt->pdf', txtBuf, 'txt', 'pdf', isPdf);
await convertOk('txt->docx', txtBuf, 'txt', 'docx', isZip);
await convertOk('txt->epub', txtBuf, 'txt', 'epub', isZip);
const txtPptx = await convertOk('txt->pptx', txtBuf, 'txt', 'pptx', isZip);
if (txtPptx) await pptxRoundTrip('txt->pptx', txtPptx.buffer, 'Hello from YourTool', 1);
await convertOk('html->pdf', htmlBuf, 'html', 'pdf', isPdf);
await convertOk('html->docx', htmlBuf, 'html', 'docx', isZip);
await convertOk('html->txt', htmlBuf, 'html', 'txt', (b) => !isZip(b), 'YourTool');
await convertOk('html->epub', htmlBuf, 'html', 'epub', isZip);
await convertOk('md->pdf', mdBuf, 'md', 'pdf', isPdf);
await convertOk('md->docx', mdBuf, 'md', 'docx', isZip);
await convertOk('md->txt', mdBuf, 'md', 'txt', (b) => !isZip(b), 'YourTool');
await convertOk('md->epub', mdBuf, 'md', 'epub', isZip);
await convertOk('md->html', mdBuf, 'md', 'html', (b) => !isZip(b), 'YourTool');
await convertOk('eml->pdf', emlBuf, 'eml', 'pdf', isPdf);
await convertOk('eml->txt', emlBuf, 'eml', 'txt', (b) => !isZip(b), 'Hello Mili');
await convertOk('eml->docx', emlBuf, 'eml', 'docx', isZip);

// --- Presentations ---
await convertOk('pptx->pdf', pptxBuf, 'pptx', 'pdf', isPdf);
await convertOk('pptx->txt', pptxBuf, 'pptx', 'txt', (b) => !isZip(b), 'Slide One');
const jpg2 = await convertOk('pptx->jpg (2 slides)', pptxBuf, 'pptx', 'jpg', isZip, null, { filename: 'converted.zip', mime: 'application/zip' });
if (jpg2) {
  const zip = await JSZip.loadAsync(jpg2.buffer);
  const names = Object.keys(zip.files).sort();
  check('pptx->jpg (2 slides): zip holds 2 jpgs', JSON.stringify(names), JSON.stringify(['slide-01.jpg', 'slide-02.jpg']));
  const first = await zip.file('slide-01.jpg').async('nodebuffer');
  check('pptx->jpg (2 slides): first entry is a JPEG', isJpeg(first), true);
}
await convertOk('pptx->jpg (1 slide)', pptx1Buf, 'pptx', 'jpg', isJpeg);
const pptxDocx = await convertOk('pptx->docx', pptxBuf, 'pptx', 'docx', isZip);
if (pptxDocx) {
  const zip = await JSZip.loadAsync(pptxDocx.buffer);
  const docXml = await zip.file('word/document.xml').async('string');
  check('pptx->docx: has slide text', docXml.includes('Slide One'), true);
  check('pptx->docx: has slide headings', docXml.includes('Slide 1'), true);
  const back = await sofficeFixture(pptxDocx.buffer, 'docx', 'pdf', root);
  check('pptx->docx: round-trips through LibreOffice', isPdf(back), true);
}

// --- PDF out ---
await convertOk('pdf->txt', pdfBuf, 'pdf', 'txt', (b) => !isZip(b), 'quick brown fox');
const pptxOut = await convertOk('pdf->pptx', pdfBuf, 'pdf', 'pptx', isZip);
if (pptxOut) {
  // Round-trip: the generated .pptx must open in LibreOffice and
  // come back as a 5-page PDF (one slide per PDF page).
  const back = await sofficeFixture(pptxOut.buffer, 'pptx', 'pdf', root);
  check('pdf->pptx: round-trips through LibreOffice', isPdf(back), true);
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(back), disableWorker: true }).promise;
  check('pdf->pptx: round-trip has 5 pages', pdf.numPages, 5);
}
const pdfDocx = await convertOk('pdf->docx', pdfBuf, 'pdf', 'docx', isZip);
if (pdfDocx) {
  const zip = await JSZip.loadAsync(pdfDocx.buffer);
  const docXml = await zip.file('word/document.xml').async('string');
  check('pdf->docx: has PDF text', docXml.includes('quick brown fox'), true);
}

// --- Spreadsheets ---
await convertOk('xls->pdf', xlsBuf, 'xls', 'pdf', isPdf);
await convertOk('xls->xlsx', xlsBuf, 'xls', 'xlsx', isZip);
await convertOk('xls->csv', xlsBuf, 'xls', 'csv', (b) => !isZip(b), 'Gopal');
await convertOk('xls->html', xlsBuf, 'xls', 'html', (b) => !isZip(b), 'Gopal');
await convertOk('xls->txt', xlsBuf, 'xls', 'txt', (b) => !isZip(b), 'Gopal');
await convertOk('xlsx->pdf', xlsxBuf, 'xlsx', 'pdf', isPdf);
await convertOk('xlsx->csv', xlsxBuf, 'xlsx', 'csv', (b) => !isZip(b), 'Gopal');
await convertOk('xlsx->html', xlsxBuf, 'xlsx', 'html', (b) => !isZip(b), 'Gopal');
await convertOk('xlsx->xls', xlsxBuf, 'xlsx', 'xls', (b) => b.subarray(0, 4).toString('hex') === 'd0cf11e0');
await convertOk('xlsx->txt', xlsxBuf, 'xlsx', 'txt', (b) => !isZip(b), 'Gopal');
await convertOk('csv->pdf', csvBuf, 'csv', 'pdf', isPdf);
await convertOk('csv->xlsx', csvBuf, 'csv', 'xlsx', isZip);
await convertOk('csv->txt', csvBuf, 'csv', 'txt', (b) => !isZip(b), 'Gopal');
await convertOk('csv->html', csvBuf, 'csv', 'html', (b) => !isZip(b), 'Gopal');

// --- Structured data ---
await convertOk('json->csv', jsonBuf, 'json', 'csv', (b) => !isZip(b), 'Gopal');
await convertOk('json->xlsx', jsonBuf, 'json', 'xlsx', isZip);
await convertOk('json->pdf', jsonBuf, 'json', 'pdf', isPdf);
await convertOk('json->txt', jsonBuf, 'json', 'txt', (b) => !isZip(b), 'Gopal');
await convertOk('xml->csv', xmlBuf, 'xml', 'csv', (b) => !isZip(b), 'Gopal');
await convertOk('xml->xlsx', xmlBuf, 'xml', 'xlsx', isZip);
await convertOk('xml->pdf', xmlBuf, 'xml', 'pdf', isPdf);
await convertOk('xml->txt', xmlBuf, 'xml', 'txt', (b) => !isZip(b), 'Gopal');
await convertOk('sql->csv', sqlBuf, 'sql', 'csv', (b) => !isZip(b), 'Gopal');
await convertOk('sql->xlsx', sqlBuf, 'sql', 'xlsx', isZip);
await convertOk('sql->pdf', sqlBuf, 'sql', 'pdf', isPdf);
await convertOk('sql->txt', sqlBuf, 'sql', 'txt', (b) => !isZip(b), 'Gopal');

// --- Rejections ---
await convertThrows('unsupported: epub->pdf', epubBuf, 'epub', 'pdf', 'Unsupported conversion');
await convertThrows('unsupported: msg->pdf', Buffer.from('garbage', 'utf8'), 'msg', 'pdf', 'Unsupported conversion');
await convertThrows('unsupported: docx->mobi', docxBuf, 'docx', 'mobi', 'Unsupported conversion');
await convertThrows('unsupported: txt->txt', txtBuf, 'txt', 'txt', 'Unsupported conversion');
await convertThrows('unsupported: uppercase ext normalised, still unsupported', docxBuf, 'DOCX', 'MOBI', 'Unsupported conversion');
await convertThrows('bad input: garbage docx', Buffer.from('this is not a docx file at all, just plain garbage bytes', 'utf8'), 'docx', 'pdf');
await convertThrows('bad input: garbage xls', Buffer.from('this is not a spreadsheet', 'utf8'), 'xls', 'csv');
await convertThrows('bad input: garbage pdf', Buffer.from('this is not a pdf file', 'utf8'), 'pdf', 'txt');
await convertThrows('bad input: garbage rtf', Buffer.from('this is not an rtf file', 'utf8'), 'rtf', 'pdf');
await convertThrows('bad input: empty buffer', Buffer.alloc(0), 'docx', 'pdf', 'No file data supplied');
await convertThrows('bad input: bad json', Buffer.from('{not json', 'utf8'), 'json', 'csv', 'Could not parse this JSON file');
await convertThrows('bad input: sql without INSERT', Buffer.from('SELECT * FROM people;', 'utf8'), 'sql', 'csv', 'No simple INSERT INTO ... VALUES statements found in this SQL file');

// Uppercase extensions that ARE supported still work (normalised).
await convertOk('case: DOCX->PDF upper', docxBuf, 'DOCX', 'PDF', isPdf);

await rm(root, { recursive: true, force: true });

const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`\nDocuments: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`} (${seconds}s)`);
if (failures.length > 0) process.exit(1);
