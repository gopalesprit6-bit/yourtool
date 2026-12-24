// Business & pricing settings checks: the settings table is the
// single source of truth for the support email, business address
// and Premium prices, seeded from config/brand.json on first run.
// No test ever talks to Razorpay: the orders API is mocked, and
// order rows are checked in the test database. Exits non-zero if
// any check fails.
//
//   node tests/test-settings.mjs
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { createApp } from '../server/server.js';
import { buildSystemPrompt } from '../server/knowledge.js';
import { getPlans, createUser, activatePlan, findUserById } from '../server/users.js';

delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-settings-'));
const dbPath = path.join(dir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const db = app.locals.db;

// Tiny cookie jar: one jar per "browser", so the admin keeps their
// own session.
function jar() {
  let cookie = '';
  return {
    async fetch(url, options = {}) {
      const res = await fetch(url, {
        ...options,
        headers: { ...(options.headers || {}), ...(cookie ? { Cookie: cookie } : {}) },
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return res;
    },
  };
}

async function post(client, url, body) {
  return client.fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function getJson(url, client = null) {
  const res = client ? await client.fetch(`${base}${url}`) : await fetch(`${base}${url}`);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// --- Defaults: seeded from config/brand.json, Rs 99 / Rs 799 ---
let site = (await getJson('/api/site')).body;
check('site: monthly rupees default', site.premiumMonthlyRupees, 99);
check('site: yearly rupees default', site.premiumYearlyRupees, 799);
check('site: monthly paise default', site.premiumMonthlyPaise, 9900);
check('site: yearly paise default', site.premiumYearlyPaise, 79900);
check('site: support email seeded from brand.json', site.supportEmail, 'gopalesprit6@gmail.com');
check('site: monthly plan paise', site.plans.find((p) => p.key === 'monthly')?.amountPaise, 9900);
check('site: yearly plan paise', site.plans.find((p) => p.key === 'yearly')?.amountPaise, 79900);
check('getPlans: monthly amount default', getPlans(db).monthly.amountPaise, 9900);
check('getPlans: yearly amount default', getPlans(db).yearly.amountPaise, 79900);

const home = await (await fetch(`${base}/`)).text();
check('homepage: shows Rs 99 monthly', home.includes('₹99'), true);
check('homepage: shows Rs 799 yearly', home.includes('₹799'), true);
check('homepage: JSON-LD monthly price', home.includes('"price":"99"'), true);
const about = await (await fetch(`${base}/about.html`)).text();
check('about: shows Rs 99', about.includes('Rs 99'), true);
const terms = await (await fetch(`${base}/terms.html`)).text();
check('terms: shows Rs 799', terms.includes('Rs 799'), true);

// The chatbot prompt templates the price: defaults when no prices
// are passed, the given prices when they are.
check('prompt: default knows Rs 99', buildSystemPrompt().includes('Rs 99'), true);
check('prompt: default knows Rs 799', buildSystemPrompt().includes('Rs 799'), true);
const customPrompt = buildSystemPrompt({ monthlyRupees: 149, yearlyRupees: 1499 });
check('prompt: custom monthly price', customPrompt.includes('Rs 149'), true);
check('prompt: custom yearly price', customPrompt.includes('Rs 1499'), true);
check('prompt: custom price drops the old one', customPrompt.includes('Rs 99'), false);

// --- Admin login, then the settings endpoint ---
db.prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)').run(
  'admin',
  bcrypt.hashSync('admin-password-123', 10),
);
const admin = jar();
let res = await post(admin, '/api/admin/login', { username: 'admin', password: 'admin-password-123' });
check('settings: admin login ok', res.status, 200);

let settings = (await getJson('/api/admin/settings', admin)).body;
check('settings: support email default', settings.supportEmail, 'gopalesprit6@gmail.com');
check('settings: business address default empty', settings.businessAddress, '');
check('settings: monthly rupees default', settings.premiumMonthlyRupees, 99);
check('settings: yearly rupees default', settings.premiumYearlyRupees, 799);

// --- Save via the admin API: reflected in admin settings AND /api/site ---
res = await post(admin, '/api/admin/settings', {
  supportEmail: 'support@example.com',
  businessAddress: '123 Main Street, Patiala, Punjab',
  premiumMonthlyRupees: 149,
  premiumYearlyRupees: 1499,
});
check('settings: save ok', res.status, 200);
settings = (await getJson('/api/admin/settings', admin)).body;
check('settings: email saved', settings.supportEmail, 'support@example.com');
check('settings: address saved', settings.businessAddress, '123 Main Street, Patiala, Punjab');
check('settings: monthly saved', settings.premiumMonthlyRupees, 149);
check('settings: yearly saved', settings.premiumYearlyRupees, 1499);
site = (await getJson('/api/site')).body;
check('site: email follows the save', site.supportEmail, 'support@example.com');
check('site: monthly follows the save', site.premiumMonthlyRupees, 149);
check('site: yearly follows the save', site.premiumYearlyRupees, 1499);
check('site: monthly paise follows the save', site.premiumMonthlyPaise, 14900);
check('site: yearly paise follows the save', site.premiumYearlyPaise, 149900);

// Served pages pick the new price up with no restart.
const homeAfter = await (await fetch(`${base}/`)).text();
check('homepage: shows the new monthly price', homeAfter.includes('₹149'), true);
check('homepage: JSON-LD uses the new price', homeAfter.includes('"price":"149"'), true);
check('homepage: old price is gone', homeAfter.includes('₹99'), false);
const aboutAfter = await (await fetch(`${base}/about.html`)).text();
check('about: shows the new monthly price', aboutAfter.includes('Rs 149'), true);

// The admin edit never touches config/brand.json — the file still
// ships the original support email, so a later file sync cannot
// clobber the database value.
const brandFile = JSON.parse(await readFile(new URL('../config/brand.json', import.meta.url), 'utf8'));
check('brand.json: untouched by the admin edit', brandFile.supportEmail, 'gopalesprit6@gmail.com');

// --- Rejections: nothing invalid lands in the table ---
async function expectBad(name, body) {
  const bad = await post(admin, '/api/admin/settings', body);
  check(name, bad.status, 400);
  const after = (await getJson('/api/admin/settings', admin)).body;
  check(`${name} (monthly unchanged)`, after.premiumMonthlyRupees, 149);
  check(`${name} (email unchanged)`, after.supportEmail, 'support@example.com');
}

await expectBad('settings: bad email rejected', { supportEmail: 'not-an-email' });
await expectBad('settings: email without a domain rejected', { supportEmail: 'a@b' });
await expectBad('settings: over-long email rejected', {
  supportEmail: `${'x'.repeat(243)}@example.com`,
});
await expectBad('settings: zero monthly price rejected', { premiumMonthlyRupees: 0 });
await expectBad('settings: negative monthly price rejected', { premiumMonthlyRupees: -5 });
await expectBad('settings: fractional monthly price rejected', { premiumMonthlyRupees: 99.5 });
await expectBad('settings: non-numeric monthly price rejected', { premiumMonthlyRupees: 'free' });
await expectBad('settings: yearly price over the cap rejected', { premiumYearlyRupees: 100001 });
await expectBad('settings: negative yearly price rejected', { premiumYearlyRupees: -1 });
await expectBad('settings: fractional yearly price rejected', { premiumYearlyRupees: 799.99 });
await expectBad('settings: over-long address rejected', {
  businessAddress: 'x'.repeat(501),
});

const empty = await post(admin, '/api/admin/settings', {});
check('settings: empty body still 400s', empty.status, 400);

// Only sent fields change: a yearly-only save leaves the monthly
// price and the email alone.
res = await post(admin, '/api/admin/settings', { premiumYearlyRupees: 999 });
check('settings: partial save ok', res.status, 200);
settings = (await getJson('/api/admin/settings', admin)).body;
check('settings: partial save changes yearly', settings.premiumYearlyRupees, 999);
check('settings: partial save leaves monthly', settings.premiumMonthlyRupees, 149);
check('settings: partial save leaves email', settings.supportEmail, 'support@example.com');

// An empty address is allowed (clears the address line).
res = await post(admin, '/api/admin/settings', { businessAddress: '' });
check('settings: empty address ok', res.status, 200);
settings = (await getJson('/api/admin/settings', admin)).body;
check('settings: address cleared', settings.businessAddress, '');

// --- AdSense + custom ad code: defaults, rejections, save, clear ---
// Defaults on a fresh DB: off, no ids, no custom code.
site = (await getJson('/api/site')).body;
check('adsense: disabled by default', site.adsense.enabled, false);
check('adsense: publisher empty by default', site.adsense.publisherId, '');
check('adsense: auto ads off by default', site.adsense.autoAds, false);
check('adsense: home slot empty by default', site.adsense.slotHome, '');
check('adsense: tool slot empty by default', site.adsense.slotTool, '');
check('adsense: convert slot empty by default', site.adsense.slotConvert, '');
check('adsense: custom head empty by default', site.customAdCode.head, '');
check('adsense: custom body empty by default', site.customAdCode.body, '');

// Rejections: a bad value 400s with a clear error, and nothing
// lands in the table — the public config still shows the defaults.
async function expectAdBad(name, body) {
  const bad = await post(admin, '/api/admin/settings', body);
  check(name, bad.status, 400);
  const err = await bad.json().catch(() => ({}));
  check(`${name} (error message)`, typeof err.error === 'string' && err.error.length > 0, true);
  const after = (await getJson('/api/site')).body;
  check(`${name} (publisher unchanged)`, after.adsense.publisherId, '');
  check(`${name} (home slot unchanged)`, after.adsense.slotHome, '');
}

await expectAdBad('adsense: letters in publisher rejected', { adsensePublisherId: 'ca-pub-abc' });
await expectAdBad('adsense: wrong prefix rejected', { adsensePublisherId: 'pub-123' });
await expectAdBad('adsense: bare prefix rejected', { adsensePublisherId: 'ca-pub-' });
await expectAdBad('adsense: non-numeric slot rejected', { adsenseSlotHome: 'abc' });
await expectAdBad('adsense: mixed slot rejected', { adsenseSlotHome: '12a' });
await expectAdBad('adsense: negative slot rejected', { adsenseSlotHome: '-5' });
await expectAdBad('adsense: non-numeric tool slot rejected', { adsenseSlotTool: 'abc' });
await expectAdBad('adsense: non-numeric convert slot rejected', { adsenseSlotConvert: 'abc' });
await expectAdBad('adsense: over-long head code rejected', {
  customAdCodeHead: 'x'.repeat(20001),
});
await expectAdBad('adsense: over-long body code rejected', {
  customAdCodeBody: 'x'.repeat(20001),
});
await expectAdBad('adsense: non-string publisher rejected', { adsensePublisherId: 123 });
await expectAdBad('adsense: non-string slot rejected', { adsenseSlotHome: 1234567890 });

// Accepts and persists: valid ids, slots and code, plus switching
// AdSense on, are reflected in /api/site and the admin settings.
res = await post(admin, '/api/admin/settings', {
  adsenseEnabled: true,
  adsensePublisherId: 'ca-pub-1234567890123456',
  adsenseAutoAds: true,
  adsenseSlotHome: '1234567890',
  adsenseSlotTool: '1234567890',
  adsenseSlotConvert: '1234567890',
  customAdCodeHead: '<script src="https://example.com/ad.js"></script>',
  customAdCodeBody: '<div class="ad">Buy Premium</div>',
});
check('adsense: save ok', res.status, 200);
site = (await getJson('/api/site')).body;
check('adsense: enabled follows the save', site.adsense.enabled, true);
check('adsense: publisher follows the save', site.adsense.publisherId, 'ca-pub-1234567890123456');
check('adsense: auto ads follows the save', site.adsense.autoAds, true);
check('adsense: home slot follows the save', site.adsense.slotHome, '1234567890');
check('adsense: tool slot follows the save', site.adsense.slotTool, '1234567890');
check('adsense: convert slot follows the save', site.adsense.slotConvert, '1234567890');
check(
  'adsense: custom head follows the save',
  site.customAdCode.head,
  '<script src="https://example.com/ad.js"></script>',
);
check('adsense: custom body follows the save', site.customAdCode.body, '<div class="ad">Buy Premium</div>');
settings = (await getJson('/api/admin/settings', admin)).body;
check('adsense: admin settings show publisher', settings.ads.adsensePublisherId, 'ca-pub-1234567890123456');
check('adsense: admin settings show enabled', settings.ads.adsenseEnabled, true);

// Clearing works: an empty string wipes the field.
res = await post(admin, '/api/admin/settings', { adsensePublisherId: '', adsenseSlotHome: '' });
check('adsense: clear ok', res.status, 200);
site = (await getJson('/api/site')).body;
check('adsense: publisher cleared', site.adsense.publisherId, '');
check('adsense: home slot cleared', site.adsense.slotHome, '');
check('adsense: tool slot survives the clear', site.adsense.slotTool, '1234567890');
check('adsense: still enabled after the clear', site.adsense.enabled, true);

// --- "Advertise With Us" sales settings: defaults, rejections, save ---
// Defaults on a fresh DB: the sales page is off, no UPI id, no
// rates, and the contact email falls back to the support email
// (support@example.com here, because the settings tests above
// changed it from the brand.json seed).
site = (await getJson('/api/site')).body;
check('adsales: disabled by default', site.adSales.enabled, false);
check('adsales: contact falls back to support email', site.adSales.contactEmail, 'support@example.com');
check('adsales: upi empty by default', site.adSales.upiId, '');
check('adsales: home rate empty by default', site.adSales.rateHomeWeek, '');
check('adsales: tool rate empty by default', site.adSales.rateToolWeek, '');
check('adsales: panel rate empty by default', site.adSales.ratePanelWeek, '');

// Rejections: a bad value 400s with a clear error, and nothing
// lands in the table — the public config still shows the defaults.
async function expectAdSalesBad(name, body) {
  const bad = await post(admin, '/api/admin/settings', body);
  check(name, bad.status, 400);
  const err = await bad.json().catch(() => ({}));
  check(`${name} (error message)`, typeof err.error === 'string' && err.error.length > 0, true);
  const after = (await getJson('/api/site')).body;
  check(`${name} (upi unchanged)`, after.adSales.upiId, '');
  check(`${name} (home rate unchanged)`, after.adSales.rateHomeWeek, '');
}

await expectAdSalesBad('adsales: upi without @ rejected', { adsUpiId: 'not-an-upi' });
await expectAdSalesBad('adsales: upi handle too short rejected', { adsUpiId: 'a@bank' });
await expectAdSalesBad('adsales: upi bank too short rejected', { adsUpiId: 'name@b' });
await expectAdSalesBad('adsales: upi with bad char rejected', { adsUpiId: 'name@bank!' });
await expectAdSalesBad('adsales: non-string upi rejected', { adsUpiId: 123 });
await expectAdSalesBad('adsales: letters in rate rejected', { adsRateHomeWeek: 'abc' });
await expectAdSalesBad('adsales: decimal rate rejected', { adsRateHomeWeek: '12.5' });
await expectAdSalesBad('adsales: negative rate rejected', { adsRateHomeWeek: '-5' });
await expectAdSalesBad('adsales: rate with suffix rejected', { adsRateHomeWeek: '500rs' });
await expectAdSalesBad('adsales: non-string rate rejected', { adsRateHomeWeek: 500 });
await expectAdSalesBad('adsales: bad contact email rejected', { adsContactEmail: 'not-an-email' });

// Empty is a valid value for the UPI id and the rates: it clears
// them (an empty rate means "contact for pricing").
res = await post(admin, '/api/admin/settings', { adsUpiId: '', adsRateHomeWeek: '' });
check('adsales: empty upi and rate ok', res.status, 200);

// Accepts and persists: toggle on, a contact email, a UPI id and
// whole-rupee weekly rates are reflected in /api/site and the
// admin settings. ads_enabled (show ad slots on tool pages) is a
// different key and stays off.
res = await post(admin, '/api/admin/settings', {
  adsSalesEnabled: true,
  adsContactEmail: 'ads@example.com',
  adsUpiId: 'gopal@okhdfc',
  adsRateHomeWeek: '5000',
  adsRateToolWeek: '2000',
  adsRatePanelWeek: '10000',
});
check('adsales: save ok', res.status, 200);
site = (await getJson('/api/site')).body;
check('adsales: enabled follows the save', site.adSales.enabled, true);
check('adsales: contact follows the save', site.adSales.contactEmail, 'ads@example.com');
check('adsales: upi follows the save', site.adSales.upiId, 'gopal@okhdfc');
check('adsales: home rate follows the save', site.adSales.rateHomeWeek, '5000');
check('adsales: tool rate follows the save', site.adSales.rateToolWeek, '2000');
check('adsales: panel rate follows the save', site.adSales.ratePanelWeek, '10000');
check('adsales: ads_enabled untouched by the toggle', site.adsEnabled, false);
settings = (await getJson('/api/admin/settings', admin)).body;
check('adsales: admin settings show enabled', settings.ads.adsSalesEnabled, true);
check('adsales: admin settings show upi', settings.ads.adsUpiId, 'gopal@okhdfc');

// Switching the sales page off leaves the details in place.
res = await post(admin, '/api/admin/settings', { adsSalesEnabled: false });
check('adsales: toggle off ok', res.status, 200);
site = (await getJson('/api/site')).body;
check('adsales: disabled after toggle off', site.adSales.enabled, false);
check('adsales: upi survives the toggle off', site.adSales.upiId, 'gopal@okhdfc');

// A set contact email wins over the support-email fallback: the
// fallback only fills the gap while the field is empty.
res = await post(admin, '/api/admin/settings', { supportEmail: 'fallback@example.com' });
check('adsales: support email change ok', res.status, 200);
site = (await getJson('/api/site')).body;
check('adsales: set contact beats the fallback', site.adSales.contactEmail, 'ads@example.com');

// Empty clears the contact email again (it used to 400 — setEmail
// rejects empty). After clearing, the read-time fallback to the
// support email fills the gap, so the page still has an address.
res = await post(admin, '/api/admin/settings', { adsContactEmail: '' });
check('adsales: empty contact email clears ok', res.status, 200);
site = (await getJson('/api/site')).body;
check('adsales: cleared contact falls back to support email', site.adSales.contactEmail, 'fallback@example.com');

// --- Order creation uses the updated price ---
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target === 'https://api.razorpay.com/v1/orders' && options.method === 'POST') {
    const asked = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'order_settings_1', amount: asked.amount, currency: 'INR', status: 'created' }),
    };
  }
  return realFetch(url, options);
};
process.env.RAZORPAY_KEY_ID = 'test-key-id';
process.env.RAZORPAY_KEY_SECRET = 'test-secret';
res = await post(admin, '/api/admin/settings', { premiumEnabled: true });
check('settings: premium switched on', res.status, 200);

const buyer = jar();
res = await post(buyer, '/api/auth/signup', {
  name: 'Buyer',
  email: 'buyer@example.com',
  password: 'longenoughpassword',
  termsAccepted: true,
});
check('settings order: signup ok', res.status, 201);
res = await buyer.fetch(`${base}/api/payments/status`);
const payStatus = await res.json();
check('settings order: status lists new monthly price', payStatus.plans.find((p) => p.key === 'monthly')?.amountPaise, 14900);
check('settings order: status lists new yearly price', payStatus.plans.find((p) => p.key === 'yearly')?.amountPaise, 99900);
res = await post(buyer, '/api/payments/order', { plan: 'monthly' });
check('settings order: order ok', res.status, 200);
const order = await res.json();
check('settings order: amount is the new price', order.amount, 14900);
check(
  'settings order: stored amount is the new price',
  db.prepare('SELECT amount_paise FROM orders WHERE razorpay_order_id = ?').get(order.orderId).amount_paise,
  14900,
);
globalThis.fetch = realFetch;

// --- A price change never re-prices an existing Premium plan ---
// Premium plans store only plan + expiry on the user row — there is
// no amount column to change. Verified here, not just assumed.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((row) => row.name);
check('premium: users table stores no amount', userColumns.includes('amount_paise'), false);
check('premium: users table stores no price', userColumns.some((name) => name.includes('price')), false);

const premiumUser = createUser(db, {
  name: 'Premium Holder',
  email: 'holder@example.com',
  passwordHash: 'x',
});
activatePlan(db, premiumUser.id, 'monthly');
const expiryBefore = findUserById(db, premiumUser.id).plan_expires_at;
check('premium: expiry set on activation', Boolean(expiryBefore), true);
res = await post(admin, '/api/admin/settings', { premiumMonthlyRupees: 199, premiumYearlyRupees: 1999 });
check('settings: second price change ok', res.status, 200);
const expiryAfter = findUserById(db, premiumUser.id).plan_expires_at;
check('premium: expiry untouched by a price change', expiryAfter, expiryBefore);
check(
  'premium: plan still premium after a price change',
  findUserById(db, premiumUser.id).plan,
  'premium',
);

delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
await new Promise((resolve) => server.close(resolve));
db.close();
await rm(dir, { recursive: true, force: true });

console.log(`\nSettings: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
