# Opening files with YourTool

YourTool can appear in your device's "Open with" list for common files.
Everything still runs on your device — the file is handed to the
Universal File Opener in the browser and is never uploaded.

## Supported types

PDF, DOCX, XLSX, XLS, ODS, PPTX, TXT, CSV, JSON, Markdown, PNG, JPG,
GIF, WebP, SVG, MP3, WAV, OGG, MP4, WebM, MOV, ZIP and EPUB.

## How it is set up

- **Installed web app (PWA):** `public/manifest.json` declares
  `file_handlers` pointing at `tools/universal-file-opener.html`.
  The opener reads the handed-over file through the Launch Queue API
  (`window.launchQueue`). This works in Chromium-based browsers on
  Windows, macOS, Linux and ChromeOS once the app is installed;
  Windows then offers YourTool in "Open with" and in file-association
  settings for the types above.
- **Android app (TWA/APK):** `docs/twa-manifest.json` carries the same
  `fileHandlers`. Bubblewrap turns them into Android intent filters
  (VIEW/SEND) in the generated `AndroidManifest.xml`, so YourTool
  appears in Android's "Open with" list. After running
  `bubblewrap init`/`update`, check the generated manifest and add
  `android:scheme="content"` / `"file"` to the intent filter if your
  Bubblewrap version does not include them.
- **iOS limitation:** iOS does not let web apps register as file
  handlers. On iPhone/iPad, open YourTool first and pick the file, or
  use the share sheet to send text/links. A native iOS app would be
  needed for full "Open with" support there.

## Honest limits

- Old `.doc`/`.ppt` files and password-protected files may not open.
- Some video/audio codecs (for example HEVC) depend on the browser.
- File handling needs the installed app; a plain browser tab cannot
  register itself in the operating system's "Open with" list.
