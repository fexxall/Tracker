import { useState, type FormEvent } from "react";
import { Lock, ShieldCheck, TrendingUp } from "lucide-react";
import { api } from "../lib/api";

interface AuthScreenProps {
  initialized: boolean;
  onAuthenticated: (username: string) => void;
}

export function AuthScreen({ initialized, onAuthenticated }: AuthScreenProps) {
  const [username, setUsername] = useState("fexxall");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!initialized && password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const res = initialized
        ? await api.login(username, password)
        : await api.setup(username, password);
      onAuthenticated(res.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de autenticación");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0b0f19] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[#232d45] bg-[#141b2d] p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-600 text-white shadow-lg shadow-violet-600/30">
            <TrendingUp className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">TRACKER</h1>
            <p className="text-xs text-slate-400">Fondeo · Gastos y Retiros (USD)</p>
          </div>
        </div>

        <div className="mb-6 rounded-xl border border-[#232d45] bg-[#0f1524] p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-violet-300">
            {initialized ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            <span>
              {initialized
                ? "Acceso privado a tu tracker"
                : "Configuración inicial de tu cuenta"}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {initialized
              ? "Introduce tu contraseña maestra para acceder a tus cuentas y métricas."
              : "Elige tu usuario y contraseña maestra. Se guardará cifrada en tu base de datos Cloudflare D1."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Usuario</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-violet-500"
              placeholder="fexxall"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Contraseña {initialized ? "" : "(mínimo 6 caracteres)"}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-violet-500"
              placeholder="••••••••"
            />
          </div>

          {!initialized && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Repetir contraseña
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-[#232d45] bg-[#0f1524] px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-violet-500"
                placeholder="••••••••"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading
              ? "Procesando..."
              : initialized
                ? "Entrar al Tracker"
                : "Crear acceso privado"}
          </button>
        </form>
      </div>
    </div>
  );
}
