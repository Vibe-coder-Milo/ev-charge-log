# EV Charge Log

A simple app for logging your EV charging sessions and seeing what they cost over time. Tap **+** after each charge, and the app keeps a running total, a monthly chart, and a list of recent sessions.

It works on your phone like an app. It can also be used on a computer.

Your data is stored in your own Google account's cloud database, so it follows you to every device you sign in on.

---

## One-time setup

You only do this once. It takes about 20–30 minutes.

**1. Create a free Firebase project.**
Go to <https://console.firebase.google.com>, click *Create a project*, and follow the steps. Choose the free **Spark** plan. You do not need to enable Google Analytics.

**2. Add a Web app and paste its config.**
In the project, click the gear icon → *Project settings* → *Your apps* → the `</>` (Web) icon. Give it any name and register it. Firebase will show you a block of settings that looks like this:

```js
const firebaseConfig = {
  apiKey: "...",
  authDomain: "...",
  projectId: "...",
  ...
};
```

Open `js/firebase-config.js` in this project and replace the placeholder values with yours. These values are not secret. Keeping them in the project is fine, because your data is protected by the security rules and by Google sign-in (see the privacy note below).

**3. Turn on Google sign-in.**
In the Firebase console, go to *Build* → *Authentication* → *Get started*, then open the *Sign-in method* tab and enable **Google**. Pick a support email and save.

Then open *Authentication* → *Settings* → *Authorized domains* and add your GitHub Pages domain, which is `<username>.github.io` (replace `<username>` with your GitHub username).

**4. Create the database and add the security rules.**
Go to *Build* → *Firestore Database* → *Create database*.
- Choose **Production mode**.
- Choose the location **asia-southeast1 (Singapore)**.

When it is ready, open the **Rules** tab, delete what is there, paste the contents of `firestore.rules` from this project, and click **Publish**.

**5. Optional: lock down the API key.**
This step is extra protection, not required. Go to the Google Cloud console (<https://console.cloud.google.com>), select the same project, then *APIs & Services* → *Credentials*. Click the browser API key that Firebase created and, under *Application restrictions*, choose **Websites** (HTTP referrers) and add `https://<username>.github.io/*`. Save.

**6. Import your old history (once).**
Open `/import.html` on your app (for example `https://<username>.github.io/<repo-name>/import.html`). Sign in with Google, check the summary, and tap **Import**. The page tells you how many sessions were imported.

It is safe to run the import again. It will not create duplicates.

**7. Add the app to your home screen.**
- **iPhone (Safari):** open the app, tap the **Share** button, then **Add to Home Screen**.
- **Android (Chrome):** open the app, tap the **⋮** menu, then **Install app** (or **Add to Home screen**).

---

## Signing in on iPad / iPhone

Safari on iPad/iPhone blocks the cross-site storage Google sign-in needs, so use email + password
(linked to your same account, so your data is the same).

1. Firebase console → **Authentication** → **Sign-in method** → **Add new provider** →
   **Email/Password** → **Enable** (only the first toggle) → **Save**.
2. On a computer/Android signed in with Google: **⋯** → **Password for other devices** → set a password.
3. On the iPad, sign in with your email + that password.

## Daily use

Open the app and tap the green **+** button. Enter the date, kWh added, the total cost, and optionally the charger and a note. Tap save.

Tap any session in the list to edit or delete it. The **⋯** menu (top right) has the chargers list, **Export CSV**, and sign out.

### Works offline

You can log charges with no signal. Entries are saved on your phone and sync to your account automatically when you are back online. The app shows *Saving… (offline ok)* while something is waiting to sync.

The app itself also loads offline once you have opened it at least once while online.

### Flagged rows

A session is marked with a small warning badge when something looks off:
- **Less than 1 kWh** was added. This is often a mistyped number, or a test or failed session.
- **The price per kWh is outside $0.20–$1.20.** For example, $0.05/kWh or $3.00/kWh is unusual. Check the kWh and cost you entered.

A flag is only a reminder to look. It does not change or delete anything.

### Export to CSV

Open the **⋯** menu and choose **Export CSV** to download all your sessions as a spreadsheet file.

### Demo mode

Add `?demo` to the address (for example `/?demo`) to see the app with sample data. Nothing is saved in demo mode. This is handy for trying the app or showing it to someone without touching your real history.

---

## For developers

The app is plain HTML, CSS, and JavaScript modules. There is no build step.

- `npm run serve` starts a local server at <http://localhost:8080>.
- `npm test` runs the unit tests in `tests/`.
- `npm install && npm run test:rules` checks the Firestore security rules against the local emulator (needs Java).
- `http://localhost:8080/?emulator` runs the app against local Firebase emulators (`npx firebase emulators:start`).

Key files:
- `index.html`: the main app page.
- `import.html` and `js/import.js`: the one-time history import.
- `js/model.js`: validation and the flag rules (shared with the security rules).
- `js/store.js`: the only module that talks to the database.
- `js/store-demo.js`: the in-memory store used by demo mode.
- `sw.js` and `manifest.webmanifest`: offline support and home-screen install.

### Data model

- `users/{uid}`: your settings (the list of chargers and the last charger used).
- `users/{uid}/sessions/{id}`: one document per charging session, with `date`, `kwh`, `cost`, `charger`, `note`, and timestamps.

Each person's data lives under their own user ID. The security rules in `firestore.rules` allow only the signed-in owner to read or change it.

---

## Privacy

This repository is public, so anyone can read the code. Your charging data is not public. It is stored in your Firebase project, and the security rules only let your own Google account read or change it. Anyone else who opens the app sees the sign-in screen and nothing else.

The Firebase web config values (the `apiKey` and similar) identify your project. They are not passwords, and they do not give access to your data on their own.

## Gmail auto-import (ENEREADY, Union Energy)

A small Google Apps Script in **your own Google account** checks Gmail every hour for charging
receipts and adds any that aren't already in the app. It compares each receipt with your existing
sessions (same amount to the cent, date within a day, and similar kWh where the receipt has it), so
charges you've already logged are skipped. Processed emails get the Gmail label `ev-logged`.

| Provider | Email from | What gets added |
|---|---|---|
| Union Energy | `evc-noreply@unionenergy.com.sg` | date, kWh, amount paid (after vouchers), site name as note |
| ENEREADY | Stripe receipts (`receipts+…@stripe.com`) | date and amount only → shows **kWh needed**; tap the banner to add kWh from the ENEREADY app |

Rows added this way show a ✉ badge.

### Setup (about 5 minutes, once)

1. **Update the Firestore rules**: Firebase console → Firestore → Rules → paste the current
   [`firestore.rules`](firestore.rules) → **Publish** (receipt rows need the new rules).
2. **Copy your user ID**: open the app → **⋯** → **Gmail auto-import** → **Copy**.
3. Go to <https://script.google.com> → **New project**. Name it `EV Charge Log – Gmail import`.
4. Replace everything in `Code.gs` with [`gmail-import/Code.gs`](gmail-import/Code.gs).
   Paste your user ID into `USER_ID: '…'` near the top. Press **Save** (💾).
5. ⚙️ **Project Settings** → tick **Show "appsscript.json" manifest file in editor**. Back in the
   **Editor**, open `appsscript.json` and replace its contents with
   [`gmail-import/appsscript.json`](gmail-import/appsscript.json). **Save**.
6. In the function dropdown at the top choose **`previewImport`** → **Run**. Google asks for
   permission: **Review permissions** → choose your account → "Google hasn't verified this app" →
   **Advanced** → **Go to EV Charge Log – Gmail import (unsafe)** → **Allow**.
   (It's "unverified" only because you wrote it yourself — it runs in your account only.)
7. Read the **Execution log**: `+ Would add` lines are receipts not yet in the app; `= Already in app`
   are skipped. Nothing is written in this preview.
8. If the list looks right, choose **`setup`** → **Run**. It imports the missing receipts now and
   checks every hour from then on.

To stop it: Apps Script → ⏰ **Triggers** → delete the `checkReceipts` trigger.
To add another provider: add an entry to `PROVIDERS` in `Code.gs` with a Gmail search and a parser.

## Single-owner lock (security rules)

`firestore.rules` only lets **one** account use the app. Before publishing the rules in the
Firebase console, replace `REPLACE_WITH_YOUR_USER_ID` (in `ownerUid()`) with your user ID from the
app (⋯ → Gmail auto-import → Copy). Any other account — even one that signs in successfully — can
read and write nothing. The Gmail Apps Script is unaffected (it writes as the project owner).
If you publish the rules without your ID, the app shows "Permission denied" for everyone, including you.
