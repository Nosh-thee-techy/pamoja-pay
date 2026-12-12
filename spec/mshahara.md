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

Anyone who receives money can have a plan, earners and businesses alike. A
business can also pay other people. Each payee's plan is what splits a payment
sent to them.

A wallet is created in the browser. The recovery phrase and the private key
stay on that device. The server never receives them, never stores them, and
never asks for a PIN. Sign-in, when it is built, is a signature over a
server-issued message. The server learns the address and the verification key,
not the secret.

## Money

The asset is a **test** stablecoin called **tUSD** on **preprod**. Label it
as a test token wherever it is shown or minted. It is not a claim on dollars.

- 6 decimals. 1 tUSD = 1_000_000 base units.
- Every amount in a validator, a transaction, and the database is an integer
  in base units. No floats.
- The example below is in base units. `amount = 1000` is 1000 base units
  (0.001 tUSD), not 1000 whole tokens.
- A payment's `amount` must be greater than 0.
- Anyone may mint tUSD on preprod, so judges can fund a test. One transaction
  mints at most 10_000 tUSD, which is 10_000_000_000 base units.

The payer chooses, or the pay link fixes, an `amount` that the payee is to
receive. The fee is paid **on top** of that amount, not taken out of it.

```text
fee     = floor(amount * fee_bps / 10000)
needs   = floor(amount * needs_bps / 10000)
wants   = floor(amount * wants_bps / 10000)
savings = amount - needs - wants
```

`needs_bps + wants_bps + savings_bps = 10000`. The default split is
5000 / 3000 / 2000. The default fee is `fee_bps = 50` (0.50%). Validators
reject a `fee_bps` outside `0..100` inclusive, so the fee cannot exceed 1%.
`fee_bps` may change later through a Settings update. It starts at 50.

Because `savings` is the remainder, rounding dust from `needs` and `wants`
stays in savings. `needs + wants + savings = amount` exactly.
The payer's total is `amount + fee`.

A bucket whose computed tUSD quantity is 0 is **omitted**, including the fee.
No empty output is created to stand in for it. The outputs that do exist
still sum to `amount` in tUSD, plus a fee output only when `fee > 0`.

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

The fee tUSD, when it is not zero, goes to `FEE_ADDRESS`. That address is a
**validator parameter** of the split policy. It is not a Settings field.

## Named parameters without a pasted value

These names are fixed. Their bytes are not. Do not invent a bech32 address or
a key hash to fill them.

| Name | Role |
|---|---|
| `FEE_ADDRESS` | A separate team preprod wallet. Receives the fee. Split-policy parameter. |
| `ADMIN` | The team deployer key. Settings `propose_auth` and `apply_auth` are both this key. |

## On-chain

Four pieces. Vesting and settings come from
[contracts-library](https://github.com/input-output-hk/contracts-library)
(`input-output-hk/contracts-library-aiken` v0.1.0 on-chain,
`@contracts-library/meshjs` 0.2.0 off-chain). This repo does not rewrite them.
The Settings validator is not part of `blueprint/plutus.json`. Plan, split,
savings, and the test tUSD mint policy are ours.

Times in vesting and in our own time checks are POSIX **milliseconds**, which
is the unit the library uses. A check that depends on time reads the
transaction validity range. An unbounded range is not a time. Where a rule
says "after" a timestamp, the bound used from the validity range must be
finite, and the comparison is strict.

### Durations

Needs vesting always ends **1 minute** after it starts. That window is the
same in the demo and in production.

Recovery is strictly after the vest end, as the library requires
(`start_time < end_time < recovery_time`). Production recovery is **1 day**
after `end_time`. Demo recovery is **1 minute** after `end_time`. The same
gap applies to needs and to wants.

| | Demo | Production |
|---|---|---|
| First needs start | now + 5 minutes | the next stored rent date |
| Needs vest length | 1 minute | 1 minute |
| Wants vest length | 10 minutes | 28 days |
| Recovery after vest end | 1 minute | 1 day |
| Savings unlock | now + 30 minutes | the goal's `unlock_time` |
| Break cooling-off | 2 minutes | 48 hours |
| Settings `apply_delay` | 2 minutes | 48 hours |

"Now" for a demo datum is chosen by the transaction builder inside that
transaction's validity range. Production wants length is 28 days. Production
cooling-off and `apply_delay` are 48 hours.

### 1. Plan

A plan is one UTxO that holds a **plan NFT**. Creating it, changing it, and
closing it require the owner's signature. A payment does not spend the plan.
It sees the plan as a reference input, so paying cannot rewrite the plan.

The NFT's asset name is the **blake2b-256** hash of the output reference
consumed at mint: the reference's transaction id (32 bytes) followed by the
output index as an 8-byte big-endian integer. That input can be spent only
once, so the name is unique. Exactly one NFT is minted, and only by spending
that input.

The spend script is not parameterised. It recognises the plan NFT as the single
non-ADA token on the UTxO. The mint policy is parameterised by that script's
hash. Parameterising each by the other would be a circle, and no address
could be calculated.

The owner may:

- **Update** the plan. The continuing output stays at the same script
  address, carries the same NFT, and keeps the **same owner**. There is no
  transfer.
- **Close** the plan. The owner signs, the NFT is burned, and no plan output
  continues.

The datum holds:

- `owner` — the verification key that must sign create, update, and close
- `needs_bps`, `wants_bps`, `savings_bps` — rejected unless they sum to 10000
- `rent_dates` — the next 12 rent timestamps, POSIX milliseconds
- `goal_id` — opaque bytes identifying the savings goal
- `unlock_time`
- `mode` — `Flexible`, or `Locked { penalty_to, penalty_bps }`
- `penalty_to` and `penalty_bps` are present only for `Locked`

The database stores `rent_day` as an integer from 1 to 28. The chain cannot
read the database. The off-chain builder turns that day into the next 12
occurrences of 00:00 **Africa/Nairobi** (UTC+3, no daylight-saving change)
and writes those POSIX milliseconds into `rent_dates`. In the demo, the
first stored rent date is now + 5 minutes so a judge does not wait for the
next calendar day. The other demo durations in the table above replace the
production ones the same way.

A payment uses the first `rent_dates` entry that is **strictly after** the
transaction validity range's upper bound. If the upper bound is missing, or
no stored date is after it, the payment is rejected. The owner updates the
plan with a fresh set of 12 dates before that happens.

`penalty_bps` on a locked goal is an integer in `100..2000` inclusive
(1% to 20%). The default is 500. `penalty_to` must not be the owner.

### 2. Split policy

Minting one **receipt** token is allowed only when all of the following hold:

- The transaction has exactly **one** plan as a reference input. Two plans in
  one transaction are rejected. This is what prevents one validity proof from
  being counted toward two payments (double satisfaction).
- That reference input carries the plan NFT.
- Settings are not paused (see below). `fee_bps` from settings is inside
  `0..100`.
- `amount > 0`, and the tUSD outputs match that plan. A zero quantity is
  omitted:
  - if `fee > 0`, a fee output of `fee` tUSD to `FEE_ADDRESS`
  - if `needs > 0`, a needs output of `needs` locked in linear vesting
  - if `wants > 0`, a wants output of `wants` locked in linear vesting
  - if `savings > 0`, a savings output of `savings` locked in the savings
    validator, copying the plan's goal terms and `goal_id`

The receipt's asset name is the byte string `MSHR`. Exactly one is minted
per payment, and it is sent to the plan owner. History treats the mint
transaction as the payment record.

The holder may burn it. Burning is the policy's other action: exactly one
`MSHR` is burned, and that token is spent in the same transaction. Burning
does not require a plan, and it does not undo the payment the mint recorded.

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

For both buckets, `beneficiary` and `locker` are the plan **owner**.

- **Needs.** `start_time` is the rent date chosen above. `end_time` is
  `start_time` plus 1 minute. `recovery_time` is `end_time` plus the recovery
  gap (1 day in production, 1 minute in the demo).
- **Wants.** `start_time` falls inside the payment's validity range, so the
  payer cannot pick an arbitrary clock. `end_time` is `start_time` plus the
  wants duration (28 days in production, 10 minutes in the demo).
  `recovery_time` uses the same recovery gap as needs.

`VestedAsset.total` for the tUSD entry is the bucket amount (`needs` or
`wants`). `policy` and `name` are the tUSD asset. They are written down only
after that policy is actually compiled and minted.

### 4. Savings

Our validator. It is not the vesting script.

Datum:

- `owner`
- `goal_id` — the same opaque id as on the plan
- `unlock_time`
- `mode` — `Flexible`, or `Locked { penalty_to, penalty_bps }`
- `break_requested_at` — optional, and only meaningful for `Locked`

Redeemer actions: `Withdraw`, `RequestBreak`, `CancelBreak`, `ExecuteBreak`.

**Flexible.** The owner may `Withdraw` at any time. `RequestBreak`,
`CancelBreak`, and `ExecuteBreak` fail. There is no break flow.

**Locked.** The owner may `Withdraw` only when the whole validity range is
at or after `unlock_time`. Before that, the only way out is the break flow:

- `RequestBreak` requires the owner's signature. It sets
  `break_requested_at`. It fails if a break is already requested.
- `CancelBreak` requires the owner's signature. It clears
  `break_requested_at`.
- `ExecuteBreak` requires the owner's signature and fails until the
  cooling-off period has ended. Cooling-off starts at `break_requested_at`
  and lasts 48 hours in production, or 2 minutes in the demo. Time is the
  validity range, not a redeemer field.

The penalty on `ExecuteBreak` is

```text
penalty = floor(locked_amount * penalty_bps / 10000)
```

in tUSD, paid to `penalty_to`. The rest of the locked tUSD goes to the owner.
`penalty_to` must not be the owner. A wrong amount or a wrong recipient
fails. `penalty_bps` outside `100..2000` fails. Lovelace that exists only to
carry the UTxO is not part of `locked_amount`.

An update of a continuing savings output, when a break is only being
requested or cancelled, keeps the same owner, goal, unlock time, mode, and
tUSD amount. Only `break_requested_at` changes.

### 5. Settings

Pause and `fee_bps` live in the contracts-library Settings instance
(`settings_typed`), read as a reference input. The library admits only a
value shaped `Constr(0, [_])`: one constructor field. A record with two
sibling fields is rejected by `validate_datum`. Both values live in settings
by wrapping them in that single field:

```text
Params { pause_protocol: Bool, fee_bps: Int }
ProtocolSettings { params: Params }
```

`FEE_ADDRESS` is not in this datum. It is a split-policy parameter.

`propose_auth` and `apply_auth` are both `ADMIN`.

A change, including pause, uses the library's propose-then-apply delay.
Proposing `pause_protocol = True` does **not** pause payments.
`next_apply` must be at least `apply_delay` after the propose transaction.
Payments stop only once that change is applied. `apply_delay` is 2 minutes
in the demo and 48 hours in production. The same delay applies to a
`fee_bps` change.

After pause is applied, the split policy refuses to mint a receipt. Pause
does not block vesting `Claim` or `Cancel`, and it does not block savings
`Withdraw`, `RequestBreak`, `CancelBreak`, or `ExecuteBreak`. Money already
locked can still leave by those actions. Closing or updating a plan is also
not a payment, so pause does not block it.

The initial `fee_bps` is 50. An applied settings value outside `0..100` is
rejected by the split policy, so a bad fee cannot be used even if it were
written into settings.

### 6. Test tUSD

A separate minting policy. Anyone may mint it on preprod. Each transaction
mints at most 10_000 tUSD (10_000_000_000 base units) and may mint only this
policy's test token. The token is labeled as a test token. The policy id is
recorded only after the script is compiled.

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
  result. `FEE_ADDRESS` and `ADMIN` stay unset until the team pastes the real
  preprod values.
- Any simulated flow in the UI is labeled as a simulation. M-Pesa in
  particular is a simulation. It is not a live payment and not real money.

## Invariants

1. **The split is exact.** For the `amount` being paid,
   `needs + wants + savings = amount`, and the payer also supplies `fee`
   on top. Rounding never reduces savings to make the other buckets even.
   A zero part is omitted rather than paid as an empty output.
2. **One plan per payment.** A split transaction references exactly one
   plan NFT. A second plan, or a plan-shaped output with no NFT, fails.
3. **The owner is fixed.** Create, update, and close require the owner's
   signature. An update cannot change `owner` or the script address.
   A payment only references the plan.
4. **Percentages are a partition.** A plan whose three basis-point fields
   do not sum to 10000 cannot be created or updated.
5. **The fee is bounded.** `fee_bps` outside `0..100` cannot authorise a
   payment. The fee address is a parameter, not a settings field the payer
   can point at themselves.
6. **Pause is not a freeze, and it is not instant.** Pause stops new
   receipts only after the apply delay. It does not stop claims, recovery,
   withdrawal, or break.
7. **A locked goal cannot be withdrawn early.** Before `unlock_time` the
   owner either waits or pays
   `floor(locked_amount * penalty_bps / 10000)` tUSD to `penalty_to`, and
   only after cooling-off. A flexible goal has no penalty and no break.
8. **Secrets stay off the server and out of git.** A recovery phrase and a
   private key are never a request field and never a column.
