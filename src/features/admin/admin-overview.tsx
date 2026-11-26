"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, apiRequest } from "@/lib/api-client";

const metrics = [
  { key: "totalUsers", label: "Usuarios registrados", href: "/admin/users" },
  { key: "activeTenants", label: "Restaurantes activos", href: "/admin/tenants" },
  { key: "pendingRequests", label: "Solicitudes pendientes", href: "/admin/tenant-requests" },
  { key: "approvedRequests", label: "Solicitudes aprobadas" },
  { key: "rejectedRequests", label: "Solicitudes rechazadas" },
  { key: "supplierBusinesses", label: "Proveedores activos" },
] as const;

const requestStatus = {
  PENDING: "Pendiente",
  PROVISIONING: "En aprovisionamiento",
  APPROVED: "Aprobada",
  REJECTED: "Rechazada",
};

type Overview = {
  metrics: Record<(typeof metrics)[number]["key"], number>;
  recentUsers: { id: string; email: string; createdAt: string }[];
  recentTenants: { id: string; name: string; createdAt: string }[];
  recentRequests: { id: string; businessName: string; status: keyof typeof requestStatus }[];
};

type OverviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: Overview };

const card = "rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900";
const numberFormat = new Intl.NumberFormat("es-CO");
const dateFormat = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium" });

export function AdminOverview() {
  const [state, setState] = useState<OverviewState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<{ data: Overview }>("/api/v1/admin/overview", { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof ApiError && error.status === 403
            ? "Tu cuenta no tiene acceso al panel de administración."
            : "No se pudo cargar el resumen de la plataforma.";
          setState({ status: "error", message });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Resumen de la plataforma</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Consulta usuarios, restaurantes y solicitudes de creación.
          </p>
        </div>
        <Link href="/admin/tenant-requests" className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
          Revisar solicitudes
        </Link>
      </header>

      {state.status === "loading" && <p className="mt-6 text-sm text-zinc-600 dark:text-zinc-400" role="status">Cargando resumen…</p>}
      {state.status === "error" && (
        <div className={`${card} mt-6 p-5`}>
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">{state.message}</p>
          <button
            type="button"
            className="mt-3 rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((value) => value + 1);
            }}
          >
            Reintentar
          </button>
        </div>
      )}
      {state.status === "ready" && <OverviewContent data={state.data} />}
    </div>
  );
}

function OverviewContent({ data }: { data: Overview }) {
  return (
    <>
      <dl className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        {metrics.map((metric) => (
          <div key={metric.key} className={`${card} p-4 sm:p-5`}>
            <dt className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
              {"href" in metric ? (
                <Link href={metric.href} className="hover:text-emerald-700 hover:underline dark:hover:text-emerald-300">
                  {metric.label}
                </Link>
              ) : metric.label}
            </dt>
            <dd className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
              {numberFormat.format(data.metrics[metric.key])}
            </dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-8 text-xl font-semibold tracking-tight">Actividad reciente</h2>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
        <ActivityCard
          title="Solicitudes"
          href="/admin/tenant-requests"
          emptyMessage="Aún no hay solicitudes de creación."
          rows={data.recentRequests.map((request) => ({
            id: request.id,
            name: request.businessName,
            detail: requestStatus[request.status],
          }))}
        />
        <ActivityCard
          title="Usuarios"
          href="/admin/users"
          emptyMessage="Aún no hay usuarios registrados."
          rows={data.recentUsers.map((user) => ({
            id: user.id,
            name: user.email,
            detail: dateFormat.format(new Date(user.createdAt)),
          }))}
        />
        <ActivityCard
          title="Restaurantes"
          href="/admin/tenants"
          emptyMessage="Aún no hay restaurantes registrados."
          rows={data.recentTenants.map((tenant) => ({
            id: tenant.id,
            name: tenant.name,
            detail: dateFormat.format(new Date(tenant.createdAt)),
          }))}
        />
      </div>
    </>
  );
}

function ActivityCard({ title, href, emptyMessage, rows }: {
  title: string;
  href: string;
  emptyMessage: string;
  rows: { id: string; name: string; detail: string }[];
}) {
  return (
    <section className={`${card} min-w-0 p-5`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        <Link
          href={href}
          aria-label={`Ver lista de ${title.toLowerCase()}`}
          className="shrink-0 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
        >
          Ver lista <span aria-hidden="true">→</span>
        </Link>
      </div>
      {rows.length > 0 ? (
        <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map(({ id, name, detail }) => (
            <li key={id}>
              <Link href={`${href}/${id}`} className="block py-3 text-sm hover:text-emerald-700 dark:hover:text-emerald-300">
                <span className="block wrap-break-word font-medium">{name}</span>
                <span className="mt-1 block text-xs text-zinc-600 dark:text-zinc-400">{detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">{emptyMessage}</p>
      )}
    </section>
  );
}
