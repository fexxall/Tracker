import { Fragment, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { MonthlyPnlChart, type MonthlyPnlPoint } from "../components/MonthlyPnlChart";
import { api } from "../lib/api";
import {
  formatDateShortEs,
  formatMonthEs,
  formatPercent,
  formatUsd,
  isExpenseType,
  isIncomeType,
  TX_TYPE_LABELS,
} from "../lib/format";
import type { Firm, Transaction } from "../types";

type PeriodKey = "12m" | "2026" | "2025" | "all";

interface PnlViewProps {
  firms: Firm[];
  transactions: Transaction[];
  hideValues: boolean;
  onToggleHide: () => void;
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onRefresh: () => Promise<void>;
}

function buildMonthList(period: PeriodKey, txs: Transaction[]): string[] {
  const now = new Date();
  if (period === "12m") {
    const months: string[] = [];
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    return months;
  }
  if (period === "2026" || period === "2025") {
    return Array.from({ length: 12 }, (_, idx) => `${period}-${String(idx + 1).padStart(2, "0")}`);
  }
  const set = new Set(txs.map((t) => t.tx_date.slice(0, 7)));
  return Array.from(set).sort();
}

export function PnlView({
  firms,
  transactions,
  hideValues,
  onToggleHide,
  onAddTransaction,
  onEditTransaction,
  onRefresh,
}: PnlViewProps) {
  const [period, setPeriod] = useState<PeriodKey>("12m");
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);

  const firmMap = useMemo(() => new Map(firms.map((f) => [f.id, f.name])), [firms]);

  const { monthsData, totalIncome, totalExpenses, netProfit, marginPct, txByMonth } = useMemo(() => {
    const confirmed = transactions.filter((t) => t.pending_review === 0);
    const months = buildMonthList(period, confirmed);

    const grouped = new Map<string, Transaction[]>();
    for (const tx of confirmed) {
      const m = tx.tx_date.slice(0, 7);
      const arr = grouped.get(m) ?? [];
      arr.push(tx);
      grouped.set(m, arr);
    }

    let totInc = 0;
    let totExp = 0;

    const points: MonthlyPnlPoint[] = months.map((month) => {
      const list = grouped.get(month) ?? [];
      let inc = 0;
      let exp = 0;
      for (const tx of list) {
        if (isIncomeType(tx.type)) inc += tx.amount;
        else if (isExpenseType(tx.type)) exp += tx.amount;
      }
      totInc += inc;
      totExp += exp;
      return {
        month,
        income: Math.round(inc * 100) / 100,
        expense: Math.round(exp * 100) / 100,
        net: Math.round((inc - exp) * 100) / 100,
      };
    });

    const net = totInc - totExp;
    const margin = totInc > 0 ? (net / totInc) * 100 : 0;

    return {
      monthsData: points,
      totalIncome: totInc,
      totalExpenses: totExp,
      netProfit: net,
      marginPct: margin,
      txByMonth: grouped,
    };
  }, [period, transactions]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Pérdidas y Ganancias</h1>
          <p className="text-sm text-slate-400">Ingresos, gastos y beneficio neto por mes (USD)</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleHide}
            className="inline-flex items-center gap-2 rounded-xl border border-[#232d45] bg-[#141b2d] px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-violet-500/60 hover:text-white"
          >
            {hideValues ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {hideValues ? "Mostrar valores" : "Ocultar valores"}
          </button>

          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodKey)}
            className="rounded-xl border border-[#232d45] bg-[#141b2d] px-3.5 py-2 text-xs font-medium text-slate-200 outline-none focus:border-violet-500"
          >
            <option value="12m">Últimos 12 meses</option>
            <option value="2026">2026</option>
            <option value="2025">2025</option>
            <option value="all">Todo</option>
          </select>

          <button
            type="button"
            onClick={onAddTransaction}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" />
            Añadir Movimiento
          </button>
        </div>
      </div>

      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <TrendingUp className="h-5 w-5" />
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Ingresos totales</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {formatUsd(totalIncome, hideValues)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
            <TrendingDown className="h-5 w-5" />
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Gastos totales</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {formatUsd(totalExpenses, hideValues)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Wallet className="h-5 w-5" />
            </div>
            <span
              className={`text-xs font-medium ${
                marginPct >= 0 ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {marginPct >= 0 ? "↑" : "↓"} {formatPercent(marginPct, hideValues)} margen
            </span>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Beneficio neto</p>
          <p
            className={`mt-1 text-2xl font-bold ${
              netProfit >= 0 ? "text-white" : "text-red-400"
            }`}
          >
            {formatUsd(netProfit, hideValues)}
          </p>
        </div>
      </div>

      {/* Evolución Mensual Chart */}
      <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-6">
        <h2 className="mb-4 text-base font-semibold text-white">Evolución mensual</h2>
        <MonthlyPnlChart data={monthsData} hideValues={hideValues} />
      </div>

      {/* Detalle por mes */}
      <div className="overflow-hidden rounded-2xl border border-[#232d45] bg-[#141b2d]">
        <div className="border-b border-[#232d45] px-6 py-4">
          <h2 className="text-base font-semibold text-white">Detalle por mes</h2>
          <p className="text-xs text-slate-400">Pulsa en un mes para ver, editar o borrar movimientos</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#232d45] text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-6 py-3">Mes</th>
                <th className="px-4 py-3 text-right">Ingresos</th>
                <th className="px-4 py-3 text-right">Gastos</th>
                <th className="px-6 py-3 text-right">Neto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f2940] text-xs">
              {monthsData.map((row) => {
                const isOpen = expandedMonth === row.month;
                const monthTxs = txByMonth.get(row.month) ?? [];
                return (
                  <Fragment key={row.month}>
                    <tr
                      onClick={() => setExpandedMonth(isOpen ? null : row.month)}
                      className="cursor-pointer transition hover:bg-[#192238]/70"
                    >
                      <td className="px-6 py-3.5 font-medium text-slate-200">
                        <span className="inline-flex items-center gap-2">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-violet-400" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-slate-500" />
                          )}
                          {formatMonthEs(row.month)}
                          {monthTxs.length > 0 && (
                            <span className="rounded-full bg-[#1e273e] px-2 py-0.5 text-[10px] text-slate-400">
                              {monthTxs.length}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-emerald-400">
                        {formatUsd(row.income, hideValues)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-red-400">
                        {formatUsd(row.expense, hideValues)}
                      </td>
                      <td
                        className={`px-6 py-3.5 text-right font-semibold ${
                          row.net >= 0 ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {formatUsd(row.net, hideValues)}
                      </td>
                    </tr>

                    {isOpen && (
                      <tr className="bg-[#0f1524]">
                        <td colSpan={4} className="px-8 py-4">
                          {monthTxs.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No hay movimientos registrados este mes.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {monthTxs.map((tx) => {
                                const income = isIncomeType(tx.type);
                                return (
                                  <div
                                    key={tx.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#232d45] bg-[#141b2d] px-3.5 py-2.5"
                                  >
                                    <div>
                                      <span className="font-semibold text-white">
                                        {TX_TYPE_LABELS[tx.type]}
                                      </span>
                                      <span className="ml-2 text-slate-400">
                                        {formatDateShortEs(tx.tx_date)}
                                      </span>
                                      {tx.firm_id && (
                                        <span className="ml-2 rounded bg-[#1e273e] px-1.5 py-0.5 text-[10px] text-slate-300">
                                          {firmMap.get(tx.firm_id) ?? ""}
                                        </span>
                                      )}
                                      {tx.description && (
                                        <div className="mt-0.5 text-[11px] text-slate-400">
                                          {tx.description}
                                        </div>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-3">
                                      <span
                                        className={`font-semibold ${
                                          income ? "text-emerald-400" : "text-red-400"
                                        }`}
                                      >
                                        {income ? "+" : "-"}
                                        {formatUsd(tx.amount, hideValues)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => onEditTransaction(tx)}
                                        className="rounded p-1 text-slate-400 hover:bg-[#1e273e] hover:text-white"
                                        title="Editar"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await api.deleteTransaction(tx.id);
                                          await onRefresh();
                                        }}
                                        className="rounded p-1 text-slate-400 hover:bg-[#1e273e] hover:text-red-400"
                                        title="Eliminar"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
