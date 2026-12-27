# Class Dismissed

https://github.com/user-attachments/assets/736b3975-588b-448a-a31c-c113b60c7ff0

**Prepaid course fees that refund themselves when the classes stop.** Parents pay a term up front into a Stellar contract. It pays the teacher one week at a time, only for a week in which a class was opened and enough students checked in. After two weeks with no class, any one parent presses one button and every family gets its unused share back in the same transaction.

Testnet only, test money only, not audited. Built for Stellar Hacks: Full Orbit.

## The problem

A coaching centre or tutor can ask for a whole year's fee before the classes happen. If the classes then stop, the centre already has the money and parents are left asking for it back.

- In July 2026 Mahesh Tutorials shut 33 Mumbai branches without notice, with over 800 students who had already paid for the academic year ([Free Press Journal, 16 July 2026](https://www.freepressjournal.in/education/mahesh-tutorials-shuts-33-mumbai-branches-without-notice-800-students-left-in-limbo-parents-seek-govt-intervention)).
- The Education Ministry's 2024 guidelines for coaching centres say a student who withdraws mid-course should get a pro-rata refund within 10 days ([The News Minute, 19 January 2024](https://www.thenewsminute.com/news/govt-issues-guidelines-for-coaching-centres-violators-to-face-penalties-up-to-rs-1-lakh)). A refund rule helps little if the centre holding the money has closed.

**Who it is for.** A parent paying a batch fee to a small coaching centre or private tutor, and an honest tutor who wants parents to pay up front without having to be trusted with all of it. We have not interviewed users; nothing here claims anyone uses it.

## Run it

You need Node 22.18 or later. No wallet, no accounts and no keys of your own.

```bash
npm ci
npm run demo
```

This serves the app at http://localhost:5212, creates a teacher and 30 labelled test families on testnet (about a minute) and opens the class page. A week lasts one minute. The teacher turns up for six weeks and then stops, so about nine minutes later the **Class dismissed** button appears. "Stop the teacher now" gets you there sooner.

While it runs:

- Family 1's student is left for you: press **Check in** while a class is on.
- The **Teacher**, **Parent** and **Student** tabs show each person's view. Pick "a demo ... (test account)" or your own key.
- **New term** creates a term of your own, with real weeks (one day or one week) or short ones for trying it out.

`npm run dev` starts the page without a demo class, at the address Vite prints (normally http://localhost:5173).

## How the money moves

| What happens | What the money does |
| --- | --- |
| A parent joins, before week 1 | The whole fee goes into the contract. |
| The teacher opens a class and enough paid students check in (the term sets the share, 50% in the demo) | That week's fees, for every family, go to the teacher. |
| The teacher opens a class but too few check in | The week's money stays held. This does not start the refund clock. |
| A make-up week (if the term has any) passes the same test | It earns one of the weeks still unpaid, never an extra one. |
| Two weeks in a row with no class opened | Anyone can send every family its unearned share, held weeks included. The teacher cannot reopen the term. |
| The term ends with weeks still unearned | The same button returns them. |

Nothing can stay stuck by design:

- Every unit paid in through `join` is either earned by the teacher or returned to the parent who paid it. The fee must divide evenly by the number of weeks, so there is no rounding remainder.
- `release`, `dismiss` and `claim` need no permission. The money can only go to the teacher or the families the term already names.
- If one family's account cannot receive the token at the moment of the refund, the others are still paid. That family's share waits, and `claim` delivers it later.
- A teacher whose account could not receive the token is refused when the term is created, before any parent pays.
- There is no admin, no upgrade and no other way out of the contract.

## Check it on testnet

| Contract | Id |
| --- | --- |
| Term contract | [`CCABIYY3UZ46OIFYA4BWE6G2YJDHQ27ZR2GHHLWM2ZMKIWHB5GTEDP4R`](https://stellar.expert/explorer/testnet/contract/CCABIYY3UZ46OIFYA4BWE6G2YJDHQ27ZR2GHHLWM2ZMKIWHB5GTEDP4R) |
| Test dollar (Stellar Asset Contract of `TESTUSD`) | [`CDBGKOVE2ZVUNJPTZ2MFFIF4SJ2PAL2IUNKTHTA43BUZ2C2CNT54HFHJ`](https://stellar.expert/explorer/testnet/contract/CDBGKOVE2ZVUNJPTZ2MFFIF4SJ2PAL2IUNKTHTA43BUZ2C2CNT54HFHJ) |
| Test-dollar faucet (mock) | [`CAMSNIPBE364FREIFCT7MEKSLYUAOF74JMFMBF2UHZWZULR5LTO5YE46`](https://stellar.expert/explorer/testnet/contract/CAMSNIPBE364FREIFCT7MEKSLYUAOF74JMFMBF2UHZWZULR5LTO5YE46) |

Term 2 had 30 test families at 80 each. 6 of 8 weeks were taught, then the teacher stopped.

| What happened | Transaction |
| --- | --- |
| The teacher creates the term | [37980a82…](https://stellar.expert/explorer/testnet/tx/37980a82434389612698e2d9fccc5935c959dfb4e805dba2083cc76204f51f1c) |
| The teacher opens week 1 | [0a9e583f…](https://stellar.expert/explorer/testnet/tx/0a9e583f6635141efa12e2d528a3de3131c56ea85aa70cdae7a82a1444706ebe) |
| Enough students are in: week 1 is paid | [b32f6d6e…](https://stellar.expert/explorer/testnet/tx/b32f6d6e076ee02fa52de58132f07ee687f8dbc1c4038cd3263bedd114452f8c) |
| A student with 0 XLM checks in; the server pays the fee | [f3523795…](https://stellar.expert/explorer/testnet/tx/f3523795bd93177f4a292ce8223b778880af9d222db20a84d6a7984b85681c13) |
| Week 6, the last one taught, is paid | [3dbdc53e…](https://stellar.expert/explorer/testnet/tx/3dbdc53e8f16986b07515d8c4776541f259bd3dde53880f495c3ec3d78cbdc90) |
| **One parent presses the button: 30 families get 20 each, in one transaction** | [2d5d4d56…](https://stellar.expert/explorer/testnet/tx/2d5d4d568a0e21c6b1b714c82887d42ad58024aa1b9dd5ca6d0237b7196d10be) |
| The same at the largest size, 40 families | [fa669b6b…](https://stellar.expert/explorer/testnet/tx/fa669b6bb9897f83b7c99742c76de70bbe7bd5e92dbb78d1eb7e058680f1c2e0) |

The student account of the first demo family: [`GDNGRDUY…`](https://stellar.expert/explorer/testnet/account/GDNGRDUYSJGQIS5XT5LYQT6BOTQP6L3PWDLN2TU4CEEE7WDYOHVU3ZAR), 0 XLM, its reserve sponsored.

**Does the refund fit one transaction?** Measured on testnet, against its per-transaction limits on 24 December 2026:

| | 30 families | 40 families | Limit |
| --- | --- | --- | --- |
| CPU instructions | 6,168,771 | 8,060,936 | 400,000,000 |
| Ledger entries written | 32 | 42 | 200 |
| Contract event bytes | 7,472 | 9,912 | 16,384 |

Event bytes run out first. The contract caps a term at 40 families, which leaves room to spare.

`npm run verify` re-reads all of it from the network and fails if anything does not match [the record](deployments/testnet-proof.json). `npm run proof` makes a fresh set (about 12 minutes).

Every write tops the contract's storage rent up to 130 days, and the deploy and proof scripts pay the same for the entries recorded here. A testnet reset would still break these links.

## Why Stellar

- **One transaction refunds the class.** A Soroban call can pay every family at once, so there is no queue in which the last family finds the pot empty.
- **The student pays nothing.** The student signs only the check-in itself (a Soroban authorization entry); the app's server builds the transaction and pays the fee. The student's account is created with 0 XLM, its reserve carried by the server (sponsored reserves). No third-party relayer.
- **Ordinary Stellar assets.** Fees are paid in a token with a Stellar Asset Contract, so the same code takes any Stellar-issued money.

## What is real and what is mocked

Real: the contracts and every transaction on testnet; check-ins signed by each student's own key; fee payment by the app's server; Freighter connection code.

Mocked, and labelled in the app:

- **The money.** `TESTUSD` is our own test dollar, handed out by a faucet contract (`contracts/faucet-mock`). It is worth nothing.
- **The people.** The teacher and 30 families of the demo are test accounts the server makes on your computer. Their keys are shown to the page so that you can act as any of them.
- **Time.** A demo week is one minute. The contract takes any week from 10 seconds to 31 days, and the app offers 30 seconds, 1 minute, 1 day and 1 week.

## Limits

- **Parents do not hold stablecoins today.** A real launch needs money parents already have: a regulated token in the local currency with an on and off ramp (for India, rupees in and out over UPI), or a payment partner that converts at both ends, plus sign-in that hides keys. None of that exists here.
- **A check-in proves that a key signed, not that a child was in the room.** A parent holding the student's key can check in for them.
- **Students decide.** If more than the quorum's share attend but do not check in, the week is not paid and families get it back at the end. The teacher carries that risk and should pick the share with it in mind.
- **A teacher can enrol fake families** with keys of their own, paying their fees, and count their check-ins towards the quorum. In a small class that can be enough to pass weeks nobody attended. Parents can see the number of families, not who they are.
- **It does not judge the teaching.** A class that is opened and attended is paid, however bad it was.
- **A family cannot leave mid-term.** While classes go on, its fee stays in the contract until each week is earned or the term ends. The pro-rata refund on withdrawal that the 2024 guidelines describe is not built.
- **40 families per term**, the size tested to fit one refund transaction. A larger centre runs several terms.
- **Tokens sent straight to the contract's address**, without `join`, are not counted and cannot be recovered.
- **The token's issuer still has its powers.** An asset that can be frozen or clawed back can be frozen or clawed back here too.
- **Freighter is unverified**: the app offers it, but it has not been tried with an installed wallet.
- **The server is for your own computer.** It listens locally, pays fees only for valid check-ins, and is not built to be exposed to the internet.
- **Not audited.** Testnet only.

## Similar projects

Others already hold course fees on Stellar. These are the closest we found on GitHub on 26 December 2026, summarised from their own READMEs:

- [Rollcall](https://github.com/NishaadG/rollcall): the school marks each class, and that class's fee can be collected once families have had time to object. A family can leave at any time with its unused fees, and if the school goes silent anyone can send the unused money home.
- [FeeBack](https://github.com/Arpit052/feeback): pays a coaching institute month by month. A student who leaves gets later months back, after the trial and notice terms the institute set.
- [Tuitio](https://github.com/tetedu/tuitio-contract): releases a sponsor's tuition one academic term at a time, after the institution attests it and a dispute window passes.
- [Tuition Escrow](https://github.com/tuition-escrow/tuition-escrow): holds a single payment until an independent attester confirms a condition, and returns it to the funder after expiry.

What Class Dismissed does differently: silence does not count as agreement. A week is paid only if the teacher opens the class and enough paid students sign a check-in, which costs them nothing. It gives up something for that: a family cannot leave early, as it can in Rollcall and FeeBack.

## Tests

```bash
npm ci
npm run check
npm test
```

Contracts (needs Rust, which `rust-toolchain.toml` pins, and Stellar CLI 30):

```bash
npm run contracts:test
```

One of them runs the built `.wasm` under the network's per-transaction limits, with a 40-family refund.

Browser tests, against a private Stellar network (needs Docker). Stop any running `npm run dev` or `npm run demo` first: Vite allows one server per project.

```bash
npm run demo:local -- --no-page
npx playwright install chromium
npm run test:browser
```

Or against testnet, without Docker: `E2E_NETWORK=testnet npm run test:browser`.

CI runs all three on every push.

## Layout

```
contracts/class-dismissed   the term contract (Rust, soroban-sdk 30)
contracts/faucet-mock       hands out test dollars
web/src                     the app: class page, teacher, parent, student, new term
server                      fee-paying check-in relay, sponsored student accounts, demo class
scripts                     deploy, testnet proof, verify, demo
tests                       browser tests
```

## License

[MIT](LICENSE)
