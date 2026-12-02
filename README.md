# RestaurantOps AI

Evidence-grounded operational intelligence for restaurant knowledge, incidents, and organizational memory.

Each restaurant location has a separate workspace and its own single admin account. Restaurant names are not unique identifiers, so two locations with the same name stay separate. Staff describe a situation in plain language. The system retrieves **authorized, current** procedures with citations, manages the incident through manager verification, and stores the outcome as organizational memory.

This is a decision-support system. It does not act autonomously and does not guarantee food safety.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| API | Node.js, Express, MongoDB |
| AI / retrieval | Python, FastAPI, ChromaDB, hybrid BM25 + dense retrieval, RRF |
| Auth | HttpOnly JWT cookies, restaurant-scoped RBAC (Restaurant Admin, Manager, Chef, Staff) |
| Workspaces | MongoDB restaurant IDs scope the API, operational data, and ChromaDB retrieval |

## Quick start (development)

1. Install [Node.js 20+](https://nodejs.org/), [Python 3.11+](https://www.python.org/), and [MongoDB 7](https://www.mongodb.com/).
2. Copy environment file:

```bash
cp .env.example .env
```

3. Start MongoDB locally (or `docker compose up mongo -d`).
4. Install and seed the development workspaces:

```bash
npm install
python -m venv apps/ai/.venv
apps/ai/.venv/bin/python -m pip install -r apps/ai/requirements.txt
npm run seed
```

5. Run all services:

```bash
npm run dev
```

- Restaurant app: http://localhost:5173
- Organization approval dashboard: http://127.0.0.1:5175 (source lives in `myOrg/`)
- API: http://localhost:4000/health
- AI: http://localhost:8002/health

### Demo accounts (password `Demo@1234!`)

| Role | Email |
| --- | --- |
| Admin | wendy.h@example.net |
| Manager | walt.e@example.net |
| Chef | ivan.p@example.net |
| Staff | zoe.m@example.net |
| Restaurant Admin · Pune West | west.admin@example.net |
| Platform Owner | owner@example.net |

The two demo restaurants intentionally share a name and owner while using different locations and internal IDs. The two restaurant admin accounts are separate and each belongs to exactly one workspace. The platform owner is a separate provisioning account with no restaurant workspace. Restaurant admins request access from the sign-in page; after approval, the organization dashboard creates a separate workspace and its first admin. Demo credentials are for development only and are not created in production.

Optional: set `OPENAI_API_KEY` in `.env` for LLM-written answers. Without it, the assistant still returns **extractive, cited** guidance from retrieved SOPs.

## Production-style Docker

Before the first production start, set unique values for `PLATFORM_OWNER_EMAIL`, `PLATFORM_OWNER_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `INTERNAL_AI_KEY` in `.env`. Restaurant admins submit their restaurant and account details through the sign-in page. The platform owner signs in to the organization dashboard and approves or declines each request. Approval creates the restaurant workspace and its first admin account. Admins then manage staff within their own restaurant. Each account belongs to one restaurant only.

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:8080 and sign in with the configured platform-owner account. Do not run the demo seed in production. The separate `myOrg/` dashboard is currently a development app and must be deployed alongside the production stack if you want it available in production.

### Migrating an existing single-restaurant database

Back up MongoDB and the Chroma data volume before upgrading. On first API startup, existing single-workspace MongoDB records are assigned to the default restaurant. If the old database has more than one restaurant-admin account, startup stops with an error so you can resolve the duplicate rather than silently changing roles. Start MongoDB and the AI service, then run `npm run migrate:tenant` once to attach legacy Chroma records to that default restaurant. The migration is repeatable; existing tenant-tagged vectors are left alone.

## What is in scope

- Document upload, versioning, metadata, review dates, role permissions
- Ingestion: PDF/DOCX/text extraction, OCR fallback, classification, chunking, embeddings
- Hybrid retrieval with permission filtering inside the retriever
- Cited assistant answers with confidence and safe escalation
- Incident report → assign → resolve → manager verify
- Similar-incident retrieval (references, not diagnoses)
- Knowledge-gap detection, outdated documents, recurring failures
- Audit trail of searches, sources, and responses
- Simulated walk-in freezer temperature sensor
- Separate restaurant workspaces with one admin account per location

## Out of scope (synopsis)

Autonomous decisions, real IoT/POS integration, restaurant self-service access requests, food-safety guarantees.
