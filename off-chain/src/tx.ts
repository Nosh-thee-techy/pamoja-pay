// Transaction parts for Mshahara. Each function returns Mesh parts; the caller
// builds, signs, and submits them. Nothing here talks to a node, so a wrong
// amount fails in a test before it can be sent.
//
// Lovelace on a script output is only the minimum that lets the output exist.
// It is not needs, wants, savings, or the fee.

import {
  type Data,
  type PartEntry,
  type UTxO,
  applyParamsToScript,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  mint,
  output,
  pubKeyAddress,
  referenceInput,
  resolvePlutusScriptAddress,
  resolveScriptHash,
  serializeAddressObj,
  spend,
  stringToHex,
  validity,
} from "@meshsdk/core";
import { blake2b } from "@noble/hashes/blake2";
import { normalizePlutusScript } from "@meshsdk/core-cst";
import {
  addressToData,
  authorizationParts,
  claimParts,
  vestingDatumToData,
  vestingScript,
  type VestingDatum,
} from "@contracts-library/meshjs";

import { findValidator, LANGUAGE_VERSION, type Blueprint } from "./contract.js";

export const TUSD_NAME = "tUSD";
export const RECEIPT_NAME = "MSHR";
export const TUSD_ASSET_NAME = stringToHex(TUSD_NAME);
export const RECEIPT_ASSET_NAME = stringToHex(RECEIPT_NAME);
/** 10_000 tUSD. One mint may not exceed this. */
export const TUSD_MINT_CAP = 10_000_000_000n;
/** Lovelace that carries a script output. Not part of the split. */
export const MIN_LOVELACE = 2_000_000n;
const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

export type Clock = "demo" | "production";

export type SplitBps = { needs: number; wants: number; savings: number };

export type SplitShares = {
  fee: bigint;
  needs: bigint;
  wants: bigint;
  savings: bigint;
  payerTotal: bigint;
};

export type SavingsMode =
  | { mode: "flexible" }
  | { mode: "locked"; penaltyVkh: string; penaltyBps: number };

export type PlanTerms = {
  ownerVkh: string;
  split: SplitBps;
  rentDates: number[];
  goalIdHex: string;
  unlockTime: number;
  savings: SavingsMode;
};

export type Durations = {
  needsWindowMs: number;
  wantsDurationMs: number;
  recoveryGapMs: number;
  coolingOffMs: number;
  applyDelayMs: number;
};

export type MshaharaScripts = {
  tusdPolicyId: string;
  tusdScript: string;
  planScript: string;
  planAddress: string;
  planPolicyId: string;
  planNftScript: string;
  savingsScript: string;
  savingsAddress: string;
  splitScript: string;
  splitPolicyId: string;
  vestingScript: string;
  vestingAddress: string;
  feeAddress: string;
  durations: Durations;
};

/** Demo and production windows from the spec. Needs is always one minute. */
export function durationsFor(clock: Clock): Durations {
  if (clock === "demo") {
    return {
      needsWindowMs: 60_000,
      wantsDurationMs: 10 * 60_000,
      recoveryGapMs: 60_000,
      coolingOffMs: 2 * 60_000,
      applyDelayMs: 2 * 60_000,
    };
  }
  return {
    needsWindowMs: 60_000,
    wantsDurationMs: 28 * 24 * 60 * 60_000,
    recoveryGapMs: 24 * 60 * 60_000,
    coolingOffMs: 48 * 60 * 60_000,
    applyDelayMs: 48 * 60 * 60_000,
  };
}

/**
 * The next 12 midnights of `rentDay` in Africa/Nairobi (UTC+3, no DST).
 * Each one is strictly after `nowMs`, so a payment made now still has a date
 * after its validity upper bound.
 */
export function productionRentDates(rentDay: number, nowMs: number): number[] {
  if (!Number.isInteger(rentDay) || rentDay < 1 || rentDay > 28) {
    throw new Error("Rent day must be from 1 to 28.");
  }
  const seen = new Date(nowMs + NAIROBI_OFFSET_MS);
  let year = seen.getUTCFullYear();
  let month = seen.getUTCMonth();
  const dates: number[] = [];
  while (dates.length < 12) {
    const midnight = Date.UTC(year, month, rentDay) - NAIROBI_OFFSET_MS;
    if (midnight > nowMs) dates.push(midnight);
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return dates;
}

/**
 * Demo rent dates. The first is five minutes ahead, which is the spec's demo
 * rent. The other eleven are one minute apart only so the datum has the 12
 * strictly increasing dates the plan validator requires.
 */
export function demoRentDates(nowMs: number): number[] {
  const first = nowMs + 5 * 60_000;
  return Array.from({ length: 12 }, (_, index) => first + index * 60_000);
}

/** Fee on top, then needs and wants floored. Savings keeps the remainder. */
export function splitShares(amount: bigint, split: SplitBps, feeBps: number): SplitShares {
  if (amount <= 0n) throw new Error("Amount must be greater than 0.");
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 100) {
    throw new Error("Fee must be from 0 to 100 basis points.");
  }
  const total = split.needs + split.wants + split.savings;
  if (
    !Number.isInteger(split.needs) ||
    !Number.isInteger(split.wants) ||
    !Number.isInteger(split.savings) ||
    split.needs < 0 ||
    split.wants < 0 ||
    split.savings < 0 ||
    total !== 10000
  ) {
    throw new Error("Needs, wants, and savings must be basis points that sum to 10000.");
  }
  const fee = (amount * BigInt(feeBps)) / 10000n;
  const needs = (amount * BigInt(split.needs)) / 10000n;
  const wants = (amount * BigInt(split.wants)) / 10000n;
  const savings = amount - needs - wants;
  return { fee, needs, wants, savings, payerTotal: amount + fee };
}

export function penaltyOf(locked: bigint, penaltyBps: number): bigint {
  if (locked < 0n) throw new Error("Locked amount cannot be negative.");
  if (!Number.isInteger(penaltyBps) || penaltyBps < 100 || penaltyBps > 2000) {
    throw new Error("Penalty must be from 100 to 2000 basis points.");
  }
  return (locked * BigInt(penaltyBps)) / 10000n;
}

function assertVkh(label: string, vkh: string): void {
  if (!/^[0-9a-f]{56}$/i.test(vkh)) throw new Error(`${label} must be a 28-byte key hash.`);
}

function modeData(mode: SavingsMode, ownerVkh: string): Data {
  if (mode.mode === "flexible") return mConStr0([]);
  assertVkh("Penalty recipient", mode.penaltyVkh);
  if (mode.penaltyVkh.toLowerCase() === ownerVkh.toLowerCase()) {
    throw new Error("The penalty cannot be paid to the owner.");
  }
  penaltyOf(10000n, mode.penaltyBps);
  return mConStr1([mode.penaltyVkh, mode.penaltyBps]);
}

function assertPlan(plan: PlanTerms): void {
  assertVkh("Owner", plan.ownerVkh);
  if (plan.rentDates.length !== 12) throw new Error("A plan needs 12 rent dates.");
  for (let i = 1; i < plan.rentDates.length; i += 1) {
    const prev = plan.rentDates[i - 1];
    const next = plan.rentDates[i];
    if (prev === undefined || next === undefined || prev >= next) {
      throw new Error("Rent dates must be strictly increasing.");
    }
  }
  if (!/^[0-9a-f]*$/i.test(plan.goalIdHex) || plan.goalIdHex.length % 2 !== 0) {
    throw new Error("Goal id must be hex of whole bytes.");
  }
  modeData(plan.savings, plan.ownerVkh);
  splitShares(1n, plan.split, 0);
}

/** PlanDatum as Plutus data. Field order matches `mshahara.ak`. */
export function planDatum(plan: PlanTerms): Data {
  assertPlan(plan);
  return mConStr0([
    plan.ownerVkh,
    plan.split.needs,
    plan.split.wants,
    plan.split.savings,
    plan.rentDates,
    plan.goalIdHex,
    plan.unlockTime,
    modeData(plan.savings, plan.ownerVkh),
  ]);
}

/** SavingsDatum. A new lock has no break request. */
export function savingsDatum(plan: PlanTerms, breakRequestedAt: number | null = null): Data {
  assertPlan(plan);
  return mConStr0([
    plan.ownerVkh,
    plan.goalIdHex,
    plan.unlockTime,
    modeData(plan.savings, plan.ownerVkh),
    breakRequestedAt === null ? mConStr1([]) : mConStr0([breakRequestedAt]),
  ]);
}

/** Enterprise address. The validators compare this exact address, with no stake key. */
export function enterpriseAddress(vkh: string, networkId: 0 | 1): string {
  assertVkh("Key", vkh);
  return serializeAddressObj(pubKeyAddress(vkh), networkId);
}

function finiteRange(validFrom: number, validUntil: number): void {
  if (!Number.isInteger(validFrom) || !Number.isInteger(validUntil) || validFrom >= validUntil) {
    throw new Error("The transaction needs a finite validity range.");
  }
}

function tokenOutput(address: string, policyId: string, name: string, quantity: bigint): PartEntry {
  return output({
    address,
    value: [
      { unit: "lovelace", quantity: MIN_LOVELACE.toString() },
      { unit: policyId + name, quantity: quantity.toString() },
    ],
  });
}

/**
 * The form Mesh puts in a transaction. A blueprint script is wrapped once.
 * A script from `applyParamsToScript` is already in this form, and wrapping
 * it again would change its hash, so the output would sit at the wrong address.
 */
function publish(raw: string): string {
  return normalizePlutusScript(raw, "DoubleCBOR");
}

function scriptHash(code: string): string {
  return resolveScriptHash(code, LANGUAGE_VERSION);
}

function scriptAddress(code: string, networkId: 0 | 1): string {
  return resolvePlutusScriptAddress({ code, version: LANGUAGE_VERSION }, networkId);
}

/**
 * Compile every script from the blueprint. The plan spend script has no
 * parameter, so its hash can be applied to the mint policy. The two never
 * depend on each other.
 */
export function compileScripts(
  blueprint: Blueprint,
  input: { feeAddress: string; settingsPolicyId: string; settingsTokenName: string; networkId: 0 | 1; clock: Clock },
): MshaharaScripts {
  const durations = durationsFor(input.clock);
  const tusdScript = publish(findValidator(blueprint, "tusd.mint"));
  const tusdPolicyId = scriptHash(tusdScript);
  const planScript = publish(findValidator(blueprint, "plan.spend"));
  const planAddress = scriptAddress(planScript, input.networkId);
  const planHash = scriptHash(planScript);
  const planNftScript = publish(applyParamsToScript(findValidator(blueprint, "plan_nft.mint"), [planHash]));
  const planPolicyId = scriptHash(planNftScript);
  const savingsScript = publish(
    applyParamsToScript(findValidator(blueprint, "savings.spend"), [tusdPolicyId, durations.coolingOffMs]),
  );
  const savingsAddress = scriptAddress(savingsScript, input.networkId);
  const vest = vestingScript();
  const vestingHash = scriptHash(vest.code);
  const splitScript = publish(
    applyParamsToScript(findValidator(blueprint, "split.mint"), [
      addressToData(input.feeAddress),
      input.settingsPolicyId,
      input.settingsTokenName,
      planPolicyId,
      tusdPolicyId,
      vestingHash,
      scriptHash(savingsScript),
      durations.needsWindowMs,
      durations.wantsDurationMs,
      durations.recoveryGapMs,
    ]),
  );
  return {
    tusdPolicyId,
    tusdScript,
    planScript,
    planAddress,
    planPolicyId,
    planNftScript,
    savingsScript,
    savingsAddress,
    splitScript,
    splitPolicyId: scriptHash(splitScript),
    vestingScript: vest.code,
    vestingAddress: resolvePlutusScriptAddress(vest, input.networkId),
    feeAddress: input.feeAddress,
    durations,
  };
}

/** Mint test tUSD to the payer. Burning is not a redeemer, so it is not offered. */
export function mintTusdParts(script: string, amount: bigint): PartEntry[] {
  if (amount <= 0n || amount > TUSD_MINT_CAP) {
    throw new Error("A mint must be from 1 to 10000 tUSD, in base units.");
  }
  return [
    mint.plutus({
      script: { code: script, version: LANGUAGE_VERSION },
      redeemer: { data: mConStr0([]) },
      assets: { [TUSD_ASSET_NAME]: amount },
      label: "mint test tUSD",
    }),
  ];
}

/** Create a plan. The seed UTxO is spent so the NFT name cannot be minted again. */
export function createPlanParts(scripts: MshaharaScripts, seed: UTxO, plan: PlanTerms): PartEntry[] {
  return [
    spend.pubKey({ utxo: seed, label: "plan seed" }),
    mint.plutus({
      script: { code: scripts.planNftScript, version: LANGUAGE_VERSION },
      redeemer: { data: mConStr0([mConStr0([seed.input.txHash, seed.input.outputIndex])]) },
      assets: { [planNftName(seed.input.txHash, seed.input.outputIndex)]: 1n },
      label: "mint plan",
    }),
    output({
      address: scripts.planAddress,
      value: [
        { unit: "lovelace", quantity: MIN_LOVELACE.toString() },
        { unit: scripts.planPolicyId + planNftName(seed.input.txHash, seed.input.outputIndex), quantity: "1" },
      ],
      datum: { type: "inline", data: planDatum(plan) },
      label: "plan",
    }),
    ...authorizationParts({ kind: "key", hash: plan.ownerVkh }, undefined),
  ];
}

/** blake2b-256 of the seed transaction id and its index as 8 big-endian bytes. */
export function planNftName(txHash: string, outputIndex: number): string {
  if (!/^[0-9a-f]{64}$/i.test(txHash)) throw new Error("Seed transaction id must be 32 bytes.");
  const index = Buffer.alloc(8);
  index.writeBigUInt64BE(BigInt(outputIndex));
  const hash = blake2b(Buffer.concat([Buffer.from(txHash, "hex"), index]), { dkLen: 32 });
  return Buffer.from(hash).toString("hex");
}

function scriptToken(address: string, policyId: string, quantity: bigint, datum: Data, label: string): PartEntry {
  return output({
    address,
    value: [
      { unit: "lovelace", quantity: MIN_LOVELACE.toString() },
      { unit: policyId + TUSD_ASSET_NAME, quantity: quantity.toString() },
    ],
    datum: { type: "inline", data: datum },
    label,
  });
}

function vestDatum(ownerVkh: string, policyId: string, total: bigint, start: number, end: number, recovery: number): VestingDatum {
  return {
    beneficiary: { kind: "key", hash: ownerVkh },
    locker: { kind: "key", hash: ownerVkh },
    vesting: [{ policyId, assetName: TUSD_ASSET_NAME, total }],
    startTime: start,
    endTime: end,
    recoveryTime: recovery,
  };
}

/** Pay one plan. A zero bucket is left out. The plan is only a reference. */
export function payParts(input: {
  scripts: MshaharaScripts;
  planUtxo: UTxO;
  settingsUtxo: UTxO;
  plan: PlanTerms;
  amount: bigint;
  feeBps: number;
  validFrom: number;
  validUntil: number;
  networkId: 0 | 1;
}): PartEntry[] {
  finiteRange(input.validFrom, input.validUntil);
  const rent = input.plan.rentDates.find((date) => date > input.validUntil);
  if (rent === undefined) throw new Error("No rent date is after this payment. Update the plan first.");
  const shares = splitShares(input.amount, input.plan.split, input.feeBps);
  const { durations } = input.scripts;
  const owner = enterpriseAddress(input.plan.ownerVkh, input.networkId);
  const needsEnd = rent + durations.needsWindowMs;
  const wantsEnd = input.validFrom + durations.wantsDurationMs;
  const parts: Array<PartEntry | false> = [
    referenceInput({ utxo: input.planUtxo, label: "plan" }),
    referenceInput({ utxo: input.settingsUtxo, label: "settings" }),
    mint.plutus({
      script: { code: input.scripts.splitScript, version: LANGUAGE_VERSION },
      redeemer: { data: mConStr0([input.amount]) },
      assets: { [RECEIPT_ASSET_NAME]: 1n },
      label: "receipt",
    }),
    tokenOutput(owner, input.scripts.splitPolicyId, RECEIPT_ASSET_NAME, 1n),
    shares.fee > 0n &&
      tokenOutput(input.scripts.feeAddress, input.scripts.tusdPolicyId, TUSD_ASSET_NAME, shares.fee),
    shares.needs > 0n &&
      scriptToken(
        input.scripts.vestingAddress,
        input.scripts.tusdPolicyId,
        shares.needs,
        vestingDatumToData(vestDatum(input.plan.ownerVkh, input.scripts.tusdPolicyId, shares.needs, rent, needsEnd, needsEnd + durations.recoveryGapMs)),
        "needs",
      ),
    shares.wants > 0n &&
      scriptToken(
        input.scripts.vestingAddress,
        input.scripts.tusdPolicyId,
        shares.wants,
        vestingDatumToData(
          vestDatum(
            input.plan.ownerVkh,
            input.scripts.tusdPolicyId,
            shares.wants,
            input.validFrom,
            wantsEnd,
            wantsEnd + durations.recoveryGapMs,
          ),
        ),
        "wants",
      ),
    shares.savings > 0n &&
      scriptToken(
        input.scripts.savingsAddress,
        input.scripts.tusdPolicyId,
        shares.savings,
        savingsDatum(input.plan),
        "savings",
      ),
    validity({ from: input.validFrom, until: input.validUntil }),
  ];
  return parts.filter((part): part is PartEntry => part !== false);
}

/** Needs or wants that have started to vest. The library decides how much is open. */
export function claimVestedParts(utxo: UTxO, datum: VestingDatum, validFrom: number): PartEntry[] {
  return claimParts({ vestingUtxo: utxo, datum, validFrom }).filter((part): part is PartEntry => part !== false);
}

function savingsSpend(scripts: MshaharaScripts, utxo: UTxO, redeemer: Data, ownerVkh: string): PartEntry[] {
  return [
    spend.plutus({
      utxo,
      script: { code: scripts.savingsScript, version: LANGUAGE_VERSION },
      redeemer: { data: redeemer },
      label: "savings",
    }),
    ...authorizationParts({ kind: "key", hash: ownerVkh }, undefined),
  ];
}

/** Flexible savings, or locked savings whose unlock time has been reached. */
export function withdrawParts(input: {
  scripts: MshaharaScripts;
  utxo: UTxO;
  plan: PlanTerms;
  locked: bigint;
  networkId: 0 | 1;
  validFrom?: number;
}): PartEntry[] {
  if (input.plan.savings.mode === "locked") {
    if (input.validFrom === undefined || input.validFrom < input.plan.unlockTime) {
      throw new Error("Locked savings can be withdrawn only at or after the unlock time.");
    }
  }
  const owner = enterpriseAddress(input.plan.ownerVkh, input.networkId);
  return [
    ...savingsSpend(input.scripts, input.utxo, mConStr0([]), input.plan.ownerVkh),
    input.locked > 0n && tokenOutput(owner, input.scripts.tusdPolicyId, TUSD_ASSET_NAME, input.locked),
    input.plan.savings.mode === "locked" && validity({ from: input.validFrom, until: (input.validFrom ?? 0) + 180_000 }),
  ].filter((part): part is PartEntry => part !== false);
}

/** Start the cooling-off. The request time is the validity lower bound, not a chosen number. */
export function requestBreakParts(input: {
  scripts: MshaharaScripts;
  utxo: UTxO;
  plan: PlanTerms;
  locked: bigint;
  validFrom: number;
  validUntil: number;
}): PartEntry[] {
  if (input.plan.savings.mode !== "locked") throw new Error("A flexible goal has no break.");
  if (input.locked <= 0n) throw new Error("There is no tUSD to move.");
  finiteRange(input.validFrom, input.validUntil);
  return [
    ...savingsSpend(input.scripts, input.utxo, mConStr1([]), input.plan.ownerVkh),
    scriptToken(input.scripts.savingsAddress, input.scripts.tusdPolicyId, input.locked, savingsDatum(input.plan, input.validFrom), "break requested"),
    validity({ from: input.validFrom, until: input.validUntil }),
  ];
}

/** Stop a break and keep the savings where they are. */
export function cancelBreakParts(input: {
  scripts: MshaharaScripts;
  utxo: UTxO;
  plan: PlanTerms;
  locked: bigint;
  validFrom: number;
  validUntil: number;
}): PartEntry[] {
  if (input.plan.savings.mode !== "locked") throw new Error("A flexible goal has no break.");
  if (input.locked <= 0n) throw new Error("There is no tUSD to move.");
  finiteRange(input.validFrom, input.validUntil);
  return [
    ...savingsSpend(input.scripts, input.utxo, mConStr2([]), input.plan.ownerVkh),
    scriptToken(input.scripts.savingsAddress, input.scripts.tusdPolicyId, input.locked, savingsDatum(input.plan, null), "break cancelled"),
    validity({ from: input.validFrom, until: input.validUntil }),
  ];
}

/**
 * Pay the penalty and release the rest. Refuses to run before cooling-off.
 * A zero penalty is omitted; the validator treats a zero payment as already satisfied.
 */
export function executeBreakParts(input: {
  scripts: MshaharaScripts;
  utxo: UTxO;
  plan: PlanTerms;
  locked: bigint;
  requestedAt: number;
  networkId: 0 | 1;
}): PartEntry[] {
  if (input.plan.savings.mode !== "locked") throw new Error("A flexible goal has no break.");
  if (input.locked <= 0n) throw new Error("There is no tUSD to move.");
  const penalty = penaltyOf(input.locked, input.plan.savings.penaltyBps);
  const rest = input.locked - penalty;
  const openAt = input.requestedAt + input.scripts.durations.coolingOffMs;
  return [
    ...savingsSpend(input.scripts, input.utxo, mConStr3([]), input.plan.ownerVkh),
    penalty > 0n &&
      tokenOutput(
        enterpriseAddress(input.plan.savings.penaltyVkh, input.networkId),
        input.scripts.tusdPolicyId,
        TUSD_ASSET_NAME,
        penalty,
      ),
    rest > 0n && tokenOutput(enterpriseAddress(input.plan.ownerVkh, input.networkId), input.scripts.tusdPolicyId, TUSD_ASSET_NAME, rest),
    validity({ from: openAt, until: openAt + 180_000 }),
  ].filter((part): part is PartEntry => part !== false);
}

/** Change the plan. The owner and the NFT stay. The plan is spent, not referenced. */
export function updatePlanParts(
  scripts: MshaharaScripts,
  utxo: UTxO,
  nftName: string,
  ownerVkh: string,
  next: PlanTerms,
): PartEntry[] {
  const owner = ownerVkh.toLowerCase();
  if (next.ownerVkh.toLowerCase() !== owner) throw new Error("An update cannot change the owner.");
  const kept = { ...next, ownerVkh: owner };
  return [
    spend.plutus({
      utxo,
      script: { code: scripts.planScript, version: LANGUAGE_VERSION },
      redeemer: { data: mConStr0([]) },
      label: "update plan",
    }),
    output({
      address: scripts.planAddress,
      value: [
        { unit: "lovelace", quantity: MIN_LOVELACE.toString() },
        { unit: scripts.planPolicyId + nftName, quantity: "1" },
      ],
      datum: { type: "inline", data: planDatum(kept) },
      label: "plan",
    }),
    ...authorizationParts({ kind: "key", hash: owner }, undefined),
  ];
}

/** Burn the plan NFT. No plan output continues. */
export function closePlanParts(scripts: MshaharaScripts, utxo: UTxO, nftName: string, ownerVkh: string): PartEntry[] {
  assertVkh("Owner", ownerVkh);
  return [
    spend.plutus({
      utxo,
      script: { code: scripts.planScript, version: LANGUAGE_VERSION },
      redeemer: { data: mConStr1([]) },
      label: "close plan",
    }),
    mint.plutus({
      script: { code: scripts.planNftScript, version: LANGUAGE_VERSION },
      redeemer: { data: mConStr1([]) },
      assets: { [nftName]: -1n },
      label: "burn plan",
    }),
    ...authorizationParts({ kind: "key", hash: ownerVkh }, undefined),
  ];
}

