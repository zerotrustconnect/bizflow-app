# BizFlow — Business Management App

A simple app for small shop owners (tea, juice, bakery, snacks…) with three parts:

| Page | URL | Who sees it |
|---|---|---|
| **Menu Display** | `/` | Public — put this on the counter monitor. Items & prices update live. |
| **Login** | `/login` | You (the owner) |
| **Admin Dashboard** | `/admin` | Login required — record sales (POS), manage menu, log expenses, see profit |

**Financial summary:** Total Sales − Total Expenses = **Net Profit**, filterable by Today / Week / Month / All time. All amounts in ₹ (INR).

Tech: Next.js 14 + Firebase (Firestore + Auth) + Vercel.

---

## Setup (one time, ~15 minutes)

### 1. Create the Firebase project
1. Go to https://console.firebase.google.com → **Add project** → name it `bizflow-app` (Analytics optional).
2. **Build → Firestore Database** → *Create database* → Production mode → choose a region near you (e.g. `asia-south1` for India).
3. **Build → Authentication** → *Get started* → enable **Email/Password**.
4. In Authentication → **Users** → *Add user* → create your owner account (your email + a strong password). This is what you'll use to log in.
5. **Project settings (gear icon) → General → Your apps** → click the **Web** icon (`</>`) → register app `bizflow-web` → copy the `firebaseConfig` values.

### 2. Configure this project
```bash
cd bizflow-app
npm install
copy .env.local.example .env.local     # (Mac/Linux: cp .env.local.example .env.local)
```
Open `.env.local` and paste in the values from step 5.

### 3. Set Firestore security rules
In Firebase Console → Firestore → **Rules**, paste the contents of `firestore.rules` from this folder → Publish.
(Menu is publicly readable so the display screen works without login; sales & expenses require your login.)

### 3b. Enable Storage (needed for bill attachments)
Bill/receipt attachments on the **CapEx** and **OpEx** screens are stored in Firebase Storage.
Skip this step and everything else still works — only the "Attach bill" button will error.

1. Firebase Console → **Storage**. If it shows *"To use Storage, upgrade your project's pricing plan"*,
   Storage is not available on the free **Spark** plan — click **Upgrade project** and switch to
   **Blaze** (pay-as-you-go). Blaze includes a free allowance of **5 GB stored** and **1 GB/day of
   downloads**; a single shop's bills stay well inside it, so the expected cost is ₹0. A card is
   required. Recommended: Project settings → **Usage and billing → Budgets & alerts** → set a small
   monthly budget alert (e.g. ₹100) so you're notified if anything unexpected happens.
2. Back in **Storage** → **Get started** → keep the default bucket → choose the same region as Firestore.
3. Storage → **Rules** → paste the contents of `storage.rules` from this folder → **Publish**.
   (The Rules tab only exists once the bucket has been created in step 2.)
4. Copy the bucket name shown at the top of the Storage page (e.g. `bizflow-app-xxxx.firebasestorage.app`)
   into `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` in `.env.local` **and** in Vercel's environment
   variables, then redeploy. A missing bucket value is the most common cause of upload failures.

### 4. Run locally
```bash
npm run dev
```
- http://localhost:3000 → menu display
- http://localhost:3000/login → sign in → admin dashboard

### 5. Deploy to Vercel
1. Push this folder to a GitHub repo (e.g. `bizflow-app`).
2. Go to https://vercel.com → **New Project** → import the repo.
3. In *Environment Variables*, add all six `NEXT_PUBLIC_FIREBASE_*` values from `.env.local`
   (including `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` — attachments fail without it).
4. Deploy. Your app is live at `https://bizflow-app.vercel.app` (or similar).
5. In Firebase Console → Authentication → **Settings → Authorized domains** → add your Vercel domain.

### 6. Counter monitor
Open `https://your-app.vercel.app/` on the monitor's browser, press F11 for full screen. Prices you edit in the admin appear there instantly.

---

## Daily use
1. Open `/admin` on your phone or counter computer, sign in.
2. **New Sale** tab — tap items the customer ordered, adjust quantity, hit *Record sale*.
3. **Expenses** tab — when you buy milk, fruit, gas etc., log it in 10 seconds.
4. **Summary** tab — see today's / this month's sales, expenses, and net profit.

## Data model (Firestore collections)
- `menuItems`: name, price, category, available, createdAt
- `sales`: items[{name, price, qty}], total, createdAt
- `expenses`: description, category, amount, date, createdAt

## In-app user management setup (one time)

The Settings → Login accounts section needs a Firebase service account key:

1. Firebase console → Project settings (gear) → **Service accounts** → **Generate new private key** → a JSON file downloads.
2. Open the JSON file, copy its ENTIRE content as one line.
3. **Vercel** → your project → Settings → Environment Variables → add:
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Value: (paste the whole JSON)
   - Redeploy.
4. **Locally**: add one line to `.env.local`:
   `FIREBASE_SERVICE_ACCOUNT={"type":"service_account",...}` (the whole JSON on one line), then restart `npm run dev`.

Keep this key secret — it grants full admin access to your Firebase project. Never commit it to git (.env.local is already git-ignored).

## Super admin (hidden)

Set the environment variable `SUPER_ADMIN_EMAIL` (in `.env.local` and in Vercel) to the super admin's login email, e.g.:
`SUPER_ADMIN_EMAIL=zerotrust.connect@gmail.com`

The super admin has full access everywhere, is the only one who can manage owner accounts and the owner list,
and is invisible to owners: the account never appears in their Login accounts list. The email lives only in
server environment variables — it is never stored in the database or sent to the browser.
