# Rupay: the project in plain words

Read this first. It says, in simple terms, **what the instructor asks for**, **where each piece is**, **how far beyond the brief we went**, and **who defends what**. Source: *CS3017 ESA Semester Project Guidelines, Fall 2026* (section numbers below refer to it).

---

## 1. What the project is, in one paragraph

Rupay is a wallet that lets a customer **pay a shop by Raast QR** (our main journey) and **send money to a bank account**. The cashier sees **PAID only when the money has really moved**: when the (simulated) Raast rail has confirmed it and our double-entry ledger has recorded it. Everything is synthetic: made-up people, a simulated Raast rail, a simulated bank directory, no real money. The guidelines call this "reconstructing a reference architecture for a wallet transaction journey" (§1).

**Our journey (§1):** merchant payment, with its reversal/refund path. Bank transfer (wallet-to-bank) is a second journey we added.

---

## 2. The 7 things we must hand in (§10)

| # | Deliverable | What the instructor wants | Where it is | Status |
|---|---|---|---|---|
| 1 | Architecture brief | **2 pages**: journey, scope, systems, constraints, assumptions, critical controls, non-functional requirements | `docs/deliverables/dist/architecture-brief.pdf` | Done, 2 pages |
| 2 | Design dossier | **3,500–5,000 words** (excluding appendices): decisions, transaction model, integration, data, security, resilience, observability, AI governance, limitations | `docs/deliverables/dist/design-dossier.pdf` | Done, 4,947 words |
| 3 | Repository | Runs locally; source, specs, tests, sample data, setup instructions | This repo; `README.md`; `make up`, `make test` | Done, also live on Vercel |
| 4 | Technical demo | **8–10 minutes**: normal flow + **at least 2 failure/recovery scenarios** + **1 reconciliation outcome** | `docs/demo/demo-script.md` (10 min). Longer optional tour: `docs/demo/live-showcase-15min.md` | Done, rehearsed 9/9 |
| 5 | Evidence pack | Test results, API collection, performance/resilience evidence, logs/traces, screenshots | `evidence/` (start at `evidence/README.md`) | Done |
| 6 | Review deck | **8–10 slides**: business context, architecture, transaction integrity, risks, controls, resilience, **go / conditional-go** recommendation | Deck link (Claude Slides) and `Rupay-Architecture-Review.pdf` in the submission zip | Done, 10 slides |
| 7 | Individual viva | **Each member** explains design decisions, code ownership, transaction state, failures, controls and trade-offs | `docs/viva/` (one pack per member) and section 7 below | Each member must prepare |

Also required in the repo (§9): `/README.md`, `/src`, `/tests`, `/api`, `/docs/architecture`, `/data`, `/infra`, `/evidence`, **`/AI_USE_LOG.md`**. All present.

---

## 3. The 10 parts the system must have (§4), and where they are

| Required part | What it must do | Our code |
|---|---|---|
| Wallet app mock | Send a transaction; show the **authoritative** status | `web/src/wallet/` (Review, Txn screens) |
| API gateway | Check login, correlation ID, idempotency key | `src/paya/api/main.py` (`pay`, line ~268), `idempotency.py` |
| Transaction service | State machine: initiated → authorised → posted → pending → settled → reconciled (or reversed/failed) | `src/paya/state.py` (`TRANSITIONS`), `payments.py` |
| Core ledger | Balanced debit/credit entries, immutable references | `src/paya/ledger.py` (`post`), database triggers |
| KYC/AML/fraud control | Rules, audit evidence, human escalation | `src/paya/risk.py` (`screen`), compliance hold in `payments.py` |
| Rail/bank mock | Success, timeout, duplicate ack, rejection, partial failure | `src/paya/rail.py` (9 modes, Mission Control "Rail lab") |
| Event layer | Durable async events, duplicate-safe consumers | `src/paya/events.py` (outbox, `relay_once`, `consume_once`) |
| Reconciliation | Compare our records with Raast's file; matched / unmatched / duplicate / missing / mismatch | `src/paya/recon.py` (`run`) |
| Notification service | Reads final status; never creates money truth | `src/paya/notifications.py` (`handle`) |
| Finance/reporting view | Settlement or reconciliation report | Mission Control → Reconciliation; `GET /v1/finance/integrity` |

---

## 4. The 10 scenarios we must prove (§5)

| Scenario | What must happen | Automated test (`tests/test_scenarios.py`) | In the demo |
|---|---|---|---|
| Normal success | Trace from start to settled and reconciled | `test_s1_normal_success_end_to_end` | Scene 1 |
| Client retry after timeout | Same key gives the same answer, no double debit | `test_s2_same_idempotency_key_...`, `test_s11_...` | Talked through |
| Duplicate event | Second copy has no effect | `test_s3_duplicate_ack_and_duplicate_event_...` | Rail lab "Duplicate ack" |
| Downstream timeout | Goes PENDING, we **ask** the rail, no blind resend | `test_s4_timeout_goes_pending_...` | Scene 2 |
| Partial failure | Money taken, rail rejects: compensating reversal | `test_s5_customer_debited_then_rail_rejects_...` | Rail lab "Rejection" |
| Reversal/refund | Linked to the original, with audit | `test_s6_ops_requests_finance_approves_reversal_...` | Talked through |
| KYC/AML hold | Blocked or escalated, evidence kept | `test_s7_watchlist_hold_...` | Scene 3 |
| Unauthorised role | Refused and logged | `test_s8_unauthorised_attempts_...` | Scene 7 (audit) |
| Service restart | Truth survives a crash | `test_s9_restart_preserves_truth_...` | Evidence: `evidence/resilience/` |
| Reconciliation break | Shows in a queue with an owner and status | `test_s10_recon_break_lands_in_exception_queue_...` | Scene 5 |

Run them all: `make test` (159 tests pass, see `evidence/tests/`).

---

## 5. The 11 design documents (§6)

| Required artefact | File |
|---|---|
| C4 context and container | `docs/architecture/02-c4-context-and-container.md` |
| BPMN with human control points | `docs/architecture/06-bpmn-payment-journey.md` |
| Sequence: normal + one failure | `docs/architecture/04-sequence-diagrams.md` |
| ERD + source-of-truth table | `07-data-model.md`, `08-source-of-truth.md` |
| OpenAPI + examples + error model | `api/openapi.json`, `03-integration-contracts.md` |
| Event contract | `api/events/*.schema.json` |
| State-transition model | `05-state-model.md` |
| Threat model + risk-control matrix | `11-threat-model.md` |
| Reconciliation design + exception taxonomy | `09-ledger-and-reconciliation.md` |
| SLO/SLI + observability | `12-observability-and-slos.md` |
| At least 4 ADRs | `docs/architecture/adr/` (18 ADRs) |

---

## 6. How the 100 marks are earned (§12), and who defends each part

| Criterion | Marks | Our strongest evidence | Lead |
|---|---|---|---|
| Architecture and bounded contexts | 15 | C4, BPMN, sequence diagrams agree with the code; source-of-truth table | Rufayl (A) |
| Integration contracts and transaction integrity | 20 | Idempotency, state machine, duplicate safety, retries, reversal, partial failure (S1–S6, S11) | Taha (B) |
| Ledger, data and reconciliation | 15 | Balanced journals enforced by the database; recon with owners (S10, S13) | Harris (C) |
| Security, KYC/AML and access governance | 15 | Roles, maker-checker, two-officer rule, audit chain, threat model (S6–S8) | Kanz (D) |
| Resilience, observability and testing | 15 | Crash drill 1.3 s, load test, logs with correlation ID, Mission Control, 159 tests | Mudaser (E) |
| Implementation and reproducibility | 10 | One-command setup, CI, live deployment, bank transfers built on the same money path | Ateeq (F) |
| Responsible AI extension | 5 | AI triage suggests only; abstains; people decide; 4+ metrics | Harris (C) |
| Communication and viva | 5 | Everyone can trace one payment and defend their part | Everyone |

---

## 7. How far beyond the brief did we go?

**Honest answer: a long way.** The brief asks for **one** journey and a mocked system. Roughly half of our backend code (about 3,600 of 8,000 lines) is **extra** features the brief does not ask for:

| Extra feature | Required? | Marks it earns directly |
|---|---|---|
| Digital onboarding with face match and liveness (Theme 1) | No | None directly (supports Security) |
| Green pot and carbon estimate (Theme 2) | No | None |
| Chat assistant in Roman Urdu (Theme 3) | No (one AI extension is enough; ours is AI triage) | None directly |
| Super-app bills, top-up, shop, takaful (Theme 4) | No | None |
| Stablecoin sandbox (Theme 5, switched off) | No | None |
| Send to any bank account (simulated name lookup) | No (it is a second journey) | Small, under Implementation |
| Staff two-step sign-in, rate limits, database roles | Partly (least privilege, auth) | Supports Security |
| Live deployment on Vercel, iPhone app, QR wall, live map | No (local demo is enough) | Supports Implementation and the demo |

**What this means for marking:** extra features earn **almost no marks** on their own. The marks are in sections 3–6 above. More features also means **more things the examiner can ask about**.

**Our plan:**
1. **Lead with the core.** The 10-minute demo (`demo-script.md`) shows the required flows first: normal payment, lost request, compliance hold, outage, reconciliation.
2. **Treat extras as "optional extensions".** Show at most one or two if time allows, such as the bank transfer and the assistant.
3. **Nobody needs to master all the extras.** Each member masters the common core (section 8) plus their own area. If asked about an extra feature, say which ADR describes it and give the one-line idea.

---

## 8. What every member must be able to do (viva)

The viva checks **personal mastery** (§10, §12). Easiest way to prepare: `docs/viva/EASY-VIVA.md`. In short, every member must be able to:

1. **Trace one payment** from the QR to "Paid" in 2 minutes (the order of the functions is in `EASY-VIVA.md`).
2. Explain **why a timeout means "pending", never "failed"**.
3. Explain **how one tap can never charge twice** (idempotency key + one live payment per QR).
4. Explain **debit and credit** for a Rs 2,450 payment.
5. Explain **who decides what**: Ops asks, Finance approves; Compliance releases holds; the AI only suggests.
6. **Open their own files and walk through one function** line by line.

---

## 9. AI use, honestly

The guidelines (§13) say: *"Generative AI use must be logged. Every team member remains accountable for verifying generated code, security logic, calculations and references."* They do not ban AI. They require that we **log it truthfully** and that **each of us understands and has checked our part**.

- `AI_USE_LOG.md` records every task where AI was used, what we used, how it was verified and what was rejected. Keep it accurate.
- At the end of the log there is a **team review table**. Each member fills in their own row, in their own words, **only after** actually reading and checking their area: what you read, what you ran, what you found, what you would change.
- In the viva, it is fine to say "we used AI to write this code, and here is how I checked it and how it works". It is not fine to be unable to explain it.
