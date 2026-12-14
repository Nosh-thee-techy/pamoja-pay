import { describe, expect, it } from "vitest";
import { blockfrostEndpoint, createProvider } from "./node.js";

const host = "https://cardano-preprod.blockfrost-m1.dmtr.host";

describe("blockfrostEndpoint", () => {
  it("uses the shared preprod host and keeps the key for the header", () => {
    const resolved = blockfrostEndpoint("preprod", "blockfrostTEST", host);
    expect(resolved.url).toBe(`${host}/api/v0`);
    expect(resolved.projectId).toBe("blockfrostTEST");
    expect(resolved.url.includes("blockfrostTEST")).toBe(false);
  });

  it("does not add a second api prefix", () => {
    const resolved = blockfrostEndpoint("preprod", "blockfrostTEST", `${host}/api/v0`);
    expect(resolved.url).toBe(`${host}/api/v0`);
  });

  it("keeps the older subdomain host when no endpoint is set", () => {
    const resolved = blockfrostEndpoint("preprod", "blockfrostTEST");
    expect(resolved.url).toBe(
      "https://blockfrostTEST.cardano-preprod.blockfrost-m1.demeter.run/api/v0",
    );
    expect(resolved.projectId).toBeUndefined();
  });

  it("rejects mainnet, plain http, and a host for another network", () => {
    expect(() => blockfrostEndpoint("mainnet", "blockfrostTEST", host)).toThrow(/Mainnet/);
    expect(() => blockfrostEndpoint("preprod", "blockfrostTEST", "http://cardano-preprod.example")).toThrow(
      /https/,
    );
    expect(() =>
      blockfrostEndpoint("preprod", "blockfrostTEST", "https://cardano-preview.blockfrost-m1.dmtr.host"),
    ).toThrow(/CARDANO_NETWORK/);
    expect(() =>
      blockfrostEndpoint("preprod", "blockfrostTEST", "https://cardano-mainnet.blockfrost-m1.dmtr.host"),
    ).toThrow(/mainnet/);
  });
});

describe("createProvider", () => {
  it("sends the key as the project_id header and stays on preprod", () => {
    const provider = createProvider({
      kind: "blockfrost",
      url: `${host}/api/v0`,
      projectId: "blockfrostTEST",
      network: "preprod",
    });
    const client = provider as unknown as {
      _network?: string;
      _axiosInstance?: { defaults: { headers: { common?: Record<string, string> } } };
    };
    expect(client._network).toBe("preprod");
    expect(client._axiosInstance?.defaults.headers.common?.project_id).toBe("blockfrostTEST");
  });
});
