-- The confirmer reloads the pay link on a retry. The slug is how it knows
-- whether the link fixed the amount. The client still does not send the amount.
ALTER TABLE payments ADD COLUMN slug TEXT REFERENCES pay_links (slug);

-- Workers a business has chosen to pay. The agent may only pick from this list.
CREATE TABLE saved_workers (
  business_id TEXT NOT NULL REFERENCES users (id),
  worker_id TEXT NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, worker_id),
  CHECK (business_id <> worker_id)
);
