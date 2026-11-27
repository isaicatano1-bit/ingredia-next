"use client";

import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { ApiError, apiRequest, queryString, type Page } from "@/lib/api-client";
import type { Unit } from "@/features/units/types/unit";

export const panel = "rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900";
export const input = "mt-1 block w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-emerald-700 dark:border-zinc-700 dark:bg-zinc-950";
export const primary = "inline-flex items-center justify-center rounded-lg bg-emerald-800 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50";
export const secondary = "inline-flex items-center justify-center rounded-lg border border-stone-300 px-3.5 py-2 text-sm font-semibold hover:bg-stone-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";
export const subtle = "text-sm text-stone-600 dark:text-zinc-400";
export const formGrid = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";

export type WorkspaceProps = { tenantId: string; canEdit: boolean };

export function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className="min-w-0">
    <label htmlFor={id} className="block text-sm font-medium">{label}</label>
    {cloneElement(children, { id })}
  </div>;
}

export function UnitOptions({ units }: { units: Unit[] }) {
  return units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.abbreviation})</option>);
}

export function Status({ error, loading }: { error?: string; loading?: boolean }) {
  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>;
  if (loading) return <p role="status" className={subtle}>Cargando…</p>;
  return null;
}

export function message(error: unknown) {
  if (error instanceof ApiError) {
    if (Array.isArray(error.details)) {
      return error.details.map((issue: { path?: string[]; message?: string }) =>
        `${issue.path?.join(".") ?? ""} ${issue.message ?? ""}`.trim()).join(" · ") || error.message;
    }
    return error.message;
  }
  return "No se pudo completar la operación. Intenta de nuevo.";
}

export function useResource<T>(tenantId: string, path: string | null, revision = 0, allPages = false) {
  const [result, setResult] = useState<{ path: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const options = { tenantId, signal: controller.signal };
    async function load(url: string) {
      if (!allPages) return apiRequest<T>(url, options);
      const separator = url.includes("?") ? "&" : "?";
      const first = await apiRequest<Page<unknown>>(url + separator + "limit=100", options);
      const items = [...first.data];
      for (let page = 2; (page - 1) * first.meta.limit < first.meta.total; page++) {
        const next = await apiRequest<Page<unknown>>(url + separator + `limit=100&page=${page}`, options);
        items.push(...next.data);
      }
      return items as T;
    }
    void load(path).then(
      (data) => { if (!controller.signal.aborted) setResult({ path, revision, data }); },
      (error) => { if (!controller.signal.aborted) setResult({ path, revision, error: message(error) }); },
    );
    return () => controller.abort();
  }, [tenantId, path, revision, allPages]);
  const current = result && result.path === path && result.revision === revision ? result : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current) };
}

export function useData<T>(tenantId: string, path: string | null, revision = 0) {
  const result = useResource<{ data: T }>(tenantId, path, revision);
  return { ...result, data: result.data?.data };
}

export function useCollection<T>(tenantId: string, path: string, revision = 0) {
  return useResource<T[]>(tenantId, path, revision, true);
}

export function useMutation(tenantId: string) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const last = useRef<{ signature: string; key: string }>(null);
  async function submit<T>(method: string, path: string, data?: unknown): Promise<T | null> {
    if (inFlight.current) return null;
    inFlight.current = true;
    setPending(true);
    setError("");
    const body = data === undefined ? undefined : JSON.stringify(data);
    const signature = JSON.stringify([method, path, body]);
    if (last.current?.signature !== signature) last.current = { signature, key: crypto.randomUUID() };
    try {
      const response = await apiRequest<{ data: T } | undefined>(path, {
        method, tenantId, body, headers: { "Idempotency-Key": last.current.key },
      });
      last.current = null;
      return response ? response.data : true as T;
    } catch (error) {
      setError(message(error));
      return null;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  return { submit, pending, error };
}

export function Pagination({ result, onPage }: { result: Page<unknown>; onPage: (page: number) => void }) {
  const { page, limit, total } = result.meta;
  if (page === 1 && total <= limit) return null;
  return <div className="flex flex-wrap items-center gap-3">
    <button className={secondary} type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</button>
    <span className={subtle}>Página {page} de {Math.max(1, Math.ceil(total / limit))}</span>
    <button className={secondary} type="button" disabled={page * limit >= total} onClick={() => onPage(page + 1)}>Siguiente</button>
  </div>;
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
export const optional = (form: FormData, name: string) => field(form, name) || undefined;
export const query = queryString;
export const money = (amount: string | null | undefined, currency = "") => amount == null ? "—" : `${amount}${currency ? ` ${currency}` : ""}`;
