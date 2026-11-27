"use client";

import { sections } from "./sections";
import Link from "next/link";
import { Status, useData, money, panel, subtle } from "./shared";

type Metrics = {
  ingredients: number; recipes: number; draftPurchases: number; confirmedPurchases: number; publishedMenuItems: number;
  confirmedSpend: { currencyCode: string; amount: string }[];
};
const labels: { key: Exclude<keyof Metrics, "confirmedSpend">; label: string }[] = [
  { key: "ingredients", label: "Ingredientes" },
  { key: "recipes", label: "Recetas" },
  { key: "draftPurchases", label: "Compras en borrador" },
  { key: "confirmedPurchases", label: "Compras confirmadas" },
  { key: "publishedMenuItems", label: "Platos publicados" },
];

export function Overview({ tenantId }: { tenantId: string }) {
  const metrics = useData<Metrics>(tenantId, "/api/v1/dashboard");
  return <div className="space-y-5">
    <Status {...metrics} />
    {metrics.data && <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {labels.map(({ key, label }) => <dl className={panel} key={key}>
          <dt className={subtle}>{label}</dt>
          <dd className="mt-1 text-3xl font-bold tabular-nums">{metrics.data![key]}</dd>
        </dl>)}
      </div>
      <section className={panel}>
        <h2 className="font-semibold">Gasto acumulado en compras confirmadas</h2>
        <ul className="mt-2 flex flex-wrap gap-4 text-sm tabular-nums">
          {metrics.data.confirmedSpend.map(({ amount, currencyCode }) => <li key={currencyCode}>{money(amount, currencyCode)}</li>)}
          {metrics.data.confirmedSpend.length === 0 && <li className={subtle}>Todavía no hay compras confirmadas.</li>}
        </ul>
      </section>
    </>}
    <nav aria-label="Operaciones" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {sections.map((section) => <Link className={`${panel} hover:border-emerald-600`} key={section.id} href={`/dashboard/${section.id}`}>
        <div className="font-semibold">{section.label} <span aria-hidden="true">↗</span></div>
        <p className={`mt-1 ${subtle}`}>{section.description}</p>
      </Link>)}
    </nav>
  </div>;
}
