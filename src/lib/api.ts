import type {
  Account,
  AccountPhase,
  AccountStatus,
  AuthStatus,
  BootstrapData,
  Firm,
  Transaction,
  TransactionType,
} from "../types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  authStatus: () => request<AuthStatus>("/api/auth/status"),
  setup: (username: string, password: string) =>
    request<{ ok: boolean; username: string }>("/api/auth/setup", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    request<{ ok: boolean; username: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  bootstrap: () => request<BootstrapData>("/api/bootstrap"),

  createFirm: (payload: { name: string; color: string; rules_notes: string }) =>
    request<{ firm: Firm }>("/api/firms", { method: "POST", body: JSON.stringify(payload) }),
  updateFirm: (id: number, payload: { name: string; color: string; rules_notes: string }) =>
    request<{ firm: Firm }>(`/api/firms/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  deleteFirm: (id: number) =>
    request<{ ok: boolean }>(`/api/firms/${id}`, { method: "DELETE" }),

  createAccount: (payload: {
    firm_id: number;
    name: string;
    account_size: number;
    external_id: string;
    consistency_pct?: number | null;
    phase: AccountPhase;
    opened_at: string;
    notes: string;
    initial_cost: number;
  }) =>
    request<{ account: Account; transaction: Transaction | null }>("/api/accounts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateAccount: (
    id: number,
    payload: {
      firm_id: number;
      name: string;
      account_size: number;
      external_id: string;
      consistency_pct?: number | null;
      phase: AccountPhase;
      status: AccountStatus;
      opened_at: string;
      funded_at: string | null;
      notes: string;
    },
  ) =>
    request<{ account: Account }>(`/api/accounts/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteAccount: (id: number) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, { method: "DELETE" }),
  resetAccount: (
    id: number,
    payload: { amount: number; tx_date: string; description?: string; new_external_id?: string },
  ) =>
    request<{ account: Account; previousAccount?: Account; transaction: Transaction | null }>(
      `/api/accounts/${id}/reset`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  activateAccount: (id: number, payload: { amount: number; tx_date: string; description?: string }) =>
    request<{ account: Account; transaction: Transaction | null }>(`/api/accounts/${id}/activate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  payoutAccount: (id: number, payload: { amount: number; tx_date: string; description?: string }) =>
    request<{ transaction: Transaction }>(`/api/accounts/${id}/payout`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  toggleAccountStatus: (id: number) =>
    request<{ account: Account }>(`/api/accounts/${id}/toggle-status`, { method: "POST" }),

  createTransaction: (payload: {
    firm_id: number | null;
    account_id: number | null;
    type: TransactionType;
    amount: number;
    tx_date: string;
    description: string;
  }) =>
    request<{ transaction: Transaction }>("/api/transactions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateTransaction: (
    id: number,
    payload: {
      firm_id: number | null;
      account_id: number | null;
      type: TransactionType;
      amount: number;
      tx_date: string;
      description: string;
      pending_review?: number;
    },
  ) =>
    request<{ transaction: Transaction }>(`/api/transactions/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteTransaction: (id: number) =>
    request<{ ok: boolean }>(`/api/transactions/${id}`, { method: "DELETE" }),

  importCsv: (
    rows: Array<{
      tx_date: string;
      type: string;
      amount: number;
      firm_name?: string;
      account_name?: string;
      description?: string;
    }>,
  ) =>
    request<{ ok: boolean; imported: number }>("/api/transactions/import-csv", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),

  regenerateWebhook: () =>
    request<{ webhookToken: string }>("/api/settings/regenerate-webhook", { method: "POST" }),
};
