# System Design — Keyhold (Rent & Flatmate Finder)

## Compatibility scoring design

Every tenant browsing listings needs a ranked view, but scores can't be
computed on every request — the spec requires them stored and reused. I
modelled this as a dedicated `compatibility_scores` table keyed on
`(tenant_id, listing_id)` with a unique constraint. The first time a tenant
views a listing, `GET /listings` checks for an existing row; if none exists,
it calls `computeCompatibility(listing, tenantProfile)` once and persists
the result (`score`, `explanation`, `source`) before returning it. Every
subsequent browse reads the cached row — no repeated LLM calls, no repeated
cost, and a stable score the tenant can trust hasn't silently changed.

This does mean a score can go stale if a tenant edits their profile after
already viewing a listing. I accepted that tradeoff deliberately: recomputing
on every profile edit would mean an unbounded number of LLM calls for
tenants who tweak their budget repeatedly. A production version would
invalidate cached scores only for the listings a tenant hasn't yet expressed
interest in, on profile save — I left this as a documented extension rather
than building it, to keep the write path (profile update) fast and simple.

Ranking itself happens in-memory after scores are resolved: listings are
fetched from SQLite with the tenant's location/budget filters already
applied at the SQL level (cheap, indexed), then sorted by score in
JavaScript. This keeps the AI cost proportional to *new* listing views, not
to filtering or sorting.

## LLM integration and fallback

`llmService.js` owns exactly one job: given a listing and a tenant profile,
return `{ score, explanation, source }`. It calls the Anthropic Messages API
with a prompt that asks for strict JSON output, wrapped in an
`AbortController` timeout (default 8s, configurable) so a slow LLM never
hangs a request indefinitely.

Three failure modes are handled explicitly rather than left to bubble up:
1. **No API key configured** — the service short-circuits before making a
   network call at all, so the app is fully usable in an environment with no
   LLM access.
2. **Network/timeout/non-2xx response** — caught, logged, and treated the
   same as case 1.
3. **Malformed output** — even a 200 response is validated (`score` must be
   a number 0–100, `explanation` a string) before being trusted; anything
   else is treated as a failure.

All three paths converge on `ruleBasedScore()`, a deterministic heuristic:
60% weight on budget fit (100 if rent falls inside the tenant's range,
decaying based on how far outside it falls) and 40% on location match
(exact string match, substring match, or mismatch). This isn't meant to be
as nuanced as the LLM's read of context — it's meant to guarantee the
feature *degrades* instead of breaking. The `source` column on every stored
score makes it possible to audit, after the fact, what fraction of scores
were LLM-generated vs. fallback.

## Chat implementation

Chat is intentionally scoped to *accepted interests* only — there is no
general messaging between arbitrary users. The `messages` table foreign-keys
to `interest_id`, not to a raw (tenant, owner) pair, so the authorization
check is one join: a user may access a conversation only if they are the
`tenant_id` or the listing's `owner_id` on an interest whose `status =
'accepted'`. This same check runs in two places that need to agree: the REST
history endpoint (`GET /chat/:interestId/messages`) and the WebSocket
upgrade handshake (`ws/chat?token=&interestId=`), so a rejected or pending
interest can never be used to open a live socket even if the REST route were
bypassed.

The WebSocket server keeps an in-memory `Map<interestId, Set<socket>>` for
routing. On each incoming message it writes to SQLite *first*, then
broadcasts the persisted row (with its real `id` and `created_at`) to every
socket in the room — so persistence is never dependent on delivery, and a
client that reconnects mid-conversation can always recover full history via
the REST endpoint before the socket catches up with new messages.

## Notification flow

Two notification triggers, both fire-and-forget so a slow or failed email
never blocks the request that caused it:

1. **Tenant → Owner, on interest creation**: after inserting the `interests`
   row, the handler reads the cached compatibility score for that
   (tenant, listing) pair. If `score >= HIGH_COMPATIBILITY_THRESHOLD`
   (default 80, env-configurable), it emails the owner with the tenant's
   name and the score/explanation, so owners aren't spammed for every
   low-relevance inquiry — only the ones worth prioritizing.
2. **Owner → Tenant, on accept/decline**: `PATCH /interests/:id` updates
   status, then always emails the tenant regardless of outcome, since a
   decline is just as actionable to know about as an accept.

`emailService.js` wraps `nodemailer` and degrades the same way the LLM
service does: if SMTP isn't configured, it logs the would-be email to the
console instead of throwing, so the rest of the app keeps working in an
environment with no mail provider set up.
