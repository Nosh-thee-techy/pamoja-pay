import { readFileSync } from "node:fs";
import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import type { Blueprint } from "./contract.js";
import {
  TUSD_MINT_CAP,
  cancelBreakParts,
  closePlanParts,
  compileScripts,
  demoRentDates,
  enterpriseAddress,
  executeBreakParts,
  mintTusdParts,
  payParts,
  penaltyOf,
  planDatum,
  planNftName,
  productionRentDates,
  requestBreakParts,
  splitShares,
  updatePlanParts,
  withdrawParts,
  type MshaharaScripts,
  type PlanTerms,
} from "./tx.js";

const OWNER = "00".repeat(28);
const PENALTY = "22".repeat(28);
const FEE = serializeAddressObj(pubKeyAddress("11".repeat(28)), 0);
const NOW = Date.parse("2026-12-12T12:00:00.000Z");

function plan(over: Partial<PlanTerms> = {}): PlanTerms {
  return {
    ownerVkh: OWNER,
    split: { needs: 5000, wants: 3000, savings: 2000 },
    rentDates: demoRentDates(NOW),
    goalIdHex: "01",
    unlockTime: NOW + 30 * 60_000,
    savings: { mode: "flexible" },
    ...over,
  };
}

function utxo(address: string, index = 0) {
  return {
    input: { outputIndex: index, txHash: "ab".repeat(32) },
    output: { address, amount: [{ unit: "lovelace", quantity: "5000000" }] },
  } as never;
}

function json(value: unknown): string {
  return JSON.stringify(value, (_, item) => (typeof item === "bigint" ? item.toString() : item));
}

describe("split and time", () => {
  it("matches the spec example of 1000 base units", () => {
    expect(splitShares(1000n, { needs: 5000, wants: 3000, savings: 2000 }, 50)).toEqual({
      fee: 5n,
      needs: 500n,
      wants: 300n,
      savings: 200n,
      payerTotal: 1005n,
    });
  });

  it("keeps rounding dust in savings and omits a zero wants share", () => {
    expect(splitShares(3n, { needs: 5000, wants: 3000, savings: 2000 }, 50)).toEqual({
      fee: 0n,
      needs: 1n,
      wants: 0n,
      savings: 2n,
      payerTotal: 3n,
    });
  });

  it("rejects a zero payment, a fee above 1%, and a split that is not 100%", () => {
    expect(() => splitShares(0n, { needs: 5000, wants: 3000, savings: 2000 }, 50)).toThrow(/greater than 0/);
    expect(() => splitShares(1000n, { needs: 5000, wants: 3000, savings: 2000 }, 101)).toThrow(/100/);
    expect(() => splitShares(1000n, { needs: 5000, wants: 3000, savings: 1000 }, 50)).toThrow(/10000/);
  });

  it("rejects a penalty paid to the owner or outside 1% to 20%", () => {
    expect(penaltyOf(1000n, 500)).toBe(50n);
    expect(penaltyOf(1n, 100)).toBe(0n);
    expect(() => penaltyOf(1000n, 99)).toThrow(/100 to 2000/);
    expect(() => penaltyOf(1000n, 2001)).toThrow(/100 to 2000/);
  });

  it("builds 12 Nairobi midnights, the first after now", () => {
    const dates = productionRentDates(5, NOW);
    expect(dates).toHaveLength(12);
    expect(dates[0]).toBe(Date.parse("2027-01-04T21:00:00.000Z"));
    expect(dates.every((date, index) => index === 0 || date > dates[index - 1]!)).toBe(true);
    expect(demoRentDates(NOW)[0]).toBe(NOW + 5 * 60_000);
  });

  it("names a plan NFT from the seed, and refuses a mint above the cap", () => {
    expect(planNftName("ab".repeat(32), 0)).toMatch(/^[0-9a-f]{64}$/);
    expect(planNftName("ab".repeat(32), 0)).not.toBe(planNftName("ab".repeat(32), 1));
    expect(() => mintTusdParts("00", TUSD_MINT_CAP + 1n)).toThrow(/10000/);
    expect(() => mintTusdParts("00", 0n)).toThrow(/10000/);
  });
});

describe("payment parts", () => {
  const blueprint = JSON.parse(
    readFileSync(new URL("../../blueprint/plutus.json", import.meta.url), "utf8"),
  ) as Blueprint;
  const scripts: MshaharaScripts = compileScripts(blueprint, {
    feeAddress: FEE,
    settingsPolicyId: "aa".repeat(28),
    settingsTokenName: "73657474696e6773",
    networkId: 0,
    clock: "demo",
  });

  it("references one plan and omits zero buckets", () => {
    const full = payParts({
      scripts,
      planUtxo: utxo(scripts.planAddress),
      settingsUtxo: utxo(FEE, 1),
      plan: plan(),
      amount: 1000n,
      feeBps: 50,
      validFrom: NOW,
      validUntil: NOW + 60_000,
      networkId: 0,
    });
    const text = json(full);
    expect(text.match(/"label":"plan"/g)).toHaveLength(1);
    expect(text).toContain("needs");
    expect(text).toContain("wants");
    expect(text).toContain("savings");
    const wantsStart = Buffer.alloc(8);
    wantsStart.writeBigUInt64BE(BigInt(NOW));
    expect(text).toContain("1b" + wantsStart.toString("hex"));
    const feeAt = text.lastIndexOf(FEE);
    expect(text.slice(feeAt, feeAt + 500)).toContain('"74555344":"5"');

    const dust = json(
      payParts({
        scripts,
        planUtxo: utxo(scripts.planAddress),
        settingsUtxo: utxo(FEE, 1),
        plan: plan(),
        amount: 1n,
        feeBps: 50,
        validFrom: NOW,
        validUntil: NOW + 60_000,
        networkId: 0,
      }),
    );
    expect(dust).not.toContain("needs");
    expect(dust).not.toContain("wants");
    expect(dust).toContain("savings");
  });

  it("refuses a payment whose validity runs past every rent date", () => {
    expect(() =>
      payParts({
        scripts,
        planUtxo: utxo(scripts.planAddress),
        settingsUtxo: utxo(FEE, 1),
        plan: plan(),
        amount: 1000n,
        feeBps: 50,
        validFrom: NOW,
        validUntil: NOW + 60 * 60_000,
        networkId: 0,
      }),
    ).toThrow(/rent date/);
  });

  it("will not break a flexible goal, withdraw a lock early, or pay the owner the penalty", () => {
    const flexible = plan();
    expect(() =>
      requestBreakParts({
        scripts,
        utxo: utxo(scripts.savingsAddress),
        plan: flexible,
        locked: 1000n,
        validFrom: NOW,
        validUntil: NOW + 60_000,
      }),
    ).toThrow(/flexible/);
    const locked = plan({
      savings: { mode: "locked", penaltyVkh: PENALTY, penaltyBps: 500 },
    });
    expect(() => withdrawParts({ scripts, utxo: utxo(scripts.savingsAddress), plan: locked, locked: 1000n, networkId: 0, validFrom: NOW })).toThrow(
      /unlock/,
    );
    expect(() =>
      planDatum(plan({ savings: { mode: "locked", penaltyVkh: OWNER, penaltyBps: 500 } })),
    ).toThrow(/owner/);
    const broken = executeBreakParts({
      scripts,
      utxo: utxo(scripts.savingsAddress),
      plan: locked,
      locked: 1000n,
      requestedAt: NOW,
      networkId: 0,
    });
    const body = json(broken);
    expect(body).toContain(enterpriseAddress(PENALTY, 0));
    expect(body).toContain('"74555344":"50"');
    expect(body).toContain('"74555344":"950"');
    expect(() => cancelBreakParts({
      scripts,
      utxo: utxo(scripts.savingsAddress),
      plan: flexible,
      locked: 1000n,
      validFrom: NOW,
      validUntil: NOW + 60_000,
    })).toThrow(/flexible/);
    expect(closePlanParts(scripts, utxo(scripts.planAddress), planNftName("ab".repeat(32), 0), OWNER).length).toBeGreaterThan(0);
  });

  it("keeps the owner on an update and refuses a break with nothing to move", () => {
    const locked = plan({ savings: { mode: "locked", penaltyVkh: PENALTY, penaltyBps: 500 } });
    expect(() =>
      updatePlanParts(scripts, utxo(scripts.planAddress), "aa".repeat(32), OWNER, plan({ ownerVkh: PENALTY })),
    ).toThrow(/owner/);
    const kept = json(updatePlanParts(scripts, utxo(scripts.planAddress), "aa".repeat(32), OWNER, plan()));
    expect(kept).toContain(OWNER);
    expect(kept).not.toContain(PENALTY);
    expect(() =>
      requestBreakParts({
        scripts,
        utxo: utxo(scripts.savingsAddress),
        plan: locked,
        locked: 0n,
        validFrom: NOW,
        validUntil: NOW + 60_000,
      }),
    ).toThrow(/tUSD/);
    expect(() =>
      requestBreakParts({
        scripts,
        utxo: utxo(scripts.savingsAddress),
        plan: locked,
        locked: 1000n,
        validFrom: NOW,
        validUntil: NOW,
      }),
    ).toThrow(/finite/);
    expect(() => planDatum(plan({ goalIdHex: "abc" }))).toThrow(/hex/);
  });
});
