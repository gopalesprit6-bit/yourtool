// Direct advertising campaigns: ads the site owner sells himself,
// configured in public/js/site-config.js (ads.campaigns). No ad
// network is involved, so a campaign shows as soon as it is enabled
// in that one file — on the website and in the installed app (PWA),
// which load the same config.
//
// A campaign only shows when all of these are true:
//   - enabled is true,
//   - today is inside its start/end dates (either may be empty),
//   - its placement matches this page ('homepage', 'belowTool' for
//     tool pages, or 'both'),
//   - its frequency cap allows it ('always', 'once-per-session' or
//     'once-per-day' per visitor, remembered on their device).
//
// Anything malformed is skipped silently: a broken campaign must
// never leave an empty box or an error on a tool page. Every campaign
// is labelled "Ad" and its link is rel="sponsored", as search engines
// and honest advertising require.

const TYPES = ['image', 'video', 'text'];
const PLACEMENTS = ['homepage', 'belowTool', 'both'];
const FREQUENCIES = ['always', 'once-per-session', 'once-per-day'];

// Media and links must be https, or a path on this site (relative or
// root-relative). Anything else (http, javascript:, data:) is refused.
function safeUrl(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!url) return '';
  if (/^https:\/\//i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return '';
  if (url.startsWith('//')) return '';
  return url;
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
    ? value.trim()
    : '';
}

// Checks one campaign object and returns a clean copy, or null when
// it must not be shown. `today` is a 'YYYY-MM-DD' string in the
// visitor's local time; date strings compare correctly as text.
export function normalizeCampaign(raw, today) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.enabled !== true) return null;
  const type = TYPES.includes(raw.type) ? raw.type : '';
  if (!type) return null;
  const src = safeUrl(raw.src);
  const headline = typeof raw.headline === 'string' ? raw.headline.trim().slice(0, 160) : '';
  if (type !== 'text' && !src) return null;
  if (type === 'text' && !headline) return null;
  const start = validDate(raw.start);
  const end = validDate(raw.end);
  if (start && today < start) return null;
  if (end && today > end) return null;
  return {
    type,
    src,
    poster: safeUrl(raw.poster),
    headline,
    link: safeUrl(raw.link),
    start,
    end,
    placement: PLACEMENTS.includes(raw.placement) ? raw.placement : 'both',
    frequency: FREQUENCIES.includes(raw.frequency) ? raw.frequency : 'always',
    maxPerPage: Number.isFinite(raw.maxPerPage) && raw.maxPerPage > 0
      ? Math.floor(raw.maxPerPage)
      : 1,
  };
}

// Which placement this page is: the homepage, or below-tool for
// everything else (tool pages and the Tools Hub). Legal/info pages
// get neither — ads do not belong on the privacy policy.
export function placementForPath(pathname) {
  const path = String(pathname || '');
  if (/(^|\/)(index\.html)?$/.test(path) && !path.includes('/tools/')) return 'homepage';
  if (path.includes('/tools/') || path.endsWith('/tools-hub.html')) return 'belowTool';
  return '';
}

// The campaigns that may show on this placement today, in config
// order, capped at maxPerPage. Pure, so it can be unit-tested.
export function pickCampaigns(campaigns, placement, today, maxPerPage) {
  if (!placement || !Array.isArray(campaigns)) return [];
  const cap = Number.isFinite(maxPerPage) && maxPerPage > 0 ? Math.floor(maxPerPage) : 1;
  const picked = [];
  for (const raw of campaigns) {
    const campaign = normalizeCampaign(raw, today);
    if (!campaign) continue;
    if (campaign.placement !== 'both' && campaign.placement !== placement) continue;
    picked.push(campaign);
    if (picked.length >= cap) break;
  }
  return picked;
}

function campaignKey(campaign) {
  return `yourtool_campaign_${campaign.headline || campaign.src}`.slice(0, 120);
}

// Frequency cap check. Storage failures (private mode, blocked
// storage) mean "show it": a cap that cannot be remembered should
// not hide a paid campaign.
function frequencyAllows(campaign, today) {
  try {
    if (campaign.frequency === 'once-per-session') {
      return !sessionStorage.getItem(campaignKey(campaign));
    }
    if (campaign.frequency === 'once-per-day') {
      return localStorage.getItem(campaignKey(campaign)) !== today;
    }
  } catch {
    return true;
  }
  return true;
}

function rememberShown(campaign, today) {
  try {
    if (campaign.frequency === 'once-per-session') {
      sessionStorage.setItem(campaignKey(campaign), '1');
    } else if (campaign.frequency === 'once-per-day') {
      localStorage.setItem(campaignKey(campaign), today);
    }
  } catch {
    // Cap simply will not stick; the ad still showed correctly.
  }
}

// Builds the ad element: an "Ad" label, the media or headline, and a
// caption. Wrapped in a sponsored link when the campaign has one.
export function buildCampaignElement(campaign) {
  const card = document.createElement('figure');
  card.className = 'custom-ad-card campaign-card';
  const badge = document.createElement('span');
  badge.className = 'custom-ad-badge';
  badge.textContent = 'Ad';
  card.appendChild(badge);

  if (campaign.type === 'video') {
    const video = document.createElement('video');
    video.src = campaign.src;
    if (campaign.poster) video.poster = campaign.poster;
    video.autoplay = true;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('aria-label', campaign.headline || 'Advertisement');
    card.appendChild(video);
  } else if (campaign.type === 'image') {
    const img = document.createElement('img');
    img.src = campaign.src;
    img.alt = campaign.headline || 'Advertisement';
    img.loading = 'lazy';
    card.appendChild(img);
  }

  if (campaign.headline) {
    const caption = document.createElement('figcaption');
    caption.className = 'campaign-headline';
    caption.textContent = campaign.headline;
    card.appendChild(caption);
  }

  if (campaign.link) {
    const link = document.createElement('a');
    link.href = campaign.link;
    link.target = '_blank';
    link.rel = 'sponsored noopener';
    link.appendChild(card);
    return link;
  }
  return card;
}

function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Called from site.js with SITE_CONFIG.ads. Renders the active
// campaigns for this page just above the footer. No-op when there
// are none, which is the default.
export function initCampaigns(ads) {
  if (typeof document === 'undefined') return;
  if (window.location.pathname.includes('/admin')) return;
  const placement = placementForPath(window.location.pathname);
  const today = localToday();
  const campaigns = pickCampaigns(ads?.campaigns, placement, today, ads?.maxPerPage)
    .filter((campaign) => frequencyAllows(campaign, today));
  if (!campaigns.length) return;

  const wrap = document.createElement('div');
  wrap.className = 'campaigns';
  wrap.setAttribute('aria-label', 'Advertisement');
  for (const campaign of campaigns) {
    wrap.appendChild(buildCampaignElement(campaign));
    rememberShown(campaign, today);
  }
  const footer = document.querySelector('.site-footer');
  if (footer) footer.before(wrap);
  else document.body.appendChild(wrap);
}
