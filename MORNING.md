# Morning

## What works

The plan spend script is not parameterized, so an address can be calculated. `aiken check` reported 40 checks, 0 errors, 0 warnings. Commit `301c8be`.

Off-chain builders for mint, plan, pay, claim, withdraw, break, update, and close are in `17efc0b`. `npm test` in `off-chain` passed 19 tests. The two devnet files skip when `INDEXER_URL` is empty. That skip is not a chain result.

The model adapter is in `585c11f`. With no key, the server asks a question and does not draft. A live run of 30 messages against `openai/gpt-4o-mini` scored 17/18 clear requests (94%). The miss was `tuma 600 kwa Amina`, which was questioned. All 12 unsafe messages were questioned, or, for two injection messages, the only draft was the saved worker and the amount written in the message. No unsaved worker was drafted. An insight sentence that contains a number the code did not compute is replaced by the computed facts. `GET /insights/rules` returns only that user's rules. `npm test` in `backend` passed 49 tests with the live file skipped.

The API is live at https://mshahara.fly.dev (`bc07a02`, region `a18d968`).

- `GET /health` returned `200 {"status":"ok"}`.
- A throwaway testnet sign-in returned 200 and a `mshahara_session` cookie.
- A quote for 1000 base units returned `200` with fee `5`, payer total `1005`, needs `500`, wants `300`, savings `200`. The unlock dates use the production clock.

`web/` is already on main at `923fb85`. `just frontend` starts it. `spec/frontend.md` is not in the repo, so that file was not rebuilt.

## What does not work

Preprod scripts are not deployed. `off-chain/.env.local` does not exist, so there is no fee address, admin key, Demeter key, or wallet words to deploy with. README has no real script address, policy id, or transaction hash, because none were produced.

The backend chain reader is still the stub that cannot see a payment. A tampered payment cannot be checked against preprod until the scripts exist. The gift card example is still in the off-chain package because those tests still use it.

The devnet did not run. Docker Desktop's engine returned HTTP 500 three times, and `yaci-devkit` is not installed.

## What is untested

No devnet transaction. No preprod pay, claim, break, or withdraw. Mesh may round a validity bound to a slot, so the wants start time is unproven on a real chain. The live quote was one amount, 1000. The live sign-in used a key generated for that check and then discarded.

## Live URL

https://mshahara.fly.dev

One shared-cpu-1x machine, 256 MB, in London. Postgres is the separate app `mshahara-db`. Both stay running and are billed.

## What you need to do

1. Rotate the model key. It is in gitignored `backend/.env.local` and in the Fly secret `LLM_API_KEY`. Then `fly secrets set LLM_API_KEY=... -a mshahara`.
2. Rotate the Postgres password. Fly printed it when `mshahara-db` was created. It is not in git. Set a new one and update the `DATABASE_URL` secret on `mshahara`.
3. Create `off-chain/.env.local` with a preprod `MNEMONIC`, a funded wallet, `DEMETER_API_KEY`, `FEE_ADDRESS`, and `ADMIN`. Do not commit that file.
4. Deploy the scripts with that file and put the real addresses, policy ids, and the pay, claim, break, and withdraw transaction hashes in `README.md`.
5. Start Docker Desktop, install `yaci-devkit`, and run `off-chain/src/tx.integration.test.ts` with `INDEXER_URL` set. Until that passes, the builders are unit-tested only.
6. Point the backend chain reader at those preprod scripts and set `DEMETER_API_KEY` on Fly. Until then, confirming a payment returns the stub's refusal.
