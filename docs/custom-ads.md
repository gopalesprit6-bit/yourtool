# Custom ads on YourTool — how to change, pause or remove one

YourTool has two separate ad systems, both controlled from one file:
`public/js/site-config.js`.

1. **Direct campaigns** (`ads.campaigns`) — ads you sell or run
   yourself. No ad network, no approval. This is where the example
   gopalesprit YouTube ad lives.
2. **Ad-network slots** (`ads.enabled` + `ads.slots`) — for Google
   AdSense later. This stays **off** (`enabled: false`) until the
   custom domain is connected and AdSense approves the site. Direct
   campaigns work whether or not AdSense is on.

Because the website and the installed app (PWA) load the same config
file, one commit changes the ad everywhere — web, phone app, every
browser. There is no server and no login; only someone with access to
this GitHub repository can change ads, and that access is the admin
control. The admin page (`public/admin/`, served at `/public/admin/`)
shows what is currently running.

## Where ads appear

- Below the tool on tool pages and the Tools Hub, and near the bottom
  of the homepage — always above the footer, never covering the tool.
- Every ad is labelled **Advertisement**, has a close (×) button, and
  its link carries `rel="sponsored"`.
- Closing an ad hides it on that visitor's device for 7 days.
- At most one ad shows per page (`ads.maxPerPage: 1`).

## The example ad running now

A poster-style text campaign for the gopalesprit YouTube channel:

```js
{
  type: 'text',
  style: 'poster',
  headline: 'gopalesprit — a new English song every Monday',
  body: 'Original English songs with sing-along Shorts through the week. Listen free on YouTube.',
  cta: 'Watch on YouTube',
  link: 'https://www.youtube.com/@gopalesprit',
  start: '',
  end: '',
  placement: 'both',
  frequency: 'once-per-day',
  maxPerPage: 1,
  enabled: true,
}
```

`frequency: 'once-per-day'` means each visitor sees it at most once a
day. The poster artwork is CSS plus an inline SVG play button — no
image file is needed.

## Change the ad (text, link, image or video)

1. Open `public/js/site-config.js` on GitHub and click **Edit**
   (pencil icon):
   https://github.com/gopalesprit6-bit/yourtool/edit/main/public/js/site-config.js
2. Find the campaign inside `ads.campaigns` and change the fields:
   - **Text:** edit `headline`, `body` and `cta` (button text).
   - **Link:** edit `link` — where a click goes. Must start with
     `https://` (or be a path on this site).
   - **Image poster:** set `type: 'image'` and add
     `src: 'https://…/banner.png'` (an https image URL, or a path on
     this site such as `ads/banner.png` after uploading the image to
     `public/ads/` in the repo). Keep `headline` as the caption and
     remove `style: 'poster'`.
   - **Video:** set `type: 'video'`, add `src: 'https://…/ad.mp4'`
     and optionally `poster: 'https://…/poster.jpg'`. Videos play
     muted, looped and inline, as browsers require.
   - **Dates:** `start` / `end` as `'YYYY-MM-DD'` (both inclusive).
     Leave either empty for no limit. Outside the window the ad
     never shows.
   - **Placement:** `'both'`, `'homepage'` only, or `'belowTool'`
     (tool pages) only.
   - **Frequency:** `'once-per-day'`, `'once-per-session'`, or
     `'always'` (every page view — use sparingly).
3. Click **Commit changes**. GitHub Pages republishes in a minute or
   two; the new ad is then live for every visitor. Installed-app
   users get it on their next visit/update prompt.

To run a second advertiser, copy the whole `{ … }` campaign object,
paste it after the first one (keep the comma between them), and fill
in their values. Only the first `maxPerPage` campaigns show on a page,
in list order.

## Pause or remove the ad

- **Pause:** set `enabled: false` in the campaign and commit. The ad
  stops showing immediately; set it back to `true` to resume.
- **Remove completely:** delete the whole `{ … }` campaign object
  (leaving `campaigns: []` if it was the only one) and commit.
- **Undo a mistake:** every change is a Git commit, so the previous
  version can always be restored from the file's History on GitHub.

## Rules that keep the site safe

- Only run ads for things you are allowed to promote, with honest
  claims. Never label an ad as anything other than an advertisement.
- Never click your own AdSense ads once AdSense is on, and never ask
  visitors to click ads.
- Keep at most one ad per page and the frequency cap on — tools stay
  the main event; ads sit below them.
- AdSense (`ads.enabled`) stays off until the custom domain is live
  and Google approves the site. See `docs/launch-accounts.md` §4.
