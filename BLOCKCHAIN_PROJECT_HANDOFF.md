# Rupay: technical handoff for the blockchain project

**Purpose.** A complete description of the existing Rupay Enterprise Information System (EIS), written before we branch into a second project: a **Rupay DApp** built with Hardhat, React and Ethereum smart contracts. This document changes nothing in the existing application. It records what exists, how it works, and what can be reused.

**Repository:** `github.com/ruufaayl/paya` (branch `main`). **Live:** https://paya-six.vercel.app. **State at handoff:** commit on `main`, 29 Nov 2026; 159 backend tests pass; demo rehearsal 9/9 scenes.

**Names.** The product is called **Rupay** ("Dedo mujhay!"). Internal identifiers still use the original name `paya` (Python package `paya`, settings `PAYA_*`, storage keys `paya.*`, Vercel project `paya`). Treat them as the same thing.

---

## 1. Application architecture

Rupay is a **modular monolith** (ADR-001): one FastAPI process holds every bounded context, sharing one PostgreSQL database, so a payment's validation, authorisation and posting happen in **one ACID transaction**. Asynchronous work goes through a **transactional outbox** (ADR-004) and an in-process worker.

```
 Phone: customer wallet (PWA)     Phone: shop till (PWA)      Desktop: Mission Control (staff)
            │                              │                              │
            └──────────── HTTPS (JSON) + live feed (/v1/live poll, /v1/stream WebSocket) ────┘
                                           │
                          ┌────────────────▼────────────────┐
                          │ API gateway (FastAPI)            │  auth (JWT + server session), RBAC,
                          │ src/paya/api/*                   │  Idempotency-Key, correlation ID, rate limits
                          └───┬──────────┬──────────┬───────┘
          ┌───────────────────┘          │          └─────────────────────┐
  Risk rules (risk.py)        Transaction service (payments.py,     Reconciliation (recon.py)
  KYC tier, limits,           state.py)  CREATED→…→SETTLED→         Raast file vs ledger, 7 categories
  velocity, watch-list        RECONCILED; holds; reversals          → cases with owners
          │                              │                                   │
          └──────────────► Double-entry ledger (ledger.py) ◄─────────────────┘
                           journals + entries, DB-enforced balance, append-only
                                         │
            Outbox (events.py) ──► consumers: notifier, AI triage, live feed (duplicate-safe inbox)
                                         │
     RailPort ──► Mock Raast rail (rail.py, schema "rail")   9 failure modes, circuit breaker, enquiry
     RegistryPort ──► Mock identity registry (registry.py, schema "registry")
     Chain port ──► Simulated chain (chain.py, schema "chain")   stablecoin sandbox, off by default
```

**Principles:** the ledger is the only source of financial truth (P1); a timeout means PENDING, never FAILED (ADR-006); every money movement uses the one payment path (ADR-013, ADR-018); AI suggests, people decide (ADR-008); simulators sit behind ports so a licensed service can replace them.

**Schemas:** `public` (the EIS), `rail` (Raast simulator's own records), `registry` (identity simulator), `chain` (blockchain simulator). Keeping the simulators in separate schemas makes reconciliation meaningful: two independent sets of records.

---

## 2. Frameworks and database

| Layer | Technology | Version | Notes |
|---|---|---|---|
| Backend | Python, FastAPI, Uvicorn | Python 3.12–3.13, FastAPI 0.165, Uvicorn 0.32 | `src/paya/` |
| ORM / migrations | SQLAlchemy 2, Alembic 1.14 | | Migrations 0001–0006 in `src/paya/migrations/versions/` |
| Database | PostgreSQL | 16 (local), Neon serverless Postgres (Vercel) | psycopg 3 driver |
| Auth crypto | PyJWT, argon2-cffi, cryptography (AES-GCM) | | Passwords argon2; staff TOTP secrets encrypted |
| Vision (onboarding) | OpenCV headless 4.10 + YuNet/SFace ONNX models | | Models fetched by `make models`, SHA-256 pinned |
| Frontend | React 18.3, TypeScript 5.6, Vite 5.4 | | `web/` |
| Styling | Tailwind CSS 3.4 + CSS variables (design tokens) | | `web/src/ds/tokens.css` |
| Data fetching | TanStack Query 5 | | `web/src/lib/hooks.ts` |
| Routing | react-router-dom 6.30 | | `/`, `/app/*`, `/control/*` |
| Motion | framer-motion 11 | | `web/src/ds/motion.ts` |
| UI primitives | Radix Dialog, lucide-react icons | | `web/src/ds/overlay.tsx` |
| Graph | @xyflow/react 12 | | Mission Control topology |
| QR | qrcode.react (render), jsQR (scan) | | Till QR, wallet scanner |
| Tests | pytest 9, Playwright (browser runs), Bruno (API collection) | | `tests/`, `docs/*/tools/*.cjs`, `api/bruno/` |

---

## 3. Modules, features and workflows

### Backend modules (`src/paya/`)

| Module | Responsibility |
|---|---|
| `payments.py` | The single money path: `initiate_payment`, `_authorise_and_post`, `dispatch`, `apply_rail_outcome`, `_settle`, `_reverse`, `run_status_enquiries`, `compliance_decide`, `request_reversal`, `approve_reversal` |
| `state.py` | Transaction state machine (`TRANSITIONS`), history and outbox event on every change |
| `ledger.py` | Chart of accounts, `post()` balanced journals, balances, holds, trial balance |
| `idempotency.py` | Idempotency-Key store: same key + same body → stored response; different body → 422 |
| `risk.py` | Deterministic KYC/AML/fraud rules: KYC tier, tier limits, velocity (5 payments / 10 min), watch-list, high-risk large payment |
| `rail.py` | Mock Raast: `send_credit`, `enquire`, settlement file, chaos modes, `CircuitBreaker` |
| `events.py` | Outbox `emit`, `relay_once`, duplicate-safe `consume_once`, telemetry, `/v1/live` feed |
| `notifications.py` | Customer and merchant notices from settled facts only |
| `recon.py` | Settlement-file reconciliation: control totals, duplicate-file refusal, 7 categories, cases, suspense |
| `integrity.py` | 20 integrity checks over four layers (technical, operational, financial, external) |
| `audit.py` | Hash-chained audit log (`record`, `verify_chain`) |
| `security.py` | Roles, permissions, JWT, password hashing |
| `auth.py` | Server-side sessions, revocation, TOTP MFA for staff |
| `ratelimit.py` | PostgreSQL sliding-window limits (login, lockout, onboarding, assistant, title fetch) |
| `ai_triage.py`, `ai_service.py` | Reconciliation-break triage: rules engine (+ optional guarded LLM), abstention, owner review |
| `kyc.py`, `kyc_engines.py`, `registry.py`, `specimen_card.py` | Digital onboarding: document checks, liveness, face match, screening, two-officer rule |
| `assistant.py` | Read-only conversational banking (English and Roman Urdu), redaction, handoff |
| `green.py` | Footprint estimate, green pot (ledger 2110), offsets as payments |
| `services.py` | Super-app partners: bills, top-up, shop, takaful; consent; bill-once rule |
| `banks.py` | Send to any bank account: bank list, simulated title fetch, `initiate_transfer` |
| `chain.py`, `tokens.py` | Stablecoin sandbox: simulated chain, worthless test token, confirmations, chain reconciliation |
| `worker.py` | Background loop: dispatch, enquiries, callbacks, relay, purge |
| `seed.py` | Synthetic demo data (customers, merchants, staff, extras) |
| `migrate.py` | Alembic runner, owner/app role grants, drift guard |

### Main workflows

1. **Pay a shop by QR (main journey).** Cashier creates a payment request → customer reviews and slides to pay (Idempotency-Key) → in one transaction: CREATED → risk → VALIDATED → hold → AUTHORISED → journal `AUTH_POST` (Dr 2100 wallet / Cr 2150 in transit) → POSTED → PENDING (E2E id saved) → send to rail → ACCEPTED → `SETTLE` (Dr 2150 / Cr 1010) and `FEE` → SETTLED → notifications → next-day reconciliation → RECONCILED.
2. **Timeout:** stays PENDING; worker enquires; NOT_FOUND → resend the same E2E id; settles once.
3. **Rejection / partial failure:** compensating `REVERSAL` journal returns the money; original kept.
4. **Compliance hold:** watch-list or velocity → UNDER_REVIEW, no money moves, case for Compliance; release or reject with reason.
5. **Reversal (maker-checker):** Ops requests, Finance approves, different people (app check + DB CHECK).
6. **Reconciliation break:** missing/duplicate/mismatch lines become cases; AI triage suggests; owner resolves.
7. **Send to a bank:** choose bank → account/IBAN → simulated title fetch → `TRANSFER` on the same money path (no fee).
8. **Onboarding:** specimen card → document checks → liveness → face match → screening → auto-approve, refer, or two-officer approval.
9. **Extensions:** green pot, partner services, assistant, stablecoin sandbox (off by default).

### Frontend

- **Wallet** (`web/src/wallet/`): SignIn, Home, Scan, Review, Txn (receipt + money trail), Activity, Services, Green, Assistant, SendMoney, Account, Onboarding, Sandbox, Cashier (till).
- **Mission Control** (`web/src/console/`): Overview, Transactions, Topology (live map), QR wall, Event stream, Cases & approvals, Identity & KYC, Reconciliation, AI operations, Green, Partners, Stablecoin sandbox, Rail lab, Audit & access, Security.
- **Landing** (`web/src/pages/Landing.tsx`).

---

## 4. Authentication and authorization

- **Login:** `POST /v1/auth/login` (username + password, argon2). Returns a JWT (HS256) bound to a **server-side session** (`auth_sessions`) checked on every request, so sign-out and revocation are instant (ADR-017).
- **Staff MFA:** TOTP (RFC 6238) for staff roles; secrets AES-GCM encrypted per user; enforced outside demo mode; challenge tokens are not access tokens.
- **Roles (8 + applicant):** CUSTOMER, CASHIER, MERCHANT_ADMIN, OPS, COMPLIANCE, FINANCE, AUDITOR, SYSADMIN; APPLICANT is a short-lived token for one onboarding application.
- **Permissions:** a permission → roles map in `security.py` (for example `payment:pay` → CUSTOMER; `reversal:request` → OPS; `reversal:approve` → FINANCE; `compliance:decide` → COMPLIANCE; `audit:read` → AUDITOR, COMPLIANCE). Every endpoint uses `authorised("<permission>")`; denials are audited.
- **Segregation of duties:** maker ≠ checker for reversals (service + DB CHECK); two compliance officers for watch-list onboarding; one role per user.
- **Data scoping:** customers see only their own records (another customer's reference returns 404); cashiers only their merchant.
- **Rate limits:** login per address, lockout per username, onboarding per address, assistant and title fetch per customer; plus a per-client ceiling on every `/v1` call (ADR-016).
- **Database roles:** migrations run as the owner; the API runs as `paya_app` with data privileges only and no UPDATE/DELETE on evidence tables (ADR-015).
- **Demo accounts:** password `paya-demo-2026`. Customers `sara`, `omar`, `zarak`, `hina`; cashiers `ayesha.cashier`, `kamran.cashier`, `noor.cashier`, `danish.cashier`, `sadia.cashier`, `imran.cashier`; staff `mudaser.ops`, `ateeq.ops`, `kanz.compliance`, `harris.compliance`, `rufayl.finance`, `taha.audit`, `admin`.

---

## 5. API endpoints and integrations

All JSON over HTTPS; errors use one envelope `{"error": {"code", "message", "reason"?}}`; every response carries `X-Correlation-ID`; `/v1` responses are `no-store`. Interactive reference: `/docs` on the running server.

| Area | Endpoints |
|---|---|
| Health and metrics | `GET /healthz`, `GET /metrics`, `GET /v1/metrics/summary` |
| Auth and sessions | `POST /v1/auth/login`, `GET /v1/me`, `POST /v1/auth/logout`, `GET /v1/auth/sessions`, `POST /v1/auth/sessions/{id}/revoke`, `POST /v1/auth/sessions/revoke-others`, `POST /v1/auth/mfa/{verify,setup,setup/confirm,enrol,enrol/confirm}`, `GET /v1/admin/staff-security`, `POST /v1/admin/users/{u}/sessions/revoke`, `POST /v1/admin/users/{u}/mfa/reset`, `GET /v1/admin/access` |
| Merchant | `POST /v1/payment-requests`, `GET /v1/payment-requests`, `GET /v1/payment-requests/{id}`, `GET /v1/merchant/transactions` |
| Payments | `POST /v1/payments` (Idempotency-Key), `GET /v1/wallet`, `GET /v1/transactions/{ref}` |
| Bank transfers | `GET /v1/banks`, `POST /v1/transfers/title-fetch`, `POST /v1/transfers` (Idempotency-Key) |
| Operations | `GET /v1/ops/overview`, `GET /v1/ops/timeseries`, `GET /v1/ops/transactions`, `GET /v1/ops/staff`, `GET /v1/events`, `POST /v1/ops/transactions/{ref}/enquiry`, `POST /v1/ops/transactions/{ref}/reversal-requests` |
| Cases and decisions | `GET /v1/cases`, `GET /v1/cases/{ref}`, `POST /v1/cases/{ref}/assign`, `POST /v1/cases/{ref}/resolve`, `POST /v1/compliance/holds/{ref}/decision`, `POST /v1/compliance/kyc/{ref}/decision` |
| Finance | `GET /v1/finance/approvals`, `POST /v1/finance/approvals/{id}/approve`, `POST /v1/finance/recon/run`, `GET /v1/finance/recon/runs`, `GET /v1/finance/recon/runs/{id}/items`, `GET /v1/finance/trial-balance`, `GET /v1/finance/integrity` |
| Audit | `GET /v1/audit/log`, `GET /v1/audit/verify` |
| AI | `POST /v1/ai/cases/{ref}/triage`, `POST /v1/ai/suggestions/{id}/review`, `GET /v1/ai/metrics` |
| Onboarding / KYC | `POST /v1/onboarding/{start,specimen,document,liveness/challenge,verify}`, `GET /v1/onboarding/status`, `GET /v1/kyc/applications`, `GET /v1/kyc/applications/{ref}`, `GET /v1/kyc/engine` |
| Assistant | `POST /v1/assistant/messages`, `GET /v1/assistant/conversations/{ref}`, `GET /v1/ops/assistant/conversations/{ref}`, `GET /v1/ops/assistant/metrics` |
| Green | `GET /v1/green/{footprint,factors,pot,offsets}`, `POST /v1/green/pot/moves`, `POST /v1/green/offsets`, `GET /v1/ops/green/portfolio` |
| Services | `GET /v1/services`, `GET /v1/services/orders`, `POST /v1/services/{code}/{bill-lookup,consent,orders}`, `GET /v1/ops/partners`, `POST /v1/ops/partners/{code}/status` |
| Stablecoin sandbox | `GET /v1/sandbox/{status,wallet}`, `POST /v1/sandbox/{enrol,faucet,transfers}`, `GET /v1/ops/sandbox`, `POST /v1/ops/sandbox/mine`, `POST /v1/chaos/chain` |
| Chaos (simulators) | `GET/POST /v1/chaos/rail`, `POST /v1/chaos/registry`, `POST /v1/chaos/relay-duplicate` |
| Live feed | `GET /v1/live` (database-backed poll), `WS /v1/stream` |

**Event contracts:** JSON Schemas in `api/events/` (`payment-event.v1`, `rail-ack.v1`, `case-opened.v1`, `recon-completed.v1`): event ID, correlation ID, transaction ID, version, timestamp. **API collection:** `api/bruno/` (16 requests). **Integrations:** all external parties are simulated: Raast rail, identity registry, bank directory, partners, chain. No real bank, wallet or network is contacted.

---

## 6. Database schema and relationships

35 tables in `public` plus simulator schemas. Money is stored as integer paisa (`*_minor`).

| Group | Tables | Key relationships |
|---|---|---|
| Parties | `customers`, `merchants`, `users` | `users.customer_id → customers`, `users.merchant_id → merchants` |
| Ledger | `accounts`, `journals`, `ledger_entries`, `holds` | `ledger_entries.journal_id → journals`, `ledger_entries.account_id → accounts`, `journals.txn_id → transactions`, `holds.account_id → accounts`, `holds.txn_id → transactions` |
| Transactions | `transactions`, `transaction_status_history`, `payment_requests`, `idempotency_keys`, `bank_transfers` | `transactions.customer_id/merchant_id/payment_request_id`; `transactions.original_txn_id → transactions` (reversals); `bank_transfers.txn_id → transactions` |
| Controls | `screening_results`, `cases`, `approvals`, `audit_log` | `screening_results.txn_id`, `cases.txn_id`, `approvals.txn_id → transactions` |
| Events | `outbox`, `processed_events`, `notifications`, `telemetry_log` | `notifications.txn_id → transactions` |
| Reconciliation | `recon_runs`, `recon_items` | `recon_items.run_id → recon_runs`, `.txn_id → transactions`, `.case_id → cases` |
| AI | `ai_suggestions` | `ai_suggestions.case_id → cases` |
| KYC | `kyc_applications`, `kyc_checks`, `consents` | `kyc_checks.application_id → kyc_applications`; `kyc_applications.customer_id`, `.case_id` |
| Assistant | `conversations`, `chat_messages` | `chat_messages.conversation_id → conversations`; `conversations.handoff_case_id → cases` |
| Services | `partners`, `partner_consents`, `service_orders` | `partners.merchant_id → merchants`; `service_orders.payment_request_id → payment_requests` |
| Sandbox | `token_wallets`, `token_transfers` | `→ customers`, `→ merchants` |
| Security | `auth_sessions`, `rate_limit_counters` | `auth_sessions.user_id → users` |
| Simulators | `rail.payments`, `rail.callbacks`, `registry.identities`, `chain.blocks`, `chain.txs` | separate schemas, no foreign keys into `public` |

**Database-enforced rules:** balanced journals and append-only ledger/audit/history (triggers in migration 0001); `amount_minor > 0`; one live payment per payment request (partial unique index); one reversal per original; maker ≠ checker. Full ERD: `docs/architecture/generated/erd-full.md`; table dictionary: `docs/architecture/generated/table-dictionary.md`.

**Chart of accounts (main):** 1010 settlement account, 1300 merchant fee receivable, 2100 customer wallets, 2110 green pots, 2150 payments in transit, 4100 fee income (plus suspense).

---

## 7. UI components and design system

- **Tokens:** `web/src/ds/tokens.css`: colour variables (brand green, night, canvas, surface, status tones: success, processing, review, warning, danger), light and dark themes, radii, shadows. Tailwind maps them in `web/tailwind.config.js`.
- **Typography:** Manrope (display), Inter (text), JetBrains Mono (references), self-hosted via `@fontsource`.
- **Components** (`web/src/ds/ui.tsx`): `Symbol`, `Logo` (Rupay "R" mark), `Button`, `IconButton`, `Card`, `SectionHeader`, `StatusBadge`, `Badge`, `Dot`, `Alert`, `Money`, `pkr()`, `Ref`, `KV`, `Metric`, `Skeleton`, `EmptyState`, `Spinner`, `Input`, `Select`, `SearchInput`, `Tabs`, `Kbd`.
- **Other kits:** `overlay.tsx` (Drawer, Dialog on Radix), `table.tsx` (DataTable, Pagination), `charts.tsx` (StackedBars, LineChart, ShareBar, Legend, SVG only), `timeline.tsx`, `toast.tsx`, `status.ts` (status → tone/label/icon maps for payments, KYC, checks), `motion.ts` (springs, fadeUp), `server.tsx` (server status).
- **Patterns:** slide-to-pay (`SlideToPay` in `wallet/Review.tsx`), live status rings, receipts with a money trail, tap-to-use demo chips, inspector drawers, live map.
- **Accessibility:** axe 0 violations on 13 screens; contrast checked; keyboard alternatives (slider accepts Enter); reduced-motion respected.
- **PWA:** `web/public/manifest.webmanifest`, icons, `sw.js` (caches static files only), mobile zoom and sideways scroll locked.

---

## 8. Business logic

- **Fees:** merchant discount fee `fee_bps` (default 50 bps) posted at settlement (Dr 1300 / Cr 4100); transfers carry no fee.
- **Limits:** tier-1 and tier-2 per-transaction limits; KYC tier 0 cannot pay; velocity hold after 5 payments in 10 minutes; high-risk customer + large payment → hold.
- **Status for customers:** PENDING shows "Sent – awaiting confirmation"; only SETTLED/RECONCILED show "Paid".
- **Recovery:** status enquiry backoff 5 s → 5 min; after 15 minutes a person owns it; circuit breaker opens after 3 failures, refuses new payments before any debit, half-opens after 30 s.
- **Reconciliation:** settlement-day cut-off (`PAYA_SETTLEMENT_CUTOFF_UTC_HOUR`); categories MATCHED, MISSING_EXTERNAL, MISSING_INTERNAL, DUPLICATE_EXTERNAL, AMOUNT_MISMATCH, STATUS_MISMATCH, TIMING_DIFFERENCE; each break → case with owner (Ops or Finance).
- **AI triage:** abstains below 0.75 confidence, above PKR 100k, or with a compliance link; owner accepts or overrides; 120-case evaluation (94.1% accuracy when acting, 0% unsafe autonomy).
- **Onboarding:** machines approve only when every check passes; only people reject; watch-list → two officers.
- **Bank transfers:** simulated directory (8 demo accounts + any number starting 99); masked number + HMAC stored; IBAN mod-97 and bank-code checks.
- **Stablecoin sandbox:** tier-2 only, explicit acknowledgement, faucet-only worthless `tPKR-TEST`, final at 3 confirmations, screening, limits, travel rule, chain reconciliation; never touches the rupee ledger.

---

## 9. Project status and unfinished features

**Done:** every requirement of the CS3017 guidelines (see `docs/PROJECT-GUIDE.md`); live deployment; submission package in `submission/`.

**Known limits and open items** (from `docs/architecture/tech-debt-register.md`):

| Item | Status |
|---|---|
| Raast rail, identity registry, bank directory and partners are simulators | Strategic: replace behind the ports with licensed services |
| Outbox relay is in-process (no RabbitMQ / dead-letter exchange) | Temporary (ADR-004) |
| Local JWT auth, tokens in browser storage | Revocation and MFA done; httpOnly cookies / OIDC remain |
| One API process ≈ 14 payments/s | Accepted for prototype; scale with more processes + separate worker |
| Liveness is basic (head turn), face model not evaluated on real faces | Strategic, before any pilot |
| react-router 6 has two moderate advisories | Compensated; upgrade to v7 |
| `api/openapi.json` was generated before the later routers were added | Regenerate from `/openapi.json` when needed |
| Stablecoin sandbox is a simulation, not a real chain | This is what the blockchain project replaces with real Solidity contracts |

---

## 10. Environment setup and deployment

**Local (Docker):** `cp .env.example .env`, then `make up` (Postgres 16, one-shot migrate job, API on :8000) and `cd web && npm ci && npm run dev` (web on :5173). Tests: `make test`. Fresh demo data: `make demo-reset`. Rehearsal: `make rehearse`. Face models: `make models`.

**Local (no Docker):** Postgres on port 5433; `PAYA_DATABASE_URL=postgresql+psycopg://paya@localhost:5433/paya`; `.venv/bin/uvicorn paya.api.main:app --port 8000`.

**Key settings (`.env.example`):** `PAYA_JWT_SECRET`, `PAYA_DB_PASSWORD`, `PAYA_APP_DB_PASSWORD`, `PAYA_DEMO_MODE`, `PAYA_SETTLEMENT_CUTOFF_UTC_HOUR`, `PAYA_STABLECOIN_SANDBOX`, `PAYA_MFA_ENFORCED`, `PAYA_MFA_ENCRYPTION_KEY`, `PAYA_DATABASE_URL`.

**Production-like (Vercel):** `vercel.json` defines two services in one project: `api` (FastAPI, root `src`, entrypoint `paya.api.main:app`, Python 3.12) and `web` (Vite, root `web`). Rewrites send `/v1/*`, `/healthz`, `/metrics`, `/docs`, `/openapi.json` to the API and everything else to the SPA. Database: Neon Postgres (Vercel Marketplace, `DATABASE_URL`). On Vercel the app derives the JWT secret from the database URL when none is set, dispatches to the rail inline, persists telemetry for the cross-instance live feed, fetches face models to `/tmp`, and runs migrations at start-up under an advisory lock. Pushing to `main` deploys.

**CI:** `.github/workflows/ci.yml` (tests on PostgreSQL, web build).

---

## 11. Dependencies and third-party integrations

- **Python:** fastapi, uvicorn, sqlalchemy, psycopg, pydantic, pydantic-settings, pyjwt, argon2-cffi, alembic, cryptography, opencv-python-headless (`pyproject.toml`, mirrored in `src/requirements.txt`).
- **Web:** react, react-dom, react-router-dom, @tanstack/react-query, framer-motion, @radix-ui/react-dialog, lucide-react, @xyflow/react, qrcode.react, jsqr, @fontsource fonts; dev: vite, typescript, tailwindcss, postcss, autoprefixer (`web/package.json`).
- **Models:** YuNet face detector (MIT), SFace recogniser (Apache 2.0), OpenCV Zoo; licences in `models/`.
- **Services:** Vercel (hosting), Neon (Postgres), GitHub (repository, CI). No payment, bank, identity or blockchain provider is integrated; all are simulated.

---

## 12. What can be reused in the blockchain project

| Reuse | From | How it maps to the DApp |
|---|---|---|
| Design tokens, fonts, Tailwind setup | `web/src/ds/tokens.css`, `web/tailwind.config.js`, `web/src/index.css` | Same look and brand for the DApp frontend |
| Brand and UI components | `web/src/ds/ui.tsx` (`Logo`, `Button`, `Card`, `StatusBadge`, `Money`, `KV`, `Input`, `Alert`), `motion.ts`, `toast.tsx` | Copy, no backend dependency |
| Slide-to-pay | `SlideToPay` in `web/src/wallet/Review.tsx` | Confirm a token payment before MetaMask signs |
| QR till and scanner | `wallet/Cashier.tsx`, `wallet/Scan.tsx` (qrcode.react, jsQR) | A merchant shows a QR holding the on-chain payment-request id |
| Status model and wording | `web/src/ds/status.ts`, `state.py` | Map to on-chain states: Open → Paid → Refunded, plus "pending confirmations" |
| Business rules | `payments.py` (one live payment per request, refunds linked to the original, fee in bps), `risk.py` (limits, blocklist) | Re-implemented in Solidity: `payRequest` once per request, `refund` linked to the original, `feeBps`, per-payment limit, compliance freeze |
| Controls | `security.py` roles, maker-checker, circuit breaker | OpenZeppelin `AccessControl` (ADMIN, COMPLIANCE, MERCHANT), `Pausable` as the circuit breaker |
| Reconciliation idea | `recon.py`, `tokens.py` (chain reconciliation) | The DApp's ledger view rebuilds totals from contract events and compares them with balances |
| Stablecoin sandbox design | `chain.py`, `tokens.py`, ADR-014 | Becomes a real ERC-20 test token (`tPKR`, faucet-only, no value) on a local Hardhat chain |
| Synthetic demo data | `seed.py` (merchant names, customers) | Seed script registers the same synthetic merchants on-chain |
| Testing approach | `tests/test_scenarios.py` (scenario-per-test) | Hardhat tests: one per scenario (normal, duplicate, refund, pause, unauthorised, limit) |

**Not reused:** the FastAPI backend and PostgreSQL. In the DApp the smart contracts are the system of record, so no server database holds money state.

---

## Appendix: the Rupay DApp (second project)

Brief: *"Create any FinTech well-known DApp of your choice using Hardhat, React and Ethereum smart contracts."*

**Choice:** Rupay as an on-chain merchant-payments DApp, the same idea as the EIS: a shop creates a payment request, the customer pays it with a token, and the shop sees PAID when the chain confirms it. Built separately in the `dapp/` folder on its own branch, so this application is unchanged. See `dapp/README.md` on that branch.
