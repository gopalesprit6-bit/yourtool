// YourTool site settings. This is the one file to edit to control
// analytics and advertising.
//
// How it works:
// 1. Open this file on GitHub (public/js/site-config.js) and click Edit.
// 2. Change a setting below (for example paste an analytics ID).
// 3. Commit the change. GitHub Pages republishes the site in a minute
//    or two, and the new setting is live for every visitor — on the
//    website and in the installed app (PWA) alike, because both load
//    this same file.
// 4. To switch something off, undo the change and commit again.
//
// Only people with access to the GitHub repository can change this
// file, so that access is the real admin control. There is no login
// on the website itself, and visitors never need an account.
//
// The admin page (public/admin/index.html, served at /public/admin/)
// explains each setting and shows what is currently switched on.
// Full account setup steps are in docs/launch-accounts.md.

export const SITE_CONFIG = {
  // Visitor analytics. OFF by default: while provider or id is empty,
  // no analytics script loads and nothing is measured.
  //
  // To switch on, set provider and id, for example:
  //   provider: 'ga4',          id: 'G-XXXXXXXXXX'   (Google Analytics 4)
  //   provider: 'goatcounter',  id: 'yourcode'       (your GoatCounter code)
  //   provider: 'plausible',    id: 'yourtool.example' (your domain)
  //
  // Even when switched on, the analytics script only loads after the
  // visitor accepts the cookie banner, the same promise the ad code
  // keeps. Counts will therefore miss visitors who decline — that is
  // deliberate, and the Privacy page says so.
  analytics: {
    provider: 'ga4',
    id: 'G-3T3DBKPPYE',
  },

  ads: {
    // Master switch for ad-network code (AdSense or another network's
    // snippet pasted into the slots below). False means no network ad
    // code loads anywhere. Direct campaigns (further down) have their
    // own per-campaign switch and are not affected by this one.
    //
    // Google AdSense: keep this false until the custom domain is
    // approved and a real publisher ID exists. After approval, add
    // ads.txt at the domain root (see docs/seo-launch.md), then paste
    // the AdSense ad unit code into the slots below.
    enabled: false,

    // Where network ads may appear. Each slot takes the HTML/script
    // code your ad network gives you. Leave a slot empty to keep it off.
    slots: {
      // Below the tool on tool pages.
      belowTool: '',
      // Near the bottom of the homepage.
      homepage: '',
    },

    // Show at most this many ads (network slots and direct campaigns
    // combined are capped separately per type) on one page.
    // One top poster + one bottom poster on tool pages;
    // the homepage shows only its own top poster.
    maxPerPage: 2,

    // ===== EASIEST WAY TO RUN AN AD (no code) =====
    // 1. On GitHub open the public/ads folder > Add file > Upload files.
    // 2. Upload the company poster renamed to poster.jpg (or poster.png),
    //    OR their video renamed to video.mp4. Commit the upload.
    // 3. Put the advertiser's website address between the quotes on the
    //    link line below, then commit this file. Done - the poster/video
    //    shows on every page and in the installed app automatically.
    // To remove the ad, delete poster/video from public/ads on GitHub.
    // While no poster/video file exists, the campaigns below run instead.
    simple: {
      // Off while the three placement campaigns below run, so the
      // single uploaded poster.jpg does not replace them. Set to
      // true (or remove this line) to go back to the one-poster way.
      enabled: false,
      link: 'https://www.youtube.com/@gopalesprit',
      headline: '',
      // Sponsor name used in click tracking and UTM tags
      // (utm_campaign). Set it to the advertiser's name when a paid
      // poster runs, e.g. name: 'acme-coaching'.
      name: 'gopalesprit',
      // Ad position: 'top' (below the header, above the tool) or
      // 'bottom' (above the footer). Change the word to switch.
      position: 'top',
    },

    // Direct campaigns: ads sold by the site owner, shown without any
    // ad network. Add one object per campaign and set enabled: true;
    // that single change is all it takes — the campaign then appears
    // on the website and in the installed app. Set enabled: false (or
    // delete the object) to stop it. Campaigns outside their date
    // window never show.
    //
    // Fields:
    //   type       'image' | 'video' | 'text'
    //   src        image or video URL (https, or a path on this site).
    //              Not needed for text campaigns.
    //   poster     optional poster image URL for video campaigns.
    //   headline   short text shown with the ad (required for text).
//   name       sponsor name for click tracking / UTM campaign tag.
    //   body       optional second line (text/poster campaigns).
    //   cta        optional button text, e.g. 'Watch on YouTube'.
    //   style      'poster' for a designed text card (no image file
    //              needed); leave empty for a plain text card.
    //   link       where a click goes (https, or a path on this site).
    //   start/end  'YYYY-MM-DD' dates, both inclusive. Either may be
    //              left empty for no limit on that side.
    //   placement  'belowTool' (tool pages), 'homepage', or 'both'.
    //   frequency  'always', 'once-per-session' or 'once-per-day'
    //              (per visitor, remembered on their device).
    //   maxPerPage optional cap for this campaign (default 1).
    //   enabled    true to run the campaign.
    //
    // Example (remove the // marks and fill in real values to use):
    // {
    //   type: 'image',
    //   src: 'https://advertiser.example/banner.png',
    //   poster: '',
    //   headline: 'Advertiser headline here',
    //   link: 'https://advertiser.example/',
    //   start: '2027-01-01',
    //   end: '2027-01-31',
    //   placement: 'both',
    //   frequency: 'always',
    //   maxPerPage: 1,
    //   enabled: true,
    // },
    campaigns: [
      {
        type: 'image',
        src: '../ads/poster-home.svg',
        headline: 'gopalesprit - new English songs every Monday',
        name: 'gopalesprit-home',
        link: 'https://www.youtube.com/@gopalesprit',
        placement: 'homepage',
        position: 'top',
        frequency: 'always',
        dismiss: 'session',
        enabled: true,
      },
      {
        type: 'image',
        src: '../ads/poster-tool-top.svg',
        headline: 'gopalesprit - new English songs every Monday',
        name: 'gopalesprit-tool-top',
        link: 'https://www.youtube.com/@gopalesprit',
        placement: 'belowTool',
        position: 'top',
        frequency: 'always',
        dismiss: 'session',
        enabled: true,
      },
      {
        type: 'image',
        src: '../ads/poster-tool-bottom.svg',
        headline: 'gopalesprit - listen on YouTube',
        name: 'gopalesprit-tool-bottom',
        link: 'https://www.youtube.com/@gopalesprit',
        placement: 'belowTool',
        position: 'bottom',
        frequency: 'always',
        dismiss: 'session',
        enabled: true,
      },
    ],
  },
};
