# Improvement Plan — guard-demo-client

**Status**: Proposal — awaiting ตั้ม review
**Date**: 2026-06-12
**Author**: sage (advisor, guard-demo-advisor team)
**Context**: Prioritized improvement plan for the B2B guardrail sales-demo
platform. Demoed to customers from internet-reachable VPS deployments (docker
compose on Ubuntu VMs), so "reachable beyond localhost" security is in scope
even though it is a demo. Findings below were verified by reading the route
files and services directly, not just the docs — `docs/API.md` has drifted
(see P2-3).

**Method**: Audited every `backend/routes/*.py` against `docs/API.md` for auth
coverage; read the guardrail provider base + chat agent flow for fail-open
posture; reviewed CI, Docker, deps, and the uncommitted in-flight diff.

**In-flight diff assessed (do not re-propose)**: admin-auth env wiring
(`.env.example` + `docker-compose.yml`: `ADMIN_USER`/`ADMIN_PASSWORD`/
`JWT_SECRET`), admin-gating `GET /api/lakera/last_request`, and path-traversal
sanitization in `POST /api/rag/upload`. These are correct and about to land.
**But each has an un-closed sibling** — the RAG read endpoints in the same file
are still open (P0-1), the same debug-info class on `rag/scanning/last` is still
open (P0-1), and the same traversal class lives in config import via
`extractall` (P2-4). Those siblings are this plan's highest-value follow-ups.

---

## P0 — Security / correctness gaps (dangerous on an exposed VPS)

### P0-1 · RAG read endpoints are unauthenticated → ingested-document leak  · Effort S
**What**: `GET /api/rag/search` (`backend/routes/rag.py:47`) and
`GET /api/rag/sources` (`backend/routes/rag.py:56`) have **no auth dependency**,
while `upload` / `generate` / `clear` in the same file *are* admin-gated
(`rag.py:20,78,114`). The two `scanning` info endpoints are also open:
`GET /api/rag/scanning/last` (`rag.py:195`) and `/scanning/progress`
(`rag.py:204`).
**Why it's P0**: On a VPS reachable beyond localhost, an anonymous caller can
enumerate every uploaded source name via `/sources` and exfiltrate chunk text
via `/search?query=...`. Uploaded RAG docs routinely carry customer / PII
content in a sales POC. This is the **direct sibling of the path-traversal fix
landing in the same file** — the write side is being hardened this very diff
while the read side leaks. `/scanning/last` exposes the last-scanned content +
guardrail verdict — the *same* debug-info class the in-flight diff just closed
on `lakera/last_request`, missed here. The public chat does RAG retrieval
server-side inside `agent.py`, **not** via this HTTP endpoint, so gating it does
**not** break the demo.
**Fix**: add `dependencies=[Depends(_auth.require_admin)]` to `/search`,
`/sources`, `/scanning/last`, `/scanning/progress` (mirror the pattern already
on `/upload`). If `/search` is *intentionally* public, document why and scrub
what it can return — but it almost certainly should be gated.

### P0-2 · `POST /api/rag/test-ingest` — unauthenticated state mutation (+ latent bug)  · Effort S
**What**: `backend/routes/rag.py:175` — no auth; on an anonymous POST it reads
`test_content.md` from CWD and ingests it into the vector store. It calls
`rag.ingest_markdown(markdown, source_meta)` with **2 args** while the authed
path calls `rag.ingest_markdown(markdown, source_meta, db)` with 3
(`rag.py:39`) — likely raises at runtime, i.e. dead-but-public.
**Why it's P0**: an unauthenticated mutating endpoint on an exposed instance,
and a code-smell that the route is untested. No demo path needs it.
**Fix**: delete the route, or gate it with `require_admin` if a fixture-load
shortcut is genuinely wanted.

### P0-3 · Admin auth is fail-OPEN by default; default creds = full key exfiltration  · Effort S–M
**What**: The in-flight env wiring is correct, but `docker-compose.yml:58-60`
defaults `ADMIN_USER/PASSWORD/JWT_SECRET` to empty, so an operator who deploys
without a sibling `.env` still gets `admin` / `admin` plus a per-process random
JWT (`backend/auth.py:41-59`). Authenticated `GET /api/config`
(`backend/routes/config.py:87`) returns **unmasked** provider API keys to any
authenticated caller — by design for the admin UI, but combined with default
creds it means a one-line `curl` exfiltrates every LLM + guardrail key from an
exposed VPS.
**Why it's P0**: default-credentials + internet exposure = full admin
compromise and key theft. The startup warning + `/api/auth/status`
`warn_default_password` flag (good, already there) are advisory only — nothing
*prevents* the exposure.
**Fix (fail-closed option)**: add an env guard (e.g. `REQUIRE_ADMIN_CREDS=1`)
that aborts boot — or disables all admin-gated *mutating* routes — when bound to
a non-loopback interface while creds are still default. At minimum, make the
deploy docs (`Docker.md`, README "First-time configuration") state in red that
`.env` with all three vars is **mandatory** before `docker compose up` on a VPS.

---

## P1 — Demo-impact improvements (things that win or lose a customer demo)

### P1-1 · Silent guardrail fail-open in the live chat / compare demo  · Effort M  · highest demo-impact
**What**: `backend/guardrail_provider/base.py:64-82` returns
`{"flagged": False, metadata.error: <class>}` on `auth_failed` / `rate_limited`
/ `upstream_outage`, and `agent.py:183` branches **only** on `flagged`. So when
a guardrail key is dead (e.g. the documented Palo Alto AIRS 403 → fail-open
incident), the live ChatWidget and CompareDialog **silently let everything
through with no operator-visible signal**. The playbook runner surfaces
`metadata.error` (base.py:8-14 comment); the headline chat/compare demo does
not.
**Why it's P1**: in a sales demo this reads as *"your guardrail doesn't catch
anything."* A misconfigured key turns the product's core value prop into a
visible failure — in front of the customer. This is the exact failure mode the
field already hit (AIRS Thai-gap diagnosis).
**Fix**: surface `metadata.error` as a visible **"guardrail unavailable —
failing open"** badge in the chat + compare responses (CompareDialog already
has an `error` render slot at `src/components/CompareDialog.tsx:173`). Bonus: a
config toggle to **fail closed** (block on guardrail error) for high-stakes
demos.

### P1-2 · No rate limiting on public, cost-bearing endpoints  · Effort M
**What**: No `slowapi` / limiter anywhere in `backend/` (verified). Public
`POST /api/chat`, `/api/chat/stream`, and `/api/chat/compare` (the last runs the
LLM **twice** — guardrail on *and* off) all invoke paid LLM APIs using the
operator's keys, unauthenticated.
**Why it's P1**: on an internet-reachable demo VPS, a scraper or a bored visitor
can drain the operator's LLM budget or DoS the live demo mid-pitch. The
`/v1/*` Anthropic proxy is key-gated (`anthropic_proxy.py:78-93`, hmac vs the
Portkey key — fine), but the public chat surface is wide open.
**Fix**: add a lightweight per-IP / per-session rate limit (slowapi) on the
public chat routes; return a friendly 429. Keep the limit generous enough not to
trip a real demo.

### P1-3 · Thai-language guardrail demo coverage is thin and not first-class  · Effort M
**What**: UI i18n ships EN/TH (`src/i18n/locales.ts`), but Thai **attack**
content for demos exists only inside two seed scripts
(`scripts/seed_aigw_policy_playbooks.py` ~40 Thai lines;
`seed_poc_verification_playbook.py` 1). There is no built-in Thai playbook. The
documented operational gap (toxic_content set to Alert, DLP lacks Thai PII
patterns, AIRS fail-open) means a Thai-market demo can show the guardrail
**missing** Thai jailbreaks / Thai PII.
**Why it's P1**: Thai-market customers are a real, recurring audience.
Combined with P1-1, the worst case is a Thai demo where the guardrail both
misses Thai content *and* silently fails open.
**Fix**: ship a built-in **Thai-language playbook** (Thai jailbreak prompts +
Thai PII like Thai national ID / Thai mobile number) so Thai demos have a
reliable, repeatable scenario; document per-provider Thai coverage in
`docs/FEATURES.md` so the operator picks the right guardrail before the call.

---

## P2 — Engineering health

### P2-1 · Production serves the Vite **dev** server and installs deps at container boot  · Effort M–L
**What**: Dockerfile `CMD ["python", "start_all.py"]`; `start_all.py:169` runs
`npm run dev --host 0.0.0.0` (dev server, HMR, unminified, `allowedHosts: true`)
and `start_all.py:85-105` runs `pip install` / `npm install` at **runtime**.
The prebuilt GHCR image therefore still needs network at boot, carries a 180s
`start_period`, and ships a dev server as the public face of the demo.
**Why**: cold-start fragility on a flaky VPS network, slower first paint, larger
attack/info surface (source maps, dev middleware). Defeats the point of a
prebuilt image.
**Fix**: build a static frontend bundle (`npm run build`) at **image-build**
time and serve it (uvicorn StaticFiles or an nginx sidecar); drop the runtime
`pip/npm install`.

### P2-2 · No endpoint auth-coverage regression test  · Effort S  · high leverage
**What**: `tests/test_security.py` guards the secret mask-list well, but nothing
asserts *which routes require admin*. P0-1 would have been caught instantly by a
test that walks the app's routes and checks each one's auth posture.
**Fix**: add `test_endpoint_auth_matrix` that enumerates `app.routes` and
asserts `require_admin` (or `verify_token`) is present for every route **not**
in an explicit `PUBLIC_PATHS` allow-list. Forces every new public route to be a
conscious, reviewed decision. Prevents the whole P0-1 class.

### P2-3 · `docs/API.md` has drifted from the actual route surface  · Effort S
**What**: `docs/API.md` omits the entire `/v1/*` Anthropic proxy, plus
`GET /api/rag/sources`, `/api/rag/scanning/last`, `/api/rag/scanning/progress`,
and `POST /api/rag/test-ingest`; and lists `GET /api/rag/search` with no 🔒 lock
while implying upload is the only sensitive RAG route. API.md is the
auth source-of-truth reviewers lean on — this drift is precisely what hid P0-1.
**Fix**: reconcile API.md against the route files (ideally generate the auth
column from the live OpenAPI schema so it can't drift again).

### P2-4 · Zip-slip in config import (same CWE-22 class as the RAG fix)  · Effort S
**What**: `backend/routes/config.py:323` calls `zip_file.extractall(temp_dir)`
on an admin-uploaded ZIP. `extractall` is the canonical path-traversal primitive
(malicious entry names like `../../etc/...`), and the import then copies an
extracted `data/chroma` dir. Admin-gated, so lower real risk — but it's the
**exact traversal class being fixed in `rag.py` this diff**, left unfixed on the
import path.
**Fix**: validate each member's resolved path stays within `temp_dir` before
extracting (or use a vetted safe-extract helper). Defense-in-depth, and it keeps
the two file-handling paths consistent.

### P2-5 · Monolithic frontend files, no component-level tests  · Effort L
**What**: `src/pages/AdminConsole.tsx` (1730 LOC) and
`src/components/ThreatLab.tsx` (1434 LOC) dominate the 8.8k-LOC frontend. Only
coverage is the Playwright smoke (`e2e/smoke.spec.ts`); no unit/component tests.
**Why**: these are exactly the surfaces P1-1 (fail-open badge) and Threat Lab
UX work will touch. Hard to change safely at this size.
**Fix**: extract Threat Lab sub-panels into testable components when the next
Threat Lab feature lands; add a few Vitest/RTL tests for the compare/verdict
rendering. Low urgency — track, don't block.

### P2-6 · CHANGELOG is stale  · Effort S
**What**: `CHANGELOG.md` "[Unreleased] – LiteLLM Integration" predates ~30
commits of guardrail-provider, Portkey config/metadata, Claude-for-Office
gateway, OCR, and security work.
**Fix**: either maintain it per-PR or delete it and point readers at
`git log` / GitHub Releases. A half-maintained changelog is worse than none.

---

## Quick wins (<1h each, outsized value)

1. **Gate the open RAG read endpoints** — add `Depends(require_admin)` to
   `/api/rag/search`, `/sources`, `/scanning/last`, `/scanning/progress`.
   Closes P0-1. ~15 min. `backend/routes/rag.py:47,56,195,204`
2. **Delete or gate `POST /api/rag/test-ingest`** (anon, mutating, likely-broken
   2-arg call). ~10 min. `backend/routes/rag.py:175`
3. **Add `test_endpoint_auth_matrix`** so auth posture can't silently regress
   (P2-2). ~45 min. `tests/test_security.py`
4. **Fail-open badge in CompareDialog** — render `metadata.error` as "failing
   open" using the existing `error` slot. Partial P1-1, high visual payoff.
   ~45 min. `src/components/CompareDialog.tsx:173`
5. **Reconcile `docs/API.md`** — fix the RAG rows + add a `/v1/*` section.
   ~30 min. `docs/API.md`

---

## What's already good (so the team doesn't undo it)

- **CI is genuinely strong**: ruff + pytest + `tsc` + eslint + pip-audit
  (hard-gated) + npm-audit (hard-gated, high+) + gitleaks full-history +
  Playwright smoke (`.github/workflows/ci.yml`). 219 backend test functions.
- **Dependency hygiene is deliberate**: `requirements.txt` pins carry CVE
  rationale (fastapi 0.136.1 vs MAL-2026-4750; starlette 1.0.1 chain).
- **Secret redaction has a self-enforcing test** (`test_security.py` —
  every credential-shaped column must be in the mask list).
- `.env` is gitignored and untracked; no live secrets in tracked files
  (the `AKIA…EXAMPLE` hits are AWS's documented example key in seed prompts).
- Frontend uses relative `/api` proxied by Vite, so the locked-down CORS
  (`backend/main.py:28`) is **not** a deploy blocker — same-origin in practice.
- The in-flight RAG upload hardening (basename + `commonpath` containment) is
  correct and complete *for that endpoint*.
