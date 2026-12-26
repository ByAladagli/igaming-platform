# iGaming Demo — Casino & Sportsbook Platform

[![Test](https://github.com/ByAladagli/igaming-platform/actions/workflows/test.yml/badge.svg)](https://github.com/ByAladagli/igaming-platform/actions/workflows/test.yml)

**Player and operator workflows in one working, original USD-credit demo.** Register a player, request demo credits, review the request as an operator, place a sportsbook bet or roulette round, and follow the journal and live-support conversation.

Built by **[Mehmet Hilmi Özkan](https://mehmethilmiozkan.com/tr)**. Explore the related services: [sportsbook and betting software](https://mehmethilmiozkan.com/tr/hizmetler/bahis-platformu-yazilimi) · [casino platform software](https://mehmethilmiozkan.com/tr/hizmetler/casino-platformu-yazilimi) · [request an iGaming project quote](https://mehmethilmiozkan.com/tr/proje-teklifi/igaming).

**Bahis sitesi veya casino yazılımı arıyorsanız:** Bu repo, oyuncu hesabından yönetici onayına kadar çalışan bir teknik demodur. Gerçek para, IBAN, canlı oran veya oyun sağlayıcısı bağlantısı içermez. İhtiyacınıza göre geliştirilecek platform için yukarıdaki hizmet sayfalarını inceleyebilirsiniz.

![Player sportsbook on desktop](docs/images/player-desktop.png)

[Mobile player view](docs/images/player-mobile.png) · [Operator support view](docs/images/admin-support.png) · [Operator player directory](docs/images/admin-players.png)

## Run locally

Requires Node.js 24 or newer. `node:sqlite` currently emits an experimental feature warning on Node 24. Data is stored in a local SQLite file. The server binds to `127.0.0.1` and does not expose itself to the network.

Set an operator email and a password of at least 12 characters in your shell, then start the app:

```powershell
$env:ADMIN_EMAIL = 'operator@example.test'
$env:ADMIN_PASSWORD = '<choose-a-long-local-password>'
$env:DB_PATH = './demo.sqlite'
npm start
```

Open `http://127.0.0.1:4300`. Create a player account in the UI. Sign out and use the operator credentials to approve the player's demo deposit. Run `npm test` for the API and accounting checks. `.env` and SQLite files are excluded from Git. For a consistent copy of a running SQLite database, set `DB_PATH` and run `npm run backup`. The script creates a timestamped backup in `backups/` and verifies it with SQLite `quick_check`. Keep backups outside the repository and test restoration with a separate database file.

## Actual flows

| Player | Operator | Ledger effect |
| --- | --- | --- |
| Register and sign in | Bootstrap operator via environment; inspect player list | Player wallet starts at zero |
| Request demo USD credit | Approve or reject | Approval posts treasury debit and player wallet credit |
| Request demo withdrawal | Mark demo payout complete or reject | Request reserves funds; completion moves reserve to paid; rejection refunds wallet |
| View open market and place bet | Create, suspend, reopen, settle win/loss | Stake moves player to stakes; winning payout moves stakes to player |
| Play single-number roulette | Review audit | Stake posts once; a correct result posts a 36× payout |
| Open support conversation and send messages | Reply, close, reopen | Messages persist; active views poll every five seconds |
| Set daily stake limit or self exclusion | View audit trail | Stakes across sportsbook and roulette respect the limit |

Money is represented as integer USD cents. Every transfer has a unique journal key, two postings, and a zero-sum invariant. Financial state changes run inside `BEGIN IMMEDIATE` database transactions. Deposit, withdrawal and sportsbook creations use client request IDs so a retried submission cannot apply twice. Wallet debits check available funds. Market settlement and payment review cannot be applied twice. Roulette requests use a player-supplied request ID so a repeat returns the same result.

For every implemented route, state transition, error, and accounting rule, see [the flow inventory](docs/flows.md).

## Data and trust boundaries

- `users` and hashed `sessions` handle player/operator access. Passwords use scrypt with a random salt. Cookies are HttpOnly and SameSite Strict. Operators and players have separate routes and role checks.
- `accounts`, `journal`, and `postings` hold wallet and system account balances. `deposit_requests`, `withdrawal_requests`, `bets`, `markets`, and `roulette_rounds` hold workflow state.
- `support_conversations` and `support_messages` keep player and operator messages. A player can only read their own conversation.
- `audit` records sign-in and operator decisions. The operator Audit view lists actual actions and checks that each journal transfer has two postings summing to zero.
- The demo has no IBAN, card processor, cryptocurrency gateway, real odds feed, game provider account, KYC provider, geolocation enforcement, external payout, or certified real-money RNG. Buttons do not pretend to execute any external transfer.

## Product boundaries

This is a **local demonstration**, not a real-money gambling operation. The operator supplies market odds and settlement outcomes. Roulette uses Node's cryptographic random integer generator; it is not certified. Demo credit approval is an internal ledger event and demo payout completion is an internal status change. Production use would require jurisdiction-specific licensing, certified games, identity and age checks, provider contracts, payment reconciliation, data protection, monitoring, backups, and independent security review.

## Özel iGaming projesi

Mehmet Hilmi Özkan ile [bahis ve bet platformu yazılımı](https://mehmethilmiozkan.com/tr/hizmetler/bahis-platformu-yazilimi), [casino sitesi yazılımı](https://mehmethilmiozkan.com/tr/hizmetler/casino-platformu-yazilimi) veya [iGaming projeniz için teklif](https://mehmethilmiozkan.com/tr/proje-teklifi/igaming) hakkında iletişime geçebilirsiniz. Bu depo demo kapsamını gösterir; canlı operatör kurulumu ve harici sağlayıcı bağlantıları ayrı bir proje gerektirir.

## References and provenance

Architecture references: [TsadaLabs Casino](https://github.com/TsadaLabs/casino) (player/operator and finance workflows), [Casino Game Aggregator](https://github.com/nekzabirov/Casino-Game-Aggregator) (provider isolation and callback design), [Openora](https://github.com/blurifycom/openora) (module boundaries). No reference source or artwork is included in this repository.
