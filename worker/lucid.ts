export type TransactionType = "evaluation" | "reset" | "activation" | "payout" | "fee" | "refund";

export const VALID_TX_TYPES = new Set<TransactionType>([
  "evaluation",
  "reset",
  "activation",
  "payout",
  "fee",
  "refund",
]);

export interface IncomingEmailPayload {
  messageId?: string;
  from?: string;
  subject?: string;
  body?: string;
  txDate?: string;
  receivedAt?: string;
  firmName?: string;
  type?: string;
  amount?: number | string;
  description?: string;
  autoConfirm?: boolean;
}

export type LucidEventType =
  | "lucid_order_processing"
  | "lucid_account_ready"
  | "lucid_funded_activated"
  | "lucid_account_disabled"
  | "lucid_payout_approved"
  | "lucid_payout_sent"
  | "lucid_ignored";

export type ParsedLucidEmail =
  | {
      kind: "lucid_order_processing";
      orderNumber: string;
      orderDate: string;
      productName: string;
      quantity: number;
      totalAmount: number;
      productIds: string;
      txType: TransactionType;
      accountSize: number;
    }
  | {
      kind: "lucid_account_ready";
      accountIds: string[];
      txDate: string;
    }
  | {
      kind: "lucid_funded_activated";
      accountIds: string[];
      txDate: string;
    }
  | {
      kind: "lucid_account_disabled";
      accountIds: string[];
      breachRule: string;
      txDate: string;
    }
  | {
      kind: "lucid_payout_approved";
      approvedAmount: number;
      approvalDate: string;
      accountIds: string[];
    }
  | {
      kind: "lucid_payout_sent";
      paymentAmount: number;
      processedDate: string;
    }
  | {
      kind: "lucid_ignored";
      txDate: string;
    };

export interface LucidAccountIdInfo {
  externalId: string;
  planName: string;
  phase: "evaluation" | "live";
  accountSize: number;
  suffix: string;
}

export interface EmailProcessResult {
  ok: boolean;
  duplicate: boolean;
  action: string;
  eventType: string;
  matchedFirm: string | null;
  inserted?: boolean;
  pendingReview?: boolean;
  accountId?: number | null;
  transactionId?: number | null;
  summary?: string;
}

const MONTHS_MAP: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

const LUCID_PLAN_MAP: Record<string, string> = {
  F: "LucidFlex",
  P: "LucidPro",
  B: "LucidBlack",
  D: "LucidDirect",
};

const LUCID_SIZE_PREFIX_MAP: Record<string, number> = {
  "025": 25000,
  "050": 50000,
  "075": 75000,
  "100": 100000,
  "150": 150000,
  "200": 200000,
  "250": 250000,
  "300": 300000,
};

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function toNonNegativeNumber(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function toOptionalConsistency(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  return rounded >= 1 && rounded <= 100 ? rounded : null;
}

export function cleanLucidProductName(productName: string, accountSize = 0): string {
  const cleaned = productName
    .replace(/\b(?:TDV\/NT|NT_TDV|NT\/TDV|TDV_NT)\b/gi, "")
    .replace(/\b(25|50|75|100|150|200|250|300)k\b/gi, "$1K")
    .replace(/\s+/g, " ")
    .replace(/[\s·-]+$/g, "")
    .replace(/^[\s·-]+/g, "")
    .trim();
  if (cleaned) return cleaned;
  const sizeLabel = formatSizeShort(accountSize);
  return sizeLabel ? `Lucid ${sizeLabel}` : "Lucid";
}

export function applyConsistencyToName(name: string, consistencyPct: number | null): string {
  const withoutPct = name
    .replace(/\s*·\s*\d{1,3}%(?=\s|$|·)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const suffixMatch = withoutPct.match(/^(.*?)\s*(?:·\s*(#[A-Za-z0-9]+))$/);
  const base = (suffixMatch ? suffixMatch[1] : withoutPct).trim();
  const suffix = suffixMatch ? ` · ${suffixMatch[2]}` : "";
  if (consistencyPct !== null) {
    return `${base} · ${consistencyPct}%${suffix}`.trim();
  }
  return `${base}${suffix}`.trim();
}

export function isLucidSender(from: string): boolean {
  return /@lucidtrading\.com\b/i.test(from);
}

export function parseUsdAmount(raw: string | undefined | null): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.]/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
}

export function parseDateToIso(raw: string | undefined | null, fallbackIso: string): string {
  if (!raw) return fallbackIso;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const isoPrefix = s.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoPrefix) return isoPrefix[1];

  const slashMatch = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (slashMatch) {
    const month = slashMatch[1].padStart(2, "0");
    const day = slashMatch[2].padStart(2, "0");
    const year = slashMatch[3];
    if (Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31) {
      return `${year}-${month}-${day}`;
    }
  }

  const wordMatch = s.match(/\b([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\b/);
  if (wordMatch) {
    const month = MONTHS_MAP[wordMatch[1].toLowerCase()];
    if (month) {
      return `${wordMatch[3]}-${month}-${wordMatch[2].padStart(2, "0")}`;
    }
  }

  return fallbackIso;
}

export function parseSizeFromText(text: string): number {
  const m = text.match(/\b(25|50|75|100|150|200|250|300)\s*k\b/i);
  return m ? Number(m[1]) * 1000 : 0;
}

export function formatSizeShort(accountSize: number): string {
  return accountSize > 0 ? `${Math.round(accountSize / 1000)}K` : "";
}

export function parseLucidAccountIdInfo(extId: string): LucidAccountIdInfo {
  const normalized = extId.trim().toUpperCase();
  const planChar = normalized.charAt(1);
  const phaseChar = normalized.charAt(2);
  const sizeDigits = normalized.slice(3, 6);

  return {
    externalId: normalized,
    planName: LUCID_PLAN_MAP[planChar] ?? "Lucid",
    phase: phaseChar === "F" ? "live" : "evaluation",
    accountSize: LUCID_SIZE_PREFIX_MAP[sizeDigits] ?? 0,
    suffix: normalized.slice(-4),
  };
}

function extractLucidIds(text: string): string[] {
  const matches = text.match(/\bL[A-Z]{2}\d{8,18}\b/gi) ?? [];
  const unique: string[] = [];
  for (const m of matches) {
    const upper = m.toUpperCase();
    if (!unique.includes(upper)) unique.push(upper);
  }
  return unique;
}

function buildAccountDisplayName(
  info: LucidAccountIdInfo,
  fallbackSize = 0,
  consistencyPct: number | null = 40,
): string {
  const effectiveSize = info.accountSize || fallbackSize;
  const sizeLabel = formatSizeShort(effectiveSize);
  const base = [info.planName, sizeLabel].filter(Boolean).join(" ");
  return applyConsistencyToName(`${base} · #${info.suffix}`, consistencyPct);
}

function appendNote(existing: string, addition: string): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return existing.trim();
  const cleanExisting = existing.trim();
  if (!cleanExisting) return cleanAdd;
  if (cleanExisting.includes(cleanAdd)) return cleanExisting;
  return `${cleanExisting} | ${cleanAdd}`;
}

function removeWaitingNote(existing: string): string {
  return existing
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/esperando account id/i.test(part))
    .join(" | ");
}

function extractOrderLineItem(body: string): { productName: string; quantity: number } {
  const sectionMatch = body.match(
    /Product[\s\S]*?Price\s*([\s\S]*?)(?:\bSubtotal:|No-DLL|\bPayment method:|\bTotal:)/i,
  );
  if (!sectionMatch) {
    return { productName: "Lucid Trading", quantity: 1 };
  }

  const lines = sectionMatch[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { productName: "Lucid Trading", quantity: 1 };
  }

  // Case A: Single-line row "LucidFlex Reset 25K TDV/NT   1   $55.00"
  const inlineMatch = lines[0].match(/^(.+?)\s+(\d{1,2})\s+\$?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?$/);
  if (inlineMatch) {
    const qty = Math.min(20, Math.max(1, Number(inlineMatch[2]) || 1));
    return { productName: inlineMatch[1].trim(), quantity: qty };
  }

  // Case B: Multi-line table cells from Gmail getPlainBody()
  let quantity = 1;
  for (let i = 1; i < lines.length; i += 1) {
    if (/^\d{1,2}$/.test(lines[i])) {
      quantity = Math.min(20, Math.max(1, Number(lines[i]) || 1));
      break;
    }
  }

  return { productName: lines[0], quantity };
}

export function parseLucidEmail(input: {
  subject: string;
  body: string;
  txDate?: string;
}): ParsedLucidEmail {
  const subject = (input.subject ?? "").trim();
  const body = (input.body ?? "").trim();
  const fallbackDate = isValidIsoDate(input.txDate) ? input.txDate : todayIso();

  // 1) Order Processing (Evaluation purchase / Reset / Activation)
  if (/order\s+processing/i.test(subject) || (/order\s+details/i.test(body) && /order\s+number:/i.test(body))) {
    const orderNumber = body.match(/Order\s+number:\s*([A-Z0-9-]+)/i)?.[1]?.trim() ?? "";
    const rawOrderDate = body.match(
      /Order\s+date:\s*([A-Za-z]+\s+\d{1,2},\s*\d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})/i,
    )?.[1];
    const orderDate = parseDateToIso(rawOrderDate, fallbackDate);

    // Explicitly avoid matching "Subtotal:" by requiring a non-letter before "Total:"
    const totalMatch =
      body.match(/(?:^|[^a-zA-Z])Total:\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ??
      body.match(/Subtotal:\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    const totalAmount = parseUsdAmount(totalMatch?.[1]);

    const { productName, quantity } = extractOrderLineItem(body);
    const productIds = body.match(/Product\s+ID\(s\):\s*([0-9,\s-]+)/i)?.[1]?.trim() ?? "";

    let txType: TransactionType = "evaluation";
    if (/\breset\b/i.test(productName)) txType = "reset";
    else if (/\bactivation\b|\bactivate\b/i.test(productName)) txType = "activation";
    else if (/\brefund\b/i.test(productName)) txType = "refund";

    return {
      kind: "lucid_order_processing",
      orderNumber,
      orderDate,
      productName,
      quantity,
      totalAmount,
      productIds,
      txType,
      accountSize: parseSizeFromText(productName),
    };
  }

  // 2) Trading Account Ready (Evaluation Account ID assigned; intentionally ignores Login/Password)
  if (
    /trading\s+account\s+ready/i.test(subject) ||
    (/your\s+account\s+has\s+been\s+successfully\s+activated/i.test(body) && /Account\s+ID/i.test(body))
  ) {
    const safeSlice = body.split(/Your\s+credentials|Important\s*[—\-]/i)[0] ?? body;
    const detailsSlice = safeSlice.match(/Account\s+details[\s\S]*/i)?.[0] ?? safeSlice;
    const accountIds = extractLucidIds(detailsSlice);
    return {
      kind: "lucid_account_ready",
      accountIds,
      txDate: fallbackDate,
    };
  }

  // 3) Funded Account Activation Complete (Passed Evaluation -> Live; intentionally ignores Login/Password)
  if (
    /funded\s+account\s+activation/i.test(subject) ||
    /evaluation\s+passed|your\s+funded\s+account\s+is\s+active/i.test(body)
  ) {
    const safeSlice = body.split(/CREDENTIALS|Same\s+as\s+your\s+Evaluation/i)[0] ?? body;
    const detailsSlice = safeSlice.match(/ACCOUNT\s+ID\(S\)[\s\S]*|ACCOUNT\s+DETAILS[\s\S]*/i)?.[0] ?? safeSlice;
    const accountIds = extractLucidIds(detailsSlice);
    return {
      kind: "lucid_funded_activated",
      accountIds,
      txDate: fallbackDate,
    };
  }

  // 4) Your Funded Account Has Been Disabled (or general Account Disabled / Rule Breach)
  if (
    /account\s+has\s+been\s+disabled/i.test(subject) ||
    /funded\s+account\s+disabled|account\(s\)\s+breached/i.test(body)
  ) {
    const breachRule =
      body.match(/Breach\s+rule:\s*([^\r\n]+)/i)?.[1]?.trim() ??
      body.match(/Rule\s+Breach\s*[—\-:]\s*([^\r\n]+)/i)?.[1]?.trim() ??
      "Rule Breach";
    const breachedSlice = body.match(/Account\(s\)\s+breached[\s\S]*/i)?.[0] ?? body;
    const accountIds = extractLucidIds(breachedSlice);
    return {
      kind: "lucid_account_disabled",
      accountIds,
      breachRule,
      txDate: fallbackDate,
    };
  }

  // 5) Payout Approved (Gross amount + Account ID; stored in payout_approvals for matching)
  if (/payout\s+approved/i.test(subject) || /amount\s+approved/i.test(body)) {
    const amtMatch = body.match(/Amount\s+Approved[\s:\r\n]*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    const dateMatch = body.match(/Approval\s+Date[\s:\r\n]*([^\r\n]+)/i);
    const accSlice = body.match(/Accounts?\s+Approved[\s\S]*/i)?.[0] ?? body;

    return {
      kind: "lucid_payout_approved",
      approvedAmount: parseUsdAmount(amtMatch?.[1]),
      approvalDate: parseDateToIso(dateMatch?.[1], fallbackDate),
      accountIds: extractLucidIds(accSlice),
    };
  }

  // 6) Payout Sent! (Net payout actually received)
  if (/payout\s+sent/i.test(subject) || /payment\s+sent|payment\s+amount/i.test(body)) {
    const amtMatch = body.match(/Payment\s+Amount[\s:\r\n]*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    const dateMatch = body.match(/Date\s+Processed[\s:\r\n]*([^\r\n]+)/i);

    return {
      kind: "lucid_payout_sent",
      paymentAmount: parseUsdAmount(amtMatch?.[1]),
      processedDate: parseDateToIso(dateMatch?.[1], fallbackDate),
    };
  }

  return {
    kind: "lucid_ignored",
    txDate: fallbackDate,
  };
}

function splitAmountCents(totalAmount: number, count: number): number[] {
  if (count <= 1) return [Math.round(totalAmount * 100) / 100];
  const totalCents = Math.round(totalAmount * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push((baseCents + (i < remainder ? 1 : 0)) / 100);
  }
  return out;
}

async function resolveFirm(
  db: D1Database,
  slug: string,
  name: string,
  color = "#8b5cf6",
): Promise<number> {
  const firstWord = name.toLowerCase().split(" ")[0];
  const existing = await db
    .prepare("SELECT id FROM firms WHERE slug = ? OR lower(name) LIKE ? LIMIT 1")
    .bind(slug, `%${firstWord}%`)
    .first<{ id: number }>();
  if (existing?.id) return existing.id;

  const created = await db
    .prepare(
      `INSERT INTO firms (name, slug, color, rules_notes)
       VALUES (?, ?, ?, '')
       RETURNING id`,
    )
    .bind(name, slug, color)
    .first<{ id: number }>();
  if (!created?.id) throw new Error(`No se pudo resolver la empresa ${name}`);
  return created.id;
}

async function resolveLucidFirmId(db: D1Database): Promise<number> {
  return resolveFirm(db, "lucid-trading", "Lucid Trading", "#8b5cf6");
}

function findMatchingApprovalSubset<
  T extends { approved_amount: number },
>(rows: T[], targetPayment: number): T[] | null {
  let bestSubset: T[] | null = null;
  let bestRatioDiff = Infinity;

  function search(startIdx: number, chosen: T[], sumApproved: number) {
    if (chosen.length >= 2) {
      if (sumApproved >= targetPayment - 0.01 && targetPayment >= sumApproved * 0.7) {
        const ratio = sumApproved > 0 ? targetPayment / sumApproved : 0;
        const diff = Math.abs(ratio - 0.9);
        if (diff < bestRatioDiff) {
          bestRatioDiff = diff;
          bestSubset = [...chosen];
        }
      }
      if (chosen.length >= 5) return;
    }
    for (let i = startIdx; i < rows.length; i += 1) {
      chosen.push(rows[i]);
      search(i + 1, chosen, sumApproved + rows[i].approved_amount);
      chosen.pop();
    }
  }

  search(0, [], 0);
  return bestSubset;
}

async function findSingleActiveAccount(
  db: D1Database,
  firmId: number,
  phase: "evaluation" | "live" | null,
  accountSize: number,
): Promise<{ id: number; name: string } | null> {
  const conditions = ["firm_id = ?", "status = 'active'"];
  const params: unknown[] = [firmId];

  if (phase) {
    conditions.push("phase = ?");
    params.push(phase);
  }
  if (accountSize > 0) {
    conditions.push("account_size = ?");
    params.push(accountSize);
  }

  const rows = await db
    .prepare(`SELECT id, name FROM accounts WHERE ${conditions.join(" AND ")} ORDER BY id DESC LIMIT 2`)
    .bind(...params)
    .all<{ id: number; name: string }>();

  const matches = rows.results ?? [];
  return matches.length === 1 ? matches[0] : null;
}

async function recordEmailEvent(
  db: D1Database,
  args: {
    messageId: string;
    sender: string;
    subject: string;
    eventType: string;
    txDate: string;
    receivedAt: string;
    firmId: number | null;
    accountId: number | null;
    transactionId: number | null;
    summary: string;
  },
): Promise<void> {
  if (!args.messageId) return;
  await db
    .prepare(
      `INSERT OR IGNORE INTO email_events
        (message_id, sender, subject, event_type, tx_date, received_at, firm_id, account_id, transaction_id, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      args.messageId,
      args.sender,
      args.subject,
      args.eventType,
      args.txDate,
      args.receivedAt,
      args.firmId,
      args.accountId,
      args.transactionId,
      args.summary,
    )
    .run();
}

async function processLucidEmailEvent(
  db: D1Database,
  payload: IncomingEmailPayload,
  messageId: string,
): Promise<EmailProcessResult> {
  const sender = (payload.from ?? "").trim();
  const subject = (payload.subject ?? "").trim();
  const body = (payload.body ?? "").trim();
  const receivedAt = (payload.receivedAt ?? "").trim();
  const fallbackDate = isValidIsoDate(payload.txDate) ? payload.txDate : todayIso();
  const parsed = parseLucidEmail({ subject, body, txDate: fallbackDate });
  const lucidFirmId = await resolveLucidFirmId(db);

  let eventAccountId: number | null = null;
  let eventTransactionId: number | null = null;
  let action = parsed.kind as string;
  let summary = "";

  if (parsed.kind === "lucid_order_processing") {
    const { orderNumber, orderDate, productName, quantity, totalAmount, productIds, txType, accountSize } = parsed;
    const baseDescParts = [
      productName,
      orderNumber ? `Pedido #${orderNumber}` : "",
      productIds ? `PID ${productIds}` : "",
    ].filter(Boolean);

    if (txType === "evaluation" || txType === "reset") {
      if (txType === "reset") {
        const prevActive = await findSingleActiveAccount(db, lucidFirmId, "evaluation", accountSize);
        if (prevActive?.id) {
          const existingPrev = await db
            .prepare("SELECT notes FROM accounts WHERE id = ?")
            .bind(prevActive.id)
            .first<{ notes: string }>();
          await db
            .prepare(
              `UPDATE accounts
               SET status = 'suspended',
                   closed_at = COALESCE(closed_at, ?),
                   notes = ?
               WHERE id = ?`,
            )
            .bind(orderDate, appendNote(existingPrev?.notes ?? "", `Reseteada (${orderDate})`), prevActive.id)
            .run();
        }
      }

      const unitAmounts = splitAmountCents(totalAmount, quantity);
      for (let i = 0; i < unitAmounts.length; i += 1) {
        const unitAmount = unitAmounts[i];
        const unitExtRef = messageId
          ? unitAmounts.length === 1
            ? `gmail:${messageId}`
            : `gmail:${messageId}:${i + 1}`
          : null;

        // If an account was already created from Trading Account Ready without an evaluation/reset tx yet, pair it
        const waitingAcc = await db
          .prepare(
            `SELECT a.id, a.name
             FROM accounts a
             WHERE a.firm_id = ?
               AND a.started_as_eval = 1
               AND (? = 0 OR a.account_size = ? OR a.account_size = 0)
               AND abs(julianday(a.opened_at) - julianday(?)) <= 5
               AND NOT EXISTS (
                 SELECT 1 FROM transactions t WHERE t.account_id = a.id AND t.type IN ('evaluation', 'reset')
               )
             ORDER BY abs(julianday(a.opened_at) - julianday(?)) ASC, a.id ASC
             LIMIT 1`,
          )
          .bind(lucidFirmId, accountSize, accountSize, orderDate, orderDate)
          .first<{ id: number; name: string }>();

        let targetAccountId: number;
        if (waitingAcc?.id) {
          targetAccountId = waitingAcc.id;
        } else {
          const cleanName = applyConsistencyToName(
            cleanLucidProductName(productName, accountSize),
            40,
          );
          const accNotesParts = [
            orderNumber ? `Pedido #${orderNumber}` : "",
            txType === "reset" ? "Reset" : "",
            "Esperando Account ID",
          ].filter(Boolean);
          const createdAcc = await db
            .prepare(
              `INSERT INTO accounts
                (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, notes)
               VALUES (?, ?, ?, '', 40, 'evaluation', 'active', 1, 0, ?, ?)
               RETURNING id`,
            )
            .bind(lucidFirmId, cleanName, accountSize, orderDate, accNotesParts.join(" · "))
            .first<{ id: number }>();
          targetAccountId = createdAcc?.id ?? 0;
        }

        if (eventAccountId === null && targetAccountId > 0) eventAccountId = targetAccountId;

        if (unitAmount > 0) {
          const desc =
            unitAmounts.length > 1
              ? `${baseDescParts.join(" · ")} (${i + 1}/${unitAmounts.length})`
              : baseDescParts.join(" · ");
          const insertedTx = await db
            .prepare(
              `INSERT OR IGNORE INTO transactions
                (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
               VALUES (?, ?, ?, ?, ?, ?, 'gmail', ?, 0)
               RETURNING id`,
            )
            .bind(lucidFirmId, targetAccountId || null, txType, unitAmount, orderDate, desc, unitExtRef)
            .first<{ id: number }>();
          if (eventTransactionId === null && insertedTx?.id) eventTransactionId = insertedTx.id;
        }
      }
      summary =
        txType === "reset"
          ? `Reset evaluación ${productName} ($${totalAmount.toFixed(2)})`
          : `Compra evaluación ${productName} ($${totalAmount.toFixed(2)})`;
    } else {
      const singleAcc = await findSingleActiveAccount(db, lucidFirmId, null, accountSize);
      eventAccountId = singleAcc?.id ?? null;

      if (totalAmount > 0) {
        const extRef = messageId ? `gmail:${messageId}` : null;
        const insertedTx = await db
          .prepare(
            `INSERT OR IGNORE INTO transactions
              (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
             VALUES (?, ?, ?, ?, ?, ?, 'gmail', ?, 0)
             RETURNING id`,
          )
          .bind(
            lucidFirmId,
            eventAccountId,
            txType,
            totalAmount,
            orderDate,
            baseDescParts.join(" · "),
            extRef,
          )
          .first<{ id: number }>();
        eventTransactionId = insertedTx?.id ?? null;
      }
      summary = `${productName} ($${totalAmount.toFixed(2)})`;
    }
  } else if (parsed.kind === "lucid_account_ready") {
    for (const extId of parsed.accountIds) {
      const info = parseLucidAccountIdInfo(extId);
      const already = await db
        .prepare("SELECT id FROM accounts WHERE firm_id = ? AND external_id = ? LIMIT 1")
        .bind(lucidFirmId, info.externalId)
        .first<{ id: number }>();

      if (already?.id) {
        if (eventAccountId === null) eventAccountId = already.id;
        continue;
      }

      const waiting = await db
        .prepare(
          `SELECT id, name, account_size, notes
           FROM accounts
           WHERE firm_id = ?
             AND external_id = ''
             AND phase = 'evaluation'
             AND status = 'active'
             AND (? = 0 OR account_size = ? OR account_size = 0)
             AND abs(julianday(opened_at) - julianday(?)) <= 7
           ORDER BY abs(julianday(opened_at) - julianday(?)) ASC, id ASC
           LIMIT 1`,
        )
        .bind(lucidFirmId, info.accountSize, info.accountSize, parsed.txDate, parsed.txDate)
        .first<{ id: number; name: string; account_size: number; notes: string }>();

      if (waiting?.id) {
        const effectiveSize = waiting.account_size || info.accountSize;
        const newName = waiting.name.includes(`#${info.suffix}`)
          ? waiting.name
          : `${waiting.name} · #${info.suffix}`;
        const cleanedNotes = removeWaitingNote(waiting.notes);
        await db
          .prepare("UPDATE accounts SET external_id = ?, name = ?, account_size = ?, notes = ? WHERE id = ?")
          .bind(info.externalId, newName, effectiveSize, cleanedNotes, waiting.id)
          .run();
        if (eventAccountId === null) eventAccountId = waiting.id;
      } else {
        const created = await db
          .prepare(
            `INSERT INTO accounts
              (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, notes)
             VALUES (?, ?, ?, ?, 40, 'evaluation', 'active', 1, 0, ?, '')
             RETURNING id`,
          )
          .bind(lucidFirmId, buildAccountDisplayName(info, 0, 40), info.accountSize, info.externalId, parsed.txDate)
          .first<{ id: number }>();
        if (eventAccountId === null) eventAccountId = created?.id ?? null;
      }
    }
    summary =
      parsed.accountIds.length > 0
        ? `Account ID asignado: ${parsed.accountIds.join(", ")}`
        : "Trading Account Ready sin ID detectado";
  } else if (parsed.kind === "lucid_funded_activated") {
    for (const extId of parsed.accountIds) {
      const info = parseLucidAccountIdInfo(extId);
      const existingLive = await db
        .prepare("SELECT id, funded_at FROM accounts WHERE firm_id = ? AND external_id = ? LIMIT 1")
        .bind(lucidFirmId, info.externalId)
        .first<{ id: number; funded_at: string | null }>();

      if (existingLive?.id) {
        await db
          .prepare(
            `UPDATE accounts
             SET phase = 'live',
                 status = 'active',
                 ever_funded = 1,
                 funded_at = COALESCE(funded_at, ?)
             WHERE id = ?`,
          )
          .bind(parsed.txDate, existingLive.id)
          .run();
        if (eventAccountId === null) eventAccountId = existingLive.id;
        continue;
      }

      // Upgrade oldest matching active evaluation account (preferring one that already has an eval external_id)
      const evalCandidate = await db
        .prepare(
          `SELECT id, name, account_size, external_id, notes
           FROM accounts
           WHERE firm_id = ?
             AND phase = 'evaluation'
             AND status = 'active'
             AND (? = 0 OR account_size = ? OR account_size = 0)
             AND opened_at <= ?
           ORDER BY CASE WHEN external_id != '' THEN 0 ELSE 1 END ASC, opened_at ASC, id ASC
           LIMIT 1`,
        )
        .bind(lucidFirmId, info.accountSize, info.accountSize, parsed.txDate)
        .first<{ id: number; name: string; account_size: number; external_id: string; notes: string }>();

      if (evalCandidate?.id) {
        const effectiveSize = evalCandidate.account_size || info.accountSize;
        const baseName = evalCandidate.name.replace(/\s*·\s*#[A-Za-z0-9]+$/, "").trim();
        const newName = `${baseName} · #${info.suffix}`;
        const prevEvalNote = evalCandidate.external_id
          ? `Eval ID: ${evalCandidate.external_id}`
          : `Fondeada ${parsed.txDate}`;
        const updatedNotes = appendNote(removeWaitingNote(evalCandidate.notes), prevEvalNote);

        await db
          .prepare(
            `UPDATE accounts
             SET phase = 'live',
                 status = 'active',
                 ever_funded = 1,
                 funded_at = ?,
                 external_id = ?,
                 name = ?,
                 account_size = ?,
                 notes = ?
             WHERE id = ?`,
          )
          .bind(parsed.txDate, info.externalId, newName, effectiveSize, updatedNotes, evalCandidate.id)
          .run();
        if (eventAccountId === null) eventAccountId = evalCandidate.id;
      } else {
        const created = await db
          .prepare(
            `INSERT INTO accounts
              (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, funded_at, notes)
             VALUES (?, ?, ?, ?, 40, 'live', 'active', 1, 1, ?, ?, 'Activada desde email')
             RETURNING id`,
          )
          .bind(
            lucidFirmId,
            buildAccountDisplayName(info, 0, 40),
            info.accountSize,
            info.externalId,
            parsed.txDate,
            parsed.txDate,
          )
          .first<{ id: number }>();
        if (eventAccountId === null) eventAccountId = created?.id ?? null;
      }
    }
    summary =
      parsed.accountIds.length > 0
        ? `Cuenta(s) fondeada(s) activada(s): ${parsed.accountIds.join(", ")}`
        : "Funded Account Activation Complete sin ID";
  } else if (parsed.kind === "lucid_account_disabled") {
    const noteText = `Deshabilitada (${parsed.txDate}): ${parsed.breachRule}`;
    for (const extId of parsed.accountIds) {
      const info = parseLucidAccountIdInfo(extId);
      const existing = await db
        .prepare("SELECT id, notes FROM accounts WHERE firm_id = ? AND external_id = ? LIMIT 1")
        .bind(lucidFirmId, info.externalId)
        .first<{ id: number; notes: string }>();

      if (existing?.id) {
        await db
          .prepare("UPDATE accounts SET status = 'suspended', closed_at = ?, notes = ? WHERE id = ?")
          .bind(parsed.txDate, appendNote(existing.notes, noteText), existing.id)
          .run();
        if (eventAccountId === null) eventAccountId = existing.id;
      } else {
        const everFunded = info.phase === "live" ? 1 : 0;
        const created = await db
          .prepare(
            `INSERT INTO accounts
              (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, funded_at, closed_at, notes)
             VALUES (?, ?, ?, ?, 40, ?, 'suspended', 1, ?, ?, ?, ?, ?)
             RETURNING id`,
          )
          .bind(
            lucidFirmId,
            buildAccountDisplayName(info, 0, 40),
            info.accountSize,
            info.externalId,
            info.phase,
            everFunded,
            parsed.txDate,
            everFunded ? parsed.txDate : null,
            parsed.txDate,
            noteText,
          )
          .first<{ id: number }>();
        if (eventAccountId === null) eventAccountId = created?.id ?? null;
      }
    }
    summary = `Cuenta deshabilitada (${parsed.breachRule}): ${parsed.accountIds.join(", ") || "sin ID"}`;
  } else if (parsed.kind === "lucid_payout_approved") {
    // Ensure referenced account(s) exist; link primary account to payout approval
    let primaryAccountId: number | null = null;
    for (const extId of parsed.accountIds) {
      const info = parseLucidAccountIdInfo(extId);
      let acc = await db
        .prepare("SELECT id FROM accounts WHERE firm_id = ? AND external_id = ? LIMIT 1")
        .bind(lucidFirmId, info.externalId)
        .first<{ id: number }>();
      if (!acc?.id) {
        acc = await db
          .prepare(
            `INSERT INTO accounts
              (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, funded_at, notes)
             VALUES (?, ?, ?, ?, 40, 'live', 'active', 1, 1, ?, ?, 'Creada por Payout Approved')
             RETURNING id`,
          )
          .bind(
            lucidFirmId,
            buildAccountDisplayName(info, 0, 40),
            info.accountSize,
            info.externalId,
            parsed.approvalDate,
            parsed.approvalDate,
          )
          .first<{ id: number }>();
      }
      if (primaryAccountId === null) primaryAccountId = acc?.id ?? null;
    }

    eventAccountId = primaryAccountId;
    const extIdsJoined = parsed.accountIds.join(", ");

    // Out-of-order check: did Payout Sent! arrive before Payout Approved?
    const unmatchedSentTx = await db
      .prepare(
        `SELECT id, amount, tx_date
         FROM transactions
         WHERE firm_id = ?
           AND source = 'gmail'
           AND type = 'payout'
           AND account_id IS NULL
           AND abs(julianday(tx_date) - julianday(?)) <= 5
           AND amount <= ? + 0.01
           AND amount >= ? * 0.70
         ORDER BY abs(julianday(tx_date) - julianday(?)) ASC, id ASC
         LIMIT 1`,
      )
      .bind(
        lucidFirmId,
        parsed.approvalDate,
        parsed.approvedAmount,
        parsed.approvedAmount,
        parsed.approvalDate,
      )
      .first<{ id: number; amount: number; tx_date: string }>();

    if (unmatchedSentTx?.id && primaryAccountId) {
      const updatedDesc = extIdsJoined
        ? `Retiro neto Lucid · ${extIdsJoined} (Aprobado $${parsed.approvedAmount.toFixed(2)})`
        : `Retiro neto Lucid (Aprobado $${parsed.approvedAmount.toFixed(2)})`;
      await db
        .prepare("UPDATE transactions SET account_id = ?, description = ? WHERE id = ?")
        .bind(primaryAccountId, updatedDesc, unmatchedSentTx.id)
        .run();
      eventTransactionId = unmatchedSentTx.id;
    }

    if (messageId) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO payout_approvals
            (message_id, firm_id, account_id, external_account_id, approved_amount, approval_date, received_at, matched_transaction_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          messageId,
          lucidFirmId,
          primaryAccountId,
          extIdsJoined,
          parsed.approvedAmount,
          parsed.approvalDate,
          receivedAt,
          unmatchedSentTx?.id ?? null,
        )
        .run();
    }

    summary = `Payout aprobado ($${parsed.approvedAmount.toFixed(2)} bruto)${extIdsJoined ? ` · ${extIdsJoined}` : ""}`;
  } else if (parsed.kind === "lucid_payout_sent") {
    const singleApproval = await db
      .prepare(
        `SELECT id, account_id, external_account_id, approved_amount
         FROM payout_approvals
         WHERE firm_id = ?
           AND matched_transaction_id IS NULL
           AND abs(julianday(approval_date) - julianday(?)) <= 5
           AND approved_amount >= ? - 0.01
           AND ? >= approved_amount * 0.70
         ORDER BY abs(julianday(approval_date) - julianday(?)) ASC, id ASC
         LIMIT 1`,
      )
      .bind(
        lucidFirmId,
        parsed.processedDate,
        parsed.paymentAmount,
        parsed.paymentAmount,
        parsed.processedDate,
      )
      .first<{ id: number; account_id: number | null; external_account_id: string; approved_amount: number }>();

    if (singleApproval) {
      eventAccountId = singleApproval.account_id ?? null;

      if (parsed.paymentAmount > 0) {
        const desc = `Retiro neto Lucid${
          singleApproval.external_account_id ? ` · ${singleApproval.external_account_id}` : ""
        } (Aprobado $${singleApproval.approved_amount.toFixed(2)})`;
        const extRef = messageId ? `gmail:${messageId}` : null;
        const insertedTx = await db
          .prepare(
            `INSERT OR IGNORE INTO transactions
              (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
             VALUES (?, ?, 'payout', ?, ?, ?, 'gmail', ?, 0)
             RETURNING id`,
          )
          .bind(lucidFirmId, eventAccountId, parsed.paymentAmount, parsed.processedDate, desc, extRef)
          .first<{ id: number }>();

        if (insertedTx?.id) {
          eventTransactionId = insertedTx.id;
          await db
            .prepare("UPDATE payout_approvals SET matched_transaction_id = ? WHERE id = ?")
            .bind(insertedTx.id, singleApproval.id)
            .run();
        }
      }

      summary = `Retiro neto enviado ($${parsed.paymentAmount.toFixed(2)})${
        singleApproval.external_account_id ? ` · ${singleApproval.external_account_id}` : ""
      }`;
    } else {
      // Try grouped payout match (multiple approved accounts paid in one combined transfer)
      const candidatesRes = await db
        .prepare(
          `SELECT id, account_id, external_account_id, approved_amount
           FROM payout_approvals
           WHERE firm_id = ?
             AND matched_transaction_id IS NULL
             AND abs(julianday(approval_date) - julianday(?)) <= 5
           ORDER BY approval_date ASC, id ASC
           LIMIT 10`,
        )
        .bind(lucidFirmId, parsed.processedDate)
        .all<{ id: number; account_id: number | null; external_account_id: string; approved_amount: number }>();

      const candidates = candidatesRes.results ?? [];
      const subset = parsed.paymentAmount > 0 ? findMatchingApprovalSubset(candidates, parsed.paymentAmount) : null;

      if (subset && subset.length >= 2) {
        const totalApproved = subset.reduce((acc, a) => acc + a.approved_amount, 0);
        const totalCents = Math.round(parsed.paymentAmount * 100);
        let assignedCents = 0;

        for (let idx = 0; idx < subset.length; idx += 1) {
          const appr = subset[idx];
          const cents =
            idx === subset.length - 1
              ? totalCents - assignedCents
              : Math.round(totalCents * (appr.approved_amount / totalApproved));
          assignedCents += cents;
          const netShare = cents / 100;

          if (eventAccountId === null) eventAccountId = appr.account_id ?? null;
          const desc = `Retiro neto Lucid${
            appr.external_account_id ? ` · ${appr.external_account_id}` : ""
          } (Pago agrupado $${parsed.paymentAmount.toFixed(2)} / Aprobado $${appr.approved_amount.toFixed(2)})`;
          const extRef = messageId ? `gmail:${messageId}:${idx + 1}` : null;

          const insertedTx = await db
            .prepare(
              `INSERT OR IGNORE INTO transactions
                (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
               VALUES (?, ?, 'payout', ?, ?, ?, 'gmail', ?, 0)
               RETURNING id`,
            )
            .bind(lucidFirmId, appr.account_id ?? null, netShare, parsed.processedDate, desc, extRef)
            .first<{ id: number }>();

          if (insertedTx?.id) {
            if (eventTransactionId === null) eventTransactionId = insertedTx.id;
            await db
              .prepare("UPDATE payout_approvals SET matched_transaction_id = ? WHERE id = ?")
              .bind(insertedTx.id, appr.id)
              .run();
          }
        }

        summary = `Retiro neto agrupado ($${parsed.paymentAmount.toFixed(2)}) en ${subset.length} cuentas`;
      } else {
        if (parsed.paymentAmount > 0) {
          const extRef = messageId ? `gmail:${messageId}` : null;
          const insertedTx = await db
            .prepare(
              `INSERT OR IGNORE INTO transactions
                (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
               VALUES (?, NULL, 'payout', ?, ?, 'Retiro neto Lucid', 'gmail', ?, 0)
               RETURNING id`,
            )
            .bind(lucidFirmId, parsed.paymentAmount, parsed.processedDate, extRef)
            .first<{ id: number }>();
          eventTransactionId = insertedTx?.id ?? null;
        }
        summary = `Retiro neto enviado ($${parsed.paymentAmount.toFixed(2)})`;
      }
    }
  } else {
    action = "ignored";
    summary = subject ? `Ignorado: ${subject.slice(0, 80)}` : "Email de Lucid ignorado";
  }

  const eventDate =
    parsed.kind === "lucid_order_processing"
      ? parsed.orderDate
      : parsed.kind === "lucid_payout_approved"
        ? parsed.approvalDate
        : parsed.kind === "lucid_payout_sent"
          ? parsed.processedDate
          : parsed.txDate;

  await recordEmailEvent(db, {
    messageId,
    sender,
    subject,
    eventType: parsed.kind,
    txDate: eventDate,
    receivedAt,
    firmId: lucidFirmId,
    accountId: eventAccountId,
    transactionId: eventTransactionId,
    summary,
  });

  return {
    ok: true,
    duplicate: false,
    action,
    eventType: parsed.kind,
    matchedFirm: "Lucid Trading",
    inserted: eventTransactionId !== null,
    pendingReview: false,
    accountId: eventAccountId,
    transactionId: eventTransactionId,
    summary,
  };
}

async function processTradeifyEmailEvent(
  db: D1Database,
  payload: IncomingEmailPayload,
  messageId: string,
): Promise<EmailProcessResult> {
  const sender = (payload.from ?? "").trim();
  const subject = (payload.subject ?? "").trim();
  const body = (payload.body ?? "").trim();
  const receivedAt = (payload.receivedAt ?? "").trim();
  const fallbackDate = isValidIsoDate(payload.txDate) ? payload.txDate : todayIso();
  const tradeifyFirmId = await resolveFirm(db, "tradeify", "Tradeify", "#6366f1");

  let eventType = "tradeify_ignored";
  let action = "ignored";
  let eventAccountId: number | null = null;
  let eventTransactionId: number | null = null;
  let eventDate = fallbackDate;
  let summary = subject ? `Ignorado: ${subject.slice(0, 80)}` : "Email Tradeify ignorado";

  if (/order\s+is\s+confirmed|order\s+receipt/i.test(subject) || (/order\s+details/i.test(body) && /\bTotal\b/i.test(body))) {
    eventType = "tradeify_order_confirmed";
    action = eventType;

    const orderNumber = body.match(/Order\s+Number\s+(?:Order\s+Date\s+)?([0-9A-Z-]+)/i)?.[1]?.trim() ?? "";
    const rawOrderDate = body.match(
      /Order\s+Date(?:\s+[0-9A-Z-]+)?\s+([A-Za-z]+\s+\d{1,2},\s*\d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})/i,
    )?.[1];
    eventDate = parseDateToIso(rawOrderDate, fallbackDate);

    const totalMatch =
      body.match(/(?:^|[^a-zA-Z])Total\s*:?\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ??
      body.match(/Subtotal\s*:?\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    const totalAmount = parseUsdAmount(totalMatch?.[1]);

    const prodSection = body.match(/Product\s+Qty\s+Price\s*([\s\S]*?)(?:\bSubtotal\b|\bTotal\b)/i)?.[1] ?? "";
    const firstProdLine =
      prodSection
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean) ?? "Tradeify";
    const productName = firstProdLine.replace(/\s+\d+\s+\$?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?$/, "").trim() || "Tradeify";
    const txType: TransactionType = /\breset\b/i.test(productName) ? "reset" : "evaluation";
    const accountSize = parseSizeFromText(productName);

    if (txType === "reset") {
      const prevActive = await findSingleActiveAccount(db, tradeifyFirmId, "evaluation", accountSize);
      if (prevActive?.id) {
        const existingPrev = await db
          .prepare("SELECT notes FROM accounts WHERE id = ?")
          .bind(prevActive.id)
          .first<{ notes: string }>();
        await db
          .prepare(
            `UPDATE accounts
             SET status = 'suspended',
                 closed_at = COALESCE(closed_at, ?),
                 notes = ?
             WHERE id = ?`,
          )
          .bind(eventDate, appendNote(existingPrev?.notes ?? "", `Reseteada (${eventDate})`), prevActive.id)
          .run();
      }
    }

    const accNotesParts = [
      orderNumber ? `Pedido #${orderNumber}` : "",
      txType === "reset" ? "Reset" : "",
      "Esperando Account ID",
    ].filter(Boolean);
    const createdAcc = await db
      .prepare(
        `INSERT INTO accounts
          (firm_id, name, account_size, external_id, phase, status, started_as_eval, ever_funded, opened_at, notes)
         VALUES (?, ?, ?, '', 'evaluation', 'active', 1, 0, ?, ?)
         RETURNING id`,
      )
      .bind(tradeifyFirmId, productName, accountSize, eventDate, accNotesParts.join(" · "))
      .first<{ id: number }>();
    eventAccountId = createdAcc?.id ?? null;

    if (totalAmount > 0) {
      const desc = [productName, orderNumber ? `Pedido #${orderNumber}` : ""].filter(Boolean).join(" · ");
      const extRef = messageId ? `gmail:${messageId}` : null;
      const insertedTx = await db
        .prepare(
          `INSERT OR IGNORE INTO transactions
            (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
           VALUES (?, ?, ?, ?, ?, ?, 'gmail', ?, 0)
           RETURNING id`,
        )
        .bind(tradeifyFirmId, eventAccountId, txType, totalAmount, eventDate, desc, extRef)
        .first<{ id: number }>();
      eventTransactionId = insertedTx?.id ?? null;
    }

    summary = `Tradeify ${productName} ($${totalAmount.toFixed(2)})`;
  } else if (/tradovate\s+account\s+is\s+ready/i.test(subject) && /Account\s+Details/i.test(body) && /Account\s+Name/i.test(body)) {
    const safeSlice = body.split(/Getting\s+Started|Credentials/i)[0] ?? body;
    const accountName = safeSlice.match(/Account\s+Name[\s:\r\n]+(TDFY[A-Z0-9]+)/i)?.[1]?.toUpperCase() ?? "";
    const orderId = safeSlice.match(/Order\s+ID[\s:\r\n]+([0-9A-Z-]+)/i)?.[1]?.trim() ?? "";

    if (accountName) {
      eventType = "tradeify_account_ready";
      action = eventType;
      const existing = await db
        .prepare("SELECT id FROM accounts WHERE firm_id = ? AND external_id = ? LIMIT 1")
        .bind(tradeifyFirmId, accountName)
        .first<{ id: number }>();

      if (existing?.id) {
        eventAccountId = existing.id;
      } else {
        const byOrder = orderId
          ? await db
              .prepare(
                `SELECT id, name, account_size, notes
                 FROM accounts
                 WHERE firm_id = ? AND external_id = '' AND notes LIKE ?
                 ORDER BY id ASC LIMIT 1`,
              )
              .bind(tradeifyFirmId, `%Pedido #${orderId}%`)
              .first<{ id: number; name: string; account_size: number; notes: string }>()
          : null;

        const candidate =
          byOrder ??
          (await db
            .prepare(
              `SELECT id, name, account_size, notes
               FROM accounts
               WHERE firm_id = ? AND external_id = '' AND phase = 'evaluation'
               ORDER BY opened_at ASC, id ASC LIMIT 1`,
            )
            .bind(tradeifyFirmId)
            .first<{ id: number; name: string; account_size: number; notes: string }>());

        const suffix = accountName.slice(-4);
        if (candidate?.id) {
          const newName = candidate.name.includes(`#${suffix}`)
            ? candidate.name
            : `${candidate.name} · #${suffix}`;
          const newNotes = orderId
            ? appendNote(removeWaitingNote(candidate.notes), `Pedido #${orderId}`)
            : removeWaitingNote(candidate.notes);
          await db
            .prepare("UPDATE accounts SET external_id = ?, name = ?, notes = ? WHERE id = ?")
            .bind(accountName, newName, newNotes, candidate.id)
            .run();
          eventAccountId = candidate.id;
        } else {
          const sizeFromId = Number(accountName.match(/TDFY[A-Z]*?(25|50|100|150)/)?.[1] ?? 0) * 1000;
          const created = await db
            .prepare(
              `INSERT INTO accounts
                (firm_id, name, account_size, external_id, phase, status, started_as_eval, ever_funded, opened_at, notes)
               VALUES (?, ?, ?, ?, 'evaluation', 'active', 1, 0, ?, ?)
               RETURNING id`,
            )
            .bind(
              tradeifyFirmId,
              `Tradeify ${formatSizeShort(sizeFromId)} · #${suffix}`,
              sizeFromId,
              accountName,
              eventDate,
              orderId ? `Pedido #${orderId}` : "",
            )
            .first<{ id: number }>();
          eventAccountId = created?.id ?? null;
        }
      }
      summary = `Tradeify ID asignado: ${accountName}`;
    }
  }

  await recordEmailEvent(db, {
    messageId,
    sender,
    subject,
    eventType,
    txDate: eventDate,
    receivedAt,
    firmId: tradeifyFirmId,
    accountId: eventAccountId,
    transactionId: eventTransactionId,
    summary,
  });

  return {
    ok: true,
    duplicate: false,
    action,
    eventType,
    matchedFirm: "Tradeify",
    inserted: eventTransactionId !== null,
    pendingReview: false,
    accountId: eventAccountId,
    transactionId: eventTransactionId,
    summary,
  };
}

async function processEarn2TradeEmailEvent(
  db: D1Database,
  payload: IncomingEmailPayload,
  messageId: string,
): Promise<EmailProcessResult> {
  const sender = (payload.from ?? "").trim();
  const subject = (payload.subject ?? "").trim();
  const body = (payload.body ?? "").trim();
  const receivedAt = (payload.receivedAt ?? "").trim();
  const eventDate = isValidIsoDate(payload.txDate) ? payload.txDate : todayIso();
  const e2tFirmId = await resolveFirm(db, "earn2trade", "Earn2Trade", "#06b6d4");

  let eventType = "earn2trade_ignored";
  let action = "ignored";
  let eventAccountId: number | null = null;
  let eventTransactionId: number | null = null;
  let summary = subject ? `Ignorado: ${subject.slice(0, 80)}` : "Email Earn2Trade ignorado";

  const chargeMatch =
    body.match(/for\s+this\s+\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+charge/i) ??
    body.match(/(?:^|[^a-zA-Z])Total\s*:?\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);

  if (/receipt/i.test(subject)) {
    eventType = "earn2trade_receipt";
    action = eventType;
    const amount = parseUsdAmount(chargeMatch?.[1]);
    const receiptId = body.match(/charge\s+is:\s*([a-z0-9-]+)/i)?.[1]?.trim() ?? "";

    const accName = applyConsistencyToName(
      amount === 0 ? "Earn2Trade TCP (Gratis)" : "Earn2Trade Evaluación",
      30,
    );
    const accNotes =
      amount === 0
        ? "Evaluación gratuita ($0.00)"
        : receiptId
          ? `Receipt ${receiptId.slice(0, 12)}`
          : "";
    const createdAcc = await db
      .prepare(
        `INSERT INTO accounts
          (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, notes)
         VALUES (?, ?, 0, '', 30, 'evaluation', 'active', 1, 0, ?, ?)
         RETURNING id`,
      )
      .bind(e2tFirmId, accName, eventDate, accNotes)
      .first<{ id: number }>();
    eventAccountId = createdAcc?.id ?? null;

    if (amount > 0) {
      const extRef = messageId ? `gmail:${messageId}` : null;
      const insertedTx = await db
        .prepare(
          `INSERT OR IGNORE INTO transactions
            (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
           VALUES (?, ?, 'evaluation', ?, ?, ?, 'gmail', ?, 0)
           RETURNING id`,
        )
        .bind(
          e2tFirmId,
          eventAccountId,
          amount,
          eventDate,
          `Earn2Trade Evaluación${receiptId ? ` · ${receiptId.slice(0, 8)}` : ""}`,
          extRef,
        )
        .first<{ id: number }>();
      eventTransactionId = insertedTx?.id ?? null;
    }

    summary = `Earn2Trade recibo ($${amount.toFixed(2)})`;
  } else if (/reset/i.test(subject)) {
    eventType = "earn2trade_reset";
    action = eventType;
    const amount = parseUsdAmount(chargeMatch?.[1]);
    const prevActive = await findSingleActiveAccount(db, e2tFirmId, "evaluation", 0);
    if (prevActive?.id) {
      const existingPrev = await db
        .prepare("SELECT notes FROM accounts WHERE id = ?")
        .bind(prevActive.id)
        .first<{ notes: string }>();
      await db
        .prepare(
          `UPDATE accounts
           SET status = 'suspended',
               closed_at = COALESCE(closed_at, ?),
               notes = ?
           WHERE id = ?`,
        )
        .bind(eventDate, appendNote(existingPrev?.notes ?? "", `Reseteada (${eventDate})`), prevActive.id)
        .run();
    }

    const resetNotes = amount === 0 ? "Reset gratuito ($0.00)" : "Reset Earn2Trade";
    const resetAccName = applyConsistencyToName("Earn2Trade Evaluación (Reset)", 30);
    const createdAcc = await db
      .prepare(
        `INSERT INTO accounts
          (firm_id, name, account_size, external_id, consistency_pct, phase, status, started_as_eval, ever_funded, opened_at, notes)
         VALUES (?, ?, 0, '', 30, 'evaluation', 'active', 1, 0, ?, ?)
         RETURNING id`,
      )
      .bind(e2tFirmId, resetAccName, eventDate, resetNotes)
      .first<{ id: number }>();
    eventAccountId = createdAcc?.id ?? null;

    if (amount > 0) {
      const extRef = messageId ? `gmail:${messageId}` : null;
      const insertedTx = await db
        .prepare(
          `INSERT OR IGNORE INTO transactions
            (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
           VALUES (?, ?, 'reset', ?, ?, 'Reset Earn2Trade', 'gmail', ?, 0)
           RETURNING id`,
        )
        .bind(e2tFirmId, eventAccountId, amount, eventDate, extRef)
        .first<{ id: number }>();
      eventTransactionId = insertedTx?.id ?? null;
    }

    summary = `Earn2Trade reset ($${amount.toFixed(2)})`;
  }

  await recordEmailEvent(db, {
    messageId,
    sender,
    subject,
    eventType,
    txDate: eventDate,
    receivedAt,
    firmId: e2tFirmId,
    accountId: eventAccountId,
    transactionId: eventTransactionId,
    summary,
  });

  return {
    ok: true,
    duplicate: false,
    action,
    eventType,
    matchedFirm: "Earn2Trade",
    inserted: eventTransactionId !== null,
    pendingReview: false,
    accountId: eventAccountId,
    transactionId: eventTransactionId,
    summary,
  };
}

async function processWiseFeeEmailEvent(
  db: D1Database,
  payload: IncomingEmailPayload,
  messageId: string,
): Promise<EmailProcessResult> {
  const sender = (payload.from ?? "").trim();
  const subject = (payload.subject ?? "").trim();
  const receivedAt = (payload.receivedAt ?? "").trim();
  const eventDate = isValidIsoDate(payload.txDate) ? payload.txDate : todayIso();
  const lucidFirmId = await resolveLucidFirmId(db);
  const extRef = messageId ? `gmail:${messageId}` : null;

  const insertedTx = await db
    .prepare(
      `INSERT OR IGNORE INTO transactions
        (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
       VALUES (?, NULL, 'fee', 0.95, ?, 'Comisión traspaso WorkMarket → Wise', 'gmail', ?, 0)
       RETURNING id`,
    )
    .bind(lucidFirmId, eventDate, extRef)
    .first<{ id: number }>();

  const summary = "Comisión traspaso WorkMarket → Wise ($0.95)";
  await recordEmailEvent(db, {
    messageId,
    sender,
    subject,
    eventType: "wise_workmarket_fee",
    txDate: eventDate,
    receivedAt,
    firmId: lucidFirmId,
    accountId: null,
    transactionId: insertedTx?.id ?? null,
    summary,
  });

  return {
    ok: true,
    duplicate: false,
    action: "wise_workmarket_fee",
    eventType: "wise_workmarket_fee",
    matchedFirm: "Lucid Trading",
    inserted: Boolean(insertedTx?.id),
    pendingReview: false,
    accountId: null,
    transactionId: insertedTx?.id ?? null,
    summary,
  };
}

export async function processIncomingEmail(
  db: D1Database,
  payload: IncomingEmailPayload,
): Promise<EmailProcessResult> {
  const messageId = (payload.messageId ?? "").trim();
  const sender = (payload.from ?? "").trim();
  const subject = (payload.subject ?? "").trim();
  const body = (payload.body ?? "").trim();
  const receivedAt = (payload.receivedAt ?? "").trim();

  if (messageId) {
    const existing = await db
      .prepare("SELECT event_type, summary FROM email_events WHERE message_id = ?")
      .bind(messageId)
      .first<{ event_type: string; summary: string }>();

    if (existing) {
      return {
        ok: true,
        duplicate: true,
        action: "duplicate",
        eventType: existing.event_type,
        matchedFirm: isLucidSender(sender) ? "Lucid Trading" : null,
        inserted: false,
        summary: existing.summary,
      };
    }
  }

  if (isLucidSender(sender) || /^lucid(\s+trading)?$/i.test((payload.firmName ?? "").trim())) {
    return processLucidEmailEvent(db, payload, messageId);
  }

  // Tradeify (orders@tradeify.co)
  if (/@tradeify\.co\b/i.test(sender)) {
    return processTradeifyEmailEvent(db, payload, messageId);
  }

  // Earn2Trade (support@earn2trade.com)
  if (/@earn2trade\.com\b/i.test(sender)) {
    return processEarn2TradeEmailEvent(db, payload, messageId);
  }

  // Wise transfer fee from WorkMarket (noreply@wise.com)
  if (/@wise\.com\b/i.test(sender) && /money\s+received\s+from\s+workmarket/i.test(subject)) {
    return processWiseFeeEmailEvent(db, payload, messageId);
  }

  // Generic (non-Lucid) email ingestion via "Fondeo" label
  let amount = payload.amount !== undefined ? toNonNegativeNumber(payload.amount) : null;
  if (payload.amount !== undefined && amount === null) {
    throw new Error("El campo 'amount' debe ser un número válido >= 0.");
  }
  if (amount === null || amount === 0) {
    const textForAmount = `${subject}\n${body}`;
    const usdMatch = textForAmount.match(/(?:total|amount|usd|\$)\s*:?\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
    amount = usdMatch ? parseUsdAmount(usdMatch[1]) : 0;
  }

  const combinedText = `${subject} ${body}`.toLowerCase();
  let inferredType: TransactionType = "evaluation";
  if (payload.type && VALID_TX_TYPES.has(payload.type.toLowerCase().trim() as TransactionType)) {
    inferredType = payload.type.toLowerCase().trim() as TransactionType;
  } else if (/payout|withdrawal|retiro|sent you|payment from rise/i.test(combinedText)) {
    inferredType = "payout";
  } else if (/reset/i.test(combinedText)) {
    inferredType = "reset";
  } else if (/activation|funded/i.test(combinedText)) {
    inferredType = "activation";
  } else if (/refund|reembolso/i.test(combinedText)) {
    inferredType = "refund";
  }

  const txDate = isValidIsoDate(payload.txDate) ? payload.txDate : todayIso();
  const firmsRes = await db.prepare("SELECT id, name, slug FROM firms").all<{
    id: number;
    name: string;
    slug: string;
  }>();
  const firms = firmsRes.results ?? [];

  const searchText = [payload.firmName ?? "", sender, subject].join(" ").toLowerCase();
  const explicitFirm = (payload.firmName ?? "").trim().toLowerCase();

  let matchedFirm = firms.find((f) => f.name.toLowerCase() === explicitFirm || f.slug === explicitFirm);
  if (!matchedFirm) {
    matchedFirm = firms.find((f) => {
      const nameLower = f.name.toLowerCase();
      const firstWord = nameLower.split(" ")[0];
      return (
        searchText.includes(nameLower) ||
        searchText.includes(f.slug) ||
        (firstWord.length >= 4 && searchText.includes(firstWord))
      );
    });
  }

  const externalRef = messageId ? `gmail:${messageId}` : null;
  const pendingReview = payload.autoConfirm ? 0 : 1;
  const description =
    (payload.description ?? "").trim() ||
    [payload.firmName, subject].filter(Boolean).join(" · ") ||
    "Recibo Gmail";

  let txId: number | null = null;
  let inserted = false;
  if (amount > 0) {
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO transactions
          (firm_id, account_id, type, amount, tx_date, description, source, external_ref, pending_review)
         VALUES (?, NULL, ?, ?, ?, ?, 'gmail', ?, ?)
         RETURNING id`,
      )
      .bind(matchedFirm?.id ?? null, inferredType, amount, txDate, description, externalRef, pendingReview)
      .first<{ id: number }>();
    if (res?.id) {
      txId = res.id;
      inserted = true;
    }
  }

  await recordEmailEvent(db, {
    messageId,
    sender,
    subject,
    eventType: `generic_${inferredType}`,
    txDate,
    receivedAt,
    firmId: matchedFirm?.id ?? null,
    accountId: null,
    transactionId: txId,
    summary: `${description} ($${amount.toFixed(2)})`,
  });

  return {
    ok: true,
    duplicate: externalRef !== null && !inserted && amount > 0,
    action: inserted ? "inserted" : "ignored",
    eventType: `generic_${inferredType}`,
    matchedFirm: matchedFirm?.name ?? null,
    inserted,
    pendingReview: pendingReview === 1,
    transactionId: txId,
    summary: `${description} ($${amount.toFixed(2)})`,
  };
}
