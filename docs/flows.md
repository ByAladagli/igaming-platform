# Demo flow and contract inventory

This document describes the current, implemented USD-credit demo. Amounts in APIs are integer cents. All timestamps are UTC ISO strings. The browser shows dollars. The app listens on loopback only.

## Actors and routes

| Actor | Action | Route | Persistent records |
| --- | --- | --- | --- |
| Guest | Register player | `POST /api/auth/register` | `users`, `accounts`, `audit` |
| Guest | Sign in | `POST /api/auth/login` | `sessions`, `audit` |
| Signed in | Sign out | `POST /api/auth/logout` | `sessions` deletion |
| Player | Check balance and activity | `GET /api/wallet`, `GET /api/wallet/ledger` | Reads wallet and postings |
| Player | Request demo deposit | `POST /api/deposits` | `deposit_requests`, `audit` |
| Operator | Review demo deposit | `POST /api/admin/deposits/:id/approve` or `/reject` | Request status; approval posts journal and two postings |
| Player | Reserve demo withdrawal | `POST /api/withdrawals` | Request, journal, postings, audit |
| Operator | Complete or reject demo withdrawal | `POST /api/admin/withdrawals/:id/pay` or `/reject` | Request status, journal, postings, audit |
| Operator | Publish market | `POST /api/admin/markets` | `markets`, `audit` |
| Operator | Suspend or reopen market | `POST /api/admin/markets/:id/suspend` or `/reopen` | `markets`, `audit` |
| Player | Place bet at listed odds | `POST /api/bets` | `bets`, journal, postings, audit |
| Operator | Settle selected outcome as won/lost | `POST /api/admin/markets/:id/settle` | Market and all related bet statuses; winning payouts posted atomically |
| Player | Spin single-number roulette | `POST /api/casino/roulette` | `roulette_rounds`, stake posting, optional payout posting |
| Player | Change daily limit or self exclude | `POST /api/responsible` | `users`, `audit` |
| Player | Open support conversation | `POST /api/support` | Conversation, first message, audit |
| Player/operator | Reply to support | `POST /api/support/:id/messages` or `/api/admin/support/:id/messages` | Message and conversation updated time |
| Operator | Close or reopen support | `POST /api/admin/support/:id/close` or `/reopen` | Conversation status and audit |
| Operator | Inspect player directory and protection state | `GET /api/admin/players` | Reads player wallets and limits |
| Operator | Inspect audit and accounting | `GET /api/admin/audit`, `GET /api/admin/journal` | Reads actor actions and posting totals |

Other read routes provide the lists used by the UI: `/api/me`, `/api/overview`, `/api/markets`, `/api/bets`, `/api/deposits`, `/api/withdrawals`, `/api/casino/rounds`, `/api/responsible`, `/api/support`, `/api/support/:id/messages`, and the corresponding operator list/message routes. `/api/health` is public.

## State transitions and money movement

### Deposit

1. Player submits `amountCents` and `requestId` (generated and retained by the browser until a response succeeds). Amount must be a positive integer no greater than $1,000,000.
2. The request starts `pending`; wallet balance is unchanged.
3. Operator review changes it once to `approved` or `rejected`. Rejection has no ledger transfer.
4. Approval transfers from demo treasury to player wallet in one SQLite transaction. Repeated approval returns `409 ALREADY_REVIEWED` and cannot credit again.
5. Repeating the original request ID with the same amount returns the existing request. Reusing it for another amount returns `409 IDEMPOTENCY_CONFLICT`.

### Withdrawal

1. Player submits a positive amount and `requestId`. Request and reserve transfer commit together. Insufficient balance rolls back both.
2. Pending funds are unavailable because they move from the wallet to the reserve account.
3. Operator marks the **demo** payout complete or rejects it. Completion moves reserve to paid; rejection returns reserve to player.
4. A second review returns `409 ALREADY_REVIEWED`. A repeated creation request returns the original record without another reserve transfer.
5. No real payment is sent. The `paid` status records the local demo outcome only.

### Sportsbook

1. Operator creates a market with a title, a single selection, and decimal odds stored in thousandths. It starts `open`.
2. Operator can suspend or reopen before settlement. A suspended market cannot accept new bets.
3. Player submits market ID, stake, and request ID. The daily limit, wallet funds, and current market state are checked inside the write transaction. A successful bet fixes the displayed odds on its own record and transfers the stake to the stakes account.
4. Operator settles the market once as `won` or `lost`. All open bets on that selection settle in one transaction. Winning payout is `round(stakeCents × oddsMilli / 1000)` and transfers from stakes to the player wallet. Losing bets make no additional transfer.
5. A second settlement returns `409 MARKET_SETTLED`. Repeating a bet request ID returns the original bet; conflicting reuse returns `409 IDEMPOTENCY_CONFLICT`.

### Roulette

1. Player chooses one integer from 0 through 36 and a stake, with a request ID.
2. The API first checks for a prior round with that player and request ID. An exact retry returns the same number and payout; a changed request returns a conflict.
3. Daily stake limit and wallet funds are checked, then Node's cryptographic random integer generator produces a number from 0 through 36.
4. The stake is transferred once. A match transfers 36 times the stake back to the player. The round and both potential transfers commit in one transaction.
5. This demo RNG has no external certification or provably fair commitment scheme.

### Support

1. A player creates a conversation with a subject and first message. Both records commit together.
2. Player and operator can send messages while open. The player can only access their own conversation. The operator can view the queue, reply, close, and reopen.
3. Active support screens poll every five seconds and do not poll while the browser tab is hidden. Messages are stored in SQLite; there is no external chat service.

### Responsible gaming

- The default daily combined stake cap is $1,000. The player may lower it immediately; an increase within 24 hours of a change is rejected.
- A player may self exclude for 1–365 days. The sportsbook, roulette, and new demo deposit requests are blocked until the stored UTC end time. A later request can extend this period but cannot shorten it. Withdrawals and support remain available.
- The cap is checked against today's UTC sportsbook stakes and roulette stakes inside the same write transaction as the new stake.

## Accounting and access invariants

- Each journal transfer has exactly two postings whose signed amounts sum to zero. A failed transfer rolls back the journal, postings, request, and balance changes together.
- Player wallet debits cannot exceed available balance. House accounts can go negative only because demo credits are issued without external deposits.
- Player and operator APIs use distinct role checks. Player support lists and message reads require ownership. Session cookies are hashed in storage and carry HttpOnly and SameSite Strict attributes.
- State-changing browser requests check the Origin header when supplied. The service binds to loopback. This is a local demo boundary, not a substitute for production security controls.

## Error and recovery paths

| Situation | Response | Recovery |
| --- | --- | --- |
| Missing or wrong role | `401 AUTH_REQUIRED` | Sign in with the proper account |
| Insufficient wallet funds | `422 INSUFFICIENT_FUNDS` | Request demo credit and wait for approval |
| Duplicate review/settlement | `409 ALREADY_REVIEWED` / `MARKET_SETTLED` | Refresh the list; do not retry a different action |
| Changed payload with same request ID | `409 IDEMPOTENCY_CONFLICT` | Inspect the original request before creating a new one |
| Stake above daily cap | `422 DAILY_STAKE_LIMIT` | Lower the stake or wait for the next UTC day |
| Active self exclusion | `403 SELF_EXCLUDED` | Wait until the exclusion ends |
| Closed support thread | `409 CONVERSATION_CLOSED` | Open a new conversation |
| Database failure | `500 SERVER_ERROR` | Stop writes, preserve the SQLite file and WAL together, inspect logs, restore from a verified backup |

## Scope still requiring separate integrations

A real-money product needs an operator jurisdiction and licence, identity and age verification, payment accounts, payment reconciliation, gaming and odds provider contracts, certified RNG, anti-fraud checks, production-grade session/CSRF controls, monitoring, backups, incident response, and release acceptance. None of those external connections are represented as working in this demo. The repo intentionally contains no IBAN, provider credentials, or simulated external webhook success.
