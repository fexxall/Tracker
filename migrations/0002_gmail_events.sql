-- Gmail event tracking & Lucid payout reconciliation tables

CREATE TABLE IF NOT EXISTS email_events (
  message_id TEXT PRIMARY KEY,
  sender TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL,
  tx_date TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT '',
  firm_id INTEGER REFERENCES firms(id) ON DELETE SET NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_email_events_type_date ON email_events(event_type, tx_date);

CREATE TABLE IF NOT EXISTS payout_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  external_account_id TEXT NOT NULL DEFAULT '',
  approved_amount REAL NOT NULL CHECK (approved_amount >= 0),
  approval_date TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT '',
  matched_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payout_approvals_unmatched
  ON payout_approvals(firm_id, matched_transaction_id, approval_date);

CREATE INDEX IF NOT EXISTS idx_accounts_firm_external_id ON accounts(firm_id, external_id);
