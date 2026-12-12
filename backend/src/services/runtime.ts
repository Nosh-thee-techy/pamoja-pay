import { meshCheckSignature } from "../auth/signature.js";

export type SignatureCheck = (
  message: string,
  signature: { key: string; signature: string },
  address: string,
) => Promise<boolean>;

export type ChainBucket = {
  kind: "fee" | "needs" | "wants" | "savings";
  amount: bigint;
  outputIndex: number;
};

// What the confirmer is willing to believe. The client never supplies these
// numbers. A mock stands in for Demeter in tests.
export type ChainPayment = {
  payeeAddress: string;
  payerAddress: string;
  amount: bigint;
  buckets: ChainBucket[];
  receiptToPayee: boolean;
};

export type ChainReader = {
  readPayment(txHash: string): Promise<ChainPayment | null>;
  readBucketStatus(
    txHash: string,
    outputIndex: number,
  ): Promise<"locked" | "break_requested" | "withdrawn" | null>;
};

export type DraftItem = { workerId: string; amount: bigint };

export type Llm = {
  draftPay(input: {
    message: string;
    workers: { id: string; name: string }[];
  }): Promise<{ type: "question"; question: string } | { type: "draft"; items: DraftItem[] }>;
  describeChanges(facts: string): Promise<string>;
};

export type Runtime = {
  jwtSecret: string;
  webOrigin: string | null;
  feeBps: number;
  clock: "demo" | "production";
  simEnabled: boolean;
  network: string;
  now: () => Date;
  checkSignature: SignatureCheck;
  chain: ChainReader;
  llm: Llm;
  authRateMax: number;
};

const unavailableChain: ChainReader = {
  async readPayment() {
    return null;
  },
  async readBucketStatus() {
    return null;
  },
};

// Without a model, refuse to invent a payroll. Insights still return the
// numbers computed in code, with the facts repeated as the sentence.
const localLlm: Llm = {
  async draftPay() {
    return {
      type: "question",
      question: "Name each saved worker and the amount in base units.",
    };
  },
  async describeChanges(facts) {
    return facts;
  },
};

export function defaultRuntime(overrides: Partial<Runtime> = {}): Runtime {
  return {
    jwtSecret: "test-jwt-not-for-production",
    webOrigin: null,
    feeBps: 50,
    clock: "demo",
    simEnabled: false,
    network: "preprod",
    now: () => new Date(),
    checkSignature: meshCheckSignature,
    chain: unavailableChain,
    llm: localLlm,
    authRateMax: 10,
    ...overrides,
  };
}
