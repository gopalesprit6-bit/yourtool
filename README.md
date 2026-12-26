# YourTool

500+ free online tools for PDF, photo and document work — merge, split,
compress and convert PDFs, edit images and documents, run OCR, and use
calculators and text tools, all from one site.

Every tool runs in your browser. Files are processed on your device and
are never uploaded, and no account or sign-up is needed. The site also
installs as an app (PWA) and keeps working offline for its core tools.

Live site: https://gopalesprit6-bit.github.io/yourtool/

## How it is built

YourTool is a static site — plain HTML, CSS and JavaScript with no
server and no database. Each tool has its own page under
`public/tools/`, so a search for a tool lands on that tool directly.
The site is hosted on GitHub Pages from the `public/` folder.

To work on it locally, serve the `public/` folder with any static file
server, for example:

```sh
npx serve public
```

Then open the address it prints and pick a tool. There is nothing to
install and no build step.

## Layout

- `public/` — the live site: homepage, tool pages, styles, scripts,
  icons, sitemap and the PWA manifest/service worker.
- `public/js/site-config.js` — site settings, including analytics and
  sponsor poster placements.
- `public/ads/` — sponsor poster/video files shown on the site and in
  the installed app.
- `docs/` — launch, store, advertising and policy notes.
- `tests/` — checks for the site and its tools.

## Advertising

Sponsor placements (homepage top, tool page header and post-tool area)
are described on the Advertise page. Posters are changed by updating
the files in `public/ads/` and the settings in
`public/js/site-config.js`; the change reaches the website and the
installed app together.

## Open source credits

YourTool is built with open-source libraries including pdf.js,
pdf-lib, mammoth, SheetJS, JSZip, Tesseract.js and marked. Full
credits and licences are in `docs/open-source-credits.md` and
`NOTICE`.

## Copyright

Copyright © 2026 Gopal Kumar. All rights reserved. See `LICENSE`.
Viewing or forking this repository does not grant any right to copy,
reuse or redistribute the code or content.
