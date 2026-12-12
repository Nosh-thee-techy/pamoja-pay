use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}

// Pause and the fee rate live in the contracts-library Settings UTxO.
// `settings_typed` only accepts `Constr(0, [_])` — one field — so both values
// are wrapped in `params`. The fee address is not here. It is a parameter of
// the split policy, so a settings update cannot redirect the fee.

/// The two governance values. `fee_bps` is parts per 10_000. 50 is 0.50%.
/// The split policy rejects a value outside 0..100 even if it is written here.
pub type MshaharaParams {
  pause_protocol: Bool,
  fee_bps: Int,
}

/// Single-field wrapper required by `settings_typed`.
pub type ProtocolSettings {
  params: MshaharaParams,
}

/// Read the settings reference input. Fails closed if it is missing or the
/// datum is not ours: a payment must not proceed on a forged settings UTxO.
/// The policy id and token name come from validator parameters, never from
/// the redeemer, so an attacker cannot point this read at a UTxO they wrote.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName
) -> ProtocolSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: ProtocolSettings = datum.current
  settings
}
