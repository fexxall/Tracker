import type { TransactionType } from "../types";

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usdCompactFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function formatUsd(value: number, hideValues = false, signed = false): string {
  if (hideValues) return "••••";
  const rounded = Math.round(value * 100) / 100;
  const formatted = usdFormatter.format(Math.abs(rounded));
  if (rounded < 0) return `-${formatted}`;
  if (signed && rounded > 0) return `+${formatted}`;
  return formatted;
}

export function formatUsdCompact(value: number, hideValues = false): string {
  if (hideValues) return "••••";
  const rounded = Math.round(value);
  const formatted = usdCompactFormatter.format(Math.abs(rounded));
  return rounded < 0 ? `-${formatted}` : formatted;
}

export function formatPercent(value: number, hideValues = false): string {
  if (hideValues) return "••%";
  return `${value.toFixed(1)}%`;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isExpenseType(type: TransactionType): boolean {
  return type === "evaluation" || type === "reset" || type === "activation" || type === "fee";
}

export function isIncomeType(type: TransactionType): boolean {
  return type === "payout" || type === "refund";
}

export const TX_TYPE_LABELS: Record<TransactionType, string> = {
  evaluation: "Evaluación",
  reset: "Reset",
  activation: "Activación",
  payout: "Retiro",
  fee: "Comisión / Otro gasto",
  refund: "Reembolso",
};

const MONTHS_ES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

export function formatDateShortEs(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-");
  const monthIdx = Number(m) - 1;
  return `${Number(d)} ${MONTHS_ES[monthIdx] ?? m} ${y.slice(2)}`;
}

export function formatMonthEs(yyyyMm: string): string {
  if (!/^\d{4}-\d{2}$/.test(yyyyMm)) return yyyyMm;
  const [y, m] = yyyyMm.split("-");
  const monthIdx = Number(m) - 1;
  return `${MONTHS_ES[monthIdx] ?? m} ${y}`;
}
