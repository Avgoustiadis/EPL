# Quick Arithmetic Trainer

A fast, offline-first mental-arithmetic trainer.

- **Tables mode** – adaptive practice for addition, subtraction and multiplication facts. It learns your personal pace and keeps bringing back the facts you're slow on.
- **Number chains** – mixed multi-number expressions.
- **Progress dashboard** – pace trends, a practice calendar, per-fact heatmaps, common mistakes, time of day, sessions and more.

It works fully without an account (guest mode, stored in IndexedDB). Signing in uploads and merges your local data, and from then on it syncs in the background. Answering never waits on the network.

```
/shared   TypeScript types + all core logic (pace, weights, levels, sessions, merge, stats) + unit tests
/web      Vite + React 19 + Tailwind v4 + Recharts PWA  → Vercel   (https://<my-domain>)
/api      Fastify 5 + Drizzle + Postgres                → Railway  (https://api.<my-domain>)
```

The same `@qat/shared` code runs in the browser and on the server, so guests and signed-in users get identical numbers.

---

## 1. Run it locally

You need Node 20+ (22 recommended) and, for the API, a Postgres database.

```bash
npm install
```

**Web only (guest mode, no API):**

```bash
npm run dev:web
```

Open http://localhost:5173. Leave `VITE_API_URL` unset and the app runs as a guest-only build.

**Web + API:**

```bash
cp api/.env.example api/.env
```

Edit `api/.env`. For local development use:

```
DATABASE_URL=postgres://postgres:postgres@localhost:5432/qat
SESSION_SECRET=<32+ random chars>
CORS_ORIGIN=http://localhost:5173
COOKIE_DOMAIN=
NODE_ENV=development
```

Then point the web app at the API and start both:

```bash
echo 'VITE_API_URL=http://localhost:3000' > web/.env.local
```

```bash
npm run dev:api
```

```bash
npm run dev:web
```

The API runs its migrations on start, so an empty database just works. There is no seed step. `localhost:5173` and `localhost:3000` count as the same site, so the login cookie works locally without a `COOKIE_DOMAIN`.

**Tests and type checks:**

```bash
npm test
```

```bash
npm run typecheck
```

`npm test` runs the shared core-logic tests (pace, fast limit, weights, the level pass rule, auto-check input, session open/close rules, merge logic, prototype import, stats) and the API tests (CORS, origin check, auth validation, login rate limit, text/plain keepalive bodies, server-side merge).

If you change `api/src/db/schema.ts`, generate a new migration and commit it:

```bash
npm run db:generate -w api
```

---

## 2. Deploy the API to Railway

1. **Push this repo to GitHub.**
2. In Railway: **New Project → Deploy from GitHub repo**, and pick this repo.
   - Keep the service's **Root Directory as the repo root** (empty). The API depends on `/shared`. The root `railway.json` tells Railway to build with `api/Dockerfile`, health-check `/health` and restart on failure.
3. **Add Postgres:** in the project, **+ New → Database → Add PostgreSQL**.
4. On the API service, open **Variables** and add:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (reference variable; use the internal URL) |
   | `SESSION_SECRET` | output of `openssl rand -base64 48` |
   | `CORS_ORIGIN` | `https://<my-domain>` (comma-separate extras, e.g. `https://<my-domain>,https://www.<my-domain>`) |
   | `COOKIE_DOMAIN` | `.<my-domain>` (leading dot) |
   | `NODE_ENV` | `production` |

   Railway sets `PORT` itself.
5. **Deploy.** The first boot creates all tables. Check `https://<service>.up.railway.app/health`, which should return `{"ok":true}`.
6. **Custom domain:** on the service, go to **Settings → Networking → Custom Domain** and add `api.<my-domain>`. Railway shows a **CNAME** target (something like `xxxx.up.railway.app`). Add that record at your DNS provider (step 4 below). Railway issues the TLS certificate automatically once DNS resolves.

## 3. Deploy the web app to Vercel

1. In Vercel: **Add New → Project → Import** this GitHub repo.
2. Project settings:
   - **Root Directory:** `web`
   - **Framework preset:** Vite. `web/vercel.json` already sets these values:
     - Install command: `cd .. && npm ci` (installs the workspace, including `/shared`)
     - Build command: `npm run build`
     - Output directory: `dist`
     - The SPA rewrite plus cache headers for the service worker and hashed assets
   - Keep "Include source files outside of the Root Directory" **enabled** (the default).
3. **Environment variable** (Production, and Preview if you like): `VITE_API_URL=https://api.<my-domain>`. Vite bakes it in at build time, so redeploy after changing it.
4. **Deploy.**
5. **Custom domain:** under **Settings → Domains**, add `<my-domain>` (and `www.<my-domain>` if you want it, redirecting to the apex). Vercel shows the DNS records to create.

## 4. DNS for `<my-domain>`

At your DNS provider:

| Type | Name | Value |
|---|---|---|
| `A` | `@` | `76.76.21.21` (Vercel's apex IP; use whatever Vercel shows you) |
| `CNAME` | `www` | `cname.vercel-dns.com` (optional) |
| `CNAME` | `api` | the target Railway showed you, e.g. `xxxx.up.railway.app` |

If you use Cloudflare, set the `api` record to **DNS only** (grey cloud) at least until Railway has issued its certificate.

## 5. Why this cookie/CORS setup works

- The web app lives at `https://<my-domain>` and the API at `https://api.<my-domain>`. They are **the same site** (same registrable domain), so the login cookie is first-party. Safari ITP and third-party-cookie blocking don't apply.
- The cookie is `httpOnly; Secure; SameSite=Lax; Domain=.<my-domain>; Path=/`, signed with `SESSION_SECRET`. It holds a random token, and only its SHA-256 is stored in `auth_sessions`, so logout and account deletion end the login immediately. Logins last 180 days and renew while in use.
- The API sends CORS headers (with credentials) only for `CORS_ORIGIN`. It also rejects any state-changing request whose `Origin` isn't in that list, which is CSRF defence on top of SameSite=Lax.
- On `pagehide` and when the tab is hidden, pending answers go to `/v1/sync/push` via `fetch(…, { keepalive: true })` as `text/plain`. That needs no CORS preflight, so the upload survives the page closing. Event IDs are client UUIDs, so re-sending is harmless.
- Login and register are rate-limited to 10 attempts per 15 minutes per IP. Passwords are hashed with argon2id.

**Checklist if sign-in "doesn't stick":**
- `COOKIE_DOMAIN` starts with a dot.
- `CORS_ORIGIN` exactly matches the site origin (scheme, no trailing slash).
- `VITE_API_URL` is `https://api.<my-domain>`, not the `*.up.railway.app` URL. A different site would make the cookie third-party.
- `NODE_ENV=production` is set, so the cookie is `Secure`.

---

## How it works

### Training rules (`shared/src`)

| Area | Where it lives | What it does |
|---|---|---|
| Personal pace | `pace.ts` | Median of the last 40 correct (capped) times per table type, once there are at least 8. The fast limit is `min(3000 ms, pace × 1.2)`. Times are capped at 3 × pace (10 s before a pace exists). Fact memory is smoothed 50/50, and `errs` decays by 0.5 on each at-pace answer. |
| Adaptive picking | `weights.ts` | Unseen facts weigh 4 and facts missed last time weigh 10. With too little data, a slow fact weighs 3, a fact with streak ≥ 3 weighs 0.4, and anything else 1.5. Otherwise the weight is `(t/pace)^6` with the slow / streak / errs modifiers, clamped to [0.25, 10]. The last 3 facts are never repeated. |
| Levels | `levels.ts` | Tables 1–2 … 1–max, then −1 … −max. A level passes when every fact has streak ≥ 2, wasn't missed last time and has t ≤ the fast limit. Declining the level-up snoozes the banner for 30 answers. |
| Auto-check | `input.ts` | The exact answer is accepted instantly. A non-prefix is marked wrong after 700 ms. A prefix of the answer waits for Check or Enter. |
| Sessions | `sessions.ts` | A session starts with the first answer. It ends on Close session, on leaving the page, or after 30 minutes idle (it is then closed at its last answer). |
| Chains | `questions.ts` | × operands are kept in 2–12, normal precedence applies, there's an optional no-negatives rule, and 10 in a row adds a number. |

### Data and sync

- **Answer events** are append-only, one per answer, with client UUIDs. On the server they live in `answer_events`, indexed on `(user_id, ts)`, `(user_id, op, a, b)` and `(user_id, seq)`. A `seq` cursor drives incremental pulls.
- **State documents** (`mastery`, `pace`, `levels`, `settings`) are maps of entries, each with its own `updatedAt`. Merging is last-writer-wins **per entry**, so two devices practising different facts never clobber each other. "Clear progress" writes deletion markers so the clear syncs too. Docs are stored in `user_state`, one JSON row per doc.
- **Sessions** merge by id: the copy with the newest `lastAnswerAt` wins, and `closed` is sticky.
- The client writes everything to IndexedDB first. When signed in, it syncs every few seconds while there are changes, every 30 s otherwise, and whenever the tab comes back online or into view.
- Signed-in devices pull the full event log, so the Progress page is computed locally by `shared/src/stats.ts` and works offline.

### Importing from the prototype

In the old single-file trainer, tap **Copy my data**. Then in the new app, go to **Settings → Import from prototype**, paste and tap **Import**.

- Facts, pace logs, levels, progression mode and table choice are merged in, and a local fact is kept if you've practised it more.
- Old sessions become sessions with aggregate stats only. The prototype didn't record individual answers, so per-answer charts start from the new app.

### Export

**Settings → Your data** downloads every answer as CSV, sessions as CSV, or everything as JSON.

### PWA / offline

The app is installable ("Add to Home Screen") and precaches everything, so it works with no network. Answers made offline sync on the next connection.
