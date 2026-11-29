# Easy viva guide (read this before the longer packs)

The examiner checks one thing: **do you personally understand how this system works and why?** You do not need to know every feature. You need the **common core** (part 1) and **your own area** (part 3), and you must be able to **open your code and explain it**.

---

## Part 1. Follow one payment through the code (everyone)

Open each file and find the function. Say one sentence for each step.

| Step | What happens | File → function |
|---|---|---|
| 1 | The cashier makes a QR for Rs 2,450 | `src/paya/api/main.py` → `create_payment_request` |
| 2 | The customer pays. The request carries an **Idempotency-Key** | `api/main.py` → `pay` |
| 3 | If the same key was seen before, return the saved answer (no second debit) | `src/paya/idempotency.py` → `execute` |
| 4 | Lock the QR. If it already has a live payment, refuse | `src/paya/payments.py` → `initiate_payment` |
| 5 | Risk rules: KYC tier, amount limit, velocity, watch-list → pass, **hold** or reject | `src/paya/risk.py` → `screen` |
| 6 | Reserve the money (hold), then post the journal: **Dr wallet 2100 / Cr in transit 2150** | `payments.py` → `_authorise_and_post`; `src/paya/ledger.py` → `post` |
| 7 | Status becomes **PENDING**, with an end-to-end (E2E) id saved **before** calling Raast | `_authorise_and_post` (end); `src/paya/state.py` → `transition` |
| 8 | Send to (simulated) Raast | `payments.py` → `dispatch`; `src/paya/rail.py` → `send_credit` |
| 9 | Raast says ACCEPTED → **Dr in transit 2150 / Cr settlement 1010**, fee posted → **SETTLED** | `payments.py` → `apply_rail_outcome`, `_settle` |
| 10 | An event goes out through the **outbox**; the notifier tells the customer and the till | `src/paya/events.py` → `emit`, `relay_once`, `consume_once`; `notifications.py` → `handle` |
| 11 | Next day, Raast's settlement file is matched line by line → **RECONCILED** | `src/paya/recon.py` → `run` |

**If Raast does not answer (timeout):** the payment stays PENDING. The worker **asks** Raast what happened (`payments.py` → `run_status_enquiries`). If Raast never got it, we resend the **same** E2E id. It settles exactly once.

**If Raast rejects it:** we post a **reversal** that gives the money back (`_reverse`). Nothing is deleted.

---

## Part 2. The 10 questions anyone can be asked (short answers)

| Question | Answer in plain words |
|---|---|
| 1. Why does a timeout not mean "failed"? | We don't know yet. Raast may have paid. If we refund and Raast paid, both sides end up with the money. So we wait and ask. |
| 2. How can one tap never charge twice? | Every payment request carries an idempotency key; the same key returns the saved answer. Also only one live payment is allowed per QR (a database rule). |
| 3. What is double-entry? | Every movement has a debit and a credit of the same amount. The database refuses unbalanced journals. |
| 4. Can you edit a ledger entry? | No. The database blocks edits and deletes. A mistake is fixed with a new, linked entry. |
| 5. Who can approve a refund? | Ops requests it, Finance approves it, and they must be different people (checked in code and in the database). |
| 6. What happens on a watch-list match? | The payment is put on hold. No money moves. Only Compliance can release or reject it, with a reason in the audit log. |
| 7. What does the AI do? | It suggests what to do about a reconciliation mismatch, with a confidence score. It stays quiet when unsure. A person accepts or overrides. It cannot move money. |
| 8. What is the outbox? | The event is saved in the same database transaction as the change, so we never lose an event. It is sent at least once; receivers ignore duplicates. |
| 9. What survives a crash? | Everything committed in the database. The worker restarts and finishes unfinished payments (crash drill: back in 1.3 s). |
| 10. What is real and what is simulated? | Raast, the identity registry and the bank directory are simulated. All people and money are synthetic. The ledger, rules and recovery logic are real code. |

---

## Part 3. Your area: one card each

Each card lists what to open, the function you walk through line by line, and the three questions you will most likely get. The full packs (`member-a.md` to `member-f.md`) have more.

### A. Rufayl Waseem: product, journey, architecture
- **Open:** `docs/architecture/01-journey-and-scope.md`, `02-c4-context-and-container.md`, `06-bpmn-payment-journey.md`
- **Walk through:** the C4 container diagram, box by box
- **Likely questions:** Why this journey? What is your riskiest assumption (cashiers trust screenshots)? Why a modular monolith (ADR-001)?

### B. Taha Ali: transaction state, idempotency, ledger
- **Open:** `src/paya/state.py`, `idempotency.py`, `ledger.py`, `payments.py`
- **Walk through:** `payments.initiate_payment` and `_authorise_and_post`
- **Likely questions:** Show me the allowed state changes (`TRANSITIONS`). What if two requests arrive at once (row locks)? What does the Idempotency-Key protect against?

### C. Harris Safi: reconciliation, data, AI
- **Open:** `src/paya/recon.py`, `integrity.py`, `ai_triage.py`, `docs/architecture/09-ledger-and-reconciliation.md`
- **Walk through:** `recon.run` (control totals → match each line → categories → cases)
- **Likely questions:** Name the mismatch categories and their owners. Why is the same file refused twice? When does the AI abstain?

### D. Kanz ur Rehman: security, KYC/AML, audit
- **Open:** `src/paya/security.py`, `risk.py`, `audit.py`, `docs/architecture/11-threat-model.md`
- **Walk through:** `risk.screen` and `audit.record` / `verify_chain`
- **Likely questions:** How is segregation of duties enforced? How does the hash chain show tampering? What is your top threat and how is it treated?

### E. Mudaser Waleed: rail, resilience, events, monitoring
- **Open:** `src/paya/rail.py`, `events.py`, `worker.py`, `observability.py`
- **Walk through:** `rail.CircuitBreaker` and `payments.run_status_enquiries`
- **Likely questions:** What happens when Raast is down? How do you trace one payment in the logs (correlation ID)? What are your SLOs and how were they measured?

### F. Ateeq Riaz: operations and bank transfers
- **Open:** `src/paya/banks.py`, `payments.py` (`request_reversal`, `approve_reversal`), `tests/test_transfers.py`
- **Walk through:** `banks.initiate_transfer` (it reuses the same money path)
- **Likely questions:** Do you look up real account names (no, a simulated directory; why)? What do you store about the account (masked number only)? How does Ops handle a stuck payment or a refund?

---

## Part 4. How to prepare in two days

**Day 1 (2 hours)**
1. Read part 1 above with the code open. Find every function.
2. Run the tests: `make test`. Then open `tests/test_scenarios.py` and read the test for your area.
3. Watch the demo once (or run it) and follow along in Mission Control.

**Day 2 (2 hours)**
1. Read your card in part 3 and your full pack (`member-x.md`).
2. Explain your "walk through" function **out loud** to a teammate, line by line.
3. Swap: ask each other the 10 questions in part 2 and one question from someone else's card.

**Rule for the viva:** if you don't know, say what you do know and where it lives ("that is in `recon.py`; the idea is ..."). Never guess a number: the figures are in `evidence/`.
