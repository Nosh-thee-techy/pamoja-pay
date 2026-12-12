import { existsSync, readFileSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  deserializeAddress,
  MeshWallet,
  TxBuilder,
  YaciProvider,
  type BuiltTx,
  type UTxO,
} from "@meshsdk/core";
import type { VestingDatum } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import type { Blueprint } from "./contract.js";
import { findSettingsUtxo } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { launchSettings, settingsRefFor } from "./settings.js";
import {
  TUSD_ASSET_NAME,
  claimVestedParts,
  compileScripts,
  createPlanParts,
  demoRentDates,
  enterpriseAddress,
  executeBreakParts,
  mintTusdParts,
  payParts,
  requestBreakParts,
  cancelBreakParts,
  splitShares,
  withdrawParts,
  type PlanTerms,
} from "./tx.js";

// Runs only when `just -f devnet/Justfile dev` has written INDEXER_URL.
// A missing devnet skips this file. A skip is not a devnet result.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const blueprintPath = new URL("../../blueprint/plutus.json", import.meta.url);
const canRun = indexerUrl !== "" && existsSync(blueprintPath);

async function submit(built: BuiltTx, provider: YaciProvider): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash);
  return built.txHash;
}

function quantity(utxo: UTxO, unit: string): bigint {
  const found = utxo.output.amount.find((asset) => asset.unit === unit);
  return found === undefined ? 0n : BigInt(found.quantity);
}

(canRun ? describe : describe.skip)("Mshahara transactions on a Yaci devnet", () => {
  it("mints tUSD, pays a plan, claims wants, withdraws, and breaks a lock", async () => {
    const blueprint = JSON.parse(readFileSync(blueprintPath, "utf8")) as Blueprint;
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    const owner = deserializeAddress(address).pubKeyHash;
    if (owner === undefined) throw new Error("The devnet wallet has no payment key.");

    await provider.addressTopup(address, "20");
    await provider.addressTopup(address, "10000");
    await provider.addressTopup(address, "10000");
    const funded = async () => (await provider.fetchAddressUTxOs(address)).length >= 3;
    for (let i = 0; i < 60 && !(await funded()); i += 1) await new Promise((r) => setTimeout(r, 1000));
    if (!(await funded())) throw new Error("The faucet did not fund the wallet.");

    const network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: words,
      },
      provider,
    );
    const launch = await launchSettings({ provider, wallet, network, applyDelay: 0, feeBps: 50 });
    await submit(launch.built, provider);
    const settings = settingsRefFor(launch.deployment, 0);
    const settingsUtxo = await findSettingsUtxo(provider, settings);
    if (settingsUtxo === undefined) throw new Error("Settings did not appear.");

    const scripts = compileScripts(blueprint, {
      feeAddress: address,
      settingsPolicyId: settings.policyId,
      settingsTokenName: settings.tokenName,
      networkId: 0,
      clock: "demo",
    });
    const tusd = scripts.tusdPolicyId + TUSD_ASSET_NAME;
    const builder = new TxBuilder({ network, provider });

    const minted = await builder.build(mintTusdParts(scripts.tusdScript, 5_000_000n), { payer: wallet });
    const mintHash = await submit(minted, provider);
    expect(mintHash).toMatch(/^[0-9a-f]{64}$/);

    const now = Date.now();
    const flexible: PlanTerms = {
      ownerVkh: owner,
      split: { needs: 5000, wants: 3000, savings: 2000 },
      rentDates: demoRentDates(now),
      goalIdHex: "01",
      unlockTime: now + 30 * 60_000,
      savings: { mode: "flexible" },
    };
    const walletUtxos = await provider.fetchAddressUTxOs(address);
    const seed = walletUtxos.find((utxo) => quantity(utxo, tusd) === 0n);
    if (seed === undefined) throw new Error("No ada-only UTxO left to seed a plan.");
    const created = await builder.build(createPlanParts(scripts, seed, flexible), { payer: wallet });
    const planHash = await submit(created, provider);
    const planUtxo = (await provider.fetchAddressUTxOs(scripts.planAddress)).find(
      (utxo) => utxo.input.txHash === planHash,
    );
    if (planUtxo === undefined) throw new Error("The plan NFT was not locked.");

    const validFrom = Date.now() + 20_000;
    const validUntil = validFrom + 60_000;
    const paid = await builder.build(
      payParts({
        scripts,
        planUtxo,
        settingsUtxo,
        plan: flexible,
        amount: 1000n,
        feeBps: 50,
        validFrom,
        validUntil,
        networkId: 0,
      }),
      { payer: wallet },
    );
    const payHash = await submit(paid, provider);
    const shares = splitShares(1000n, flexible.split, 50);
    const wantsUtxo = (await provider.fetchAddressUTxOs(scripts.vestingAddress)).find(
      (utxo) => utxo.input.txHash === payHash && quantity(utxo, tusd) === shares.wants,
    );
    const savingsUtxo = (await provider.fetchAddressUTxOs(scripts.savingsAddress)).find(
      (utxo) => utxo.input.txHash === payHash,
    );
    if (wantsUtxo === undefined || savingsUtxo === undefined) {
      throw new Error("Pay did not lock wants and savings.");
    }
    expect(quantity(savingsUtxo, tusd)).toBe(shares.savings);

    const wantsEnd = validFrom + scripts.durations.wantsDurationMs;
    const wantsDatum: VestingDatum = {
      beneficiary: { kind: "key", hash: owner },
      locker: { kind: "key", hash: owner },
      vesting: [{ policyId: scripts.tusdPolicyId, assetName: TUSD_ASSET_NAME, total: shares.wants }],
      startTime: validFrom,
      endTime: wantsEnd,
      recoveryTime: wantsEnd + scripts.durations.recoveryGapMs,
    };
    await waitUntil(provider, validFrom + 30_000);
    const claimed = await builder.build(claimVestedParts(wantsUtxo, wantsDatum, validFrom + 30_000), {
      payer: wallet,
    });
    expect(await submit(claimed, provider)).toMatch(/^[0-9a-f]{64}$/);

    const withdrawn = await builder.build(
      withdrawParts({ scripts, utxo: savingsUtxo, plan: flexible, locked: shares.savings, networkId: 0 }),
      { payer: wallet },
    );
    expect(await submit(withdrawn, provider)).toMatch(/^[0-9a-f]{64}$/);

    const penalty = "22".repeat(28);
    const lockedPlan: PlanTerms = {
      ...flexible,
      rentDates: demoRentDates(Date.now()),
      goalIdHex: "02",
      savings: { mode: "locked", penaltyVkh: penalty, penaltyBps: 500 },
    };
    const seedAgain = (await provider.fetchAddressUTxOs(address)).find((utxo) => quantity(utxo, tusd) === 0n);
    if (seedAgain === undefined) throw new Error("No ada-only UTxO left for the locked plan.");
    const second = await builder.build(createPlanParts(scripts, seedAgain, lockedPlan), { payer: wallet });
    const secondHash = await submit(second, provider);
    const secondPlan = (await provider.fetchAddressUTxOs(scripts.planAddress)).find(
      (utxo) => utxo.input.txHash === secondHash,
    );
    if (secondPlan === undefined) throw new Error("The locked plan was not locked.");
    const breakFrom = Date.now() + 20_000;
    const breakPay = await builder.build(
      payParts({
        scripts,
        planUtxo: secondPlan,
        settingsUtxo,
        plan: lockedPlan,
        amount: 1000n,
        feeBps: 50,
        validFrom: breakFrom,
        validUntil: breakFrom + 60_000,
        networkId: 0,
      }),
      { payer: wallet },
    );
    const breakPayHash = await submit(breakPay, provider);
    const lockedUtxo = (await provider.fetchAddressUTxOs(scripts.savingsAddress)).find(
      (utxo) => utxo.input.txHash === breakPayHash,
    );
    if (lockedUtxo === undefined) throw new Error("Locked savings were not created.");
    const lockedAmount = quantity(lockedUtxo, tusd);

    const requestFrom = Date.now() + 20_000;
    const requested = await builder.build(
      requestBreakParts({
        scripts,
        utxo: lockedUtxo,
        plan: lockedPlan,
        locked: lockedAmount,
        validFrom: requestFrom,
        validUntil: requestFrom + 60_000,
      }),
      { payer: wallet },
    );
    const requestHash = await submit(requested, provider);
    const requestedUtxo = (await provider.fetchAddressUTxOs(scripts.savingsAddress)).find(
      (utxo) => utxo.input.txHash === requestHash,
    );
    if (requestedUtxo === undefined) throw new Error("The break request did not continue.");

    const cancelFrom = Date.now() + 20_000;
    const cancelled = await builder.build(
      cancelBreakParts({
        scripts,
        utxo: requestedUtxo,
        plan: lockedPlan,
        locked: lockedAmount,
        validFrom: cancelFrom,
        validUntil: cancelFrom + 90_000,
      }),
      { payer: wallet },
    );
    const cancelHash = await submit(cancelled, provider);
    const cancelledUtxo = (await provider.fetchAddressUTxOs(scripts.savingsAddress)).find(
      (utxo) => utxo.input.txHash === cancelHash,
    );
    if (cancelledUtxo === undefined) throw new Error("Cancelling the break did not continue.");

    const againFrom = Date.now() + 20_000;
    const again = await builder.build(
      requestBreakParts({
        scripts,
        utxo: cancelledUtxo,
        plan: lockedPlan,
        locked: lockedAmount,
        validFrom: againFrom,
        validUntil: againFrom + 60_000,
      }),
      { payer: wallet },
    );
    const againHash = await submit(again, provider);
    const coolingUtxo = (await provider.fetchAddressUTxOs(scripts.savingsAddress)).find(
      (utxo) => utxo.input.txHash === againHash,
    );
    if (coolingUtxo === undefined) throw new Error("The second break request did not continue.");
    await waitUntil(provider, againFrom + scripts.durations.coolingOffMs);
    const executed = await builder.build(
      executeBreakParts({
        scripts,
        utxo: coolingUtxo,
        plan: lockedPlan,
        locked: lockedAmount,
        requestedAt: againFrom,
        networkId: 0,
      }),
      { payer: wallet },
    );
    const breakHash = await submit(executed, provider);
    expect(breakHash).toMatch(/^[0-9a-f]{64}$/);
    const penaltyAddress = enterpriseAddress(penalty, 0);
    const penaltyUtxo = (await provider.fetchAddressUTxOs(penaltyAddress)).find(
      (utxo) => utxo.input.txHash === breakHash,
    );
    expect(penaltyUtxo).toBeDefined();
    expect(quantity(penaltyUtxo!, tusd)).toBe((lockedAmount * 500n) / 10000n);
  }, 900_000);
});
