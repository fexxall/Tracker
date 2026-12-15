import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import {
  generateTokenHex,
  hashPassword,
  sha256Hex,
  timingSafeEqualStrings,
  verifyPassword,
} from "./crypto";
import { ensureSchemaReady } from "./schema";
import {
  applyConsistencyToName,
  isValidIsoDate,
  processIncomingEmail,
  todayIso,
  toNonNegativeNumber,
  toOptionalConsistency,
  VALID_TX_TYPES,
  type IncomingEmailPayload,
  type TransactionType,
} from "./lucid";

type AppEnv = {
  Bindings: Env;
  Variables: {
    username: string;
  };
};

const SESSION_COOKIE_NAME = "tracker_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || `firm-${Date.now()}`;
}

function parsePositiveId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? null;
}

async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    )
    .bind(key, value)
    .run();
}

async function createSession(db: D1Database, username: string): Promise<string> {
  const rawToken = generateTokenHex(32);
  const hashedId = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);

  await db
    .prepare("INSERT INTO sessions (id, username, expires_at) VALUES (?, ?, ?)")
    .bind(hashedId, username, expiresAt)
    .run();

  // Opportunistic cleanup of expired sessions
  await db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();

  return rawToken;
}

async function resolveSession(db: D1Database, rawToken: string | undefined): Promise<string | null> {
  if (!rawToken) return null;
  const hashedId = await sha256Hex(rawToken);
  const session = await db
    .prepare(
      "SELECT username FROM sessions WHERE id = ? AND expires_at > datetime('now')",
    )
    .bind(hashedId)
    .first<{ username: string }>();
  return session?.username ?? null;
}

function isHttpsRequest(request: Request): boolean {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

const app = new Hono<AppEnv>();

app.use("/api/*", async (c, next) => {
  const start = Date.now();
  await ensureSchemaReady(c.env.DB);
  await next();
  console.log(
    JSON.stringify({
      message: "api request",
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      durationMs: Date.now() - start,
    }),
  );
});

app.onError((error, c) => {
  const message = error instanceof Error ? error.message : "Error desconocido";
  console.error(
    JSON.stringify({
      message: "unhandled api error",
      error: message,
      path: new URL(c.req.url).pathname,
    }),
  );
  return c.json({ error: "Error interno del servidor" }, 500);
});

// ---------------- Auth ----------------

app.get("/api/auth/status", async (c) => {
  const [passwordHash, rawSession] = await Promise.all([
    getSetting(c.env.DB, "password_hash"),
    Promise.resolve(getCookie(c, SESSION_COOKIE_NAME)),
  ]);
  const initialized = Boolean(passwordHash);
  const username = initialized ? await resolveSession(c.env.DB, rawSession) : null;

  return c.json({
    initialized,
    authenticated: Boolean(username),
    username,
  });
});

app.post("/api/auth/setup", async (c) => {
  const existingHash = await getSetting(c.env.DB, "password_hash");
  if (existingHash) {
    return c.json({ error: "La cuenta ya está configurada. Inicia sesión." }, 400);
  }

  const body = await c.req.json<{ username?: string; password?: string }>().catch(() => null);
  const username = (body?.username ?? "").trim() || "fexxall";
  const password = body?.password ?? "";

  if (username.length < 2 || username.length > 40) {
    return c.json({ error: "El nombre de usuario debe tener entre 2 y 40 caracteres." }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: "La contraseña debe tener al menos 6 caracteres." }, 400);
  }

  const { hashHex, saltHex } = await hashPassword(password);
  const webhookToken = generateTokenHex(24);

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('owner_username', ?, datetime('now'))",
    ).bind(username),
    c.env.DB.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('password_hash', ?, datetime('now'))",
    ).bind(hashHex),
    c.env.DB.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('password_salt', ?, datetime('now'))",
    ).bind(saltHex),
    c.env.DB.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('webhook_token', ?, datetime('now'))",
    ).bind(webhookToken),
  ]);

  const rawToken = await createSession(c.env.DB, username);
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: isHttpsRequest(c.req.raw),
  });

  return c.json({ ok: true, username });
});

app.post("/api/auth/login", async (c) => {
  const body = await c.req.json<{ username?: string; password?: string }>().catch(() => null);
  const providedUser = (body?.username ?? "").trim();
  const providedPass = body?.password ?? "";

  const [storedUser, storedHash, storedSalt] = await Promise.all([
    getSetting(c.env.DB, "owner_username"),
    getSetting(c.env.DB, "password_hash"),
    getSetting(c.env.DB, "password_salt"),
  ]);

  if (!storedHash || !storedSalt || !storedUser) {
    return c.json({ error: "Primero configura tu contraseña inicial." }, 400);
  }

  const userOk = providedUser ? await timingSafeEqualStrings(providedUser.toLowerCase(), storedUser.toLowerCase()) : true;
  const passOk = await verifyPassword(providedPass, storedSalt, storedHash);

  if (!userOk || !passOk) {
    return c.json({ error: "Usuario o contraseña incorrectos." }, 401);
  }

  const rawToken = await createSession(c.env.DB, storedUser);
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: isHttpsRequest(c.req.raw),
  });

  return c.json({ ok: true, username: storedUser });
});

app.post("/api/auth/logout", async (c) => {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (rawToken) {
    const hashedId = await sha256Hex(rawToken);
    await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(hashedId).run();
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.json({ ok: true });
});

// ---------------- Gmail 24/7 Webhooks (Token Auth) ----------------

async function authorizeWebhook(db: D1Database, providedToken: string): Promise<boolean> {
  const storedToken = await getSetting(db, "webhook_token");
  return Boolean(storedToken && providedToken && (await timingSafeEqualStrings(providedToken, storedToken)));
}

app.post("/api/webhook/email", async (c) => {
  if (!(await authorizeWebhook(c.env.DB, c.req.header("X-Webhook-Token") ?? ""))) {
    return c.json({ error: "Token de webhook inválido." }, 401);
  }

  const body = await c.req.json<IncomingEmailPayload>().catch(() => null);
  if (!body) {
    return c.json({ error: "JSON inválido." }, 400);
  }

  try {
    const result = await processIncomingEmail(c.env.DB, body);
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error procesando email";
    return c.json({ error: message }, 400);
  }
});

app.post("/api/webhook/emails/batch", async (c) => {
  if (!(await authorizeWebhook(c.env.DB, c.req.header("X-Webhook-Token") ?? ""))) {
    return c.json({ error: "Token de webhook inválido." }, 401);
  }

  const body = await c.req.json<{ emails?: IncomingEmailPayload[] }>().catch(() => null);
  if (!body || !Array.isArray(body.emails)) {
    return c.json({ error: "Se requiere un array 'emails'." }, 400);
  }
  if (body.emails.length > 50) {
    return c.json({ error: "Máximo 50 emails por lote." }, 400);
  }

  // Sort chronologically if timestamps are present
  const sorted = [...body.emails].sort((a, b) => {
    const ka = (a.receivedAt || a.txDate || "").trim();
    const kb = (b.receivedAt || b.txDate || "").trim();
    return ka.localeCompare(kb);
  });

  const results = [];
  let processed = 0;
  let duplicates = 0;
  let ignored = 0;

  for (const item of sorted) {
    try {
      const res = await processIncomingEmail(c.env.DB, item);
      results.push(res);
      if (res.duplicate) duplicates += 1;
      else if (res.action === "ignored") ignored += 1;
      else processed += 1;
    } catch (err) {
      results.push({
        ok: false,
        duplicate: false,
        action: "error",
        eventType: "error",
        matchedFirm: null,
        summary: err instanceof Error ? err.message : "Error procesando item",
      });
    }
  }

  return c.json({
    ok: true,
    total: sorted.length,
    processed,
    duplicates,
    ignored,
    results,
  });
});

// ---------------- Protected Middleware ----------------

app.use("/api/*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (
    path.startsWith("/api/auth/") &&
    path !== "/api/auth/change-password"
  ) {
    return next();
  }
  if (path === "/api/webhook/email" || path === "/api/webhook/emails/batch") {
    return next();
  }

  const rawSession = getCookie(c, SESSION_COOKIE_NAME);
  const username = await resolveSession(c.env.DB, rawSession);
  if (!username) {
    return c.json({ error: "No autorizado" }, 401);
  }
  c.set("username", username);
  return next();
});

app.post("/api/auth/change-password", async (c) => {
  const body = await c.req
    .json<{ currentPassword?: string; newPassword?: string }>()
    .catch(() => null);
  const currentPassword = body?.currentPassword ?? "";
  const newPassword = body?.newPassword ?? "";

  if (newPassword.length < 6) {
    return c.json({ error: "La nueva contraseña debe tener al menos 6 caracteres." }, 400);
  }

  const [storedHash, storedSalt] = await Promise.all([
    getSetting(c.env.DB, "password_hash"),
    getSetting(c.env.DB, "password_salt"),
  ]);

  if (!storedHash || !storedSalt || !(await verifyPassword(currentPassword, storedSalt, storedHash))) {
    return c.json({ error: "La contraseña actual no es correcta." }, 401);
  }

  const { hashHex, saltHex } = await hashPassword(newPassword);
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('password_hash', ?, datetime('now'))",
    ).bind(hashHex),
    c.env.DB.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('password_salt', ?, datetime('now'))",
    ).bind(saltHex),
  ]);

  return c.json({ ok: true });
});

// ---------------- Bootstrap ----------------

app.get("/api/bootstrap", async (c) => {
  const [firmsRes, accountsRes, txRes, webhookToken, gmailStatsRow] = await Promise.all([
    c.env.DB.prepare("SELECT id, name, slug, color, rules_notes, created_at FROM firms ORDER BY id ASC").all(),
    c.env.DB.prepare(
      `SELECT id, firm_id, name, account_size, external_id, consistency_pct, phase, status,
              started_as_eval, ever_funded, opened_at, funded_at, closed_at, notes, created_at
       FROM accounts
       ORDER BY opened_at DESC, id DESC`,
    ).all(),
    c.env.DB.prepare(
      `SELECT id, firm_id, account_id, type, amount, tx_date, description,
              source, external_ref, pending_review, created_at
       FROM transactions
       ORDER BY tx_date DESC, id DESC`,
    ).all(),
    getSetting(c.env.DB, "webhook_token"),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS totalEvents, MAX(created_at) AS lastEventAt FROM email_events",
    ).first<{ totalEvents: number; lastEventAt: string | null }>(),
  ]);

  let finalWebhookToken = webhookToken;
  if (!finalWebhookToken) {
    finalWebhookToken = generateTokenHex(24);
    await setSetting(c.env.DB, "webhook_token", finalWebhookToken);
  }

  return c.json({
    firms: firmsRes.results ?? [],
    accounts: accountsRes.results ?? [],
    transactions: txRes.results ?? [],
    webhookToken: finalWebhookToken,
    gmailStats: {
      totalEvents: gmailStatsRow?.totalEvents ?? 0,
      lastEventAt: gmailStatsRow?.lastEventAt ?? null,
    },
  });
});

// ---------------- Firms ----------------

app.post("/api/firms", async (c) => {
  const body = await c.req
    .json<{ name?: string; color?: string; rules_notes?: string }>()
    .catch(() => null);
  const name = (body?.name ?? "").trim();
  const color = (body?.color ?? "#8b5cf6").trim() || "#8b5cf6";
  const rulesNotes = (body?.rules_notes ?? "").trim();

  if (!name) {
    return c.json({ error: "El nombre de la empresa es obligatorio." }, 400);
  }

  const slug = slugify(name);
  try {
    const res = await c.env.DB.prepare(
      "INSERT INTO firms (name, slug, color, rules_notes) VALUES (?, ?, ?, ?) RETURNING *",
    )
      .bind(name, slug, color, rulesNotes)
      .first();
    return c.json({ firm: res }, 201);
  } catch {
    return c.json({ error: "Ya existe una empresa con ese nombre." }, 409);
  }
});

app.put("/api/firms/:id", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const body = await c.req
    .json<{ name?: string; color?: string; rules_notes?: string }>()
    .catch(() => null);
  const name = (body?.name ?? "").trim();
  const color = (body?.color ?? "#8b5cf6").trim() || "#8b5cf6";
  const rulesNotes = body?.rules_notes ?? "";

  if (!name) {
    return c.json({ error: "El nombre de la empresa es obligatorio." }, 400);
  }

  try {
    const updated = await c.env.DB.prepare(
      "UPDATE firms SET name = ?, slug = ?, color = ?, rules_notes = ? WHERE id = ? RETURNING *",
    )
      .bind(name, slugify(name), color, rulesNotes, id)
      .first();
    if (!updated) return c.json({ error: "Empresa no encontrada." }, 404);
    return c.json({ firm: updated });
  } catch {
    return c.json({ error: "Ya existe otra empresa con ese nombre." }, 409);
  }
});

app.delete("/api/firms/:id", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const [accCount, txCount] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM accounts WHERE firm_id = ?")
      .bind(id)
      .first<{ count: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM transactions WHERE firm_id = ?")
      .bind(id)
      .first<{ count: number }>(),
  ]);

  if ((accCount?.count ?? 0) > 0 || (txCount?.count ?? 0) > 0) {
    return c.json(
      { error: "No puedes eliminar una empresa que ya tiene cuentas o movimientos asociados." },
      400,
    );
  }

  await c.env.DB.prepare("DELETE FROM firms WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

// ---------------- Accounts ----------------

app.post("/api/accounts", async (c) => {
  const body = await c.req
    .json<{
      firm_id?: number;
      name?: string;
      account_size?: number;
      external_id?: string;
      consistency_pct?: number | null;
      phase?: "evaluation" | "live";
      opened_at?: string;
      notes?: string;
      initial_cost?: number;
      cost_type?: TransactionType;
    }>()
    .catch(() => null);

  const firmId = Number(body?.firm_id);
  const consistencyPct = toOptionalConsistency(body?.consistency_pct);
  const rawName = (body?.name ?? "").trim();
  const name = consistencyPct !== null ? applyConsistencyToName(rawName, consistencyPct) : rawName;
  const phase = body?.phase === "live" ? "live" : "evaluation";
  const accountSize = toNonNegativeNumber(body?.account_size ?? 0) ?? 0;
  const initialCost = toNonNegativeNumber(body?.initial_cost ?? 0) ?? 0;
  const openedAt = isValidIsoDate(body?.opened_at) ? body.opened_at : todayIso();
  const externalId = (body?.external_id ?? "").trim();
  const notes = (body?.notes ?? "").trim();

  if (!Number.isInteger(firmId) || firmId <= 0 || !name) {
    return c.json({ error: "Empresa y nombre de cuenta son obligatorios." }, 400);
  }

  const startedAsEval = phase === "evaluation" ? 1 : 0;
  const everFunded = phase === "live" ? 1 : 0;
  const fundedAt = phase === "live" ? openedAt : null;

  const account = await c.env.DB.prepare(
    `INSERT INTO accounts
      (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, funded_at, notes)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
     RETURNING *`,
  )
    .bind(firmId, name, accountSize, externalId, consistencyPct, phase, startedAsEval, everFunded, openedAt, fundedAt, notes)
    .first<{ id: number }>();

  if (!account) {
    return c.json({ error: "No se pudo crear la cuenta." }, 500);
  }

  let transaction = null;
  if (initialCost > 0) {
    const requestedType = body?.cost_type;
    const txType: TransactionType =
      requestedType && VALID_TX_TYPES.has(requestedType)
        ? requestedType
        : phase === "evaluation"
          ? "evaluation"
          : "activation";
    transaction = await c.env.DB.prepare(
      `INSERT INTO transactions (firm_id, account_id, type, amount, tx_date, description, source, pending_review)
       VALUES (?, ?, ?, ?, ?, ?, 'manual', 0)
       RETURNING *`,
    )
      .bind(firmId, account.id, txType, initialCost, openedAt, `Compra inicial · ${name}`)
      .first();
  }

  return c.json({ account, transaction }, 201);
});

app.put("/api/accounts/:id", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const existing = await c.env.DB.prepare("SELECT * FROM accounts WHERE id = ?")
    .bind(id)
    .first<{
      ever_funded: number;
      funded_at: string | null;
      closed_at: string | null;
      consistency_pct: number | null;
    }>();
  if (!existing) return c.json({ error: "Cuenta no encontrada." }, 404);

  const body = await c.req
    .json<{
      firm_id?: number;
      name?: string;
      account_size?: number;
      external_id?: string;
      consistency_pct?: number | null;
      phase?: "evaluation" | "live";
      status?: "active" | "suspended";
      opened_at?: string;
      funded_at?: string | null;
      notes?: string;
    }>()
    .catch(() => null);

  const firmId = Number(body?.firm_id);
  const name = (body?.name ?? "").trim();
  if (!Number.isInteger(firmId) || firmId <= 0 || !name) {
    return c.json({ error: "Empresa y nombre son obligatorios." }, 400);
  }

  const hasConsistencyField = body !== null && Object.prototype.hasOwnProperty.call(body, "consistency_pct");
  const consistencyPct = hasConsistencyField
    ? toOptionalConsistency(body?.consistency_pct)
    : existing.consistency_pct ?? null;
  const phase = body?.phase === "live" ? "live" : "evaluation";
  const status = body?.status === "suspended" ? "suspended" : "active";
  const accountSize = toNonNegativeNumber(body?.account_size ?? 0) ?? 0;
  const openedAt = isValidIsoDate(body?.opened_at) ? body.opened_at : todayIso();
  const everFunded = phase === "live" ? 1 : existing.ever_funded;
  const fundedAt = isValidIsoDate(body?.funded_at)
    ? body.funded_at
    : phase === "live"
      ? existing.funded_at ?? todayIso()
      : existing.funded_at;
  const closedAt = status === "suspended" ? existing.closed_at ?? todayIso() : null;

  const updated = await c.env.DB.prepare(
    `UPDATE accounts
     SET firm_id = ?, name = ?, account_size = ?, external_id = ?, consistency_pct = ?, phase = ?, status = ?,
         ever_funded = ?, opened_at = ?, funded_at = ?, closed_at = ?, notes = ?
     WHERE id = ?
     RETURNING *`,
  )
    .bind(
      firmId,
      name,
      accountSize,
      (body?.external_id ?? "").trim(),
      consistencyPct,
      phase,
      status,
      everFunded,
      openedAt,
      fundedAt,
      closedAt,
      (body?.notes ?? "").trim(),
      id,
    )
    .first();

  return c.json({ account: updated });
});

app.delete("/api/accounts/:id", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM transactions WHERE account_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

app.post("/api/accounts/:id/reset", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const account = await c.env.DB.prepare(
    "SELECT id, firm_id, name, account_size, consistency_pct, notes FROM accounts WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: number;
      firm_id: number;
      name: string;
      account_size: number;
      consistency_pct: number | null;
      notes: string;
    }>();
  if (!account) return c.json({ error: "Cuenta no encontrada." }, 404);

  const body = await c.req
    .json<{ amount?: number; tx_date?: string; description?: string; new_external_id?: string }>()
    .catch(() => null);
  const amount = toNonNegativeNumber(body?.amount);
  if (amount === null) return c.json({ error: "Importe inválido." }, 400);
  const txDate = isValidIsoDate(body?.tx_date) ? body.tx_date : todayIso();
  const description = (body?.description ?? "").trim() || `Reset de evaluación · ${account.name}`;
  const newExternalId = (body?.new_external_id ?? "").trim().toUpperCase();
  const baseName = applyConsistencyToName(
    account.name.replace(/\s*·\s*#[A-Za-z0-9]+$/, "").trim(),
    account.consistency_pct ?? null,
  );
  const newName = newExternalId ? `${baseName} · #${newExternalId.slice(-4)}` : `${baseName} (Reset)`;
  const prevNotes = account.notes ? `${account.notes} | Reseteada (${txDate})` : `Reseteada (${txDate})`;

  const previousAccount = await c.env.DB.prepare(
    "UPDATE accounts SET status = 'suspended', closed_at = COALESCE(closed_at, ?), notes = ? WHERE id = ? RETURNING *",
  )
    .bind(txDate, prevNotes, id)
    .first();

  const newAccount = await c.env.DB.prepare(
    `INSERT INTO accounts
      (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, notes)
     VALUES (?, ?, ?, ?, ?, 'evaluation', 'active', 1, 0, ?, ?)
     RETURNING *`,
  )
    .bind(
      account.firm_id,
      newName,
      account.account_size,
      newExternalId,
      account.consistency_pct ?? null,
      txDate,
      `Reset de ${account.name}`,
    )
    .first<{ id: number }>();

  let tx = null;
  if (amount > 0 && newAccount?.id) {
    tx = await c.env.DB.prepare(
      `INSERT INTO transactions (firm_id, account_id, type, amount, tx_date, description, source, pending_review)
       VALUES (?, ?, 'reset', ?, ?, ?, 'manual', 0)
       RETURNING *`,
    )
      .bind(account.firm_id, newAccount.id, amount, txDate, description)
      .first();
  }

  return c.json({ account: newAccount, previousAccount, transaction: tx });
});

app.post("/api/accounts/:id/activate", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const account = await c.env.DB.prepare("SELECT id, firm_id, name FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ id: number; firm_id: number; name: string }>();
  if (!account) return c.json({ error: "Cuenta no encontrada." }, 404);

  const body = await c.req
    .json<{ amount?: number; tx_date?: string; description?: string }>()
    .catch(() => null);
  const amount = toNonNegativeNumber(body?.amount ?? 0) ?? 0;
  const txDate = isValidIsoDate(body?.tx_date) ? body.tx_date : todayIso();
  const description = (body?.description ?? "").trim() || `Activación cuenta Live · ${account.name}`;

  const updatedAcc = await c.env.DB.prepare(
    `UPDATE accounts
     SET phase = 'live', ever_funded = 1, status = 'active', funded_at = ?, closed_at = NULL
     WHERE id = ?
     RETURNING *`,
  )
    .bind(txDate, id)
    .first();

  let tx = null;
  if (amount > 0) {
    tx = await c.env.DB.prepare(
      `INSERT INTO transactions (firm_id, account_id, type, amount, tx_date, description, source, pending_review)
       VALUES (?, ?, 'activation', ?, ?, ?, 'manual', 0)
       RETURNING *`,
    )
      .bind(account.firm_id, account.id, amount, txDate, description)
      .first();
  }

  return c.json({ account: updatedAcc, transaction: tx });
});

app.post("/api/accounts/:id/payout", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const account = await c.env.DB.prepare("SELECT id, firm_id, name FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ id: number; firm_id: number; name: string }>();
  if (!account) return c.json({ error: "Cuenta no encontrada." }, 404);

  const body = await c.req
    .json<{ amount?: number; tx_date?: string; description?: string }>()
    .catch(() => null);
  const amount = toNonNegativeNumber(body?.amount);
  if (amount === null || amount <= 0) {
    return c.json({ error: "El importe del retiro debe ser mayor que 0." }, 400);
  }
  const txDate = isValidIsoDate(body?.tx_date) ? body.tx_date : todayIso();
  const description = (body?.description ?? "").trim() || `Retiro de beneficios · ${account.name}`;

  const tx = await c.env.DB.prepare(
    `INSERT INTO transactions (firm_id, account_id, type, amount, tx_date, description, source, pending_review)
     VALUES (?, ?, 'payout', ?, ?, ?, 'manual', 0)
     RETURNING *`,
  )
    .bind(account.firm_id, account.id, amount, txDate, description)
    .first();

  return c.json({ transaction: tx }, 201);
});

app.post("/api/accounts/:id/toggle-status", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const existing = await c.env.DB.prepare("SELECT status FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ status: "active" | "suspended" }>();
  if (!existing) return c.json({ error: "Cuenta no encontrada." }, 404);

  const nextStatus = existing.status === "active" ? "suspended" : "active";
  const closedAt = nextStatus === "suspended" ? todayIso() : null;

  const updated = await c.env.DB.prepare(
    "UPDATE accounts SET status = ?, closed_at = ? WHERE id = ? RETURNING *",
  )
    .bind(nextStatus, closedAt, id)
    .first();

  return c.json({ account: updated });
});

// ---------------- Transactions ----------------

app.post("/api/transactions", async (c) => {
  const body = await c.req
    .json<{
      firm_id?: number | null;
      account_id?: number | null;
      type?: TransactionType;
      amount?: number;
      tx_date?: string;
      description?: string;
    }>()
    .catch(() => null);

  const txType = body?.type;
  const amount = toNonNegativeNumber(body?.amount);
  if (!txType || !VALID_TX_TYPES.has(txType) || amount === null) {
    return c.json({ error: "Tipo o importe inválido." }, 400);
  }

  let firmId = body?.firm_id ? Number(body.firm_id) : null;
  const accountId = body?.account_id ? Number(body.account_id) : null;
  if (accountId && !firmId) {
    const acc = await c.env.DB.prepare("SELECT firm_id FROM accounts WHERE id = ?")
      .bind(accountId)
      .first<{ firm_id: number }>();
    firmId = acc?.firm_id ?? null;
  }

  const txDate = isValidIsoDate(body?.tx_date) ? body.tx_date : todayIso();
  const description = (body?.description ?? "").trim();

  const tx = await c.env.DB.prepare(
    `INSERT INTO transactions (firm_id, account_id, type, amount, tx_date, description, source, pending_review)
     VALUES (?, ?, ?, ?, ?, ?, 'manual', 0)
     RETURNING *`,
  )
    .bind(firmId, accountId, txType, amount, txDate, description)
    .first();

  return c.json({ transaction: tx }, 201);
});

app.put("/api/transactions/:id", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  const body = await c.req
    .json<{
      firm_id?: number | null;
      account_id?: number | null;
      type?: TransactionType;
      amount?: number;
      tx_date?: string;
      description?: string;
      pending_review?: number;
    }>()
    .catch(() => null);

  const txType = body?.type;
  const amount = toNonNegativeNumber(body?.amount);
  if (!txType || !VALID_TX_TYPES.has(txType) || amount === null) {
    return c.json({ error: "Tipo o importe inválido." }, 400);
  }

  let firmId = body?.firm_id ? Number(body.firm_id) : null;
  const accountId = body?.account_id ? Number(body.account_id) : null;
  if (accountId && !firmId) {
    const acc = await c.env.DB.prepare("SELECT firm_id FROM accounts WHERE id = ?")
      .bind(accountId)
      .first<{ firm_id: number }>();
    firmId = acc?.firm_id ?? null;
  }

  const txDate = isValidIsoDate(body?.tx_date) ? body.tx_date : todayIso();
  const description = (body?.description ?? "").trim();
  const pendingReview = body?.pending_review === 1 ? 1 : 0;

  const updated = await c.env.DB.prepare(
    `UPDATE transactions
     SET firm_id = ?, account_id = ?, type = ?, amount = ?, tx_date = ?, description = ?, pending_review = ?
     WHERE id = ?
     RETURNING *`,
  )
    .bind(firmId, accountId, txType, amount, txDate, description, pendingReview, id)
    .first();

  if (!updated) return c.json({ error: "Movimiento no encontrado." }, 404);
  return c.json({ transaction: updated });
});

app.delete("/api/transactions/:id", async (c) => {
  const id = parsePositiveId(c.req.param("id"));
  if (!id) return c.json({ error: "ID inválido." }, 400);

  await c.env.DB.prepare("DELETE FROM transactions WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

app.post("/api/transactions/import-csv", async (c) => {
  const body = await c.req
    .json<{
      rows?: Array<{
        tx_date?: string;
        type?: string;
        amount?: number | string;
        firm_name?: string;
        account_name?: string;
        description?: string;
      }>;
    }>()
    .catch(() => null);

  const rows = body?.rows ?? [];
  if (!Array.isArray(rows) || rows.length === 0) {
    return c.json({ error: "No hay filas válidas para importar." }, 400);
  }

  const [firmsRes, accountsRes] = await Promise.all([
    c.env.DB.prepare("SELECT id, name, slug FROM firms").all<{ id: number; name: string; slug: string }>(),
    c.env.DB.prepare("SELECT id, firm_id, name FROM accounts").all<{ id: number; firm_id: number; name: string }>(),
  ]);
  const firms = firmsRes.results ?? [];
  const accounts = accountsRes.results ?? [];

  const statements: D1PreparedStatement[] = [];
  for (const row of rows.slice(0, 500)) {
    const amount = toNonNegativeNumber(row.amount);
    if (amount === null) continue;
    const rawType = (row.type ?? "evaluation").toLowerCase().trim() as TransactionType;
    const txType: TransactionType = VALID_TX_TYPES.has(rawType) ? rawType : "evaluation";
    const txDate = isValidIsoDate(row.tx_date) ? row.tx_date : todayIso();
    const firmName = (row.firm_name ?? "").trim().toLowerCase();
    const accountName = (row.account_name ?? "").trim().toLowerCase();

    const matchedAcc = accountName
      ? accounts.find((a) => a.name.toLowerCase() === accountName)
      : undefined;
    const matchedFirm = matchedAcc
      ? firms.find((f) => f.id === matchedAcc.firm_id)
      : firmName
        ? firms.find((f) => f.name.toLowerCase() === firmName || f.slug === firmName)
        : undefined;

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO transactions (firm_id, account_id, type, amount, tx_date, description, source, pending_review)
         VALUES (?, ?, ?, ?, ?, ?, 'csv', 0)`,
      ).bind(
        matchedFirm?.id ?? null,
        matchedAcc?.id ?? null,
        txType,
        amount,
        txDate,
        (row.description ?? "").trim() || "Importado CSV",
      ),
    );
  }

  if (statements.length === 0) {
    return c.json({ error: "Ninguna fila contenía un importe válido." }, 400);
  }

  await c.env.DB.batch(statements);
  return c.json({ ok: true, imported: statements.length });
});

app.post("/api/settings/regenerate-webhook", async (c) => {
  const token = generateTokenHex(24);
  await setSetting(c.env.DB, "webhook_token", token);
  return c.json({ webhookToken: token });
});

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
