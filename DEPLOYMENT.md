# RestaurantOps deployment guide

This guide prepares the existing four-part application for deployment. It does not deploy services, create accounts, purchase hosting, migrate databases, or push code to GitHub.

## How the pieces fit together

```text
Browser
  ├─ Vercel: restaurant web app (apps/web)
  └─ Vercel: organization dashboard (myOrg)
       Both proxy same-origin /api/* and /health to:
         Render: Node API (apps/api)
           ├─ MongoDB Atlas: users, restaurants, documents, incidents, audit data
           └─ Render private-network address: Python AI (apps/ai)
                └─ ChromaDB files and embedding model
```

The Vercel rewrites preserve the browser-visible origin for API requests. The browser therefore continues to send the existing HttpOnly cookies with `SameSite=Lax`; do not change the frontends to call the Render API hostname directly. The AI endpoints that mutate or query knowledge require `x-internal-key`; `/health` is intentionally public for health checks.

## Before deployment: choose storage

The current code saves uploaded source files under `UPLOAD_DIR` and Chroma collections under `CHROMA_PATH`. Neither is stored in MongoDB. Render free web services have ephemeral filesystems, may sleep/restart, and do not support persistent disks. Do not use the free blueprint for data you need to keep.

| Option | Approximate published cost | Benefits | Tradeoffs and code changes |
|---|---:|---|---|
| Render paid services + disks | Render currently lists disks at **$0.25/GB-month**, plus paid compute for each service. A 5 GB API disk and a 5 GB AI disk are about $2.50/month for storage alone. | Least code change: keep MongoDB Atlas, uploaded files, and Chroma where they are; mount `/var/data/uploads` and `/var/data/chroma`. | Two disks and two paid services; still needs backups. The included example is separate and is not applied by `render.yaml`. |
| Object storage + managed vector DB | Cloudflare R2 standard storage is **$0.015/GB-month** with operation charges and no internet egress charge; Pinecone has a free Starter tier and a $20/month Builder tier. | Removes local-file durability dependency; managed vector service can reduce Chroma operations burden. | Requires code changes: replace local upload read/write/delete with an object-storage adapter, and replace Chroma collection/embed/query calls with a vector DB adapter. Plan and test data migration, tenant filters, backups, and rollback first. This repo is not migrated. |
| Fly.io machines + volumes | Fly volumes are **$0.15/GB-month** of provisioned capacity, plus machine compute and transfer. | Runs the existing Docker services with attached volumes; retains Chroma and filesystem storage patterns. | Different operations workflow and volumes are local to a machine/region; configure backups and ensure deploys use the correct volume. No hosting has been provisioned. |

Vercel Hobby is currently $0 for individual personal projects, subject to its usage limits and terms; Vercel Pro is currently $20/month. Render’s Free plan is useful for a preview, not reliable persistence. MongoDB Atlas offers a free tier with 512 MB; it is suitable for a small prototype, not a backup strategy or production availability guarantee. Prices and plan limits can change; see the provider links at the end of this guide before committing to a plan.

**Recommended approach for initial review:** deploy the free Render blueprint only for a throwaway preview with no important uploads or Chroma data, or choose paid disks after reviewing the monthly charge. Atlas and Vercel can remain on free tiers while you test. This is not a recommendation to store capstone or real restaurant data on ephemeral services.

## Deployment files and the one URL edit

- `apps/web/vercel.json` and `myOrg/vercel.json` proxy API and health requests. Once the Render API exists, replace `REPLACE-WITH-RENDER-API` in both files with its actual service name, for example `restaurantops-api` (keep `.onrender.com`). Commit and redeploy both Vercel projects after that edit.
- `render.yaml` creates only free web services and shared generated secrets. It defines no persistent disks and does not create a paid MongoDB database.
- `render.persistent.yaml.example` shows optional paid disks. It is deliberately not named `render.yaml` and Render will not apply it automatically. Review the compute and disk prices before manually adding the disk entries to your active blueprint.
- `VITE_ORG_DASHBOARD_URL` must be set on the restaurant Vercel project to the deployed organization dashboard URL (for example `https://restaurantops-org.vercel.app`). It is embedded at build time; redeploy after changing it.

## 1. Create MongoDB Atlas

1. Create an Atlas account and a small cluster appropriate for a prototype.
2. Create a database user with a strong, unique password. Do not reuse your Atlas account password.
3. In Network Access, allow connections from Render. For initial testing you may use the provider's broad allow rule if your Atlas tier/network does not support a stable Render egress address; restrict it later where possible.
4. Copy the Node.js driver connection string. Replace the username, password, and database name in the Atlas dashboard before pasting it into Render. Never put a real connection string in `.env.example`, source files, screenshots, or Git.
5. Atlas free-tier capacity is limited and is not a backup plan. Export data that you cannot lose.

## 2. Deploy the Python AI and Node API on Render

Use **New → Blueprint** and select this repository. Review the resources before confirming. The checked-in `render.yaml` specifies two `free` web services and creates no disks. Do not choose an upgrade or add disks unless you accept the charges.

| Service | Root directory | Runtime/build | Start | Health check |
|---|---|---|---|---|
| AI | `apps/ai` | Docker; Dockerfile `./Dockerfile`, context `.` | Dockerfile command runs Uvicorn on `0.0.0.0:$PORT` (fallback `AI_PORT`, then 8002) | `/health` |
| API | `apps/api` | Docker; Dockerfile `./Dockerfile`, context `.` | `node dist/index.js` | `/health` |

Render's `hostport` binding sets `AI_SERVICE_URL` to the AI service's private hostname and port. The API code adds `http://` when the value does not include a scheme. Keep both services in the same Render region so private networking works. The API and AI services each use the shared generated `INTERNAL_AI_KEY`; the value is not stored in this repo.

Enter these values when prompted or in each service's Environment page. Never paste them into chat or commit them:

| Variable | Service | Value |
|---|---|---|
| `NODE_ENV` | API | `production` |
| `PORT` | API and AI | Supplied by Render; do not set it yourself unless the service setup requires it. |
| `MONGO_URI` | API | Atlas driver URI with database name and URL-encoded password. |
| `JWT_ACCESS_SECRET` | API | Generated 256-bit secret from the Render secret group. At least 32 characters. |
| `JWT_REFRESH_SECRET` | API | Separate generated 256-bit secret from the Render secret group. At least 32 characters. |
| `INTERNAL_AI_KEY` | API and AI | Same generated secret from the Render secret group. |
| `AI_SERVICE_URL` | API | Automatically set from the AI service's private host and port by the Blueprint. |
| `COOKIE_SECURE` | API | `true`. Production refuses to start if it is not true. |
| `WEB_ORIGIN` | API | Comma-separated exact origins for both Vercel apps, with no trailing slash. Set after Vercel provides the domains, e.g. `https://restaurantops-web.vercel.app,https://restaurantops-org.vercel.app`. |
| `PLATFORM_OWNER_EMAIL` | API | The platform owner's email; it must be unused by restaurant accounts. |
| `PLATFORM_OWNER_PASSWORD` | API | Strong, unique password for the initial platform owner. Store in the Render secret manager. |
| `UPLOAD_DIR` | API | Blueprint sets `/var/data/uploads`. It is ephemeral on the free tier; it becomes persistent only after adding a paid disk at that mount. |
| `CHROMA_PATH` | AI | Blueprint sets `/var/data/chroma`. It is ephemeral on the free tier; it becomes persistent only after adding a paid disk at that mount. |
| `OPENAI_API_KEY` | AI | Optional. Leave empty to use the code's extractive grounded answer fallback. Set only if you want the optional OpenAI-compatible generation. |
| `OPENAI_BASE_URL` | AI | Defaults to `https://api.openai.com/v1`. |
| `OPENAI_MODEL` | AI | Defaults to `gpt-4o-mini`; only used with the optional LLM. |

The production seed creates the platform-owner account only from the two `PLATFORM_OWNER_*` variables. It does not create the local demo user accounts in production. Existing legacy unassigned records may be linked to the first restaurant during startup; review existing database state before pointing this at a database with real records.

The AI uses ChromaDB's default embedding function, which downloads its model when first needed. `EMBEDDING_MODEL` appears in the example env file but is not currently read by the embedding implementation; it does not select a different model. The optional `OPENAI_*` values affect answer generation, not Chroma embeddings. First ingestion/query can therefore be slow and memory-intensive. Render Free has 512 MB RAM; the Python, OCR, Chroma, and model stack may exceed that limit or restart. If it does, the deployment needs more memory, which may require paid compute. Tesseract is installed in the AI Docker image and remains available for OCR.

## 3. Deploy the two Vercel frontends

Create two Vercel projects connected to the same GitHub repository. For each, set its **Root Directory** and keep the framework as Vite (or let Vercel detect it):

| Project | Root directory | Install | Build | Output |
|---|---|---|---|---|
| Restaurant app | `apps/web` | `npm install` | `npm run build` | `dist` |
| Organization dashboard | `myOrg` | `npm install` | `npm run build` | `dist` |

Each directory now includes its own `package-lock.json`, so its Vercel project can install independently. Do not set `VITE_API_URL` to the Render host; both apps use relative `/api` URLs and Vercel rewrites. Replace the Render API placeholder in each `vercel.json` before deploying. The SPA fallback sends frontend routes to `index.html`, while the earlier API rules take precedence and static asset checks continue to work.

After the first deployments:

1. Copy both Vercel production URLs.
2. Set API `WEB_ORIGIN` on Render to exactly those two origins, separated by a comma. Add a Vercel preview origin only if you need to test that specific preview; do not replace this with `*`.
3. Set restaurant project `VITE_ORG_DASHBOARD_URL` to the organization project's production URL. Redeploy the restaurant project.
4. Verify the API rewrite from both sites and confirm the address bar stays on the Vercel hostname for `/api` requests.

Each Vercel hostname has its own host-only browser cookie jar. The organization dashboard includes its own platform-owner sign-in screen, so sign in there directly with the same platform-owner credentials. A platform owner who signs in on the restaurant app's domain may have to sign in again after navigating to the separate org domain; this is expected browser cookie isolation, not a second account.

## Environment variables by local service

`.env.example` lists the variables used for local development. In short:

- API: `NODE_ENV`, `API_PORT` (or Render `PORT`), `MONGO_URI`, `WEB_ORIGIN`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECURE`, `INTERNAL_AI_KEY`, `AI_SERVICE_URL`, `PLATFORM_OWNER_EMAIL`, `PLATFORM_OWNER_PASSWORD`, `UPLOAD_DIR`.
- AI: `INTERNAL_AI_KEY`, `CHROMA_PATH`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`. Docker uses `PORT`, then `AI_PORT`, for its listening port.
- Restaurant Vite app: `VITE_ORG_DASHBOARD_URL` is used to link/redirect to the organization app. API calls remain relative. `VITE_API_URL` is intentionally not used.
- Organization Vite app: `VITE_ORG_BASE` is optional for a deliberate subpath install; leave it unset for the separate root-domain Vercel project.
- `EMBEDDING_MODEL` is currently not consumed by code; Chroma's default embedding function is used.

For local development, copy `.env.example` to `.env`. The example values are placeholders/defaults for local work only. Do not reuse them in production.

## Generate secrets on macOS

For each JWT secret, generate a separate value in Terminal:

```sh
openssl rand -base64 32
```

Render generates the JWT and internal keys for the Blueprint. Never reuse a JWT secret as an Atlas password or OpenAI key. Do not add secrets to Vercel; the browser apps do not need them.

## Manual deployment checks

Run these after deployment:

1. Open each service `/health`. The API returns service health and reports whether AI is reachable; the AI returns its service health.
2. Open `/login` and refresh the page. Confirm the login UI appears rather than a Vercel 404. Repeat on nested routes.
3. Sign in to the restaurant app with a restaurant admin. Sign out. Sign in to the organization app with the platform-owner account.
4. Submit a test restaurant access request, approve it in the organization dashboard, then sign in with the first-admin credentials entered on the request.
5. Create a test user, document, and incident in a throwaway workspace. Upload a harmless PDF and ask a question; check that the response cites the uploaded document.
6. Create a second test restaurant and confirm its users, documents, and incidents are not visible from the first restaurant.
7. If using paid disks, restart/redeploy each service and confirm uploaded files and Chroma search still work. Free Render services will not pass this persistence check.
8. Sign out, refresh, and confirm protected pages return to sign-in; confirm token refresh also works during a normal session.

These checks must be run against deployed services; a local build cannot prove hosted cookies, CORS, service networking, OCR, or disk persistence.

## Common errors

- **Vercel says the backend host cannot be found:** the placeholder in both Vercel configs has not been replaced with the API's actual Render service name.
- **Browser says CORS blocked:** `WEB_ORIGIN` must exactly match the Vercel origins, including `https://`, without trailing slashes. Save it and redeploy the API.
- **Login succeeds but later API calls return 401:** check the API rewrite, cookie presence and `Secure` flag (production must use HTTPS), and ensure requests include credentials. Do not switch to cross-site direct API calls.
- **API cannot reach AI:** verify the Render services share a region and `AI_SERVICE_URL` resolves to the internal host plus port. Both services must have the same `INTERNAL_AI_KEY`.
- **API refuses startup:** check `NODE_ENV=production`, `COOKIE_SECURE=true`, Mongo URI access, and the two JWT secrets. The initial platform-owner variables must be supplied if no owner exists yet.
- **Atlas connection timeout:** confirm Atlas Network Access allows the Render service and the database user's password is URL-encoded in the URI.
- **Uploads disappear or AI loses its knowledge after restart:** this is expected on free Render. Choose paid disks and mount them at the exact configured paths, or plan a reviewed storage migration.
- **AI restarts or first request is very slow:** its embedding model initializes/downloads on first ingestion/query, and OCR/RAG may exceed free-tier memory. Inspect Render logs and consider a paid memory tier only after reviewing its price.

## Provider references and pricing

Provider prices and limits were checked on December 2, 2026 and can change:

- [Render free services and limitations](https://render.com/docs/free)
- [Render persistent disks](https://render.com/docs/disks) and [Render pricing](https://render.com/pricing)
- [Render Blueprint reference](https://render.com/docs/blueprint-spec) and [private networking](https://render.com/docs/private-network)
- [MongoDB Atlas pricing](https://www.mongodb.com/pricing)
- [Vercel Hobby and pricing](https://vercel.com/docs/plans/hobby)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Pinecone pricing](https://www.pinecone.io/pricing/)
- [Fly.io volume pricing](https://fly.io/docs/about/pricing/)
- [Vercel rewrite documentation](https://vercel.com/docs/routing/rewrites)
