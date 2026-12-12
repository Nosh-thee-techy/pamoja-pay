# Overnight

Spec wins on money and contract rules. Preprod only. No mainnet.

## Stage 1 — transaction builders

The plan spend script is not parameterized. The mint policy takes that script's hash. Doing both would be a circle, so no address could be calculated. The spend script treats the single non-ADA token on the UTxO as the plan NFT.

Off-chain parts cover minting test tUSD, creating a plan, paying (fee on top, zero buckets omitted), claiming vested needs or wants, withdrawing, requesting a break, cancelling it, executing it, updating a plan, and closing it. The fee output goes to the fee address. An update cannot change the owner. A break needs a finite validity range and a positive tUSD amount. Script addresses use the double-CBOR form Mesh publishes.

### Commits

| Hash | Change | Check |
| --- | --- | --- |
| `301c8be` | Plan spend script reads the NFT on the UTxO | `aiken check` in `on-chain` (40 checks, 0 errors) |
| `17efc0b` | Off-chain builders and their tests | `npm test` in `off-chain` (19 passed). Two integration files skip with no devnet |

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

## Stage 4 — model

Next, independent of the chain. Key stays in gitignored `backend/.env.local`. The fallback stays. The agent only drafts.

## Stage 5 — Fly

After the backend reader and the model, or when those are blocked.

## Stage 6 — frontend

`web/` is already on main at `923fb85`. `spec/frontend.md` is not in the repo. Do not rebuild it unless a gap remains after the earlier stages.
