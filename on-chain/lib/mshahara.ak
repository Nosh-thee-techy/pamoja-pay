use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_256}
use aiken/interval.{Finite, Interval}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, from_script, from_verification_key}
use cardano/assets.{
  AssetName, Assets, PolicyId, ada_policy_id, policies, quantity_of, tokens,
}
use cardano/transaction.{OutputReference}

/// How a savings goal can be left. Flexible has no penalty and no break.
/// Locked can be withdrawn only after `unlock_time`, or broken after cooling-off.
pub type SavingsMode {
  Flexible
  Locked { penalty_to: VerificationKeyHash, penalty_bps: Int }
}

/// The plan UTxO. The chain cannot read the database, so the goal terms are
/// copied here and then onto each savings output.
pub type PlanDatum {
  owner: VerificationKeyHash,
  needs_bps: Int,
  wants_bps: Int,
  savings_bps: Int,
  rent_dates: List<Int>,
  goal_id: ByteArray,
  unlock_time: Int,
  mode: SavingsMode,
}

/// Locked at the savings script. `break_requested_at` is set only by RequestBreak.
pub type SavingsDatum {
  owner: VerificationKeyHash,
  goal_id: ByteArray,
  unlock_time: Int,
  mode: SavingsMode,
  break_requested_at: Option<Int>,
}

/// Receipt asset name. History reads the mint of this token.
pub const receipt_name: AssetName = "MSHR"

/// Test-token asset name. This is not a claim on dollars.
pub const tusd_name: AssetName = "tUSD"

/// 10_000 tUSD, in base units (6 decimals). One mint transaction may not exceed it.
pub const tusd_mint_cap: Int = 10_000_000_000

/// Asset name of a plan NFT: blake2b-256 of the seed UTxO's transaction id
/// followed by its output index as 8 big-endian bytes. That UTxO can be spent
/// once, so the name cannot be minted twice.
pub fn plan_asset_name(seed: OutputReference) -> AssetName {
  // The seed UTxO is spent once, so this name can be minted only once.
  blake2b_256(
    bytearray.concat(
      seed.transaction_id,
      bytearray.from_int_big_endian(seed.output_index, 8),
    ),
  )
}

/// Fee paid on top of `amount`. `fee_bps` is parts per 10_000.
pub fn fee_of(amount: Int, fee_bps: Int) -> Int {
  amount * fee_bps / 10000
}

/// A bucket share. Savings is the remainder, so rounding dust stays there.
pub fn share_of(amount: Int, bps: Int) -> Int {
  amount * bps / 10000
}

/// Penalty taken from a locked savings output on ExecuteBreak.
pub fn penalty_of(locked_amount: Int, penalty_bps: Int) -> Int {
  locked_amount * penalty_bps / 10000
}

/// The datum a payment must lock for the current goal. No break is in progress.
pub fn savings_from_plan(plan: PlanDatum) -> SavingsDatum {
  SavingsDatum {
    owner: plan.owner,
    goal_id: plan.goal_id,
    unlock_time: plan.unlock_time,
    mode: plan.mode,
    break_requested_at: None,
  }
}

/// Shares are a partition, there are exactly 12 future rent dates, and a
/// locked goal's penalty is between 1% and 20% and does not pay the owner.
pub fn valid_plan(plan: PlanDatum) -> Bool {
  plan.needs_bps >= 0 && plan.wants_bps >= 0 && plan.savings_bps >= 0 && plan.needs_bps + plan.wants_bps + plan.savings_bps == 10000 && list.length(
    plan.rent_dates
  ) == 12 && strictly_increasing(
    plan.rent_dates
  ) && valid_mode(plan.owner, plan.mode)
}

fn valid_mode(owner: VerificationKeyHash, mode: SavingsMode) -> Bool {
  when mode is {
    Flexible -> True
    Locked { penalty_to, penalty_bps } ->
      penalty_bps >= 100 && penalty_bps <= 2000 && penalty_to != owner
  }
}

fn strictly_increasing(dates: List<Int>) -> Bool {
  when dates is {
    [] -> True
    [_] -> True
    [earlier, later, ..rest] ->
      earlier < later && strictly_increasing([later, ..rest])
  }
}

/// First stored rent date strictly after the validity upper bound.
/// `None` means the plan has run out of dates and the payment must fail.
pub fn first_rent_after(dates: List<Int>, upper: Int) -> Option<Int> {
  list.find(dates, fn(date) { date > upper })
}

/// Both ends finite. An open end would let a payer pick a clock, or a
/// breaker claim that cooling-off has already elapsed.
pub fn finite_bounds(range: Interval) -> Option<(Int, Int)> {
  when range.lower_bound.bound_type is {
    Finite(low) ->
      when range.upper_bound.bound_type is {
        Finite(high) -> Some((low, high))
        _ -> None
      }
    _ -> None
  }
}

/// `point` is inside the validity range, honouring exclusive bounds.
pub fn range_contains(range: Interval, point: Int) -> Bool {
  let after_low =
    when range.lower_bound.bound_type is {
      Finite(low) ->
        if range.lower_bound.is_inclusive {
          point >= low
        } else {
          point > low
        }
      _ -> False
    }
  let before_high =
    when range.upper_bound.bound_type is {
      Finite(high) ->
        if range.upper_bound.is_inclusive {
          point <= high
        } else {
          point < high
        }
      _ -> False
    }
  after_low && before_high
}

/// Whole range is at or after `instant`. The lower bound is the earliest time
/// the ledger might still include the transaction.
pub fn at_or_after(range: Interval, instant: Int) -> Bool {
  when range.lower_bound.bound_type is {
    Finite(low) ->
      if range.lower_bound.is_inclusive {
        instant - 1 < low
      } else {
        instant - 1 <= low
      }
    _ -> False
  }
}

/// No reference script, and no token besides lovelace and one named asset.
/// Stops an unrelated token being pushed onto a script output.
pub fn clean_value(
  value: Assets,
  asset_policy: PolicyId,
  asset_name: AssetName
) -> Bool {
  list.all(policies(value), fn(policy) {
    policy == ada_policy_id || policy == asset_policy
  }) && list.all(dict.to_pairs(tokens(value, asset_policy)), fn(pair) {
    pair.1st == asset_name
  })
}

pub fn key_address(key: VerificationKeyHash) -> Address {
  from_verification_key(key)
}

pub fn script_address(script: ByteArray) -> Address {
  from_script(script)
}

pub fn is_script_address(address: Address, script: ByteArray) -> Bool {
  address.payment_credential == Script(script) && address.stake_credential == None
}

pub fn tusd_quantity(value: Assets, policy: PolicyId) -> Int {
  quantity_of(value, policy, tusd_name)
}
