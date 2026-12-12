use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite, between}
use cardano/address.{Address, VerificationKey}
use cardano/assets.{AssetName, PolicyId, add, from_asset, from_lovelace, quantity_of, tokens}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, Transaction, placeholder,
}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}
use helpers.{mock_output_reference, mock_settings_input}
use mshahara.{
  Flexible, PlanDatum, clean_value, fee_of, finite_bounds, first_rent_after,
  is_script_address, key_address, range_contains, receipt_name, savings_from_plan,
  script_address, share_of, tusd_name, tusd_quantity, valid_plan,
}
use protocol_settings.{read}

/// Pay mints one receipt. Burn lets the holder destroy it. Burning does not
/// undo the payment the mint already recorded.
pub type SplitAction {
  Pay { amount: Int }
  Burn
}

/// One payment against one plan. `fee_address` is a parameter, not a settings
/// field, so a settings update cannot redirect the fee.
validator split(
  fee_address: Address,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  plan_policy: PolicyId,
  tusd_policy: PolicyId,
  vesting_script: ByteArray,
  savings_script: ByteArray,
  needs_window_ms: Int,
  wants_duration_ms: Int,
  recovery_gap_ms: Int
) {
  mint(redeemer: SplitAction, policy_id: PolicyId, self: Transaction) {
    expect needs_window_ms > 0 && wants_duration_ms > 0 && recovery_gap_ms > 0
    expect [Pair(name, minted)] =
      tokens(self.mint, policy_id) |> dict.to_pairs()
    expect name == receipt_name
    when redeemer is {
      Burn -> {
        // The holder authorises the burn by spending the receipt. No plan is
        // required, and this does not move needs, wants, or savings.
        minted == -1 && list.any(self.inputs, fn(input) {
          quantity_of(input.output.value, policy_id, receipt_name) >= 1
        })
      }
      Pay { amount } -> {
        // A zero payment would still mint a receipt. Reject it.
        expect amount > 0
        // Open validity: the payer could place "now" anywhere, or claim a
        // rent date that is not actually next.
        expect Some((_, upper)) = finite_bounds(self.validity_range)
        // Wants starts at the earliest instant this transaction can be valid.
        // An inclusive lower bound is required so that instant is inside the range.
        expect Finite(wants_start) = self.validity_range.lower_bound.bound_type
        expect self.validity_range.lower_bound.is_inclusive
        // Two plans would let one checked output stand in for two payments.
        // A datum with no plan NFT is not a plan.
        expect [plan_input] =
          list.filter(self.reference_inputs, fn(input) { holds_plan_nft(input, plan_policy) })
        expect InlineDatum(raw) = plan_input.output.datum
        expect plan: PlanDatum = raw
        expect valid_plan(plan)
        let settings = read(self, settings_policy, settings_token_name)
        // Pause blocks new receipts only, and only after settings apply it.
        // A fee outside 0..100 must not be honoured even if settings store it.
        expect !settings.params.pause_protocol
        expect settings.params.fee_bps >= 0 && settings.params.fee_bps <= 100
        expect Some(rent) = first_rent_after(plan.rent_dates, upper)
        let fee = fee_of(amount, settings.params.fee_bps)
        let needs = share_of(amount, plan.needs_bps)
        let wants = share_of(amount, plan.wants_bps)
        let savings = amount - needs - wants
        // The start must still sit inside the upper bound. An inverted range
        // would otherwise schedule wants in the future of a tx that never lands.
        expect
          if wants == 0 {
            True
          } else {
            range_contains(self.validity_range, wants_start)
          }
        minted == 1 && receipt_to_owner(self, policy_id, plan.owner) && bucket(
          self,
          fee_address,
          tusd_policy,
          fee
        ) && vest_bucket(
          self,
          vesting_script,
          tusd_policy,
          needs,
          needs_datum(plan.owner, tusd_policy, needs, rent, needs_window_ms, recovery_gap_ms)
        ) && vest_bucket(
          self,
          vesting_script,
          tusd_policy,
          wants,
          wants_datum(
            plan.owner,
            tusd_policy,
            wants,
            wants_start,
            wants_duration_ms,
            recovery_gap_ms
          )
        ) && savings_bucket(self, savings_script, tusd_policy, savings, plan)
      }
    }
  }

  else(_) {
    fail
  }
}

fn holds_plan_nft(input: Input, plan_policy: PolicyId) -> Bool {
  when dict.to_pairs(tokens(input.output.value, plan_policy)) is {
    [Pair(_, qty)] -> qty == 1
    _ -> False
  }
}

fn receipt_to_owner(tx: Transaction, policy: PolicyId, owner: VerificationKeyHash) -> Bool {
  let holders =
    list.filter(tx.outputs, fn(output) {
      quantity_of(output.value, policy, receipt_name) > 0
    })
  // Exactly one receipt, and it is paid to the plan owner. A second output
  // would let the payer keep the receipt they are supposed to hand over.
  expect [holder] = holders
  holder.address == key_address(owner) && quantity_of(holder.value, policy, receipt_name) == 1
}

/// A zero bucket is omitted. A positive one is a single clean output of that
/// exact tUSD quantity. A missing or doubled output fails the payment.
fn bucket(tx: Transaction, address: Address, policy: PolicyId, amount: Int) -> Bool {
  let found =
    list.filter(tx.outputs, fn(output) {
      output.address == address && tusd_quantity(output.value, policy) > 0
    })
  if amount == 0 {
    list.length(found) == 0
  } else {
    expect [output] = found
    tusd_quantity(output.value, policy) == amount && clean_value(
      output.value,
      policy,
      tusd_name
    ) && output.reference_script == None
  }
}

fn vest_bucket(
  tx: Transaction,
  script: ByteArray,
  policy: PolicyId,
  amount: Int,
  expected: VestingDatum
) -> Bool {
  let found =
    list.filter(tx.outputs, fn(output) {
      is_script_address(output.address, script) && output.datum == InlineDatum(expected)
    })
  if amount == 0 {
    list.length(found) == 0
  } else {
    expect [output] = found
    tusd_quantity(output.value, policy) == amount && clean_value(
      output.value,
      policy,
      tusd_name
    ) && output.reference_script == None
  }
}

fn savings_bucket(
  tx: Transaction,
  script: ByteArray,
  policy: PolicyId,
  amount: Int,
  plan: PlanDatum
) -> Bool {
  let expected = savings_from_plan(plan)
  let found =
    list.filter(tx.outputs, fn(output) {
      is_script_address(output.address, script) && output.datum == InlineDatum(expected)
    })
  if amount == 0 {
    list.length(found) == 0
  } else {
    expect [output] = found
    tusd_quantity(output.value, policy) == amount && clean_value(
      output.value,
      policy,
      tusd_name
    ) && output.reference_script == None
  }
}

fn needs_datum(
  owner: VerificationKeyHash,
  policy: PolicyId,
  total: Int,
  start: Int,
  window: Int,
  recovery_gap: Int
) -> VestingDatum {
  schedule(owner, policy, total, start, start + window, start + window + recovery_gap)
}

fn wants_datum(
  owner: VerificationKeyHash,
  policy: PolicyId,
  total: Int,
  start: Int,
  duration: Int,
  recovery_gap: Int
) -> VestingDatum {
  schedule(owner, policy, total, start, start + duration, start + duration + recovery_gap)
}

fn schedule(
  owner: VerificationKeyHash,
  policy: PolicyId,
  total: Int,
  start: Int,
  end: Int,
  recovery: Int
) -> VestingDatum {
  VestingDatum {
    beneficiary: VerificationKey(owner),
    locker: VerificationKey(owner),
    vesting: [VestedAsset { policy, name: tusd_name, total }],
    start_time: start,
    end_time: end,
    recovery_time: recovery,
  }
}

// --- tests -------------------------------------------------------------------

const plan_policy =
  #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const tusd_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const vesting_script =
  #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const savings_script =
  #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff"

const settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

const settings_name = "settings"

fn owner() -> VerificationKeyHash {
  #"00000000000000000000000000000000000000000000000000000000"
}

fn fee_key() -> VerificationKeyHash {
  #"22222222222222222222222222222222222222222222222222222222"
}

fn sample() -> PlanDatum {
  PlanDatum {
    owner: owner(),
    needs_bps: 5000,
    wants_bps: 3000,
    savings_bps: 2000,
    rent_dates: [
      1_000,
      2_000,
      3_000,
      4_000,
      5_000,
      6_000,
      7_000,
      8_000,
      9_000,
      10_000,
      11_000,
      12_000,
    ],
    goal_id: #"01",
    unlock_time: 9_000,
    mode: Flexible,
  }
}

fn plan_ref() -> Input {
  Input {
    output_reference: mock_output_reference(1),
    output: Output {
      address: script_address(#"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"),
      value: from_lovelace(2_000_000) |> add(plan_policy, "plan", 1),
      datum: InlineDatum(sample()),
      reference_script: None,
    },
  }
}

fn tusd_out(address: Address, amount: Int) -> Output {
  Output {
    address,
    value: from_lovelace(2_000_000) |> add(tusd_policy, tusd_name, amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn script_out(script: ByteArray, amount: Int, datum: Data) -> Output {
  Output {
    address: script_address(script),
    value: from_lovelace(2_000_000) |> add(tusd_policy, tusd_name, amount),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn good_tx() -> Transaction {
  let plan = sample()
  let rent = 1_000
  let wants_start = 100
  Transaction {
    ..placeholder,
    reference_inputs: [plan_ref(), mock_settings_input(False)],
    outputs: [
      tusd_out(key_address(fee_key()), 5),
      script_out(
        vesting_script,
        500,
        needs_datum(plan.owner, tusd_policy, 500, rent, 60, 60)
      ),
      script_out(
        vesting_script,
        300,
        wants_datum(plan.owner, tusd_policy, 300, wants_start, 600, 60)
      ),
      script_out(savings_script, 200, savings_from_plan(plan)),
      Output {
        address: key_address(owner()),
        value: from_lovelace(2_000_000) |> add(receipt_policy(), receipt_name, 1),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    mint: from_asset(receipt_policy(), receipt_name, 1),
    validity_range: between(100, 200),
  }
}

fn pay(tx: Transaction) -> Bool {
  split.mint(
    key_address(fee_key()),
    settings_policy,
    settings_name,
    plan_policy,
    tusd_policy,
    vesting_script,
    savings_script,
    60,
    600,
    60,
    Pay { amount: 1_000 },
    receipt_policy(),
    tx
  )
}

fn receipt_policy() -> PolicyId {
  #"abababababababababababababababababababababababababababab"
}

test success_pay_1000() {
  pay(good_tx())
}

test fail_missing_fee() fail {
  let tx = good_tx()
  pay(Transaction { ..tx, outputs: list.drop(tx.outputs, 1) })
}

test fail_wrong_needs_amount() fail {
  let tx = good_tx()
  let outputs = tx.outputs
  expect [fee, _needs, wants, savings, receipt] = outputs
  pay(
    Transaction {
      ..tx,
      outputs: [
        fee,
        script_out(
          vesting_script,
          499,
          needs_datum(owner(), tusd_policy, 500, 1_000, 60, 60)
        ),
        wants,
        savings,
        receipt,
      ],
    }
  )
}

test fail_wrong_vesting_datum() fail {
  let tx = good_tx()
  expect [fee, _needs, wants, savings, receipt] = tx.outputs
  pay(
    Transaction {
      ..tx,
      outputs: [
        fee,
        script_out(
          vesting_script,
          500,
          needs_datum(owner(), tusd_policy, 500, 1_001, 60, 60)
        ),
        wants,
        savings,
        receipt,
      ],
    }
  )
}

test fail_fake_plan_without_nft() fail {
  let tx = good_tx()
  let fake =
    Input {
      ..plan_ref(),
      output: Output { ..plan_ref().output, value: from_lovelace(2_000_000) },
    }
  pay(
    Transaction {
      ..tx,
      reference_inputs: [fake, mock_settings_input(False)],
    }
  )
}

test fail_two_plans() fail {
  let tx = good_tx()
  let second =
    Input { ..plan_ref(), output_reference: mock_output_reference(2) }
  pay(
    Transaction {
      ..tx,
      reference_inputs: [plan_ref(), second, mock_settings_input(False)],
    }
  )
}

test fail_unbounded_validity() fail {
  let tx = good_tx()
  pay(Transaction { ..tx, validity_range: placeholder.validity_range })
}

test fail_zero_amount() fail {
  split.mint(
    key_address(fee_key()),
    settings_policy,
    settings_name,
    plan_policy,
    tusd_policy,
    vesting_script,
    savings_script,
    60,
    600,
    60,
    Pay { amount: 0 },
    receipt_policy(),
    good_tx()
  )
}

test fail_when_paused() fail {
  let tx = good_tx()
  pay(
    Transaction {
      ..tx,
      reference_inputs: [plan_ref(), mock_settings_input(True)],
    }
  )
}

test fail_extra_token_in_savings() fail {
  let tx = good_tx()
  expect [fee, needs, wants, _savings, receipt] = tx.outputs
  let dumped =
    Output {
      address: script_address(savings_script),
      value: from_lovelace(2_000_000)
        |> add(tusd_policy, tusd_name, 200)
        |> add(
          #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "junk",
          1
        ),
      datum: InlineDatum(savings_from_plan(sample())),
      reference_script: None,
    }
  pay(Transaction { ..tx, outputs: [fee, needs, wants, dumped, receipt] })
}
