import { useMemo, useState, type FormEvent } from "react";
import { BookOpen, Plus, Save, Trash2 } from "lucide-react";
import { Modal } from "../components/Modal";
import { api } from "../lib/api";
import { formatUsd, isExpenseType, isIncomeType } from "../lib/format";
import type { Account, Firm, Transaction } from "../types";

interface FirmsRulesViewProps {
  firms: Firm[];
  accounts: Account[];
  transactions: Transaction[];
  hideValues: boolean;
  onRefresh: () => Promise<void>;
}

const COLOR_OPTIONS = ["#8b5cf6", "#6366f1", "#3b82f6", "#10b981", "#f59e0b", "#ec4899"];

export function FirmsRulesView({
  firms,
  accounts,
  transactions,
  hideValues,
  onRefresh,
}: FirmsRulesViewProps) {
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(COLOR_OPTIONS[0]);
  const [newNotes, setNewNotes] = useState("");
  const [creating, setCreating] = useState(false);

  const firmStats = useMemo(() => {
    const map = new Map<number, { count: number; net: number }>();
    for (const f of firms) {
      const count = accounts.filter((a) => a.firm_id === f.id).length;
      const txs = transactions.filter((t) => t.firm_id === f.id && t.pending_review === 0);
      const inc = txs.filter((t) => isIncomeType(t.type)).reduce((s, t) => s + t.amount, 0);
      const exp = txs.filter((t) => isExpenseType(t.type)).reduce((s, t) => s + t.amount, 0);
      map.set(f.id, { count, net: inc - exp });
    }
    return map;
  }, [accounts, firms, transactions]);

  async function handleSaveNotes(firm: Firm) {
    setErrorMsg(null);
    setSavingId(firm.id);
    try {
      const notes = notesDraft[firm.id] ?? firm.rules_notes;
      await api.updateFirm(firm.id, {
        name: firm.name,
        color: firm.color,
        rules_notes: notes,
      });
      await onRefresh();
      setSavedId(firm.id);
      setTimeout(() => setSavedId(null), 1800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al guardar notas");
    } finally {
      setSavingId(null);
    }
  }

  async function handleCreateFirm(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await api.createFirm({
        name: newName.trim(),
        color: newColor,
        rules_notes: newNotes.trim(),
      });
      await onRefresh();
      setCreateOpen(false);
      setNewName("");
      setNewNotes("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al crear empresa");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteFirm(firm: Firm) {
    setErrorMsg(null);
    if (!window.confirm(`¿Eliminar "${firm.name}"?`)) return;
    try {
      await api.deleteFirm(firm.id);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "No se pudo eliminar la empresa");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Empresas y Reglas</h1>
          <p className="text-sm text-slate-400">
            Prop firms disponibles y notas rápidas de condiciones de futuros
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500"
        >
          <Plus className="h-4 w-4" />
          Nueva Empresa
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {firms.map((firm) => {
          const stat = firmStats.get(firm.id) ?? { count: 0, net: 0 };
          const currentText = notesDraft[firm.id] ?? firm.rules_notes;
          const isDirty = currentText !== firm.rules_notes;

          return (
            <div
              key={firm.id}
              className="flex flex-col justify-between rounded-2xl border border-[#232d45] bg-[#141b2d] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: firm.color }}
                    />
                    <div>
                      <h2 className="text-base font-semibold text-white">{firm.name}</h2>
                      <p className="text-xs text-slate-400">
                        {stat.count} cuentas · Neto:{" "}
                        <span className={stat.net >= 0 ? "text-emerald-400" : "text-red-400"}>
                          {formatUsd(stat.net, hideValues, true)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {stat.count === 0 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteFirm(firm)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-[#1e273e] hover:text-red-400"
                      title="Eliminar empresa sin cuentas"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="mt-4">
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <BookOpen className="h-3.5 w-3.5 text-violet-400" />
                    Condiciones y reglas de futuros
                  </label>
                  <textarea
                    rows={3}
                    value={currentText}
                    onChange={(e) =>
                      setNotesDraft((prev) => ({ ...prev, [firm.id]: e.target.value }))
                    }
                    placeholder="Drawdown, consistencia, días mínimos de retiro..."
                    className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-xs leading-relaxed text-slate-200 outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <div className="mt-3 flex items-center justify-end gap-2">
                {savedId === firm.id && (
                  <span className="text-xs text-emerald-400">Guardado</span>
                )}
                <button
                  type="button"
                  disabled={!isDirty || savingId === firm.id}
                  onClick={() => handleSaveNotes(firm)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e273e] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-violet-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingId === firm.id ? "Guardando..." : "Guardar notas"}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nueva Empresa"
        subtitle="Añade una nueva prop firm para registrar cuentas y gastos."
      >
        <form onSubmit={handleCreateFirm} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Nombre</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Take Profit Trader"
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Color</label>
            <div className="flex gap-2.5">
              {COLOR_OPTIONS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setNewColor(col)}
                  className={`h-7 w-7 rounded-full border-2 transition ${
                    newColor === col ? "scale-110 border-white" : "border-transparent"
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Condiciones y reglas (opcional)
            </label>
            <textarea
              rows={3}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Anota drawdown, consistencia o reglas de retiro..."
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
            />
          </div>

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
              disabled={creating}
              className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
            >
              {creating ? "Añadiendo..." : "Añadir Empresa"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
