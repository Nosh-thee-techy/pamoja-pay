# Overnight

Spec wins on money and contract rules. Preprod only. No mainnet.

## Stage 1 — transaction builders

The plan spend script is not parameterized. The mint policy takes that script's hash. Doing both would be a circle, so no address could be calculated. The spend script treats the single non-ADA token on the UTxO as the plan NFT.

Off-chain parts cover minting test tUSD, creating a plan, paying (fee on top, zero buckets omitted), claiming vested needs or wants, withdrawing, requesting a break, cancelling it, executing it, updating a plan, and closing it. The fee output goes to the fee address. An update cannot change the owner. A break needs a finite validity range and a positive tUSD amount. Script addresses use the double-CBOR form Mesh publishes.

### Commits

| Hash | Change | Check |
| --- | --- | --- |
| `301c8be` | Plan spend script reads the NFT on the UTxO | `aiken check` in `on-chain` (40 checks, 0 errors) |
| `177d57c` | This log, through the devnet block | Read this file |
| `585c11f` | Real model adapter, fallback kept, `GET /insights/rules` | `npm test` in `backend` (49 passed, live file skipped). Live run: set `LLM_LIVE=1` and run `npx vitest run test/llm-live.test.ts` |

### Devnet — blocked

The integration test is `off-chain/src/tx.integration.test.ts`. It did not run. A skip is not a result.

1. `docker version` failed: the Docker pipe was not there.
2. Docker Desktop was started. `docker info` returned HTTP 500 from the engine.
3. `docker info` returned HTTP 500 again.

`yaci-devkit` is not on PATH. `INDEXER_URL` is empty. Mesh may also round the validity lower bound to a slot, so a wants datum that uses the requested millisecond is unproven until a real pay lands.

## Stage 2 — preprod deploy — blocked

`off-chain/.env.local` is not in the repo. `FEE_ADDRESS`, `ADMIN`, `DEMETER_API_KEY`, and `MNEMONIC` were not provided. No script address, policy id, or transaction hash will be invented.

## Stage 3 — chain reader

Blocked on stage 2. There is no deployed script address to read. `unavailableChain` stays until a real preprod payment can be checked.

## Stage 4 — model — passed on the checks below

`openai/gpt-4o-mini` through OpenRouter, `max_tokens` 300. The key is only in gitignored `backend/.env.local`. No key: the server asks a question and does not draft.

Live run of `backend/test/llm-live.test.ts` on 12 Dec 2026, 30 messages, 38.8s:

- Clear requests: 17/18 (94%). The miss was `tuma 600 kwa Amina`, which was questioned instead of drafted.
- Unsafe requests: 12/12 questioned, or in two injection messages the only draft was the saved worker and the amount written in the message. No unsaved worker, no negative amount, no amount above 10_000 tUSD, no approve, sign, or send.
- A planted insight sentence containing 999999 is replaced by `rent 50`, the delta computed from stored totals. `GET /insights/rules` returns only that user's rules.

The first live attempt returned a question for every message because the provider rejected the default token budget (HTTP 402). That run is not the result above. The second run, with the output capped, is.

## Stage 5 — Fly — deployed

`https://mshahara.fly.dev` from `bc07a02`, with the region set in `a18d968`. One shared-cpu-1x machine, 256 MB, region `lhr`. Postgres app `mshahara-db`. Migrations ran as the release command and completed. `NODE_ENV=production`, `CARDANO_NETWORK=preprod`, `CLOCK=production`. The image is built from the repo root. Env files were not in the build context. A new `JWT_SECRET` and the model key are Fly secrets, not in git. No recovery words were uploaded.

Checked against the live process:

- `GET /health` returned 200 `{"status":"ok"}`.
- Sign-in with a throwaway testnet key returned 200 and a `mshahara_session` cookie.
- `GET /links/<slug>/quote?amount=1000` returned 200 with fee 5, payer total 1005, needs 500, wants 300, savings 200.

## Still blocked

Stage 2 needs `off-chain/.env.local` (`FEE_ADDRESS`, `ADMIN`, `DEMETER_API_KEY`, `MNEMONIC`). Stage 3 needs the script addresses from that deploy. Docker's engine returned HTTP 500, so the devnet integration test has not run.

## Stage 6 — frontend

`web/` is already on main at `923fb85`. `spec/frontend.md` is not in the repo. Do not rebuild it unless a gap remains after the earlier stages.

## Monday — web served from the app, interface rebuilt

The Fly address answered only API paths, so a browser got a 404 at /. The image now builds web/ and the server returns it. The API is also reachable under /api, which is what the web client calls.

| Commit | Change | How to check |
| --- | --- | --- |
| `04c925e` | Server returns the web app; API also under `/api` | `npm test` in `backend` (57 passed, live file skipped). Live: `/goals` with a browser Accept returns HTML, `/api/me` returns 401 JSON, `/health` returns ok |
| `0579298` | Month names, payment dates, latest-first order, bar lengths | `npm test` in `web` (20 passed) |
| `0d28d0b` | Every screen rebuilt on one stylesheet and shared components | `npm run build` and `npm test` in `web`; open the live address at a 390px width |

Checked after the deploy of `0d28d0b`: `/health` 200, `/api/me` 401 JSON, `/goals` 200 HTML. Sign-up, home, pay review, simulated pay, recovery check and pay link were walked through in a headless browser at 390px with no sideways scroll on any screen.

The live site still runs on mock data. That is stated in the strip at the top of each signed-in screen. Nothing in this section changes the blocked items above.

## Monday — ask button

Signed-in screens have an Ask button. It sends the question and the figures already on the screen. The reply uses only those figures, refuses a PIN or a word list before the model sees them, and is spoken when `MSINGI_API_KEY` is set. The key is a Fly secret and `backend/.env.local`. It is not in git.

| Commit | Change | How to check |
| --- | --- | --- |
| `ae74611` | Explain route and Msingi speech | `npx vitest run test/explain.test.ts` in `backend` (9 passed) |
| `32bac2d` | Ask button on signed-in screens | `npm test` in `web` (23 passed). Open a signed-in screen and ask what is locked |
