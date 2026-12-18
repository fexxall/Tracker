import { useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  DollarSign,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import { Modal } from "../components/Modal";
import { api } from "../lib/api";
import {
  formatDateShortEs,
  formatUsd,
  isExpenseType,
  isIncomeType,
  todayIso,
  TX_TYPE_LABELS,
} from "../lib/format";
import type { Account, AccountPhase, AccountStatus, Firm, Transaction } from "../types";

interface AccountsViewProps {
  firms: Firm[];
  accounts: Account[];
  transactions: Transaction[];
  hideValues: boolean;
  onRefresh: () => Promise<void>;
  onAddTxForAccount: (account: Account) => void;
  onEditTransaction: (tx: Transaction) => void;
}

function parseConsistencyInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Math.round(Number(trimmed));
  return Number.isFinite(n) && n >= 1 && n <= 100 ? n : null;
}

function syncConsistencyInName(name: string, rawPct: string): string {
  const withoutPct = name
    .replace(/\s*·\s*\d{1,3}%(?=\s|$|·)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const suffixMatch = withoutPct.match(/^(.*?)\s*(?:·\s*(#[A-Za-z0-9]+))$/);
  const base = (suffixMatch ? suffixMatch[1] : withoutPct).trim();
  const suffix = suffixMatch ? ` · ${suffixMatch[2]}` : "";
  const pct = parseConsistencyInput(rawPct);
  if (pct !== null) {
    return `${base} · ${pct}%${suffix}`.trim();
  }
  return `${base}${suffix}`.trim();
}

export function AccountsView({
  firms,
  accounts,
  transactions,
  hideValues,
  onRefresh,
  onAddTxForAccount,
  onEditTransaction,
}: AccountsViewProps) {
  const [phaseFilter, setPhaseFilter] = useState<"all" | AccountPhase>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AccountStatus>("active");
  const [firmFilter, setFirmFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // New Account Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newFirmId, setNewFirmId] = useState<string>("");
  const [newName, setNewName] = useState("");
  const [newSize, setNewSize] = useState("25000");
  const [newPhase, setNewPhase] = useState<AccountPhase>("evaluation");
  const [newCost, setNewCost] = useState("");
  const [newOpenedAt, setNewOpenedAt] = useState(todayIso());
  const [newExternalId, setNewExternalId] = useState("");
  const [newConsistency, setNewConsistency] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [savingCreate, setSavingCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Quick Action Modal (reset / activate / payout)
  const [quickAction, setQuickAction] = useState<{
    kind: "reset" | "activate" | "payout";
    account: Account;
  } | null>(null);
  const [quickAmount, setQuickAmount] = useState("");
  const [quickDate, setQuickDate] = useState(todayIso());
  const [quickDesc, setQuickDesc] = useState("");
  const [quickExternalId, setQuickExternalId] = useState("");
  const [savingQuick, setSavingQuick] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  // Edit Account & Movements Modal
  const [editAccount, setEditAccount] = useState<Account | null>(null);
  const [editFirmId, setEditFirmId] = useState("");
  const [editName, setEditName] = useState("");
  const [editSize, setEditSize] = useState("0");
  const [editPhase, setEditPhase] = useState<AccountPhase>("evaluation");
  const [editStatus, setEditStatus] = useState<AccountStatus>("active");
  const [editOpenedAt, setEditOpenedAt] = useState("");
  const [editExternalId, setEditExternalId] = useState("");
  const [editConsistency, setEditConsistency] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const firmMap = useMemo(() => new Map(firms.map((f) => [f.id, f])), [firms]);

  const txByAccount = useMemo(() => {
    const map = new Map<number, Transaction[]>();
    for (const tx of transactions) {
      if (tx.account_id === null || tx.pending_review === 1) continue;
      const list = map.get(tx.account_id) ?? [];
      list.push(tx);
      map.set(tx.account_id, list);
    }
    return map;
  }, [transactions]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((a) => {
      if (phaseFilter !== "all" && a.phase !== phaseFilter) return false;
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (firmFilter !== "all" && String(a.firm_id) !== firmFilter) return false;
      if (q) {
        const firmName = firmMap.get(a.firm_id)?.name ?? "";
        const haystack = `${a.name} ${a.external_id} ${a.notes} ${firmName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [accounts, firmFilter, firmMap, phaseFilter, searchQuery, statusFilter]);

  function defaultConsistencyForFirm(firmIdStr: string): string {
    const slug = firmMap.get(Number(firmIdStr))?.slug;
    if (slug === "lucid-trading") return "40";
    if (slug === "earn2trade") return "30";
    return "";
  }

  function openCreateModal() {
    const firstFirmId = firms[0] ? String(firms[0].id) : "";
    setNewFirmId(firstFirmId);
    setNewName("");
    setNewSize("25000");
    setNewPhase("evaluation");
    setNewCost("");
    setNewOpenedAt(todayIso());
    setNewExternalId("");
    setNewConsistency(defaultConsistencyForFirm(firstFirmId));
    setNewNotes("");
    setCreateError(null);
    setCreateOpen(true);
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    const firmIdNum = Number(newFirmId);
    if (!firmIdNum || !newName.trim()) {
      setCreateError("Selecciona una empresa y escribe un nombre.");
      return;
    }

    const parsedPct = parseConsistencyInput(newConsistency);
    const finalName =
      parsedPct !== null ? syncConsistencyInName(newName.trim(), String(parsedPct)) : newName.trim();

    setSavingCreate(true);
    try {
      await api.createAccount({
        firm_id: firmIdNum,
        name: finalName,
        account_size: Number(newSize) || 0,
        external_id: newExternalId.trim(),
        consistency_pct: parsedPct,
        phase: newPhase,
        opened_at: newOpenedAt,
        notes: newNotes.trim(),
        initial_cost: Number(newCost) || 0,
      });
      await onRefresh();
      setCreateOpen(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Error al crear cuenta");
    } finally {
      setSavingCreate(false);
    }
  }

  function openQuickModal(kind: "reset" | "activate" | "payout", account: Account) {
    setQuickAction({ kind, account });
    setQuickAmount(kind === "activate" ? "0" : "");
    setQuickDate(todayIso());
    setQuickDesc("");
    setQuickExternalId("");
    setQuickError(null);
  }

  async function handleQuickSubmit(e: FormEvent) {
    e.preventDefault();
    if (!quickAction) return;
    setQuickError(null);
    const amt = Number(quickAmount || "0");
    if (!Number.isFinite(amt) || amt < 0 || (quickAction.kind === "payout" && amt <= 0)) {
      setQuickError("Introduce un importe válido en USD.");
      return;
    }

    setSavingQuick(true);
    try {
      const payload = { amount: amt, tx_date: quickDate, description: quickDesc.trim() || undefined };
      if (quickAction.kind === "reset") {
        await api.resetAccount(quickAction.account.id, {
          ...payload,
          new_external_id: quickExternalId.trim() || undefined,
        });
      } else if (quickAction.kind === "activate") {
        await api.activateAccount(quickAction.account.id, payload);
      } else {
        await api.payoutAccount(quickAction.account.id, payload);
      }
      await onRefresh();
      setQuickAction(null);
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : "Error al guardar acción");
    } finally {
      setSavingQuick(false);
    }
  }

  function openEditModal(account: Account) {
    setEditAccount(account);
    setEditFirmId(String(account.firm_id));
    setEditName(account.name);
    setEditSize(String(account.account_size));
    setEditPhase(account.phase);
    setEditStatus(account.status);
    setEditOpenedAt(account.opened_at);
    setEditExternalId(account.external_id);
    setEditConsistency(
      account.consistency_pct !== null && account.consistency_pct !== undefined
        ? String(account.consistency_pct)
        : "",
    );
    setEditNotes(account.notes);
  }

  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editAccount) return;
    setSavingEdit(true);
    try {
      const parsedPct = parseConsistencyInput(editConsistency);
      await api.updateAccount(editAccount.id, {
        firm_id: Number(editFirmId),
        name: editName.trim(),
        account_size: Number(editSize) || 0,
        external_id: editExternalId.trim(),
        consistency_pct: parsedPct,
        phase: editPhase,
        status: editStatus,
        opened_at: editOpenedAt,
        funded_at: editAccount.funded_at,
        notes: editNotes.trim(),
      });
      await onRefresh();
      setEditAccount(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteAccount(id: number) {
    if (!window.confirm("¿Eliminar esta cuenta y todos sus movimientos asociados?")) return;
    await api.deleteAccount(id);
    await onRefresh();
    setEditAccount(null);
  }

  async function handleToggleStatus(account: Account) {
    await api.toggleAccountStatus(account.id);
    await onRefresh();
  }

  const editAccountTxs = editAccount ? txByAccount.get(editAccount.id) ?? [] : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Cuentas</h1>
        <p className="text-sm text-slate-400">Gestiona tus cuentas de fondeo</p>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#232d45] bg-[#141b2d] p-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400">TIPO:</span>
            <div className="inline-flex rounded-xl border border-[#232d45] bg-[#0f1524] p-0.5 text-xs">
              {[
                { key: "all", label: "Todas" },
                { key: "evaluation", label: "Evaluación" },
                { key: "live", label: "Live" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPhaseFilter(opt.key as "all" | AccountPhase)}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    phaseFilter === opt.key
                      ? "bg-violet-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400">ESTADO:</span>
            <div className="inline-flex rounded-xl border border-[#232d45] bg-[#0f1524] p-0.5 text-xs">
              {[
                { key: "all", label: "Todos" },
                { key: "active", label: "Activas" },
                { key: "suspended", label: "Suspendidas" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStatusFilter(opt.key as "all" | AccountStatus)}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    statusFilter === opt.key
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400">EMPRESA:</span>
            <select
              value={firmFilter}
              onChange={(e) => setFirmFilter(e.target.value)}
              className="rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-violet-500"
            >
              <option value="all">Todas</option>
              {firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex-1 min-w-[180px] sm:max-w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar ID, nombre o nota..."
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
        >
          <Plus className="h-4 w-4" />
          Nueva Cuenta
        </button>
      </div>

      {/* Accounts Table */}
      <div className="overflow-hidden rounded-2xl border border-[#232d45] bg-[#141b2d]">
        {filteredAccounts.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No hay cuentas que coincidan con estos filtros.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#232d45] text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-3.5">Nombre</th>
                  <th className="px-4 py-3.5">Tipo</th>
                  <th className="px-4 py-3.5">Estado</th>
                  <th className="px-4 py-3.5">Empresa</th>
                  <th className="px-4 py-3.5 text-right">Gastos</th>
                  <th className="px-4 py-3.5 text-right">Ganancias</th>
                  <th className="px-4 py-3.5 text-right">Beneficio</th>
                  <th className="px-5 py-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f2940] text-xs">
                {filteredAccounts.map((acc) => {
                  const accTxs = txByAccount.get(acc.id) ?? [];
                  const expenses = accTxs
                    .filter((t) => isExpenseType(t.type))
                    .reduce((s, t) => s + t.amount, 0);
                  const income = accTxs
                    .filter((t) => isIncomeType(t.type))
                    .reduce((s, t) => s + t.amount, 0);
                  const net = income - expenses;
                  const firm = firmMap.get(acc.firm_id);

                  return (
                    <tr key={acc.id} className="hover:bg-[#192238]/60">
                      <td className="px-5 py-3.5 font-medium text-white">
                        <div>{acc.name}</div>
                        {acc.external_id && (
                          <div className="font-mono text-[11px] text-slate-400">
                            ID: {acc.external_id}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            acc.phase === "live"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-400/20 text-amber-300"
                          }`}
                        >
                          {acc.phase === "live" ? "Live" : "Evaluación"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                            acc.status === "active"
                              ? "bg-blue-500/20 text-blue-300"
                              : "bg-slate-600/30 text-slate-400"
                          }`}
                        >
                          {acc.status === "active" ? "Activa" : "Suspendida"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-300">{firm?.name ?? "—"}</td>
                      <td className="px-4 py-3.5 text-right font-medium text-red-400">
                        {formatUsd(expenses, hideValues)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-emerald-400">
                        {formatUsd(income, hideValues)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-semibold ${
                          net >= 0 ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {formatUsd(net, hideValues)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Resetear evaluación"
                            onClick={() => openQuickModal("reset", acc)}
                            className="rounded-lg p-1.5 text-amber-400 hover:bg-[#1e273e]"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>

                          {acc.phase === "evaluation" && (
                            <button
                              type="button"
                              title="Activar a Live"
                              onClick={() => openQuickModal("activate", acc)}
                              className="rounded-lg p-1.5 text-emerald-400 hover:bg-[#1e273e]"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            title="Registrar retiro"
                            onClick={() => openQuickModal("payout", acc)}
                            className="rounded-lg p-1.5 text-emerald-300 hover:bg-[#1e273e]"
                          >
                            <DollarSign className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            title={acc.status === "active" ? "Suspender cuenta" : "Reactivar cuenta"}
                            onClick={() => handleToggleStatus(acc)}
                            className={`rounded-lg p-1.5 hover:bg-[#1e273e] ${
                              acc.status === "active"
                                ? "text-slate-400 hover:text-red-400"
                                : "text-slate-400 hover:text-emerald-400"
                            }`}
                          >
                            {acc.status === "active" ? (
                              <XCircle className="h-4 w-4" />
                            ) : (
                              <PlayCircle className="h-4 w-4" />
                            )}
                          </button>

                          <button
                            type="button"
                            title="Editar cuenta y movimientos"
                            onClick={() => openEditModal(acc)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1e273e] hover:text-white"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Account Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nueva Cuenta"
        subtitle="Registra una nueva evaluación o cuenta Live directa en USD."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Empresa</label>
              <select
                value={newFirmId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setNewFirmId(nextId);
                  setNewConsistency(defaultConsistencyForFirm(nextId));
                }}
                required
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              >
                {firms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Fase inicial</label>
              <select
                value={newPhase}
                onChange={(e) => setNewPhase(e.target.value as AccountPhase)}
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              >
                <option value="evaluation">Evaluación</option>
                <option value="live">Live directo</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Nombre</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Flex 25K EOD 40%"
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Tamaño (USD)</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={newSize}
                onChange={(e) => setNewSize(e.target.value)}
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Coste inicial (USD)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={newCost}
                onChange={(e) => setNewCost(e.target.value)}
                placeholder="69.00"
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Fecha compra</label>
              <input
                type="date"
                required
                value={newOpenedAt}
                onChange={(e) => setNewOpenedAt(e.target.value)}
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                ID de cuenta (opcional)
              </label>
              <input
                type="text"
                value={newExternalId}
                onChange={(e) => setNewExternalId(e.target.value)}
                placeholder="Ej. LFE02571398580060"
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Consistencia (%)
              </label>
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                value={newConsistency}
                onChange={(e) => setNewConsistency(e.target.value)}
                placeholder="Ej. 40"
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Notas</label>
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
            />
          </div>

          {createError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {createError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-[#232d45] px-4 py-2 text-sm text-slate-300 hover:bg-[#1e273e]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingCreate}
              className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
            >
              {savingCreate ? "Creando..." : "Crear Cuenta"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Action Modal (Reset / Activate / Payout) */}
      <Modal
        open={Boolean(quickAction)}
        onClose={() => setQuickAction(null)}
        title={
          quickAction?.kind === "reset"
            ? "Resetear evaluación"
            : quickAction?.kind === "activate"
              ? "Activar a cuenta Live"
              : "Registrar retiro"
        }
        subtitle={quickAction?.account.name}
      >
        <form onSubmit={handleQuickSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                {quickAction?.kind === "activate"
                  ? "Tasa de activación (USD, 0 si gratis)"
                  : "Importe (USD)"}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={quickAmount}
                onChange={(e) => setQuickAmount(e.target.value)}
                placeholder={quickAction?.kind === "payout" ? "1500.00" : "60.00"}
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Fecha</label>
              <input
                type="date"
                required
                value={quickDate}
                onChange={(e) => setQuickDate(e.target.value)}
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
              />
            </div>
          </div>

          {quickAction?.kind === "reset" && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Nuevo ID de cuenta (opcional)
                </label>
                <input
                  type="text"
                  value={quickExternalId}
                  onChange={(e) => setQuickExternalId(e.target.value)}
                  placeholder="Ej. LFE02571398580061"
                  className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
                />
              </div>
              <p className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Al resetear se suspenderá esta evaluación y se creará una nueva evaluación con su propio historial.
              </p>
            </>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Nota / Descripción (opcional)
            </label>
            <input
              type="text"
              value={quickDesc}
              onChange={(e) => setQuickDesc(e.target.value)}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
            />
          </div>

          {quickError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {quickError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setQuickAction(null)}
              className="rounded-xl border border-[#232d45] px-4 py-2 text-sm text-slate-300 hover:bg-[#1e273e]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingQuick}
              className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
            >
              {savingQuick ? "Guardando..." : "Confirmar"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Account & Movements Modal */}
      <Modal
        open={Boolean(editAccount)}
        onClose={() => setEditAccount(null)}
        title={`Editar cuenta · ${editAccount?.name ?? ""}`}
        subtitle="Modifica los datos o gestiona los movimientos asociados."
        maxWidthClass="max-w-2xl"
      >
        {editAccount && (
          <div className="space-y-6">
            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Nombre</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Empresa</label>
                  <select
                    value={editFirmId}
                    onChange={(e) => setEditFirmId(e.target.value)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  >
                    {firms.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Tipo</label>
                  <select
                    value={editPhase}
                    onChange={(e) => setEditPhase(e.target.value as AccountPhase)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  >
                    <option value="evaluation">Evaluación</option>
                    <option value="live">Live</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Estado</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  >
                    <option value="active">Activa</option>
                    <option value="suspended">Suspendida</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Fecha alta</label>
                  <input
                    type="date"
                    value={editOpenedAt}
                    onChange={(e) => setEditOpenedAt(e.target.value)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Tamaño (USD)</label>
                  <input
                    type="number"
                    min="0"
                    value={editSize}
                    onChange={(e) => setEditSize(e.target.value)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Consistencia (%)</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    value={editConsistency}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setEditConsistency(nextVal);
                      setEditName((prev) => syncConsistencyInName(prev, nextVal));
                    }}
                    placeholder="Ej. 40"
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">ID de cuenta</label>
                  <input
                    type="text"
                    value={editExternalId}
                    onChange={(e) => setEditExternalId(e.target.value)}
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Notas</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDeleteAccount(editAccount.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Eliminar cuenta
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditAccount(null)}
                    className="rounded-xl border border-[#232d45] px-4 py-2 text-xs text-slate-300 hover:bg-[#1e273e]"
                  >
                    Cerrar
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
                  >
                    {savingEdit ? "Guardando..." : "Guardar cambios"}
                  </button>
                </div>
              </div>
            </form>

            {/* Movements of this account */}
            <div className="border-t border-[#232d45] pt-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Movimientos de esta cuenta ({editAccountTxs.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onAddTxForAccount(editAccount)}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-600/30"
                >
                  <Plus className="h-3.5 w-3.5" /> Añadir movimiento
                </button>
              </div>

              {editAccountTxs.length === 0 ? (
                <p className="text-xs text-slate-400">Sin movimientos registrados aún.</p>
              ) : (
                <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                  {editAccountTxs.map((tx) => {
                    const income = isIncomeType(tx.type);
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-white">{TX_TYPE_LABELS[tx.type]}</span>
                          <span className="ml-2 text-slate-400">
                            {formatDateShortEs(tx.tx_date)}
                          </span>
                          {tx.description && (
                            <div className="text-[11px] text-slate-500">{tx.description}</div>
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
                            className="text-slate-400 hover:text-white"
                            title="Editar movimiento"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteTransaction(tx.id);
                              await onRefresh();
                            }}
                            className="text-slate-400 hover:text-red-400"
                            title="Eliminar movimiento"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
