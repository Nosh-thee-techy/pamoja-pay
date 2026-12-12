use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{
  AssetName, Assets, PolicyId, ada_policy_id, add, from_asset, from_lovelace,
  policies, quantity_of, tokens,
}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use helpers.{mock_input, mock_output_reference}
use mshahara.{
  Flexible, PlanDatum, clean_value, plan_asset_name,
  script_address, valid_plan,
}

pub type PlanMint {
  /// The UTxO consumed to make the asset name unique.
  Mint { seed: OutputReference }
  Burn
}

pub type PlanAction {
  Update
  Close
}

/// Mint and burn the plan NFT. The spending rules live in `plan`.
validator plan_nft(plan_script: ByteArray) {
  mint(redeemer: PlanMint, policy_id: PolicyId, tx: Transaction) {
    expect [Pair(name, amount)] =
      tokens(tx.mint, policy_id) |> dict.to_pairs()
    when redeemer is {
      Mint { seed } -> {
        // Spending the seed can happen only once, so this name cannot be minted again.
        expect Some(_) =
          list.find(tx.inputs, fn(input) { input.output_reference == seed })
        let expected = plan_asset_name(seed)
        // The NFT must be born already locked in the plan script, with a
        // well-formed datum the owner has signed. A wallet output would let
        // the holder move the plan without the update rules.
        expect [output] =
          list.filter(tx.outputs, fn(output) {
            output.address == script_address(plan_script)
          })
        expect InlineDatum(raw) = output.datum
        expect datum: PlanDatum = raw
        // Wrong name: the token would not be tied to the consumed UTxO.
        name == expected && amount == 1 && list.has(
          tx.extra_signatories,
          datum.owner
        ) && valid_plan(datum) && clean_value(output.value, policy_id, name        ) && quantity_of(
          output.value,
          policy_id,
          name
        ) == 1 && output.reference_script == None
      }
      Burn -> {
        // Close burns exactly one plan NFT. The spend validator checks the owner.
        amount == -1
      }
    }
  }

  else(_) {
    fail
  }
}

/// The one non-ADA token on a plan output. The policy id is read from the
/// UTxO rather than passed as a parameter: the mint policy is parameterised by
/// this script's hash, so a policy parameter here would be a circle and no
/// script address could be computed.
fn plan_nft_of(value: Assets) -> (PolicyId, AssetName) {
  expect [policy] =
    list.filter(policies(value), fn(policy) { policy != ada_policy_id })
  expect [Pair(name, qty)] =
    tokens(value, policy) |> dict.to_pairs()
  // A second token, or a quantity other than one, is not this plan's NFT.
  expect qty == 1
  (policy, name)
}

/// Update or close a plan. Paying does not spend this UTxO.
validator plan {
  spend(
    datum: Option<PlanDatum>,
    redeemer: PlanAction,
    own_ref: OutputReference,
    tx: Transaction
  ) {
    expect Some(own) =
      list.find(tx.inputs, fn(input) { input.output_reference == own_ref })
    expect Some(current) = datum
    // No signature: someone who only sees the UTxO cannot rewrite or destroy it.
    // `current` is the datum. The validator itself is also named `plan`, and
    // `plan.owner` would be read as a handler, not a field.
    expect list.has(tx.extra_signatories, current.owner)
    let (policy, name) = plan_nft_of(own.output.value)
    when redeemer is {
      Update -> {
        // One continuing output, same script address, so the plan cannot be
        // transferred to a wallet or a different script.
        expect [next] =
          list.filter(tx.outputs, fn(output) {
            output.address == own.output.address
          })
        expect InlineDatum(raw) = next.datum
        expect next_plan: PlanDatum = raw
        // Owner is fixed. The same NFT must continue, so an update cannot
        // swap in a different token. Percentages, dates, and the goal may change.
        next_plan.owner == current.owner && valid_plan(next_plan) && clean_value(
          next.value,
          policy,
          name
        ) && quantity_of(next.value, policy, name) == 1 && next.reference_script == None
      }
      Close -> {
        // The NFT is burned and nothing at this address continues, so the
        // plan cannot be closed and also left in place.
        expect [Pair(burn_name, burn_qty)] =
          tokens(tx.mint, policy) |> dict.to_pairs()
        burn_name == name && burn_qty == -1 && list.length(
          list.filter(tx.outputs, fn(output) {
            output.address == own.output.address
          })
        ) == 0
      }
    }
  }

  else(_) {
    fail
  }
}

const script = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

fn owner() -> VerificationKeyHash {
  #"00000000000000000000000000000000000000000000000000000000"
}

fn sample_plan() -> PlanDatum {
  PlanDatum {
    owner: owner(),
    needs_bps: 5000,
    wants_bps: 3000,
    savings_bps: 2000,
    rent_dates: dates(),
    goal_id: #"01",
    unlock_time: 1_000,
    mode: Flexible,
  }
}

fn dates() -> List<Int> {
  [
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
  ]
}

fn locked_output(datum: PlanDatum, policy: PolicyId, name: AssetName) -> Output {
  Output {
    address: script_address(script),
    value: from_lovelace(2_000_000) |> add(policy, name, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn seed() -> OutputReference {
  mock_output_reference(0)
}

test success_mint() {
  let name = plan_asset_name(seed())
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_input(seed())],
      extra_signatories: [owner()],
      outputs: [locked_output(sample_plan(), policy(), name)],
      mint: from_asset(policy(), name, 1),
    }
  plan_nft.mint(script, Mint { seed: seed() }, policy(), tx)
}

test fail_mint_without_seed() fail {
  let name = plan_asset_name(seed())
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_input(mock_output_reference(1))],
      extra_signatories: [owner()],
      outputs: [locked_output(sample_plan(), policy(), name)],
      mint: from_asset(policy(), name, 1),
    }
  plan_nft.mint(script, Mint { seed: seed() }, policy(), tx)
}

test fail_mint_bad_percentages() fail {
  let name = plan_asset_name(seed())
  let bad = PlanDatum { ..sample_plan(), savings_bps: 1000 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_input(seed())],
      extra_signatories: [owner()],
      outputs: [locked_output(bad, policy(), name)],
      mint: from_asset(policy(), name, 1),
    }
  plan_nft.mint(script, Mint { seed: seed() }, policy(), tx)
}

test success_update_keeps_owner() {
  let name = plan_asset_name(seed())
  let next = PlanDatum { ..sample_plan(), needs_bps: 4000, wants_bps: 4000 }
  let own = locked_input(name)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [own],
      extra_signatories: [owner()],
      outputs: [locked_output(next, policy(), name)],
    }
  plan.spend(Some(sample_plan()), Update, own.output_reference, tx)
}

test fail_update_changes_owner() fail {
  let name = plan_asset_name(seed())
  let next =
    PlanDatum {
      ..sample_plan(),
      owner: #"11111111111111111111111111111111111111111111111111111111",
    }
  let own = locked_input(name)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [own],
      extra_signatories: [owner()],
      outputs: [locked_output(next, policy(), name)],
    }
  plan.spend(Some(sample_plan()), Update, own.output_reference, tx)
}

test fail_update_without_signature() fail {
  let name = plan_asset_name(seed())
  let own = locked_input(name)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [own],
      outputs: [locked_output(sample_plan(), policy(), name)],
    }
  plan.spend(Some(sample_plan()), Update, own.output_reference, tx)
}

test success_close() {
  let name = plan_asset_name(seed())
  let own = locked_input(name)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [own],
      extra_signatories: [owner()],
      mint: from_asset(policy(), name, -1),
    }
  plan.spend(Some(sample_plan()), Close, own.output_reference, tx)
}

fn policy() -> PolicyId {
  #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
}

fn locked_input(name: AssetName) -> Input {
  Input {
    output_reference: mock_output_reference(3),
    output: locked_output(sample_plan(), policy(), name),
  }
}
