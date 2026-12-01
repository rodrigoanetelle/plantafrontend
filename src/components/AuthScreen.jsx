import { useState } from "react";
import { Factory, LockKeyhole, UserRound, LoaderCircle } from "lucide-react";

export default function AuthScreen({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await onLogin(username.trim(), password);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Falha na autenticação.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-8 shadow-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-white">
            <Factory className="h-7 w-7" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-blue-400">SMART 4.0 · Planta N2</p>
          <h1 className="mt-2 text-2xl font-bold text-white">Acesso ao sistema</h1>
          <p className="mt-2 text-sm text-slate-400">Entre com seu usuário autorizado pelo Grupo 5.</p>
        </div>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-300">Usuário</span>
            <span className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 px-4 focus-within:border-blue-500">
              <UserRound className="h-4 w-4 text-slate-500" />
              <input
                autoComplete="username"
                className="w-full bg-transparent py-3 text-sm text-white outline-none placeholder:text-slate-600"
                placeholder="Seu usuário"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
              />
            </span>
          </label>

          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-300">Senha</span>
            <span className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-950 px-4 focus-within:border-blue-500">
              <LockKeyhole className="h-4 w-4 text-slate-500" />
              <input
                autoComplete="current-password"
                className="w-full bg-transparent py-3 text-sm text-white outline-none placeholder:text-slate-600"
                placeholder="Sua senha"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </span>
          </label>

          {error && (
            <p className="rounded-xl border border-rose-900 bg-rose-950/60 px-4 py-3 text-sm text-rose-300" role="alert">
              {error}
            </p>
          )}

          <button
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white transition hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"
            disabled={loading}
            type="submit"
          >
            {loading && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {loading ? "Autenticando..." : "Entrar"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs leading-relaxed text-slate-500">
          A autenticação é realizada pelo gateway central. Não utilize credenciais compartilhadas em dispositivos públicos.
        </p>
      </section>
    </main>
  );
}
