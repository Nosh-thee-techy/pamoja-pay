# Mshahara

A pay link that splits one payment of test stablecoin into needs, wants, and
savings. The chain is the source of truth for the split. This document is the
statement of intent. It does not invent script addresses, policy ids, or
transaction hashes. Those are written down only after a real build and deploy.

The worked example still in this repo is the gift card (`spec/giftcard.md`).
Mshahara replaces it once the plan, split, and savings validators build and
their tests pass. Until then the gift card remains the code that `just build`
and `just test` run.

## Users

Two roles use the product: **earners** and **businesses**.

A wallet is created in the browser. The recovery phrase and the private key
stay on that device. The server never receives them, never stores them, and
never asks for a PIN. Sign-in, when it is built, is a signature over a
server-issued message. The server learns the address and the verification key,
not the secret.

## Money

The asset is a test stablecoin called **tUSD** on **preprod**.

- 6 decimals. 1 tUSD = 1_000_000 base units.
- Every amount in a validator, a transaction, and the database is an integer
  in base units. No floats.
- The example below is in base units. `amount = 1000` is 1000 base units
  (0.001 tUSD), not 1000 whole tokens.

The payer chooses, or the pay link fixes, an `amount` that the earner is to
receive. The fee is paid **on top** of that amount, not taken out of it.

```text
fee     = floor(amount * fee_bps / 10000)
needs   = floor(amount * needs_bps / 10000)
wants   = floor(amount * wants_bps / 10000)
savings = amount - needs - wants
```

`needs_bps + wants_bps + savings_bps = 10000`. The default split is
5000 / 3000 / 2000. The default fee is `fee_bps = 50` (0.50%).

Because `savings` is the remainder, rounding dust from `needs` and `wants`
stays in savings. `needs + wants + savings = amount` exactly.
The payer's total is `amount + fee`.

Example, with the defaults:

| | base units |
|---|---|
| amount | 1000 |
| fee | 5 |
| payer pays | 1005 |
| needs | 500 |
| wants | 300 |
| savings | 200 |

ADA is not part of this split. Lovelace pays min-UTxO, network fees, and,
where a later transaction says so, demo funding and collateral. A check that
"the outputs match the plan" is a check on tUSD quantities. It does not treat
lovelace as needs, wants, savings, or fee.

## On-chain

Four pieces. Vesting and settings come from
[contracts-library](https://github.com/input-output-hk/contracts-library)
(`input-output-hk/contracts-library-aiken` v0.1.0 on-chain,
`@contracts-library/meshjs` 0.2.0 off-chain). This repo does not rewrite them.
The Settings validator is not part of `blueprint/plutus.json`. Plan, split,
and savings are ours and will be.

Times in vesting and in our own time checks are POSIX **milliseconds**, which
is the unit the library uses. A check that depends on time reads the
transaction validity range. An unbounded range is not a time.

Durations are parameters, not constants baked into the validator source.
Production defaults are below. The demo may set the same parameters to
minutes. The demo values themselves are not chosen in this spec.

| Duration | Production default |
|---|---|
| Wants vest | 4 weeks |
| Break cooling-off | 48 hours |
| Needs window after the rent date | not yet chosen ("shortly after") |
| Gap from vest `end` to `recovery` | not yet chosen, but must be > 0 |

### 1. Plan

A plan is one UTxO that holds a **plan NFT**. Creating it and changing it
both require the owner's signature. A payment does not spend the plan. It
sees the plan as a reference input, so paying cannot rewrite the plan.

The datum holds:

- `owner` — the key that must sign create and update
- `needs_bps`, `wants_bps`, `savings_bps` — rejected unless they sum to 10000
- `rent_date` — when needs vesting starts (representation still open)
- `current_savings_goal` — the goal that future savings outputs must follow
  (what is stored here is still open)

The NFT is what makes a UTxO a plan. A datum that merely looks like a plan,
with no plan NFT, is not a plan.

### 2. Split policy

Minting one **receipt** token is allowed only when all of the following hold:

- The transaction has exactly **one** plan as a reference input. Two plans in
  one transaction are rejected. This is what prevents one validity proof from
  being counted toward two payments (double satisfaction).
- That reference input carries the plan NFT.
- Settings are not paused (see below).
- The transaction's tUSD outputs match that plan for one `amount`:
  - a fee output of `fee`
  - a needs output of `needs` locked in linear vesting
  - a wants output of `wants` locked in linear vesting
  - a savings output of `savings` locked in the savings validator

One plan, one payment, one receipt. The receipt is how a later reader knows
this transaction was a Mshahara payment. Who holds the receipt, its asset
name, and whether it can be burned are still open.

### 3. Needs and wants

Both are the library's **linear vesting** script
(`contracts_library/vesting/linear`), not a copy of it.

`VestingDatum` is fixed by the library:

- `beneficiary: Credential` — who may `Claim`
- `locker: Credential` — who may `Cancel` (recover the remainder)
- `vesting: List<VestedAsset>` — each item is `policy`, `name`, `total`
- `start_time`, `end_time`, `recovery_time` — POSIX milliseconds

The library rejects a schedule unless `start_time < end_time < recovery_time`.
`Claim` releases only the floored linear amount vested by the finite lower
bound of the validity range. `Cancel` is allowed only when the whole validity
range is strictly after `recovery_time`.

For both buckets, `beneficiary` and `locker` are the plan **owner**. The
earner claims along the schedule and is also the only person who can recover
what remains after `recovery_time`.

- **Needs.** `start_time` is the plan's rent date. `end_time` is shortly
  after that start. `recovery_time` is after `end_time`.
- **Wants.** `start_time` is "now" for this payment (it has to fall inside
  the payment's validity range, so the payer cannot pick an arbitrary clock).
  The vest then runs for the wants duration, 4 weeks unless the demo
  parameter says otherwise. `recovery_time` is after `end_time`.

`VestedAsset.total` for the tUSD entry is the bucket amount (`needs` or
`wants`). `policy` and `name` are the tUSD asset, once that asset exists.
They are not invented here.

### 4. Savings

Our validator. It is not the vesting script.

Datum:

- `owner`
- `unlock_time`
- `mode` — `Flexible`, or `Locked { penalty_to, penalty_bps }`
- `break_requested_at` — optional

Redeemer actions: `Withdraw`, `RequestBreak`, `CancelBreak`, `ExecuteBreak`.

These constraints are already decided:

- A `Withdraw` of a **locked** goal before `unlock_time` fails. Time is the
  validity range, not a redeemer field.
- `RequestBreak` and `CancelBreak` fail without the owner's signature.
- `ExecuteBreak` fails if the cooling-off period has not ended.
  Cooling-off starts at `break_requested_at` and lasts 48 hours, unless the
  demo parameter is set to minutes.
- `ExecuteBreak` fails if the penalty amount is wrong or the penalty is paid
  to anyone other than `penalty_to`.

The penalty formula, what `Flexible` allows, and whether a flexible goal can
be broken are still open. They are listed at the end so they are not guessed
inside the validator.

### 5. Settings

Pause and fee live in the contracts-library Settings instance
(`settings_typed`), read as a reference input. The library admits only a
value shaped `Constr(0, [_])`: one constructor field. A record with two
sibling fields is rejected by `validate_datum`. Fee can still live in
settings, by wrapping both values in that single field, which is the
extension the current `ProtocolSettings` comment already describes:

```text
Params { pause_protocol: Bool, fee_bps: Int }
ProtocolSettings { params: Params }
```

`fee_bps` is not a separate validator parameter unless this wrapper is
rejected in review. The initial `fee_bps` is 50.

`pause_protocol = True` blocks **new payments** only: the split policy
refuses to mint a receipt. It does not block vesting `Claim` or `Cancel`,
and it does not block savings `Withdraw`, `RequestBreak`, `CancelBreak`, or
`ExecuteBreak`. Money already locked can still leave by those actions.

Settings changes use the library's propose-then-apply delay. This spec does
not pick the admin key or the delay.

## Build rules

These apply to every module after this spec.

- Structure stays easy to follow. Each validator check and each transaction
  step has a comment that says what it checks and why.
- Every module has tests.
- No secrets in git. The root `.env` is committed and holds only the shared
  network and connection keys. Secrets (`DEMETER_API_KEY`, `MNEMONIC`,
  `JWT_SECRET`, `LLM_API_KEY`, and anything like them) go in a gitignored
  `.env.local`.
- Never invent an address, a policy id, a script hash, or a transaction
  result. Leave a placeholder until a real command prints the value.
- Any simulated flow in the UI is labeled as a simulation. M-Pesa in
  particular is a simulation. It is not a live payment and not real money.

## Invariants

1. **The split is exact.** For the `amount` being paid,
   `needs + wants + savings = amount`, and the payer also supplies `fee`
   on top. Rounding never reduces savings to make the other buckets even.
2. **One plan per payment.** A split transaction references exactly one
   plan NFT. A second plan, or a plan-shaped output with no NFT, fails.
3. **The owner controls the plan.** Create and update require the owner's
   signature. A payment only references the plan.
4. **Percentages are a partition.** A plan whose three basis-point fields
   do not sum to 10000 cannot be created or updated.
5. **Pause is not a freeze.** Pause stops new receipts. It does not stop
   claims, recovery, withdrawal, or break.
6. **Secrets stay off the server and out of git.** A recovery phrase and a
   private key are never a request field and never a column.

## Open questions

Nothing below is decided. Do not pick an answer in code until it is written
into this spec.

1. **Fee recipient.** Which address receives the `fee` tUSD? A treasury
   key, the settings admin, or somewhere else?
2. **Settings admin and apply delay.** Who may propose and apply pause and
   `fee_bps`? What is `apply_delay` on preprod for the demo?
3. **Is the fee mutable?** It starts at 50. Should a later settings apply
   be allowed to change it?
4. **Receipt token.** Asset name, which output holds it, and whether anyone
   may burn it.
5. **Plan NFT.** How is it unique (one-shot seed, or a name derived from the
   owner)? Can a plan be closed, and can ownership move?
6. **`current_savings_goal`.** Does the plan store the full savings terms
   (`unlock_time`, `mode`, `penalty_to`, `penalty_bps`), or only an
   identifier that the savings datum repeats?
7. **`rent_date`.** A day-of-month (1–28), or a POSIX millisecond time? For
   a payment, which occurrence is the needs `start_time`?
8. **Needs window and recovery gap.** How long after the rent date does
   needs vesting end, and how long after `end_time` is `recovery_time`, for
   both needs and wants? The library requires the recovery gap to be
   strictly positive.
9. **Demo minutes.** What exact minute values should the demo use for the
   wants vest, the needs window, the recovery gap, and the 48-hour
   cooling-off?
10. **Flexible savings.** May the owner `Withdraw` immediately? Is
    `RequestBreak` rejected for `Flexible`?
11. **Penalty.** Is the penalty
    `floor(savings_amount * penalty_bps / 10000)` in tUSD, paid to
    `penalty_to`, with the rest to the owner? What is allowed for
    `penalty_bps` (0, and above 10000)?
12. **Zero buckets.** If `needs`, `wants`, or `savings` is 0, is that output
    omitted or still required?
13. **tUSD mint.** Who may mint test tUSD, and is there a cap? The policy id
    stays unknown until it is actually minted.
14. **Who has a plan?** Earners only, or businesses as well? A business bulk
    payment pays workers, who would each need their own plan.
15. **Network file.** This spec targets preprod. The committed root `.env`
    still says `CARDANO_NETWORK=preview`. It was not changed here.
