import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  TrendingUp,
  User,
  Wallet,
  X,
} from "lucide-react";
import { AuthScreen } from "./components/AuthScreen";
import { IntegrationsModal } from "./components/IntegrationsModal";
import { TransactionFormModal } from "./components/TransactionFormModal";
import { api } from "./lib/api";
import type { Account, AuthStatus, BootstrapData, Transaction } from "./types";
import { AccountsView } from "./views/AccountsView";
import { DashboardView } from "./views/DashboardView";
import { FirmsRulesView } from "./views/FirmsRulesView";
import { PnlView } from "./views/PnlView";

type ActiveTab = "dashboard" | "accounts" | "pnl" | "firms";

export function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [hideValues, setHideValues] = useState<boolean>(() => {
    try {
      return localStorage.getItem("tracker_hide_values") === "1";
    } catch {
      return false;
    }
  });

  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [txModalState, setTxModalState] = useState<{
    open: boolean;
    initialTx: Transaction | null;
    defaultAccountId: number | null;
    defaultFirmId: number | null;
  }>({
    open: false,
    initialTx: null,
    defaultAccountId: null,
    defaultFirmId: null,
  });

  const loadBootstrap = useCallback(async () => {
    const boot = await api.bootstrap();
    setData(boot);
  }, []);

  const checkSession = useCallback(async () => {
    setLoading(true);
    try {
      const status = await api.authStatus();
      setAuth(status);
      if (status.authenticated) {
        await loadBootstrap();
      }
    } finally {
      setLoading(false);
    }
  }, [loadBootstrap]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  function toggleHideValues() {
    setHideValues((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("tracker_hide_values", next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  async function handleLogout() {
    await api.logout();
    setData(null);
    setAuth({ initialized: true, authenticated: false, username: null });
  }

  if (loading || !auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0f19] text-sm text-slate-400">
        Cargando Tracker...
      </div>
    );
  }

  if (!auth.authenticated) {
    return (
      <AuthScreen
        initialized={auth.initialized}
        onAuthenticated={async (username) => {
          setAuth({ initialized: true, authenticated: true, username });
          await loadBootstrap();
        }}
      />
    );
  }

  const firms = data?.firms ?? [];
  const accounts = data?.accounts ?? [];
  const transactions = data?.transactions ?? [];
  const pendingCount = transactions.filter((t) => t.pending_review === 1).length;

  const navItems: Array<{ key: ActiveTab; label: string; icon: typeof LayoutDashboard }> = [
    { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { key: "accounts", label: "Cuentas", icon: CreditCard },
    { key: "pnl", label: "P&L", icon: TrendingUp },
    { key: "firms", label: "Empresas y Reglas", icon: BookOpen },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#0f1524] px-4 py-6">
      <div>
        <div className="mb-8 flex items-center gap-3 px-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-white shadow-lg shadow-violet-600/30">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-wide text-white">TRACKER</div>
            <div className="text-[11px] text-slate-400">Fondeo · USD</div>
          </div>
        </div>

        <nav className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-violet-600/20 text-violet-300 ring-1 ring-violet-500/40"
                    : "text-slate-400 hover:bg-[#192238] hover:text-slate-200"
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.key === "dashboard" && pendingCount > 0 && (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-3">
            <button
              type="button"
              onClick={() => {
                setIntegrationsOpen(true);
                setMobileMenuOpen(false);
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-[#232d45] bg-[#141b2d] px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:border-violet-500/50 hover:text-white"
            >
              <Mail className="h-4 w-4 text-violet-400" />
              Gmail & Datos
            </button>
          </div>
        </nav>
      </div>

      <div className="border-t border-[#1f2940] pt-4">
        <div className="mb-3 flex items-center gap-2.5 px-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1e273e] text-slate-300">
            <User className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">{auth.username}</div>
            <div className="text-[11px] text-slate-500">Trader</div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-red-400 transition hover:bg-red-500/10"
        >
          <LogOut className="h-4 w-4" />
          Cerrar Sesión
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#0b0f19] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-[#1f2940] md:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Top Bar & Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="w-64 border-r border-[#1f2940]">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-[#1f2940] bg-[#0f1524] px-4 py-3 md:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white">
              <Wallet className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold text-white">TRACKER</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-[#1e273e]"
            aria-label="Menú"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-5 sm:p-8">
          {activeTab === "dashboard" && (
            <DashboardView
              firms={firms}
              accounts={accounts}
              transactions={transactions}
              hideValues={hideValues}
              onToggleHide={toggleHideValues}
              onReviewTransaction={(tx) =>
                setTxModalState({
                  open: true,
                  initialTx: tx,
                  defaultAccountId: tx.account_id,
                  defaultFirmId: tx.firm_id,
                })
              }
              onRefresh={loadBootstrap}
            />
          )}

          {activeTab === "accounts" && (
            <AccountsView
              firms={firms}
              accounts={accounts}
              transactions={transactions}
              hideValues={hideValues}
              onRefresh={loadBootstrap}
              onAddTxForAccount={(acc: Account) =>
                setTxModalState({
                  open: true,
                  initialTx: null,
                  defaultAccountId: acc.id,
                  defaultFirmId: acc.firm_id,
                })
              }
              onEditTransaction={(tx) =>
                setTxModalState({
                  open: true,
                  initialTx: tx,
                  defaultAccountId: tx.account_id,
                  defaultFirmId: tx.firm_id,
                })
              }
            />
          )}

          {activeTab === "pnl" && (
            <PnlView
              firms={firms}
              transactions={transactions}
              hideValues={hideValues}
              onToggleHide={toggleHideValues}
              onAddTransaction={() =>
                setTxModalState({
                  open: true,
                  initialTx: null,
                  defaultAccountId: null,
                  defaultFirmId: null,
                })
              }
              onEditTransaction={(tx) =>
                setTxModalState({
                  open: true,
                  initialTx: tx,
                  defaultAccountId: tx.account_id,
                  defaultFirmId: tx.firm_id,
                })
              }
              onRefresh={loadBootstrap}
            />
          )}

          {activeTab === "firms" && (
            <FirmsRulesView
              firms={firms}
              accounts={accounts}
              transactions={transactions}
              hideValues={hideValues}
              onRefresh={loadBootstrap}
            />
          )}
        </main>
      </div>

      <TransactionFormModal
        open={txModalState.open}
        onClose={() =>
          setTxModalState({
            open: false,
            initialTx: null,
            defaultAccountId: null,
            defaultFirmId: null,
          })
        }
        firms={firms}
        accounts={accounts}
        initialTransaction={txModalState.initialTx}
        defaultAccountId={txModalState.defaultAccountId}
        defaultFirmId={txModalState.defaultFirmId}
        onSaved={loadBootstrap}
      />

      <IntegrationsModal
        open={integrationsOpen}
        onClose={() => setIntegrationsOpen(false)}
        webhookToken={data?.webhookToken ?? ""}
        gmailStats={data?.gmailStats}
        onWebhookRegenerated={(token) =>
          setData((prev) => (prev ? { ...prev, webhookToken: token } : prev))
        }
        firms={firms}
        accounts={accounts}
        transactions={transactions}
        onImported={loadBootstrap}
      />
    </div>
  );
}

export default App;
