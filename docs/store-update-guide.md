# YourTool Store Update Guide — khud seekho, kisi ki zaroorat nahi

Ye guide tumhare liye hai bhai. Simple bhasha me, step-by-step. Pehle bada sach samjho, phir har store ke steps.

---

## 1. Sabse pehle ye samjho: app asal me hai kya?

YourTool ek **website** hai jo app jaisi dikhti hai (ise PWA kehte hain).
Store wala app (Play Store, Galaxy Store wagera) asal me ek **khali dabba (shell)** hai —
uske andar tumhari website hi khulti hai. Is dabbe ko **TWA** kehte hain.

Iska matlab:

- **Website par kuch badla** (naya tool, design, ad, text) → app me **apne aap** aa jayega.
  Store par kuch bhejna nahi hai. User app band karke dobara khole, naya dikhega.
- **Dabba badla** (app ka naam, icon, version, permission) → tabhi store par naya
  version bhejna padta hai. Ye saal me 1-2 baar hi hota hai.

To roz ka kaam (tools badhana, ads chalana) = sirf website update = **store se koi lena-dena nahi**.

### Website update kaise hota hai (GitHub se)
1. GitHub par repo kholo: `github.com/gopalesprit6-bit/yourtool`
2. Jo file badalni hai, use kholo → upar pencil (✏️ Edit) dabao
3. Badlaav karo → neeche **Commit changes** dabao
4. 1-2 minute me site live update. App me bhi apne aap.

Bas. Yahi tumhara roz ka "update" hai.

---

## 2. Store par naya version kab bhejna padta hai?

Sirf in halaton me:
- App ka **icon ya naam** badla
- Android ke naye niyam aaye (har saal target version badhta hai)
- App ke andar koi nayi **permission** chahiye (hum nahi lete, to aam taur par nahi)
- Dabbe ki koi galti theek karni ho

Inke alawa kabhi nahi. Listing (description, screenshot) badalna ho to
wo alag hai — uske liye naya version nahi chahiye, sirf listing edit hoti hai (neeche dekho).

---

## 3. Naya AAB/APK banana (Bubblewrap) — jab dabba badle

Pehle ye shabdon ko samjho:
- **APK** = Android app ki file (seedha install hoti hai)
- **AAB** = Play Store ko di jaane wali file (Play usse APK banata hai)
- **Bubblewrap** = Google ka free tool jo website ko app dabbe me band karta hai
- **assetlinks.json** = tumhari website par rakhi ek file jo sabit karti hai
  "ye app aur ye website ek hi malik ke hain". Iske bina app me upar browser ki patti dikhegi.

### Ek baar ka setup (computer par)
1. Node.js install karo: nodejs.org se LTS version
2. Terminal/Command Prompt kholo, ye chalao:
   ```
   npm install -g @bubblewrap/cli
   ```
3. Pehli baar Bubblewrap Java aur Android SDK khud download karega — haan (y) dabate jao.

### Har baar naya version banana
1. Repo me `docs/twa-manifest.json` hai — use ek folder me copy karo.
   Usme ye cheezein check karo:
   - `host`: tumhara domain (jaise `yourtool.dev`)
   - `name`: YourTool
   - `appVersionCode`: har baar **1 badhao** (1, 2, 3...) — ye sabse zaroori hai,
     store purane number wala version nahi lega
   - `appVersionName`: dikhne wala version (1.0, 1.1, 2.0)
2. Us folder me terminal kholo:
   ```
   bubblewrap build
   ```
3. Pehli baar ye **signing key** banayega aur password mangega.
   ⚠️ **Ye key file aur password sambhal kar rakho** (pen drive + kagaz par).
   Ye kho gaya to Play Store par app kabhi update nahi hoga, naya app banana padega.
4. Banne ke baad milega: `app-release-bundle.aab` (Play ke liye)
   aur `app-release-signed.apk` (Galaxy/Amazon/direct download ke liye).
5. assetlinks: Bubblewrap ek file dega `assetlinks.json` —
   use website par is jagah rakho: `https://tumhara-domain/.well-known/assetlinks.json`
   (repo me `.well-known` folder bana kar file daal do, commit kar do.)

---

## 4. Google Play Console — update bhejna

Pehle account: play.google.com/console — $25 ek baar, identity verification tum khud karoge.

Naya version:
1. Play Console kholo → apna app **YourTool** chuno
2. Left menu: **Release → Production**
3. Upar right: **Create new release**
4. **Upload** dabakar nayi `.aab` file chuno
5. **Release notes** me likho kya badla (jaise "New tools and faster loading")
6. **Next → Save → Review release → Start rollout to Production**
7. Review me aam taur par **kuch ghante se 3 din** lagte hain.
   Approve hote hi users ko update mil jayega.

Listing badalna (description/screenshot):
1. Left menu: **Grow → Store presence → Main store listing**
2. Text/screenshot badlo → **Save** → review ke baad live.

Policy declarations (jab Play puche):
- **Data safety**: hum data ikattha nahi karte → "No data collected" chuno
  (analytics chalu ho to uske hisaab se batao — jhooth mat likho)
- **Ads**: ads hain to "Yes, contains ads" chuno
- **Target audience**: 18+ ya general — bachchon ke liye mat chuno, warna extra niyam lagenge

---

## 5. Samsung Galaxy Store — update

Account: seller.samsungapps.com — free, ID verification tum khud karoge.
1. Login → **Applications** → YourTool chuno
2. **Update** / naya binary upload karo (`.apk` ya `.aab`)
3. Version note likho → **Submit**
4. Review: aam taur par 2-5 din.

## 6. Microsoft Store — update

Account: partner.microsoft.com — free (PWA ke liye).
Humari site PWA hai, to Microsoft khud website se app banata hai (PWABuilder).
1. Partner Center → YourTool → **Update**
2. Nayi package file (PWABuilder se bani `.msixbundle`) upload karo,
   ya sirf listing badlo
3. **Submit** → review 1-3 din.
Note: website badli to Windows app me apne aap aa jayegi, package dobara nahi chahiye.

## 7. Amazon Appstore — update

Account: developer.amazon.com — free.
⚠️ Amazon ab sirf Fire devices (Fire TV/Tablet) par hai, phone par nahi.
1. Developer Console → YourTool → **Upload new APK**
2. Version note → **Submit** → review kuch din.

## 8. Huawei AppGallery — update

Account: developer.huawei.com — free.
1. AppGallery Connect → YourTool → **Version information → Upload APK**
2. Submit → review 1-3 din.

---

## 9. Aam rejection aur unka ilaaj

| Dikkat | Wajah | Ilaaj |
|---|---|---|
| "Version code already used" | appVersionCode nahi badhaya | twa-manifest me +1 karke dobara build |
| App me upar browser patti dikhti hai | assetlinks.json sahi jagah nahi | `.well-known/assetlinks.json` check karo, domain sahi ho |
| "Minimum functionality" rejection (Play) | App sirf website jaisa laga | Description me tools ki list, offline kaam, install fayde saaf likho; screenshot asal app ke do |
| Data safety mismatch | Form me kuch, app me kuch aur | Analytics/ads jo chalu hai wahi form me batao |
| Icon/screenshot reject | Galat size ya dhundla | Icon 512×512 PNG, screenshot phone ke asal size ke |
| Privacy policy link dead | Page nahi khula | yourtool domain par /privacy page hamesha live rakho |

---

## 10. Yaad rakhne wali 5 baatein

1. Roz ka update = website update = GitHub commit. Store ko haath nahi lagana.
2. Signing key + password = app ki chaabi. Khoi to app gaya.
3. Har store update me version code badhana hai.
4. Form me hamesha sach likho (ads, data) — jhooth par app band hota hai.
5. Review me time lagta hai, ghabrana nahi. Reject ho to wajah padho, theek karo, dobara bhejo — ye aam baat hai.

*Guide taiyaar: 24 Dec 2026. Domain judne ke baad asal domain naam yahan bhar dena.*
