# Keyhold — Rent & Flatmate Finder

An AI-matched platform for room owners and tenants. Owners list rooms, tenants
create a "looking for room" profile, and an LLM-powered compatibility engine
scores and ranks every listing for each tenant. Once a tenant expresses
interest and the owner accepts, both parties get a real-time chat.

## Stack

| Layer      | Choice                                                              |
|------------|----------------------------------------------------------------------|
| Backend    | Node.js + Express                                                    |
| Database   | SQLite (via `better-sqlite3`) — zero setup, single file, easy to grade |
| Auth       | JWT + bcrypt, role-based (`tenant` / `owner` / `admin`)               |
| Real-time  | `ws` (WebSocket), messages persisted to SQLite                       |
| AI scoring | Anthropic Claude API, with a deterministic rule-based fallback       |
| Email      | `nodemailer` over SMTP (any free-tier provider, e.g. Gmail App Password, Ethereal for testing) |
| Frontend   | Vanilla HTML/CSS/JS single-page app (no build step required)         |

SQLite was chosen over Postgres/Mongo so the whole project runs with `npm
install && npm start` and no external database service to provision —
important for a fast, reproducible review. The schema (see below) maps
cleanly onto Postgres if you'd rather swap it in.

## Project structure

```
rent-flatmate-finder/
├── backend/
│   ├── src/
│   │   ├── server.js            # Express app + HTTP server bootstrap
│   │   ├── db/db.js             # SQLite connection + schema
│   │   ├── db/seed.js           # Creates a default admin account
│   │   ├── middleware/auth.js   # JWT verification, role guard
│   │   ├── routes/              # auth, tenants, listings, interests, chat, admin
│   │   ├── services/llmService.js    # Compatibility scoring + fallback
│   │   ├── services/emailService.js  # Notification emails
│   │   └── websocket/chatServer.js   # Real-time chat over WebSocket
│   ├── package.json
│   └── .env.example
├── frontend/
│   ├── index.html
│   ├── css/style.css
│   └── js/ (api.js, state.js, main.js)
├── SYSTEM_DESIGN.md
└── README.md
```

## Setup

### 1. Backend

```bash
cd backend
cp .env.example .env
npm install
npm run seed     # creates a default admin account (see console output for credentials)
npm start         # http://localhost:4000
```

Required `.env` values are documented inline in `.env.example`. At minimum:

- `JWT_SECRET` — any long random string
- `ANTHROPIC_API_KEY` — optional. If omitted, or left as the placeholder
  value, the app automatically uses the rule-based fallback scorer instead
  of calling the LLM, so the app is fully functional without a key.
- `SMTP_*` — optional. If omitted, emails are logged to the console instead
  of sent, so the app runs without an email provider too.

### 2. Frontend

The frontend is static HTML/CSS/JS — no build step. Serve it with any static
file server, e.g.:

```bash
cd frontend
npx serve .        # or: python3 -m http.server 5173
```

Open the printed URL (e.g. `http://localhost:5173`). The frontend talks to
the backend at `http://localhost:4000/api` by default (see `frontend/js/api.js`
if you need to point it at a different host once deployed).

### 3. Try it out

1. Register two accounts: one as **owner**, one as **tenant**.
2. As the owner, post a room listing (`My listings` → `Post a new room`).
3. As the tenant, fill in your profile (`My profile`), then go to `Browse
   listings` — you'll see the listing ranked with an AI compatibility score
   and explanation.
4. Click `Express interest`. If the score is ≥ 80 (configurable via
   `HIGH_COMPATIBILITY_THRESHOLD`), the owner gets an email notification.
5. As the owner, go to `Interest requests` and accept it. The tenant gets an
   email notification of the decision.
6. Both users can now open `Chat` and message each other in real time.
7. Log in as the seeded admin account to view platform-wide stats and manage
   users/listings.

## Database schema

```
users(id, name, email UNIQUE, password_hash, role[owner|tenant|admin], created_at)
tenant_profiles(id, user_id UNIQUE→users, preferred_location, budget_min, budget_max, move_in_date, notes, updated_at)
listings(id, owner_id→users, title, location, rent, available_from, room_type, furnishing_status, description, photos JSON, status[active|filled], created_at)
compatibility_scores(id, tenant_id→users, listing_id→listings, score, explanation, source[llm|rule_based], created_at, UNIQUE(tenant_id, listing_id))
interests(id, tenant_id→users, listing_id→listings, status[pending|accepted|declined], created_at, responded_at, UNIQUE(tenant_id, listing_id))
messages(id, interest_id→interests, sender_id→users, body, created_at)
```

Key modelling decisions:
- `compatibility_scores` is keyed on `(tenant_id, listing_id)` and written
  **once**, then read on every subsequent browse — the spec requires scores
  to be stored, not recomputed per request.
- `messages` are scoped to an `interest_id`, not a raw (tenant, owner) pair,
  so chat is only reachable once an interest has been `accepted` — this is
  enforced both in the REST history endpoint and in the WebSocket handshake.
- `interests` has a unique constraint on `(tenant_id, listing_id)` so a
  tenant can't spam the same owner with duplicate requests.

## LLM integration & prompt

**Prompt template** (`backend/src/services/llmService.js`):

```
Given this room listing: { title, location, rent, available_from, room_type, furnishing_status }
and this tenant profile: { preferred_location, budget_min, budget_max, move_in_date },
compute a compatibility score from 0 to 100 based on budget and location match.
Respond with ONLY valid JSON in this exact shape and nothing else:
{"score": number, "explanation": string}
```

**Example input:**

```json
{
  "listing": { "title": "Sunny room near tech park", "location": "Koramangala, Bangalore", "rent": 18000, "room_type": "Private room", "furnishing_status": "Furnished", "available_from": "2026-08-01" },
  "tenant_profile": { "preferred_location": "Koramangala", "budget_min": 15000, "budget_max": 20000, "move_in_date": "2026-08-15" }
}
```

**Example output:**

```json
{ "score": 92, "explanation": "Rent sits comfortably inside your budget and the location is an exact match for Koramangala." }
```

**Fallback behavior:** every call to `computeCompatibility()` is wrapped in a
try/catch with an `AbortController` timeout (`LLM_TIMEOUT_MS`, default 8s).
If the API key is missing, the request times out, the API errors, or the
response isn't valid `{score, explanation}` JSON, the service transparently
falls back to `ruleBasedScore()` — a deterministic heuristic weighting
budget fit (60%) and location match (40%). The `source` field
(`llm` or `rule_based`) is stored alongside every score so it's auditable
which path produced it.

## API overview

All endpoints are prefixed with `/api`. Authenticated routes expect
`Authorization: Bearer <token>`.

| Method & path                     | Role   | Description |
|-----------------------------------|--------|--------------|
| `POST /auth/register`             | -      | Create an account (`tenant` or `owner`) |
| `POST /auth/login`                | -      | Log in, returns JWT |
| `PUT /tenants/me/profile`         | tenant | Create/update preferences |
| `GET /tenants/me/profile`         | tenant | Fetch own profile |
| `POST /listings`                  | owner  | Post a room listing |
| `GET /listings/mine`              | owner  | List your own listings |
| `PATCH /listings/:id/fill`        | owner  | Mark listing as filled |
| `GET /listings?location=&max_budget=` | tenant | Browse active listings, ranked by AI compatibility |
| `GET /listings/:id`               | any    | Listing detail |
| `POST /interests`                 | tenant | Express interest in a listing |
| `GET /interests/sent`             | tenant | Interests you've sent |
| `GET /interests/received`         | owner  | Interests received on your listings |
| `PATCH /interests/:id`            | owner  | Accept/decline an interest |
| `GET /chat/conversations`         | any    | List accepted conversations |
| `GET /chat/:interestId/messages`  | any    | Message history for a conversation |
| `GET /admin/users`, `/admin/listings`, `/admin/activity` | admin | Platform management & stats |
| `DELETE /admin/users/:id`, `/admin/listings/:id` | admin | Remove a user/listing |

**WebSocket:** `ws://<host>/ws/chat?token=<JWT>&interestId=<id>` — only the
tenant and owner on an `accepted` interest may connect; messages are
persisted then broadcast to everyone currently in the room.

## Notes on the submission guidelines

Per the shared submission guidelines: this repo excludes `node_modules`,
`.env`, build artifacts, and editor folders (see `.gitignore`). Dependencies
are kept minimal and native where possible — `better-sqlite3` avoids running
a separate database server, and the frontend uses no framework or build
tooling at all.
