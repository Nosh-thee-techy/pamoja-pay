use aiken/collection/dict
use cardano/assets.{PolicyId, from_asset, tokens}
use cardano/transaction.{Transaction, placeholder}
use mshahara.{tusd_mint_cap, tusd_name}

/// Test tUSD. Anyone may mint it on preprod so a judge can fund a wallet.
/// It is a test token, not a claim on dollars. Burning is rejected so a mint
/// cannot be undone inside the same policy to hide the cap.
pub type TusdAction {
  Mint
}

validator tusd {
  mint(redeemer: TusdAction, policy_id: PolicyId, tx: Transaction) {
    // One name only. A second asset under this policy would be an untracked
    // token the split math does not know about.
    expect [Pair(name, amount)] =
      tokens(tx.mint, policy_id) |> dict.to_pairs()
    // The only action is Mint. A burn is a negative quantity, rejected below.
    let Mint = redeemer
    // Cap stops one transaction from minting an absurd test balance.
    // Zero is not a mint. A negative amount would be a burn.
    name == tusd_name && amount > 0 && amount <= tusd_mint_cap
  }

  else(_) {
    fail
  }
}

test success_mint_one() {
  let tx =
    Transaction { ..placeholder, mint: from_asset(policy(), tusd_name, 1) }
  tusd.mint(Mint, policy(), tx)
}

test success_mint_at_cap() {
  let tx =
    Transaction {
      ..placeholder,
      mint: from_asset(policy(), tusd_name, tusd_mint_cap),
    }
  tusd.mint(Mint, policy(), tx)
}

test fail_mint_above_cap() fail {
  tusd.mint(
    Mint,
    policy(),
    Transaction {
      ..placeholder,
      mint: from_asset(policy(), tusd_name, tusd_mint_cap + 1),
    }
  )
}

test fail_mint_zero() fail {
  tusd.mint(
    Mint,
    policy(),
    Transaction { ..placeholder, mint: from_asset(policy(), tusd_name, 0) }
  )
}

test fail_burn() fail {
  tusd.mint(
    Mint,
    policy(),
    Transaction { ..placeholder, mint: from_asset(policy(), tusd_name, -1) }
  )
}

fn policy() -> PolicyId {
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
}
