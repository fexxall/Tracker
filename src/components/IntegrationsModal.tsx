import { useMemo, useState, type ChangeEvent } from "react";
import { Check, Copy, Download, Mail, RefreshCw, Upload } from "lucide-react";
import { Modal } from "./Modal";
import { api } from "../lib/api";
import type { Account, Firm, Transaction } from "../types";

interface IntegrationsModalProps {
  open: boolean;
  onClose: () => void;
  webhookToken: string;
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

  const webhookUrl =
    typeof window !== "undefined" ? `${window.location.origin}/api/webhook/email` : "/api/webhook/email";

  const appsScriptCode = useMemo(() => {
    return `/**
 * Tracker Fondeo — Sincronizador 24/7 de recibos desde Gmail
 * 1) Crea una etiqueta llamada "Fondeo" en Gmail (y un filtro para tus prop firms / Rise / Stripe).
 * 2) Opcional: añade una API Key gratuita de Gemini en GEMINI_API_KEY para lectura inteligente.
 * 3) Activa un Activador (Trigger) por tiempo cada 15 minutos ejecutando processFondeoEmails().
 */
const TRACKER_WEBHOOK_URL = "${webhookUrl}";
const TRACKER_TOKEN = "${webhookToken}";
const SOURCE_LABEL = "Fondeo";
const DONE_LABEL = "Fondeo/Procesado";
const GEMINI_API_KEY = ""; // Opcional (https://aistudio.google.com/apikey)

function processFondeoEmails() {
  const sourceLabel = GmailApp.getUserLabelByName(SOURCE_LABEL);
  if (!sourceLabel) return;
  const doneLabel = GmailApp.getUserLabelByName(DONE_LABEL) || GmailApp.createLabel(DONE_LABEL);

  const threads = sourceLabel.getThreads(0, 20);
  threads.forEach((thread) => {
    const alreadyDone = thread.getLabels().some((l) => l.getName() === DONE_LABEL);
    if (alreadyDone) return;

    const messages = thread.getMessages();
    messages.forEach((msg) => {
      const parsed = parseReceipt(msg);
      if (parsed && parsed.amount > 0) {
        sendToTracker({
          messageId: msg.getId(),
          from: msg.getFrom(),
          subject: msg.getSubject(),
          txDate: Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), "yyyy-MM-dd"),
          firmName: parsed.firmName,
          type: parsed.type,
          amount: parsed.amount,
          description: parsed.description,
          autoConfirm: false
        });
      }
    });

    thread.addLabel(doneLabel);
  });
}

function parseReceipt(msg) {
  const subject = msg.getSubject() || "";
  const body = (msg.getPlainBody() || "").slice(0, 3500);
  const from = msg.getFrom() || "";

  if (GEMINI_API_KEY) {
    try {
      const prompt = 'Extrae de este email un JSON estricto con {"firmName": string, "type": "evaluation"|"reset"|"activation"|"payout"|"fee"|"refund", "amount": number, "description": string}. Importe en USD.\\nFrom: ' + from + '\\nSubject: ' + subject + '\\nBody:\\n' + body;
      const res = UrlFetchApp.fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + GEMINI_API_KEY, {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      const json = JSON.parse(res.getContentText());
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return JSON.parse(text);
    } catch (e) {}
  }

  const text = (subject + " " + body).toLowerCase();
  const amountMatch = (subject + " " + body).match(/(?:usd|\\$)\\s*([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?)/i);
  const amount = amountMatch ? Number(amountMatch[1].replace(/,/g, "")) : 0;

  let type = "evaluation";
  if (/payout|withdrawal|retiro|sent you|payment from rise/i.test(text)) type = "payout";
  else if (/reset/i.test(text)) type = "reset";
  else if (/activation|funded/i.test(text)) type = "activation";
  else if (/refund|reembolso/i.test(text)) type = "refund";

  return { firmName: "", type: type, amount: amount, description: subject.slice(0, 90) };
}

function sendToTracker(payload) {
  UrlFetchApp.fetch(TRACKER_WEBHOOK_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "X-Webhook-Token": TRACKER_TOKEN },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}`;
  }, [webhookToken, webhookUrl]);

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
          <div className="rounded-xl border border-[#232d45] bg-[#0f1524] p-4 text-xs text-slate-300 space-y-1.5">
            <p className="font-semibold text-white">Cómo conectarlo gratis en 2 minutos:</p>
            <p>1. En tu Gmail, crea un filtro para las facturas/retiros de tus empresas y aplícales la etiqueta <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">Fondeo</code>.</p>
            <p>2. Entra en <span className="text-violet-300">script.google.com</span>, crea un proyecto nuevo y pega el script de abajo.</p>
            <p>3. En el relojito lateral (Activadores), programa <code className="rounded bg-[#1e273e] px-1.5 py-0.5 text-violet-300">processFondeoEmails</code> cada 15 minutos.</p>
            <p>4. Los recibos llegarán automáticamente a tu Dashboard como <strong>pendientes de confirmar</strong> para que con 1 clic los asignes a la cuenta correcta.</p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Webhook URL</label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={webhookUrl}
                  className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-xs text-slate-200 outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyText("url", webhookUrl)}
                  className="rounded-xl border border-[#232d45] bg-[#0f1524] p-2 text-slate-300 hover:text-white"
                  title="Copiar URL"
                >
                  {copiedField === "url" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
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
