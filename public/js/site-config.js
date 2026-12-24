// YourTool site settings. This is the one file to edit to control ads.
//
// How to regulate ads:
// 1. Open this file on GitHub (public/js/site-config.js) and click Edit.
// 2. Set ads.enabled to true and paste your ad network code into a slot.
// 3. Commit the change. GitHub Pages republishes the site in a minute
//    or two, and the new setting is live for every visitor.
// 4. To stop ads, set ads.enabled back to false and commit again.
//
// Only people with access to the GitHub repository can change this
// file, so that access is the real admin control. There is no login
// on the website itself, and visitors never need an account.
//
// Google AdSense: keep enabled:false until the custom domain is
// approved and a real publisher ID exists. After approval, add
// ads.txt at the domain root (see docs/seo-launch.md), then paste
// the AdSense ad unit code into the slots below.

export const SITE_CONFIG = {
  ads: {
    // Master switch. False means no ad code loads anywhere.
    enabled: false,

    // Where ads may appear. Each slot takes the HTML/script code
    // your ad network gives you. Leave a slot empty to keep it off.
    slots: {
      // Below the tool on tool pages.
      belowTool: '',
      // Near the bottom of the homepage.
      homepage: '',
    },

    // Show at most one ad slot per page.
    maxPerPage: 1,
  },
};
