import { useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Calendar,
  Check,
  DollarSign,
  Eye,
  EyeOff,
  Flame,
  Pencil,
  Percent,
  Receipt,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { CapitalChart, type CapitalPoint } from "../components/CapitalChart";
import { api } from "../lib/api";
import {
  formatDateShortEs,
  formatPercent,
  formatUsd,
  isExpenseType,
  isIncomeType,
  todayIso,
  TX_TYPE_LABELS,
} from "../lib/format";
import type { Account, Firm, Transaction } from "../types";

type DatePreset = "year" | "12m" | "month" | "all" | "custom";

interface DashboardViewProps {
  firms: Firm[];
  accounts: Account[];
  transactions: Transaction[];
  hideValues: boolean;
  onToggleHide: () => void;
  onReviewTransaction: (tx: Transaction) => void;
  onRefresh: () => Promise<void>;
}

function getPresetRange(preset: DatePreset): { from: string; to: string } {
  const now = new Date();
  const to = todayIso();
  if (preset === "all") return { from: "1970-01-01", to: "9999-12-31" };
  if (preset === "year") {
    return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` };
  }
  if (preset === "month") {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    return { from: `${y}-${m}-01`, to };
  }
  // 12m
  const d = new Date(now);
  d.setMonth(d.getMonth() - 12);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return { from: `${y}-${m}-${day}`, to };
}

export function DashboardView({
  firms,
  accounts,
  transactions,
  hideValues,
  onToggleHide,
  onReviewTransaction,
  onRefresh,
}: DashboardViewProps) {
  const [preset, setPreset] = useState<DatePreset>("year");
  const [customFrom, setCustomFrom] = useState(() => `${new Date().getFullYear()}-01-01`);
  const [customTo, setCustomTo] = useState(() => todayIso());
  const [busyId, setBusyId] = useState<number | null>(null);

  const range = useMemo(() => {
    if (preset === "custom") {
      return { from: customFrom || "1970-01-01", to: customTo || "9999-12-31" };
    }
    return getPresetRange(preset);
  }, [preset, customFrom, customTo]);

  const pendingReceipts = useMemo(
    () => transactions.filter((t) => t.pending_review === 1),
    [transactions],
  );

  const firmMap = useMemo(() => new Map(firms.map((f) => [f.id, f])), [firms]);

  const stats = useMemo(() => {
    const confirmedTx = transactions.filter(
      (t) => t.pending_review === 0 && t.tx_date >= range.from && t.tx_date <= range.to,
    );
    const rangeAccounts = accounts.filter(
      (a) => a.opened_at >= range.from && a.opened_at <= range.to,
    );

    const evalAccounts = rangeAccounts.filter((a) => a.started_as_eval === 1);
    const activeEvals = evalAccounts.filter(
      (a) => a.phase === "evaluation" && a.status === "active",
    ).length;

    const liveAccounts = rangeAccounts.filter((a) => a.ever_funded === 1);
    const activeLive = liveAccounts.filter(
      (a) => a.phase === "live" && a.status === "active",
    ).length;

    const fundedFromEvals = evalAccounts.filter((a) => a.ever_funded === 1).length;
    const fundingRatio =
      evalAccounts.length > 0 ? (fundedFromEvals / evalAccounts.length) * 100 : 0;

    const payoutAccountIds = new Set(
      confirmedTx
        .filter((t) => t.type === "payout" && t.account_id !== null)
        .map((t) => t.account_id),
    );
    const liveWithPayout = liveAccounts.filter((a) => payoutAccountIds.has(a.id)).length;
    const payoutRatio =
      liveAccounts.length > 0 ? (liveWithPayout / liveAccounts.length) * 100 : 0;
    const accountsWithPayout = rangeAccounts.filter((a) => payoutAccountIds.has(a.id)).length;
    const totalPayoutRatio =
      rangeAccounts.length > 0 ? (accountsWithPayout / rangeAccounts.length) * 100 : 0;

    let totalExpenses = 0;
    let totalIncome = 0;
    let expenseCount = 0;
    let payoutCount = 0;

    const byDay = new Map<string, { income: number; expense: number }>();

    for (const tx of confirmedTx) {
      const entry = byDay.get(tx.tx_date) ?? { income: 0, expense: 0 };
      if (isExpenseType(tx.type)) {
        totalExpenses += tx.amount;
        expenseCount += 1;
        entry.expense += tx.amount;
      } else if (isIncomeType(tx.type)) {
        totalIncome += tx.amount;
        if (tx.type === "payout") payoutCount += 1;
        entry.income += tx.amount;
      }
      byDay.set(tx.tx_date, entry);
    }

    const netProfit = totalIncome - totalExpenses;
    const roi = totalExpenses > 0 ? (netProfit / totalExpenses) * 100 : 0;
    const avgExpense =
      evalAccounts.length > 0
        ? totalExpenses / evalAccounts.length
        : expenseCount > 0
          ? totalExpenses / expenseCount
          : 0;
    const avgIncome = payoutCount > 0 ? totalIncome / payoutCount : 0;

    const sortedDays = Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b));
    let runningCapital = 0;
    let bestDay = 0;
    let worstDay = 0;
    const chartData: CapitalPoint[] = sortedDays.map(([date, val], idx) => {
      const dayNet = val.income - val.expense;
      runningCapital += dayNet;
      if (idx === 0 || dayNet > bestDay) bestDay = dayNet;
      if (idx === 0 || dayNet < worstDay) worstDay = dayNet;
      return {
        date,
        income: Math.round(val.income * 100) / 100,
        expense: Math.round(val.expense * 100) / 100,
        capital: Math.round(runningCapital * 100) / 100,
      };
    });

    const avgDaily = sortedDays.length > 0 ? netProfit / sortedDays.length : 0;

    // Firm breakdown
    const firmRows = firms
      .map((firm) => {
        const fAccounts = rangeAccounts.filter((a) => a.firm_id === firm.id);
        const fEvals = fAccounts.filter((a) => a.started_as_eval === 1);
        const fLive = fAccounts.filter((a) => a.ever_funded === 1);
        const fTx = confirmedTx.filter((t) => t.firm_id === firm.id);
        const fExpenses = fTx
          .filter((t) => isExpenseType(t.type))
          .reduce((sum, t) => sum + t.amount, 0);
        const fIncome = fTx
          .filter((t) => isIncomeType(t.type))
          .reduce((sum, t) => sum + t.amount, 0);
        const fNet = fIncome - fExpenses;
        const fRoi = fExpenses > 0 ? (fNet / fExpenses) * 100 : 0;
        const fFundingRatio =
          fEvals.length > 0
            ? (fEvals.filter((a) => a.ever_funded === 1).length / fEvals.length) * 100
            : 0;
        const fLiveWithPayout = fLive.filter((a) => payoutAccountIds.has(a.id)).length;
        const fAccountsWithPayout = fAccounts.filter((a) => payoutAccountIds.has(a.id)).length;
        const fLivePayoutRatio = fLive.length > 0 ? (fLiveWithPayout / fLive.length) * 100 : 0;
        const fTotalPayoutRatio =
          fAccounts.length > 0 ? (fAccountsWithPayout / fAccounts.length) * 100 : 0;

        return {
          firm,
          evalCount: fEvals.length,
          liveCount: fLive.length,
          fundingRatio: fFundingRatio,
          livePayoutRatio: fLivePayoutRatio,
          totalPayoutRatio: fTotalPayoutRatio,
          expenses: fExpenses,
          income: fIncome,
          net: fNet,
          roi: fRoi,
          hasActivity: fAccounts.length > 0 || fTx.length > 0,
        };
      })
      .filter((r) => r.hasActivity);

    return {
      evalCount: evalAccounts.length,
      activeEvals,
      liveCount: liveAccounts.length,
      activeLive,
      fundingRatio,
      payoutRatio,
      totalPayoutRatio,
      totalExpenses,
      totalIncome,
      netProfit,
      roi,
      avgExpense,
      avgIncome,
      chartData,
      bestDay,
      worstDay,
      avgDaily,
      payoutCount,
      firmRows,
    };
  }, [accounts, firms, range.from, range.to, transactions]);

  async function quickConfirmReceipt(tx: Transaction) {
    setBusyId(tx.id);
    try {
      await api.updateTransaction(tx.id, {
        firm_id: tx.firm_id,
        account_id: tx.account_id,
        type: tx.type,
        amount: tx.amount,
        tx_date: tx.tx_date,
        description: tx.description,
        pending_review: 0,
      });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function discardReceipt(id: number) {
    setBusyId(id);
    try {
      await api.deleteTransaction(id);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Dashboard</h1>
          <p className="text-sm text-slate-400">Resumen de tu rendimiento (USD)</p>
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

          <div className="inline-flex items-center gap-2 rounded-xl border border-[#232d45] bg-[#141b2d] px-3 py-1.5 text-xs text-slate-300">
            <Calendar className="h-4 w-4 text-violet-400" />
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as DatePreset)}
              className="bg-transparent text-xs font-medium text-slate-200 outline-none"
            >
              <option value="year" className="bg-[#141b2d]">Este año</option>
              <option value="12m" className="bg-[#141b2d]">Últimos 12 meses</option>
              <option value="month" className="bg-[#141b2d]">Este mes</option>
              <option value="all" className="bg-[#141b2d]">Todo el historial</option>
              <option value="custom" className="bg-[#141b2d]">Rango personalizado</option>
            </select>
          </div>

          {preset === "custom" && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="rounded-xl border border-[#232d45] bg-[#141b2d] px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-violet-500"
              />
              <span className="text-xs text-slate-500">→</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="rounded-xl border border-[#232d45] bg-[#141b2d] px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-violet-500"
              />
            </div>
          )}
        </div>
      </div>

      {/* Pending Gmail Receipts Banner */}
      {pendingReceipts.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
            <AlertCircle className="h-4 w-4" />
            <span>
              {pendingReceipts.length}{" "}
              {pendingReceipts.length === 1
                ? "recibo recibido desde Gmail pendiente de revisar"
                : "recibos recibidos desde Gmail pendientes de revisar"}
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {pendingReceipts.map((tx) => {
              const firmName = tx.firm_id ? firmMap.get(tx.firm_id)?.name : "Sin empresa";
              return (
                <div
                  key={tx.id}
                  className="flex flex-col justify-between gap-2 rounded-xl border border-amber-500/20 bg-[#141b2d]/90 px-3.5 py-2.5 sm:flex-row sm:items-center"
                >
                  <div className="text-xs">
                    <span className="font-semibold text-white">
                      {TX_TYPE_LABELS[tx.type]} · {formatUsd(tx.amount, hideValues)}
                    </span>
                    <span className="ml-2 text-slate-400">
                      {formatDateShortEs(tx.tx_date)} · {firmName} · {tx.description}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === tx.id}
                      onClick={() => quickConfirmReceipt(tx)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30"
                    >
                      <Check className="h-3.5 w-3.5" /> Confirmar
                    </button>
                    <button
                      type="button"
                      disabled={busyId === tx.id}
                      onClick={() => onReviewTransaction(tx)}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-600/20 px-2.5 py-1 text-xs font-medium text-violet-300 hover:bg-violet-600/30"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Asignar
                    </button>
                    <button
                      type="button"
                      disabled={busyId === tx.id}
                      onClick={() => discardReceipt(tx.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600/20 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-600/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Descartar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 6 Primary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Evaluaciones */}
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
              <Activity className="h-5 w-5" />
            </div>
            <span className="text-xs font-medium text-emerald-400">
              ↑ {stats.activeEvals} en progreso
            </span>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Evaluaciones</p>
          <p className="mt-1 text-2xl font-bold text-white">{stats.evalCount}</p>
        </div>

        {/* Cuentas Live */}
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Trophy className="h-5 w-5" />
            </div>
            <span className="text-xs font-medium text-emerald-400">
              ↑ {stats.activeLive} activas
            </span>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Cuentas Live</p>
          <p className="mt-1 text-2xl font-bold text-white">{stats.liveCount}</p>
        </div>

        {/* Funding Ratio */}
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400">
              <Percent className="h-5 w-5" />
            </div>
            <div className="flex flex-col items-end gap-0.5 text-right">
              <span className="text-xs font-medium text-emerald-400">
                ↑ Retiros Live: {formatPercent(stats.payoutRatio, hideValues)}
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                Sobre total: {formatPercent(stats.totalPayoutRatio, hideValues)}
              </span>
            </div>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Funding Ratio</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {formatPercent(stats.fundingRatio, hideValues)}
          </p>
        </div>

        {/* Gastos Totales */}
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
              <Receipt className="h-5 w-5" />
            </div>
            <span className="text-xs font-medium text-red-400">
              ↓ Promedio: {formatUsd(stats.avgExpense, hideValues)}
            </span>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Gastos Totales</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {formatUsd(stats.totalExpenses, hideValues)}
          </p>
        </div>

        {/* Ganancias Totales */}
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <DollarSign className="h-5 w-5" />
            </div>
            <span className="text-xs font-medium text-emerald-400">
              ↑ Promedio: {formatUsd(stats.avgIncome, hideValues)}
            </span>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Ganancias Totales</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {formatUsd(stats.totalIncome, hideValues)}
          </p>
        </div>

        {/* Beneficio Neto */}
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-5">
          <div className="flex items-start justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <TrendingUp className="h-5 w-5" />
            </div>
            <span
              className={`text-xs font-medium ${
                stats.roi >= 0 ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {stats.roi >= 0 ? "↑" : "↓"} ROI: {formatPercent(stats.roi, hideValues)}
            </span>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Beneficio Neto</p>
          <p
            className={`mt-1 text-2xl font-bold ${
              stats.netProfit >= 0 ? "text-white" : "text-red-400"
            }`}
          >
            {formatUsd(stats.netProfit, hideValues)}
          </p>
        </div>
      </div>

      {/* Evolución del Capital */}
      <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-6">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-white">Evolución del Capital</h2>
          <p className="text-xs text-slate-400">Seguimiento de tu rendimiento en el tiempo</p>
        </div>
        <CapitalChart data={stats.chartData} hideValues={hideValues} />
      </div>

      {/* 4 Secondary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Mejor Día</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">
            {formatUsd(stats.bestDay, hideValues)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Mayor ganancia diaria</p>
        </div>

        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Peor Día</span>
            <TrendingDown className="h-4 w-4 text-red-400" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">
            {formatUsd(stats.worstDay, hideValues)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Mayor pérdida diaria</p>
        </div>

        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Promedio Diario</span>
            <Activity className="h-4 w-4 text-violet-400" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">
            {formatUsd(stats.avgDaily, hideValues)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Cambio promedio por día activo</p>
        </div>

        <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Retiros</span>
            <Flame className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">{stats.payoutCount}</p>
          <p className="mt-1 text-[11px] text-slate-500">Número de retiros realizados</p>
        </div>
      </div>

      {/* Análisis por Empresa */}
      <div className="rounded-2xl border border-[#232d45] bg-[#141b2d] p-6">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-white">Análisis por Empresa</h2>
          <p className="text-xs text-slate-400">Rendimiento detallado de cada prop firm</p>
        </div>

        {stats.firmRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">
            Todavía no hay actividad registrada en este periodo.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#232d45] text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-3 pr-4">Empresa</th>
                  <th className="px-3 py-3 text-right">Evaluaciones</th>
                  <th className="px-3 py-3 text-right">Live</th>
                  <th className="px-3 py-3 text-right">Funding Ratio</th>
                  <th className="px-3 py-3 text-right">Retiros (Live / Total)</th>
                  <th className="px-3 py-3 text-right">Gastos</th>
                  <th className="px-3 py-3 text-right">Ganancias</th>
                  <th className="px-3 py-3 text-right">Beneficio Neto</th>
                  <th className="py-3 pl-3 text-right">ROI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f2940] text-xs">
                {stats.firmRows.map((row) => (
                  <tr key={row.firm.id} className="hover:bg-[#192238]/60">
                    <td className="py-3 pr-4 font-medium text-white">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: row.firm.color }}
                        />
                        {row.firm.name}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right text-slate-300">{row.evalCount}</td>
                    <td className="px-3 py-3 text-right text-slate-300">{row.liveCount}</td>
                    <td className="px-3 py-3 text-right text-slate-300">
                      {formatPercent(row.fundingRatio, hideValues)}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-300">
                      <span>{formatPercent(row.livePayoutRatio, hideValues)}</span>
                      <span className="text-slate-500"> / </span>
                      <span className="text-slate-400">
                        {formatPercent(row.totalPayoutRatio, hideValues)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-red-400">
                      {formatUsd(row.expenses, hideValues)}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-emerald-400">
                      {formatUsd(row.income, hideValues)}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-semibold ${
                        row.net >= 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {formatUsd(row.net, hideValues, true)}
                    </td>
                    <td
                      className={`py-3 pl-3 text-right font-medium ${
                        row.roi >= 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {formatPercent(row.roi, hideValues)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
