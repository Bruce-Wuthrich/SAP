import { FormEvent, useState } from "react";
import { useAdminAuth } from "./AdminAuth";

export function AdminLogin() {
  const { login, loading, error } = useAdminAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    await login(email.trim().toLowerCase(), password).catch(() => undefined);
  }

  return (
    <main className="mx-auto min-h-[65vh] max-w-xl px-6 py-16 md:px-12">
      <section className="border border-primary/20 p-7 md:p-10" aria-labelledby="admin-login-title">
        <p className="text-xs uppercase tracking-[0.2em] text-muted">Espace sécurisé</p>
        <h1 id="admin-login-title" className="mt-3 text-4xl">
          Connexion Admin
        </h1>
        <p className="mt-4 text-sm leading-6 text-muted">
          Cet accès est réservé aux Admins et Super Admins actifs. Les clients n’ont pas de compte.
        </p>
        <form className="mt-8 space-y-6" onSubmit={submit}>
          <label className="block">
            Adresse e-mail
            <input
              className="contact-field"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="block">
            Mot de passe
            <input
              className="contact-field"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && (
            <p className="border-l-4 border-red-700 pl-4 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <button
            className="site-link w-full justify-center border border-primary px-6 py-3 disabled:opacity-50"
            disabled={loading}
            type="submit"
          >
            {loading ? "Vérification…" : "Se connecter"}
          </button>
        </form>
      </section>
    </main>
  );
}
