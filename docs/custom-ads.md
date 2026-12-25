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

## Placements, sponsorship and tracking

Three placements are sold as a fixed monthly sponsorship (see the
Advertise page for indicative starting rates): homepage top, tool
page header (top of tool pages, above the tool), and the post-tool
area (below the tool, above the footer — set `position: 'bottom'`).
One direct sponsor shows per page.

Set `name` on the simple ad or campaign to the sponsor's name. Clicks
are counted in Google Analytics as `ad_click` events (impressions as
`ad_impression`) once the visitor has accepted cookies, and sponsor
links automatically gain UTM tags (`utm_source=yourtool`,
`utm_medium=poster`, `utm_campaign=<sponsor name>`) unless the link
already carries its own. Use those numbers for the sponsor's monthly
report — never estimate clicks.
