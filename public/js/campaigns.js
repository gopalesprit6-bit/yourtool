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
// is labelled "Advertisement", has a close button (dismissing hides
// it for a week, or only this visit when dismiss: 'session'),
// and its link is rel="sponsored", as
// search engines and honest advertising require. Campaigns render
// above the footer, below the tool, so they never cover the tool.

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

// --- Click tracking -------------------------------------------------
// Every sponsor link carries UTM tags so the advertiser can see
// YourTool visits in their own analytics, and every click is sent to
// Google Analytics (when the visitor accepted cookies and gtag is
// loaded) as an "ad_click" event. Impressions are sent the same way
// as "ad_impression" when the poster is rendered. Nothing is sent
// before consent, because gtag itself only loads after consent.
export function campaignSlug(campaign) {
  const raw = String(campaign?.name || campaign?.headline || 'sponsor')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (raw || 'sponsor').slice(0, 60);
}

export function withUtm(link, campaign) {
  if (!link) return link;
  try {
    const url = new URL(link, 'https://yourtool.invalid/');
    if (!url.searchParams.has('utm_source')) url.searchParams.set('utm_source', 'yourtool');
    if (!url.searchParams.has('utm_medium')) url.searchParams.set('utm_medium', 'poster');
    if (!url.searchParams.has('utm_campaign')) url.searchParams.set('utm_campaign', campaignSlug(campaign));
    // Relative links stay relative; absolute links keep their origin.
    if (/^https:\/\//i.test(link)) return url.href;
    const basePath = link.split(/[?#]/)[0];
    return basePath + url.search + url.hash;
  } catch {
    return link;
  }
}

export function trackAdEvent(eventName, campaign, placement) {
  try {
    const params = {
      ad_name: campaignSlug(campaign),
      ad_placement: placement || campaign?.position || 'top',
      ad_type: campaign?.type || '',
      link_url: campaign?.link || '',
    };
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', eventName, params);
    } else if (typeof window !== 'undefined' && Array.isArray(window.dataLayer)) {
      window.dataLayer.push({ event: eventName, ...params });
    }
  } catch { /* tracking must never break the page */ }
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
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '',
    body: typeof raw.body === 'string' ? raw.body.trim().slice(0, 240) : '',
    cta: typeof raw.cta === 'string' ? raw.cta.trim().slice(0, 48) : '',
    style: raw.style === 'poster' ? 'poster' : '',
    link: safeUrl(raw.link),
    start,
    end,
    placement: PLACEMENTS.includes(raw.placement) ? raw.placement : 'both',
    frequency: FREQUENCIES.includes(raw.frequency) ? raw.frequency : 'always',
    dismiss: raw.dismiss === 'session' ? 'session' : '',
    position: raw.position === 'bottom' ? 'bottom' : 'top',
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

function dismissKey(campaign) {
  return `${campaignKey(campaign)}_dismissed`;
}

// A visitor who closed the ad does not see it again for a week,
// unless the campaign sets dismiss: 'session' (house ads), where
// closing hides it only for the rest of this visit and any older
// week-long dismissal is ignored.
function notDismissed(campaign) {
  try {
    if (campaign.dismiss === 'session') {
      return !sessionStorage.getItem(`${dismissKey(campaign)}_session`);
    }
    const until = Number(localStorage.getItem(dismissKey(campaign)) || 0);
    return !(until > Date.now());
  } catch {
    return true;
  }
}

function rememberDismissed(campaign) {
  try {
    if (campaign.dismiss === 'session') {
      sessionStorage.setItem(`${dismissKey(campaign)}_session`, '1');
    } else {
      localStorage.setItem(dismissKey(campaign), String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    }
  } catch {
    // Dismissal simply will not stick; the ad still closed now.
  }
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

// Builds the ad element: an "Advertisement" label, the media or a
// designed poster card (headline, body line, call-to-action button),
// and a close button. The close button sits outside the link so
// dismissing never opens the advertiser page.
export function buildCampaignElement(campaign, placement) {
  const card = document.createElement('figure');
  card.className = 'custom-ad-card campaign-card' +
    (campaign.style === 'poster' ? ' campaign-poster' : '');
  const badge = document.createElement('span');
  badge.className = 'custom-ad-badge';
  badge.textContent = 'Advertisement';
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
  } else if (campaign.style === 'poster') {
    const art = document.createElement('div');
    art.className = 'campaign-poster-art';
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML =
      '<svg viewBox="0 0 64 64" width="54" height="54" focusable="false">' +
      '<circle cx="32" cy="32" r="30" fill="rgba(255,255,255,0.16)"/>' +
      '<path d="M26 20 L47 32 L26 44 Z" fill="#ffffff"/></svg>';
    card.appendChild(art);
  }

  if (campaign.headline || campaign.body || campaign.cta) {
    const caption = document.createElement('figcaption');
    caption.className = 'campaign-copy';
    if (campaign.headline) {
      const head = document.createElement('span');
      head.className = 'campaign-headline';
      head.textContent = campaign.headline;
      caption.appendChild(head);
    }
    if (campaign.body) {
      const body = document.createElement('span');
      body.className = 'campaign-body';
      body.textContent = campaign.body;
      caption.appendChild(body);
    }
    if (campaign.cta) {
      const cta = document.createElement('span');
      cta.className = 'campaign-cta';
      cta.textContent = campaign.cta;
      caption.appendChild(cta);
    }
    card.appendChild(caption);
  }

  const wrap = document.createElement('div');
  wrap.className = 'campaign-wrap';
  if (campaign.link) {
    const link = document.createElement('a');
    link.href = withUtm(campaign.link, campaign);
    link.addEventListener('click', () => trackAdEvent('ad_click', campaign, placement));
    link.target = '_blank';
    link.rel = 'sponsored noopener';
    link.appendChild(card);
    wrap.appendChild(link);
  } else {
    wrap.appendChild(card);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'campaign-close';
  close.textContent = '\u00d7';
  close.setAttribute('aria-label', 'Close advertisement');
  close.addEventListener('click', () => {
    rememberDismissed(campaign);
    wrap.remove();
  });
  wrap.appendChild(close);
  return wrap;
}

function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Called from site.js with SITE_CONFIG.ads. Renders the active
// campaigns for this page just above the footer. No-op when there
// are none, which is the default.
// No-code ad: if the owner uploaded public/ads/video.mp4 (or .webm)
// or public/ads/poster.jpg/.png/.webp through the GitHub website,
// that file becomes the ad automatically - no campaign object needed.
// The click link comes from ads.simple.link in site-config.js.
// Returns a campaign object, or null when no such file exists.
export async function detectSimpleAd(simple) {
  const base = new URL('../ads/', import.meta.url).href;
  const candidates = [
    ['video', 'video.mp4'], ['video', 'video.webm'],
    ['image', 'poster.jpg'], ['image', 'poster.png'], ['image', 'poster.webp'],
  ];
  for (const [type, name] of candidates) {
    try {
      // cache: 'no-store' so this check always reaches the server:
      // the poster keeps the same file name when it is replaced, and
      // a cached HEAD (or a cached image under that name) is exactly
      // how a replaced poster stayed invisible on some devices.
      const res = await fetch(base + name, { method: 'HEAD', cache: 'no-store' });
      const kind = res.headers.get('content-type') || '';
      if (res.ok && (kind.startsWith('image/') || kind.startsWith('video/'))) {
        // Version the media URL from the file's own validators, so a
        // replaced poster/video is a brand-new URL no browser, app
        // or service-worker cache can answer with the old file,
        // while an unchanged file keeps one stable, cacheable URL.
        const version = [res.headers.get('etag'), res.headers.get('last-modified'),
          res.headers.get('content-length')].filter(Boolean).join('|')
          .replace(/[^a-zA-Z0-9]+/g, '');
        return {
          type, src: base + name + (version ? `?v=${version}` : ''), poster: '',
          headline: typeof simple?.headline === 'string' ? simple.headline.trim().slice(0,160) : '',
          body: '', cta: '', style: '',
          name: typeof simple?.name === 'string' ? simple.name.trim().slice(0, 60) : '',
          link: safeUrl(simple?.link),
          start: '', end: '', placement: 'both',
          frequency: 'always', dismiss: 'session', maxPerPage: 1,
          position: simple?.position === 'bottom' ? 'bottom' : 'top',
        };
      }
    } catch { /* offline or missing: try next */ }
  }
  return null;
}

export async function initCampaigns(ads) {
  if (typeof document === 'undefined') return;
  if (window.location.pathname.includes('/admin')) return;
  const placement = placementForPath(window.location.pathname);
  const today = localToday();
  const simpleAd = ads?.simple?.enabled === false ? null : await detectSimpleAd(ads?.simple);
  const campaigns = (simpleAd ? [simpleAd]
    : pickCampaigns(ads?.campaigns, placement, today, ads?.maxPerPage))
    .filter((campaign) => frequencyAllows(campaign, today) && notDismissed(campaign));
  if (!campaigns.length) return;

  // Campaign image paths in the config are relative to this file
  // (public/js/), so '../ads/poster-home.svg' works from the
  // homepage and from tool pages at any depth, and after the
  // custom domain replaces the github.io sub-path.
  for (const campaign of campaigns) {
    if (campaign.src && !/^https:\/\//i.test(campaign.src)) {
      try { campaign.src = new URL(campaign.src, import.meta.url).href; } catch { /* keep as-is */ }
    }
  }

  // Placement-specific rendering: 'top' campaigns go below the
  // header (above the tool), 'bottom' campaigns above the footer
  // (below the tool, near the result/download area). A page can
  // carry one of each; the homepage carries only its top poster.
  const header = document.querySelector('.site-header, header');
  const footer = document.querySelector('.site-footer');
  for (const position of ['top', 'bottom']) {
    const group = campaigns.filter((c) => (c.position === 'bottom' ? 'bottom' : 'top') === position);
    if (!group.length) continue;
    const wrap = document.createElement('div');
    wrap.className = 'campaigns campaigns-' + position;
    wrap.setAttribute('aria-label', 'Advertisement');
    for (const campaign of group) {
      const slot = (placement || 'page') + '-' + position;
      wrap.appendChild(buildCampaignElement(campaign, slot));
      trackAdEvent('ad_impression', campaign, slot);
      rememberShown(campaign, today);
    }
    if (position === 'top' && header) header.after(wrap);
    else if (footer) footer.before(wrap);
    else document.body.appendChild(wrap);
  }
}
