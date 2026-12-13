import { useMemo, useState, type ChangeEvent } from "react";
import { Check, Copy, Download, Mail, RefreshCw, Upload } from "lucide-react";
import { Modal } from "./Modal";
import { api } from "../lib/api";
import type { Account, Firm, Transaction } from "../types";

interface IntegrationsModalProps {
  open: boolean;
  onClose: () => void;
  webhookToken: string;
  gmailStats?: {
    totalEvents: number;
    lastEventAt: string | null;
  };
  onWebhookRegenerated: (token: string) => void;
  firms: Firm[];
  accounts: Account[];
  transactions: Transaction[];
  onImported: () => Promise<void> | void;
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === "," || ch === ";") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function normalizeDateToIso(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const slashMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMatch) {
    const [, p1, p2, y] = slashMatch;
    // Assume DD/MM/YYYY if first part > 12, otherwise MM/DD/YYYY or DD/MM/YYYY
    const n1 = Number(p1);
    const n2 = Number(p2);
    const day = n1 > 12 ? p1 : p2;
    const month = n1 > 12 ? p2 : p1;
    if (Number(month) <= 12 && Number(day) <= 31) {
      return `${y}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    }
    if (n2 <= 12 && n1 <= 31) {
      return `${y}-${p2.padStart(2, "0")}-${p1.padStart(2, "0")}`;
    }
  }
  return new Date().toISOString().slice(0, 10);
}

export function IntegrationsModal({
  open,
  onClose,
  webhookToken,
  gmailStats,
  onWebhookRegenerated,
  firms,
  accounts,
  transactions,
  onImported,
}: IntegrationsModalProps) {
  const [tab, setTab] = useState<"gmail" | "csv">("gmail");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [regenLoading, setRegenLoading] = useState(false);
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const webhookUrl = `${origin}/api/webhook/email`;
  const batchWebhookUrl = `${origin}/api/webhook/emails/batch`;

  const appsScriptCode = useMemo(() => {
    return `/**
 * Tracker Fondeo — Sincronizador 24/7 e Histórico de Gmail (Lucid Trading + etiqueta Fondeo)
 * - Escucha automáticamente: support@lucidtrading.com, admin@lucidtrading.com y etiqueta "Fondeo".
 * - Primera vez: selecciona "importLucidHistory" arriba y pulsa Ejecutar.
 * - 24/7 automático: crea un Activador por tiempo cada 10 o 15 min ejecutando "processFondeoEmails".
 */
const TRACKER_BATCH_URL = "${batchWebhookUrl}";
const TRACKER_TOKEN = "${webhookToken}";
const BASE_QUERY = "(from:support@lucidtrading.com OR from:admin@lucidtrading.com OR from:orders@tradeify.co OR from:support@earn2trade.com OR (from:noreply@wise.com subject:\\"Money received from WORKMARKET\\") OR label:Fondeo)";
const LIVE_LOOKBACK_DAYS = 2;
const HISTORY_AFTER = ""; // Opcional: "after:2026/01/01" para limitar histórico desde una fecha
const CACHE_KEY = "TRACKER_SENT_IDS_V2";

function processFondeoEmails() {
  const query = BASE_QUERY + " newer_than:" + LIVE_LOOKBACK_DAYS + "d";
  const threads = GmailApp.search(query, 0, 50);
  if (!threads.length) return;

  const sentSet = loadIdCache();
  const msgBatches = GmailApp.getMessagesForThreads(threads);
  const pending = [];

  for (let i = 0; i < msgBatches.length; i++) {
    const msgs = msgBatches[i];
    for (let j = 0; j < msgs.length; j++) {
      const msg = msgs[j];
      const id = msg.getId();
      if (!sentSet[id]) {
        pending.push({ ts: msg.getDate().getTime(), payload: buildEmailPayload(msg) });
      }
    }
  }

  pending.sort(function (a, b) { return a.ts - b.ts; });
  const newlySent = [];

  for (let i = 0; i < pending.length; i += 20) {
    const slice = pending.slice(i, i + 20);
    const ok = sendBatch(slice.map(function (x) { return x.payload; }));
    if (ok) {
      slice.forEach(function (x) { newlySent.push(x.payload.messageId); });
    }
  }

  if (newlySent.length > 0) saveIdCache(sentSet, newlySent);
  Logger.log("Sincronizados: " + newlySent.length + " correos nuevos.");
}

function importLucidHistory() {
  const startedAt = Date.now();
  const query = HISTORY_AFTER ? BASE_QUERY + " " + HISTORY_AFTER : BASE_QUERY;
  const allMessages = [];
  let start = 0;

  while (true) {
    const threads = GmailApp.search(query, start, 50);
    if (!threads.length) break;
    const msgBatches = GmailApp.getMessagesForThreads(threads);
    for (let i = 0; i < msgBatches.length; i++) {
      const msgs = msgBatches[i];
      for (let j = 0; j < msgs.length; j++) {
        const msg = msgs[j];
        allMessages.push({ ts: msg.getDate().getTime(), payload: buildEmailPayload(msg) });
      }
    }
    if (threads.length < 50) break;
    start += 50;
    if (Date.now() - startedAt > 120000) {
      Logger.log("Límite de lectura alcanzado; usa HISTORY_AFTER si hay miles de hilos.");
      break;
    }
  }

  // Cronológico estricto: de más antiguo a más reciente
  allMessages.sort(function (a, b) { return a.ts - b.ts; });
  let sentCount = 0;

  for (let i = 0; i < allMessages.length; i += 25) {
    if (Date.now() - startedAt > 220000) {
      Logger.log("Pausa preventiva tras " + sentCount + " correos. Ejecuta de nuevo (el servidor evita duplicados).");
      return;
    }
    const batch = allMessages.slice(i, i + 25).map(function (x) { return x.payload; });
    if (sendBatch(batch)) sentCount += batch.length;
  }

  Logger.log("Importación completada. Correos procesados: " + sentCount);
}

function resetLocalCache() {
  PropertiesService.getScriptProperties().deleteProperty(CACHE_KEY);
  Logger.log("Caché local limpiada.");
}

function buildEmailPayload(msg) {
  return {
    messageId: msg.getId(),
    from: msg.getFrom() || "",
    subject: msg.getSubject() || "",
    body: sanitizeBody(msg.getPlainBody() || ""),
    txDate: Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), "yyyy-MM-dd"),
    receivedAt: msg.getDate().toISOString()
  };
}

function sanitizeBody(raw) {
  return String(raw || "")
    .replace(/(?:^|\\n)\\s*(?:Your\\s+credentials|CREDENTIALS|Log in with the credentials below)\\b[\\s\\S]*/i, "\\n[credentials omitted]")
    .replace(/(?:^|\\n)\\s*(?:Login|Password|Username)\\b[^\\n]*(?:\\n[^\\n]+)?/gi, "")
    .slice(0, 6000);
}

function sendBatch(emails) {
  const res = UrlFetchApp.fetch(TRACKER_BATCH_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "X-Webhook-Token": TRACKER_TOKEN },
    payload: JSON.stringify({ emails: emails }),
    muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    Logger.log("Error HTTP " + code + ": " + res.getContentText());
    return false;
  }
  return true;
}

function loadIdCache() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(CACHE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const map = {};
    arr.forEach(function (id) { map[id] = true; });
    return map;
  } catch (e) {
    return {};
  }
}

function saveIdCache(existingMap, newIds) {
  const keys = Object.keys(existingMap);
  newIds.forEach(function (id) {
    if (!existingMap[id]) keys.push(id);
  });
  const trimmed = keys.slice(-400);
  PropertiesService.getScriptProperties().setProperty(CACHE_KEY, JSON.stringify(trimmed));
}`;
  }, [batchWebhookUrl, webhookToken]);

  function copyText(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 2000);
  }

  async function handleRegenerate() {
    setRegenLoading(true);
    try {
      const res = await api.regenerateWebhook();
      onWebhookRegenerated(res.webhookToken);
    } finally {
      setRegenLoading(false);
    }
  }

  function handleExportCsv() {
    const firmMap = new Map(firms.map((f) => [f.id, f.name]));
    const accMap = new Map(accounts.map((a) => [a.id, a.name]));
    const header = ["tx_date", "type", "amount", "firm_name", "account_name", "description", "source"];
    const lines = [
      header.join(","),
      ...transactions.map((t) =>
        [
          t.tx_date,
          t.type,
          t.amount.toFixed(2),
          `"${(t.firm_id ? firmMap.get(t.firm_id) ?? "" : "").replace(/"/g, '""')}"`,
          `"${(t.account_id ? accMap.get(t.account_id) ?? "" : "").replace(/"/g, '""')}"`,
          `"${t.description.replace(/"/g, '""')}"`,
          t.source,
        ].join(","),
      ),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tracker-fondeo-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportCsv(e: ChangeEvent<HTMLInputElement>) {
    setCsvError(null);
    setCsvStatus(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseCsvLines(text);
      if (parsed.length < 2) {
        setCsvError("El CSV debe tener cabecera y al menos una fila.");
        return;
      }

      const headers = parsed[0].map((h) => h.toLowerCase());
      const idxDate = headers.findIndex((h) => h.includes("date") || h.includes("fecha"));
      const idxType = headers.findIndex((h) => h.includes("type") || h.includes("tipo"));
      const idxAmount = headers.findIndex(
        (h) => h.includes("amount") || h.includes("importe") || h.includes("pnl") || h.includes("profit"),
      );
      const idxFirm = headers.findIndex((h) => h.includes("firm") || h.includes("empresa"));
      const idxAccount = headers.findIndex((h) => h.includes("account") || h.includes("cuenta"));
      const idxDesc = headers.findIndex((h) => h.includes("desc") || h.includes("concepto"));

      if (idxAmount === -1) {
        setCsvError("No se encontró columna 'amount', 'importe' o 'pnl'.");
        return;
      }

      const rows = parsed.slice(1).map((cols) => {
        const rawAmt = Number((cols[idxAmount] ?? "0").replace(/[^0-9.-]/g, ""));
        const inferredType =
          idxType !== -1 && cols[idxType]
            ? cols[idxType].toLowerCase()
            : rawAmt >= 0
              ? "payout"
              : "fee";
        return {
          tx_date: normalizeDateToIso(idxDate !== -1 ? cols[idxDate] ?? "" : ""),
          type: inferredType,
          amount: Math.abs(rawAmt),
          firm_name: idxFirm !== -1 ? cols[idxFirm] : "",
          account_name: idxAccount !== -1 ? cols[idxAccount] : "",
          description: idxDesc !== -1 ? cols[idxDesc] : "Importado CSV",
        };
      });

      const res = await api.importCsv(rows);
      setCsvStatus(`Importados ${res.imported} movimientos correctamente.`);
      await onImported();
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : "Error al importar CSV");
    } finally {
      e.target.value = "";
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Gmail 24/7 y Datos CSV"
      subtitle="Automatiza recibos desde Gmail con el PC apagado o importa/exporta tus movimientos."
      maxWidthClass="max-w-2xl"
    >
      <div className="mb-5 flex gap-2 border-b border-[#232d45] pb-3">
        <button
          type="button"
          onClick={() => setTab("gmail")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "gmail"
              ? "bg-violet-600 text-white"
              : "bg-[#0f1524] text-slate-300 hover:bg-[#1e273e]"
          }`}
        >
          <Mail className="h-4 w-4" />
          Automatización Gmail 24/7
        </button>
        <button
          type="button"
          onClick={() => setTab("csv")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "csv"
              ? "bg-violet-600 text-white"
              : "bg-[#0f1524] text-slate-300 hover:bg-[#1e273e]"
          }`}
        >
          <Upload className="h-4 w-4" />
          Exportar / Importar CSV (NT)
        </button>
      </div>

      {tab === "gmail" ? (
        <div className="space-y-4">
          {gmailStats && gmailStats.totalEvents > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300">
              <span className="font-semibold">
                {gmailStats.totalEvents} correos sincronizados en Cloudflare D1
              </span>
              {gmailStats.lastEventAt && (
                <span className="text-[11px] text-emerald-300/80">
                  Último evento: {gmailStats.lastEventAt} UTC
                </span>
              )}
            </div>
          )}

          <div className="rounded-xl border border-[#232d45] bg-[#0f1524] p-4 text-xs text-slate-300 space-y-1.5">
            <p className="font-semibold text-white">Sincronización automática Gmail 24/7 (Lucid, Tradeify, Earn2Trade y Wise):</p>
            <p>
              1. El script escucha automáticamente <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">lucidtrading.com</code>,{" "}
              <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">orders@tradeify.co</code>,{" "}
              <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">support@earn2trade.com</code> y comisiones de <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">Wise (0,95 USD)</code> (la etiqueta <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">Fondeo</code> es opcional para otras empresas).
            </p>
            <p>2. Entra en <span className="text-violet-300">script.google.com</span> con tu cuenta Gmail, crea un proyecto nuevo y pega el script de abajo.</p>
            <p>
              3. <strong>Histórico inicial:</strong> como tus datos históricos ya se han conciliado directamente en la base de datos, <strong>no hace falta ejecutar <code className="rounded bg-[#1e273e] px-1 py-0.5 text-emerald-300">importLucidHistory</code></strong> (aunque si se ejecutase, el servidor evita duplicados automáticamente).
            </p>
            <p>
              4. <strong>Automático 24/7:</strong> en el icono de reloj (Activadores), programa <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">processFondeoEmails</code> cada 10 o 15 minutos para que entren solos todos los pedidos, activaciones, suspensiones y retiros futuros.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Webhook Batch URL (Apps Script)</label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={batchWebhookUrl}
                  className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-xs text-slate-200 outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyText("url", batchWebhookUrl)}
                  className="rounded-xl border border-[#232d45] bg-[#0f1524] p-2 text-slate-300 hover:text-white"
                  title="Copiar URL"
                >
                  {copiedField === "url" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">Endpoint individual también activo: {webhookUrl}</p>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">X-Webhook-Token</label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={webhookToken}
                  className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 font-mono text-xs text-slate-200 outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyText("token", webhookToken)}
                  className="rounded-xl border border-[#232d45] bg-[#0f1524] p-2 text-slate-300 hover:text-white"
                  title="Copiar token"
                >
                  {copiedField === "token" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={regenLoading}
                  className="rounded-xl border border-[#232d45] bg-[#0f1524] p-2 text-slate-300 hover:text-white"
                  title="Regenerar token"
                >
                  <RefreshCw className={`h-4 w-4 ${regenLoading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">Código Google Apps Script</span>
              <button
                type="button"
                onClick={() => copyText("script", appsScriptCode)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1 text-xs font-semibold text-white hover:bg-violet-500"
              >
                {copiedField === "script" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedField === "script" ? "Copiado" : "Copiar script"}
              </button>
            </div>
            <pre className="max-h-56 overflow-auto rounded-xl border border-[#232d45] bg-[#090d16] p-3 text-[11px] leading-relaxed text-slate-300">
              {appsScriptCode}
            </pre>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#232d45] bg-[#0f1524] p-4">
            <h3 className="text-sm font-semibold text-white">Copia de seguridad / Exportar CSV</h3>
            <p className="mt-1 text-xs text-slate-400">
              Descarga todos tus gastos y retiros en formato CSV compatible con Excel y con este tracker.
            </p>
            <button
              type="button"
              onClick={handleExportCsv}
              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              <Download className="h-4 w-4" />
              Descargar CSV ({transactions.length} movimientos)
            </button>
          </div>

          <div className="rounded-xl border border-[#232d45] bg-[#0f1524] p-4">
            <h3 className="text-sm font-semibold text-white">Importar CSV</h3>
            <p className="mt-1 text-xs text-slate-400">
              Sube un archivo CSV con columnas <code className="text-violet-300">tx_date, type, amount, firm_name, account_name, description</code> (o exportado de NinjaTrader con fecha e importe).
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#2c3857] bg-[#141b2d] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-violet-500">
              <Upload className="h-4 w-4 text-violet-400" />
              Seleccionar archivo CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleImportCsv} />
            </label>

            {csvStatus && (
              <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                {csvStatus}
              </div>
            )}
            {csvError && (
              <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {csvError}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
