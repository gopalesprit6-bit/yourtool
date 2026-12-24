# Custom ads

## Easiest way (no code)

1. On GitHub open `public/ads` > **Add file > Upload files**.
2. Upload the advertiser's poster renamed to `poster.jpg` (or
   `poster.png` / `poster.webp`), or their video renamed to
   `video.mp4` (or `video.webm`). Commit.
3. In `public/js/site-config.js`, put the advertiser's website
   address between the quotes on the `link` line inside the
   `simple` block. Commit.

The file is detected automatically and shown on the homepage, the
Tools Hub and every tool page, and in the installed app, labelled
"Advertisement" with a close button. Delete the file from
`public/ads` to stop the ad; the configured campaign then runs
again as fallback. Preview a file first on the admin page
(`public/admin/`).

## Campaigns (more control)

The `ads.campaigns` list in `public/js/site-config.js` supports
text/poster cards, dates, placement and frequency caps. The
example gopalesprit house ad runs there while no poster/video
file exists in `public/ads`.
