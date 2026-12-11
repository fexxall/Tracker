import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "./Modal";
import { api } from "../lib/api";
import { todayIso, TX_TYPE_LABELS } from "../lib/format";
import type { Account, Firm, Transaction, TransactionType } from "../types";

interface TransactionFormModalProps {
  open: boolean;
  onClose: () => void;
  firms: Firm[];
  accounts: Account[];
  initialTransaction?: Transaction | null;
  defaultAccountId?: number | null;
  defaultFirmId?: number | null;
  defaultType?: TransactionType;
  onSaved: () => Promise<void> | void;
}

const TX_TYPES: TransactionType[] = [
  "evaluation",
  "reset",
  "activation",
  "payout",
  "fee",
  "refund",
];

export function TransactionFormModal({
  open,
  onClose,
  firms,
  accounts,
  initialTransaction,
  defaultAccountId = null,
  defaultFirmId = null,
  defaultType = "evaluation",
  onSaved,
}: TransactionFormModalProps) {
  const [type, setType] = useState<TransactionType>(defaultType);
  const [amount, setAmount] = useState("");
  const [txDate, setTxDate] = useState(todayIso());
  const [firmId, setFirmId] = useState<string>("");
  const [accountId, setAccountId] = useState<string>("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialTransaction) {
      setType(initialTransaction.type);
      setAmount(String(initialTransaction.amount));
      setTxDate(initialTransaction.tx_date);
      setFirmId(initialTransaction.firm_id ? String(initialTransaction.firm_id) : "");
      setAccountId(initialTransaction.account_id ? String(initialTransaction.account_id) : "");
      setDescription(initialTransaction.description);
    } else {
      setType(defaultType);
      setAmount("");
      setTxDate(todayIso());
      setFirmId(defaultFirmId ? String(defaultFirmId) : "");
      setAccountId(defaultAccountId ? String(defaultAccountId) : "");
      setDescription("");
    }
  }, [open, initialTransaction, defaultAccountId, defaultFirmId, defaultType]);

  const filteredAccounts = firmId
    ? accounts.filter((a) => String(a.firm_id) === firmId)
    : accounts;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount < 0) {
      setError("Introduce un importe válido en USD.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        firm_id: firmId ? Number(firmId) : null,
        account_id: accountId ? Number(accountId) : null,
        type,
        amount: numAmount,
        tx_date: txDate,
        description: description.trim(),
      };

      if (initialTransaction) {
        await api.updateTransaction(initialTransaction.id, {
          ...payload,
          pending_review: 0,
        });
      } else {
        await api.createTransaction(payload);
      }

      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar movimiento");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        initialTransaction
          ? initialTransaction.pending_review
            ? "Revisar y confirmar recibo"
            : "Editar movimiento"
          : "Añadir movimiento"
      }
      subtitle="Todos los importes se registran en USD."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Tipo</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as TransactionType)}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
            >
              {TX_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TX_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Importe (USD)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="69.00"
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Fecha</label>
            <input
              type="date"
              required
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Empresa</label>
            <select
              value={firmId}
              onChange={(e) => {
                setFirmId(e.target.value);
                setAccountId("");
              }}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
            >
              <option value="">Sin empresa específica</option>
              {firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">
            Cuenta asociada (opcional)
          </label>
          <select
            value={accountId}
            onChange={(e) => {
              const nextAccId = e.target.value;
              setAccountId(nextAccId);
              if (nextAccId) {
                const found = accounts.find((a) => String(a.id) === nextAccId);
                if (found) setFirmId(String(found.firm_id));
              }
            }}
            className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
          >
            <option value="">Sin cuenta vinculada</option>
            {filteredAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.phase === "live" ? "Live" : "Evaluación"})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-300">Descripción</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Compra Flex 25K o Retiro Rise"
            className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500"
          />
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#232d45] px-4 py-2 text-sm text-slate-300 hover:bg-[#1e273e]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
          >
            {saving ? "Guardando..." : initialTransaction?.pending_review ? "Confirmar" : "Guardar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
