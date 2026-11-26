"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { sellerMarkets } from "@/features/sellers/catalog-config";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "../context/auth-context";
import { completeOnboarding, type AccountType } from "../services/auth-api";
import { workspacePath } from "../workspace-path";

const choices = [
  {
    value: "SELLER",
    title: "Soy vendedor",
    description: "Crea un catálogo con tus productos, fotos y precios.",
    icon: "📦",
  },
  {
    value: "RESTAURANT_OWNER",
    title: "Soy dueño de restaurante",
    description: "Solicita tu espacio para gestionar insumos, compras y recetas.",
    icon: "🍽️",
  },
] as const;

const inputClass = "mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-950";

export function AccountOnboarding() {
  const router = useRouter();
  const { user, isLoading, refreshUser } = useAuth();
  const [choice, setChoice] = useState<AccountType | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const destination = user ? workspacePath(user) : "/login";
  useEffect(() => {
    if (!isLoading && destination !== "/bienvenida") router.replace(destination);
  }, [isLoading, destination, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choice || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await completeOnboarding(choice === "SELLER" ? {
        accountType: choice,
        businessName: String(fields.get("businessName") ?? ""),
        countryCode: String(fields.get("countryCode") ?? ""),
        currencyCode: String(fields.get("currencyCode") ?? ""),
      } : { accountType: choice });
      await refreshUser();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "ACCOUNT_TYPE_ALREADY_SET") {
        await refreshUser();
      }
      setError(cause instanceof ApiError ? cause.message : "No pudimos guardar tu elección. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (isLoading || !user || destination !== "/bienvenida") {
    return <main className="grid min-h-screen place-items-center"><p role="status">Cargando tu cuenta…</p></main>;
  }

  return (
    <main className="grid min-h-screen place-items-center bg-stone-100 px-5 py-10 text-stone-950 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="w-full max-w-2xl">
        <header className="mb-8">
          <p className="mb-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">Ingredia</p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Elige tu espacio de trabajo</h1>
          <p className="mt-2 break-all text-sm text-stone-600 dark:text-zinc-400">{user.email}</p>
        </header>

        <form onSubmit={submit} className="space-y-5">
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">Tipo de cuenta</legend>
            {choices.map(({ value, title, description, icon }) => (
              <label key={value} className="block cursor-pointer">
                <input
                  type="radio"
                  name="accountType"
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                  className="peer sr-only"
                />
                <span className="block h-full rounded-2xl border border-stone-200 bg-white p-5 hover:border-emerald-600 peer-checked:border-emerald-700 peer-checked:ring-2 peer-checked:ring-emerald-700 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-emerald-700 dark:border-zinc-700 dark:bg-zinc-900">
                  <span aria-hidden="true" className="block text-2xl">{icon}</span>
                  <span className="mt-3 block font-semibold">{title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-stone-600 dark:text-zinc-400">{description}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {choice === "SELLER" && (
            <fieldset disabled={busy} className="grid gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2 dark:border-zinc-700 dark:bg-zinc-900">
              <label className="block text-sm font-medium sm:col-span-2">
                Nombre del negocio
                <input name="businessName" required minLength={2} maxLength={120} className={inputClass} />
              </label>
              <label className="block text-sm font-medium">
                Código del país
                <input name="countryCode" list="seller-countries" defaultValue="CO" required pattern="[A-Za-z]{2}" maxLength={2} className={inputClass} />
                <datalist id="seller-countries">
                  {Object.entries(sellerMarkets).map(([code, { name }]) => <option key={code} value={code}>{name}</option>)}
                </datalist>
              </label>
              <label className="block text-sm font-medium">
                Moneda del catálogo
                <input name="currencyCode" list="seller-currencies" defaultValue="COP" required pattern="[A-Za-z]{3}" maxLength={3} className={inputClass} />
                <datalist id="seller-currencies">
                  {[...new Set(Object.values(sellerMarkets).map(({ currency }) => currency))].map((code) => <option key={code} value={code} />)}
                </datalist>
              </label>
            </fieldset>
          )}

          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <button disabled={!choice || busy} className="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50">
            {busy ? "Guardando…" : "Continuar"}
          </button>
        </form>
      </div>
    </main>
  );
}
