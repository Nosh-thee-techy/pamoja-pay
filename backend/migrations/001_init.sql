-- Mshahara's database is a view of the chain plus the account data the chain
-- does not store (name, phone, rent day, pay-link slug). Amounts are integers
-- in tUSD base units. 1 tUSD = 1000000 base units.

-- A wallet address is the login. The server stores the address and key hash,
-- never a recovery phrase or a private key.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  address TEXT NOT NULL UNIQUE,
  key_hash TEXT NOT NULL UNIQUE,
  display_name TEXT,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('earner', 'business')),
  language TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One-time sign-in challenges. A nonce is single use and short lived.
CREATE TABLE auth_nonces (
  address TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (address, nonce)
);

-- One plan per user. The three shares are a partition of every payment.
-- rent_day is the calendar day in Africa/Nairobi. The chain stores the
-- expanded POSIX timestamps, because it cannot read this table.
CREATE TABLE plans (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  needs_bps INTEGER NOT NULL,
  wants_bps INTEGER NOT NULL,
  savings_bps INTEGER NOT NULL,
  rent_day INTEGER NOT NULL CHECK (rent_day BETWEEN 1 AND 28),
  onchain_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (needs_bps + wants_bps + savings_bps = 10000)
);

-- Savings goals. A locked goal keeps its penalty here so the chain datum can
-- be built without guessing. At most one goal is current: that is the goal
-- future savings outputs are locked to.
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  name TEXT NOT NULL,
  target_amount BIGINT NOT NULL CHECK (target_amount > 0),
  unlock_at TIMESTAMPTZ,
  mode TEXT NOT NULL CHECK (mode IN ('flexible', 'locked')),
  penalty_address TEXT,
  penalty_bps INTEGER,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (
      mode = 'flexible'
      AND penalty_address IS NULL
      AND penalty_bps IS NULL
    )
    OR (
      mode = 'locked'
      AND penalty_address IS NOT NULL
      AND penalty_bps BETWEEN 100 AND 2000
    )
  )
);

CREATE UNIQUE INDEX goals_one_current_per_user
  ON goals (user_id)
  WHERE is_current;

-- Public pay links. amount NULL means the payer chooses the amount.
-- A positive amount is required when the link fixes one, matching amount > 0.
CREATE TABLE pay_links (
  slug TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  amount BIGINT,
  label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (amount IS NULL OR amount > 0)
);

-- A payment row is created when a receipt mint is seen or submitted.
-- tx_hash is the chain identity. Amounts are copied from the chain, not from
-- the client, once the confirmer runs.
CREATE TABLE payments (
  tx_hash TEXT PRIMARY KEY,
  payee_id TEXT NOT NULL REFERENCES users (id),
  payer_address TEXT NOT NULL,
  payer_name TEXT,
  amount BIGINT NOT NULL CHECK (amount > 0),
  fee BIGINT NOT NULL CHECK (fee >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
  source TEXT NOT NULL CHECK (source IN ('link', 'bulk', 'mpesa_sim')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per non-zero bucket output. Zero buckets are omitted, so amount > 0.
-- goal_id is set for savings outputs. Needs and wants leave it null.
CREATE TABLE buckets (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments (tx_hash),
  kind TEXT NOT NULL CHECK (kind IN ('needs', 'wants', 'savings')),
  tx_hash TEXT NOT NULL,
  output_index INTEGER NOT NULL CHECK (output_index >= 0),
  amount BIGINT NOT NULL CHECK (amount > 0),
  unlock_at TIMESTAMPTZ,
  goal_id TEXT REFERENCES goals (id),
  status TEXT NOT NULL CHECK (status IN ('locked', 'break_requested', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A business draft of "pay these workers". The agent cannot approve this.
CREATE TABLE payout_batches (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES users (id),
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'done')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE payout_items (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES payout_batches (id),
  worker_id TEXT NOT NULL REFERENCES users (id),
  amount BIGINT NOT NULL CHECK (amount > 0),
  payment_id TEXT REFERENCES payments (tx_hash),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The user's own category corrections. The statement itself is never stored.
CREATE TABLE category_rules (
  user_id TEXT NOT NULL REFERENCES users (id),
  merchant TEXT NOT NULL,
  category TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, merchant)
);

-- Monthly totals the browser already summed. Not the underlying transactions.
CREATE TABLE monthly_totals (
  user_id TEXT NOT NULL REFERENCES users (id),
  month TEXT NOT NULL,
  category TEXT NOT NULL,
  amount BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, month, category)
);
