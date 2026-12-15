export type AccountPhase = "evaluation" | "live";
export type AccountStatus = "active" | "suspended";
export type TransactionType = "evaluation" | "reset" | "activation" | "payout" | "fee" | "refund";
export type TransactionSource = "manual" | "gmail" | "csv";

export interface Firm {
  id: number;
  name: string;
  slug: string;
  color: string;
  rules_notes: string;
  created_at: string;
}

export interface Account {
  id: number;
  firm_id: number;
  name: string;
  account_size: number;
  external_id: string;
  consistency_pct: number | null;
  phase: AccountPhase;
  status: AccountStatus;
  started_as_eval: number;
  ever_funded: number;
  opened_at: string;
  funded_at: string | null;
  closed_at: string | null;
  notes: string;
  created_at: string;
}

export interface Transaction {
  id: number;
  firm_id: number | null;
  account_id: number | null;
  type: TransactionType;
  amount: number;
  tx_date: string;
  description: string;
  source: TransactionSource;
  external_ref: string | null;
  pending_review: number;
  created_at: string;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  username: string | null;
}

export interface BootstrapData {
  firms: Firm[];
  accounts: Account[];
  transactions: Transaction[];
  webhookToken: string;
  gmailStats?: {
    totalEvents: number;
    lastEventAt: string | null;
  };
}
