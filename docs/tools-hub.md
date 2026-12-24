# Tools Hub

`/tools-hub.html` is the everyday-tools hub next to the PDF tools. It has
search, category filters, links to every existing PDF tool, and a first
batch of client-side tools:

- Images: compressor, converter (JPG/PNG/WebP), resizer, color picker
- Security: password generator
- Text: word counter, case converter, Lorem ipsum generator
- Developer: JSON formatter, Base64 codec, URL codec
- Calculators: unit converter, percentage, EMI, age
- Creator: YouTube title counter, hashtag generator
- Business: invoice generator (print / save as PDF)

Every hub tool runs locally in the browser; files and text are never
uploaded. Implementation: `public/tools-hub.html`, `public/css/tools-hub.css`,
`public/js/tools-hub.js`. Static checks: `node tests/test-tools-hub.mjs`.

Next batches can add more tools by appending one entry to the `TOOLS` array
in `public/js/tools-hub.js` — search and categories pick it up automatically.
