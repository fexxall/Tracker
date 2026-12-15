export async function ensureSchemaReady(db: D1Database): Promise<void> {
  const tablesCheck = await db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('app_settings', 'email_events')",
    )
    .first<{ cnt: number }>();

  if ((tablesCheck?.cnt ?? 0) === 2) {
    const cols = await db.prepare("PRAGMA table_info(accounts)").all<{ name: string }>();
    const hasConsistency = (cols.results ?? []).some((c) => c.name === "consistency_pct");
    if (!hasConsistency) {
      await db.prepare("ALTER TABLE accounts ADD COLUMN consistency_pct INTEGER").run();
    }
    return;
  }

  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)`),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS firms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        color TEXT NOT NULL DEFAULT '#8b5cf6',
        rules_notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE RESTRICT,
        name TEXT NOT NULL,
        account_size REAL NOT NULL DEFAULT 0,
        external_id TEXT NOT NULL DEFAULT '',
        consistency_pct INTEGER,
        phase TEXT NOT NULL CHECK (phase IN ('evaluation', 'live')) DEFAULT 'evaluation',
        status TEXT NOT NULL CHECK (status IN ('active', 'suspended')) DEFAULT 'active',
        started_as_eval INTEGER NOT NULL DEFAULT 1,
        ever_funded INTEGER NOT NULL DEFAULT 0,
        opened_at TEXT NOT NULL,
        funded_at TEXT,
        closed_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_accounts_firm_id ON accounts(firm_id)`),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm_id INTEGER REFERENCES firms(id) ON DELETE SET NULL,
        account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        type TEXT NOT NULL CHECK (type IN ('evaluation', 'reset', 'activation', 'payout', 'fee', 'refund')),
        amount REAL NOT NULL CHECK (amount >= 0),
        tx_date TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL CHECK (source IN ('manual', 'gmail', 'csv')) DEFAULT 'manual',
        external_ref TEXT UNIQUE,
        pending_review INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_transactions_tx_date ON transactions(tx_date)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions(account_id)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_transactions_firm_id ON transactions(firm_id)`),
    db.prepare(`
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
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_events_type_date ON email_events(event_type, tx_date)`),
    db.prepare(`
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
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_payout_approvals_unmatched ON payout_approvals(firm_id, matched_transaction_id, approval_date)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_accounts_firm_external_id ON accounts(firm_id, external_id)`),
    db.prepare(`
      INSERT OR IGNORE INTO firms (name, slug, color, rules_notes) VALUES
        ('Lucid Trading', 'lucid-trading', '#8b5cf6', 'Evaluaciones Flex / EOD. Regla de consistencia según plan (ej. 40%). Anota aquí límites de drawdown y retiros.'),
        ('Tradeify', 'tradeify', '#6366f1', 'Evaluaciones Growth / Straight to Funded. Revisa reglas de consistencia y días mínimos antes de retiro.'),
        ('Apex Trader Funding', 'apex', '#3b82f6', 'Trailing threshold intradía o EOD según cuenta. 30% consistencia y días mínimos en PA para solicitar retiro.'),
        ('Topstep', 'topstep', '#10b981', 'Drawdown EOD. Regla de consistencia 50% en Combine y 5 días ganadores de $200+ en Express Funded para payout.'),
        ('MyFundedFutures', 'myfundedfutures', '#f59e0b', 'Planes Starter / Expert / Milestone. Drawdown EOD en la mayoría de planes y política de consistencia según modalidad.'),
        ('FTMO', 'ftmo', '#ec4899', '2 fases de evaluación (Challenge + Verification). Pérdida máxima diaria 5% y pérdida total 10%.'),
        ('Earn2Trade', 'earn2trade', '#06b6d4', 'Trader Career Path (TCP) / Gauntlet Mini. Drawdown EOD, escalado de capital y retiros vía Rise (Bahia).')
    `),
  ]);
}
