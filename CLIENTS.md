# Client Registry

One row per deployed instance — each is its own Vercel project + its own
Firebase project, built from this same repo. Update this whenever you
onboard a client, change a plan tier, or spin up/retire an instance.

| Client | Domain | Vercel project | Firebase project | Plan | Status | Notes |
|---|---|---|---|---|---|---|
| Juice & Chaat Junction | ciphergenai.com | _fill in_ | _fill in_ | Full | Live | Original client |
| Demo | _fill in once created_ | _fill in_ | _fill in_ | Full | Not live | Standing demo instance — safe to Reset/Load anytime |

**Plan** — `Full` (everything, including CapEx/OpEx) or `Basic` (Expenses
without the CapEx/OpEx split). Set per-instance in Settings → Plan.

**Status** — `Live` once a client's real data is in the app (locks out
Reset to Scratch / Load Demo Data on that instance via Settings → App mode
→ Mark as Live). `Not live` for anything still being set up, or a
standing demo instance that should never hold real data.
