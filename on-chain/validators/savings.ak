use aiken/collection/list
use aiken/interval.{Interval, between}
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{PolicyId, add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use helpers.{mock_output_reference}
use mshahara.{
  Flexible, Locked, SavingsDatum, at_or_after, clean_value,
  finite_bounds, key_address, penalty_of, script_address, tusd_name,
  tusd_quantity,
}

/// What the owner is doing with a savings output.
pub type SavingsAction {
  Withdraw
  RequestBreak
  CancelBreak
  ExecuteBreak
}

/// Savings lock. Vesting is the library's script; this one is ours.
/// `cooling_off_ms` is 2 minutes in the demo and 48 hours in production.
validator savings(tusd_policy: PolicyId, cooling_off_ms: Int) {
  spend(
    datum: Option<SavingsDatum>,
    redeemer: SavingsAction,
    own_ref: OutputReference,
    tx: Transaction
  ) {
    expect Some(own) =
      list.find(tx.inputs, fn(input) { input.output_reference == own_ref })
    expect Some(state) = datum
    let locked = tusd_quantity(own.output.value, tusd_policy)
    // Two savings inputs could each point at the same penalty output and
    // both look paid. One script input per transaction removes that.
    expect
      list.length(list.filter(tx.inputs, fn(input) {
          input.output.address == own.output.address
        })) == 1
    // The owner is the only person who can move this output.
    let signed = list.has(tx.extra_signatories, state.owner)
    when redeemer is {
      Withdraw ->
        when state.mode is {
          Flexible -> {
            // Flexible savings are the owner's at any time. No break exists.
            signed && paid(tx, state.owner, tusd_policy, locked) && no_continuation(
              tx,
              own.output.address
            )
          }
          Locked { .. } -> {
            // Early withdraw: the range must start at or after unlock_time.
            // An open range is not a proof that the time has arrived.
            expect Some(_) = finite_bounds(tx.validity_range)
            signed && at_or_after(
              tx.validity_range,
              state.unlock_time
            ) && paid(tx, state.owner, tusd_policy, locked) && no_continuation(
              tx,
              own.output.address
            )
          }
        }
      RequestBreak -> {
        expect Locked { .. } = state.mode
        // A second request would reset the clock and dodge cooling-off.
        expect None = state.break_requested_at
        expect Some((low, _)) = finite_bounds(tx.validity_range)
        let next =
          SavingsDatum { ..state, break_requested_at: Some(low) }
        // The request time is the lower bound, not a redeemer field the
        // owner can set in the past.
        signed && continues(tx, own, tusd_policy, next)
      }
      CancelBreak -> {
        expect Locked { .. } = state.mode
        expect Some(_) = state.break_requested_at
        let next = SavingsDatum { ..state, break_requested_at: None }
        // Cancel must not also change the goal, the penalty, or the amount.
        signed && continues(tx, own, tusd_policy, next)
      }
      ExecuteBreak -> {
        expect Locked { penalty_to, penalty_bps } = state.mode
        expect Some(requested) = state.break_requested_at
        // Before cooling-off ends the penalty must not be payable.
        expect Some(_) = finite_bounds(tx.validity_range)
        expect at_or_after(tx.validity_range, requested + cooling_off_ms)
        let penalty = penalty_of(locked, penalty_bps)
        let rest = locked - penalty
        // Wrong amount or wrong key: the penalty is not optional and cannot
        // be sent back to the owner.
        signed && penalty_to != state.owner && paid(
          tx,
          penalty_to,
          tusd_policy,
          penalty
        ) && paid(tx, state.owner, tusd_policy, rest) && no_continuation(
          tx,
          own.output.address
        )
      }
    }
  }

  else(_) {
    fail
  }
}

fn paid(
  tx: Transaction,
  key: VerificationKeyHash,
  policy: PolicyId,
  amount: Int
) -> Bool {
  if amount == 0 {
    True
  } else {
    list.any(tx.outputs, fn(output) {
      output.address == key_address(key) && tusd_quantity(output.value, policy) == amount
    })
  }
}

fn no_continuation(tx: Transaction, address: Address) -> Bool {
  list.length(list.filter(tx.outputs, fn(output) { output.address == address })) == 0
}

fn continues(
  tx: Transaction,
  own: Input,
  policy: PolicyId,
  next: SavingsDatum
) -> Bool {
  expect [output] =
    list.filter(tx.outputs, fn(output) { output.address == own.output.address })
  expect InlineDatum(raw) = output.datum
  expect parsed: SavingsDatum = raw
  // Altered continuing datum: anything except the break timestamp must match
  // `next`, which the caller built from the spent datum.
  parsed == next && tusd_quantity(output.value, policy) == tusd_quantity(
    own.output.value,
    policy
  ) && clean_value(output.value, policy, tusd_name) && output.reference_script == None
}

const tusd_policy = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const script = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

fn owner() -> VerificationKeyHash {
  #"00000000000000000000000000000000000000000000000000000000"
}

fn penalty_key() -> VerificationKeyHash {
  #"11111111111111111111111111111111111111111111111111111111"
}

fn flexible() -> SavingsDatum {
  SavingsDatum {
    owner: owner(),
    goal_id: #"01",
    unlock_time: 5_000,
    mode: Flexible,
    break_requested_at: None,
  }
}

fn locked(break_at: Option<Int>) -> SavingsDatum {
  SavingsDatum {
    owner: owner(),
    goal_id: #"01",
    unlock_time: 5_000,
    mode: Locked { penalty_to: penalty_key(), penalty_bps: 500 },
    break_requested_at: break_at,
  }
}

fn hold(datum: SavingsDatum, amount: Int) -> Input {
  Input {
    output_reference: mock_output_reference(4),
    output: Output {
      address: script_address(script),
      value: from_lovelace(2_000_000) |> add(tusd_policy, tusd_name, amount),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn pay_output(key: VerificationKeyHash, amount: Int) -> Output {
  Output {
    address: key_address(key),
    value: from_lovelace(2_000_000) |> add(tusd_policy, tusd_name, amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn spend_tx(input: Input, outputs: List<Output>, range: Interval) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [input],
    outputs,
    extra_signatories: [owner()],
    validity_range: range,
  }
}

test success_flexible_withdraw() {
  let input = hold(flexible(), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(flexible()),
    Withdraw,
    input.output_reference,
    spend_tx(input, [pay_output(owner(), 1_000)], between(0, 10))
  )
}

test fail_flexible_break() fail {
  let input = hold(flexible(), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(flexible()),
    RequestBreak,
    input.output_reference,
    spend_tx(input, [], between(0, 10))
  )
}

test fail_locked_withdraw_early() fail {
  let input = hold(locked(None), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(None)),
    Withdraw,
    input.output_reference,
    spend_tx(input, [pay_output(owner(), 1_000)], between(0, 100))
  )
}

test success_locked_withdraw_after_unlock() {
  let input = hold(locked(None), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(None)),
    Withdraw,
    input.output_reference,
    spend_tx(input, [pay_output(owner(), 1_000)], between(5_000, 6_000))
  )
}

test fail_break_without_signature() fail {
  let input = hold(locked(None), 1_000)
  let tx =
    Transaction {
      ..spend_tx(input, [], between(0, 10)),
      extra_signatories: [],
    }
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(None)),
    RequestBreak,
    input.output_reference,
    tx
  )
}

test fail_execute_before_cooling_off() fail {
  let input = hold(locked(Some(1_000)), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(Some(1_000))),
    ExecuteBreak,
    input.output_reference,
    spend_tx(
      input,
      [pay_output(penalty_key(), 50), pay_output(owner(), 950)],
      between(1_000, 1_050)
    )
  )
}

test fail_execute_wrong_penalty() fail {
  let input = hold(locked(Some(1_000)), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(Some(1_000))),
    ExecuteBreak,
    input.output_reference,
    spend_tx(
      input,
      [pay_output(penalty_key(), 1), pay_output(owner(), 999)],
      between(1_000 + 120_000, 2_000_000)
    )
  )
}

test fail_execute_wrong_recipient() fail {
  let input = hold(locked(Some(1_000)), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(Some(1_000))),
    ExecuteBreak,
    input.output_reference,
    spend_tx(
      input,
      [pay_output(owner(), 50), pay_output(owner(), 950)],
      between(1_000 + 120_000, 2_000_000)
    )
  )
}

test fail_execute_unbounded_range() fail {
  let input = hold(locked(Some(1_000)), 1_000)
  savings.spend(
    tusd_policy,
    120_000,
    Some(locked(Some(1_000))),
    ExecuteBreak,
    input.output_reference,
    spend_tx(
      input,
      [pay_output(penalty_key(), 50), pay_output(owner(), 950)],
      placeholder.validity_range
    )
  )
}

test fail_request_changes_amount() fail {
  let state = locked(None)
  let input = hold(state, 1_000)
  let next = SavingsDatum { ..state, break_requested_at: Some(0) }
  let wrong =
    Output {
      address: script_address(script),
      value: from_lovelace(2_000_000) |> add(tusd_policy, tusd_name, 999),
      datum: InlineDatum(next),
      reference_script: None,
    }
  savings.spend(
    tusd_policy,
    120_000,
    Some(state),
    RequestBreak,
    input.output_reference,
    spend_tx(input, [wrong], between(0, 10))
  )
}

test fail_extra_token_on_continuation() fail {
  let state = locked(None)
  let input = hold(state, 1_000)
  let next = SavingsDatum { ..state, break_requested_at: Some(0) }
  let dumped =
    Output {
      address: script_address(script),
      value: from_lovelace(2_000_000)
        |> add(tusd_policy, tusd_name, 1_000)
        |> add(from_policy(), "junk", 1),
      datum: InlineDatum(next),
      reference_script: None,
    }
  savings.spend(
    tusd_policy,
    120_000,
    Some(state),
    RequestBreak,
    input.output_reference,
    spend_tx(input, [dumped], between(0, 10))
  )
}

fn from_policy() -> PolicyId {
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
