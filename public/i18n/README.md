# YourTool translations (i18n)

One JSON file per language lives in this folder, plus `languages.json` (the list
the language selector shows) and this README. The loader is `public/js/i18n.js`;
the server only sets `<html lang>` / `dir` from the `yourtool_lang` cookie or the
`Accept-Language` header (`server/seo.js`).

## How it works

- `en.json` is the source of truth: every key in every language must match its
  key set exactly. `tests/test-i18n-pwa.mjs` fails the build if any language is
  missing a key, has an extra key, or has an empty value.
- Strings use `{placeholder}` interpolation (`{brand}`, `{monthly}`, `{yearly}`,
  `{priceMonthly}`, `{priceYearly}`, `{name}`, `{date}`, `{supportEmail}`,
  `{legal}`). A translation must keep exactly the same placeholders as the
  English string. The test checks that too.
- The brand name **YourTool** and technical terms (PDF, MB, ZIP) stay as-is in
  every language.
- Pages mark translatable text with `data-i18n="key"`, `data-i18n-html="key"`
  (strings containing links), `data-i18n-list="k1,k2,k3"` (ordered lists) and
  `data-i18n-attr="attr:key"` (attributes). Dynamic strings in JS use `t('key')`
  from `public/js/i18n.js`.
- RTL languages (Arabic, Urdu) set `"dir": "rtl"` in their `meta` and in
  `languages.json`; the loader sets `dir="rtl"` on `<html>`.

## Adding a language

1. Copy `en.json` to `<code>.json` (e.g. `sw.json`) and translate every string.
   Do not translate the 31 legal-body keys listed below — leave them in English.
2. Add one entry to `languages.json`:
   `{"code": "sw", "dir": "ltr", "name": "Swahili", "nativeName": "Kiswahili"}`.
   The `meta` block inside the JSON file must match that entry exactly.
3. Run `node tests/test-i18n-pwa.mjs` — it checks key parity, placeholders,
   meta, and that the language appears in the selector list.
4. The generator that built the current 20 non-English files is not kept in
   this repo; the JSON files themselves are the source of truth from here on.

## Legal-body fallback (English in every language except en/hi)

The 31 long Privacy/Terms body-paragraph keys are shown in English in every
language except English and Hindi (Hindi has full translations). Headings,
ledes and all other legal text ARE translated — with one exception, the
"Advertising" heading (privacy.adsTitle), which stays in English outside
en/hi along with its two paragraphs, because the section is legal prose
added as one block. Reason: translating binding
legal prose into 20 languages in one pass would risk garbled or inaccurate
legal meaning, and the quality bar forbids shipping garbled text. If a
language later gets proper legal translations, translate those keys and remove
them from the allowlist in `tests/test-i18n-pwa.mjs`.

## SEO-content fallback (English in every language except en/hi)

The `seo.*` keys (Phase 7: the "When to use it" paragraph, 3 FAQs, title and
meta per tool page and top pair page, plus `seo.faqTitle`, `seo.usesTitle`,
`seo.relatedTitle`) follow the same rule: English and Hindi are real
translations; the other 20 languages carry the English text. Same reason —
translating SEO prose into 20 languages in one pass would risk garbled text,
and English fallback is honest. `tests/test-i18n-pwa.mjs` allowlists `seo.*`
keys the same way it allowlists the legal body, and checks that Hindi
translates all of them.

## Advertise-page fallback (English in every language except en/hi)

The `advertise.*` keys (the "Advertise With Us" sales page: placements,
packages, steps, UPI pay block, Razorpay note) plus `footer.advertise` follow
the same rule: English and Hindi are real translations; the other 20
languages carry the English text. Same reason — translating sales copy into
20 languages in one pass would risk garbled text, and English fallback is
honest. `tests/test-i18n-pwa.mjs` allowlists these keys the same way it
allowlists the legal body and `seo.*`, and checks that Hindi translates all
of them. One key is not a translation at all: `advertise.upiLabel` ("UPI
ID:") is a payment-system token that stays as-is in every language,
including Hindi. The two `seo.advertise.*` keys are covered by the
SEO-content fallback above, not this one.

## Server-rendered language (Phase 7)

The server renders the page in the visitor's language before sending it
(`server/seo.js`: `applyServerI18n`), from these same JSON files — title,
meta, H1, lede, uses paragraph and FAQs are in the raw HTML, so a search
crawler sees Hindi without running JavaScript. Language detection order:
`?lang=xx` in the address, then the `yourtool_lang` cookie, then
`Accept-Language`. The browser loader (`public/js/i18n.js`) reads `?lang=`
too and saves the choice, so the two agree. hreflang links point at the
same canonical URL with `?lang=<code>`; the canonical itself stays the
clean URL and the sitemap never lists `?lang=` variants.

The 31 keys: `privacy.accountText`, `privacy.adsTitle`, `privacy.adsText1`, `privacy.adsText2`, `privacy.cookiesLi1–4`, `privacy.cookiesNote`,
`privacy.cookiesText`, `privacy.filesText1–2`, `privacy.grievanceHtml`,
`privacy.keepHtml`, `privacy.keepText1`, `privacy.paymentsText`,
`privacy.rightsHtml`, `privacy.thirdLi1–3`, `privacy.thirdText`,
`privacy.usageText`, `terms.acceptableText`, `terms.accountsHtml`,
`terms.changesText`, `terms.deliveryText`, `terms.lawText`,
`terms.liabilityText`, `terms.passwordsText`, `terms.premiumText`,
`terms.usingText`.

## Dark mode & PWA (same build)

- Dark mode is CSS variables in `public/css/style.css` under
  `[data-theme="dark"]`, toggled by `public/js/site.js` (localStorage
  `yourtool_theme`, OS `prefers-color-scheme` default). Light mode is unchanged.
- PWA: `public/manifest.json`, `public/sw.js` (cache `yourtool-v2`, app shell +
  static assets; API calls are never cached and return a 503 JSON offline),
  icons in `public/icons/` generated from the GK logo on brand teal #0f5257.
  Full installability needs HTTPS, which only exists after go-live on the
  domain; localhost counts as a secure context, so it works there.
