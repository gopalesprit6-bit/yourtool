# Open-source credits

YourTool's editors and universal reader are original code. Where a task needs
a specialist parser or renderer, the page loads one of these open-source
libraries from a pinned CDN version, only when you open a file that needs it.
No library code is copied into this repository.

| Library | Version | Licence | Used for | Project |
| --- | --- | --- | --- | --- |
| PDF.js (Mozilla) | 3.11.174 and 6.5.438 | Apache License 2.0 | Rendering PDF pages in the Universal File Opener and PDF Editor | https://mozilla.github.io/pdf.js/ |
| pdf-lib (@cantoo fork) | 2.11.1 | MIT | Saving edited PDFs | https://github.com/cantoo/pdf-lib |
| mammoth | 1.8.0 | BSD 2-Clause | Converting DOCX to readable HTML | https://github.com/mwilliamson/mammoth.js |
| SheetJS (xlsx) | 0.18.5 | Apache License 2.0 | Reading and writing XLSX/XLS/ODS spreadsheets | https://sheetjs.com/ |
| JSZip | 3.10.1 | MIT (elected from its dual MIT/GPL offer) | Reading ZIP archives, EPUB books and PPTX presentations | https://stuk.github.io/jszip/ |
| marked | 12.0.2 | MIT | Rendering Markdown to HTML | https://marked.js.org/ |
| Tesseract.js | 5.1.1 | Apache License 2.0 | OCR engine for Image to Text (English and Hindi), loaded on first use with its language data | https://github.com/naptha/tesseract.js |
| qrcode | 1.5.4 | MIT | Drawing QR codes (email, SMS, phone, location, UPI, Wi-Fi, vCard) | https://github.com/soldair/node-qrcode |
| jsQR | 1.4.0 | Apache License 2.0 | Scanning QR codes from the camera or an image | https://github.com/cozmo/jsQR |
| JsBarcode | 3.12.1 | MIT | Drawing Code 128 and EAN-13 barcodes | https://github.com/lindell/JsBarcode |

EPUB chapter extraction, PPTX slide-text extraction, code syntax colouring,
PDF-to-Word text rebuilding, CSV/JSON handling, image editing, audio trimming (Web Audio API) and video
trimming (MediaRecorder) are original YourTool code using browser built-ins.

Each library remains under its own licence; copyright belongs to its authors.
Licence texts are available from the project links above and inside the
distributed packages.
