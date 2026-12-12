// Row shapes for the tables in migrations/001_init.sql.
// Amounts are base units (1 tUSD = 1_000_000), never floating-point display values.

export type UserRole = "earner" | "business";
export type GoalMode = "flexible" | "locked";
export type PaymentStatus = "pending" | "confirmed" | "failed";
export type PaymentSource = "link" | "bulk" | "mpesa_sim";
export type BucketKind = "needs" | "wants" | "savings";
export type BucketStatus = "locked" | "break_requested" | "withdrawn";
export type BatchStatus = "draft" | "approved" | "done";

export type UserRow = {
  id: string;
  address: string;
  key_hash: string;
  display_name: string | null;
  phone: string | null;
  role: UserRole;
  language: string | null;
  created_at: Date | string;
};

export type PlanRow = {
  user_id: string;
  needs_bps: number;
  wants_bps: number;
  savings_bps: number;
  rent_day: number;
  onchain_ref: string | null;
  created_at: Date | string;
};
