"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import type { Ingredient } from "@/features/ingredients/types/ingredient";
import type { Recipe, RecipeInput } from "@/features/recipes/types/recipe";
import type { CostingPolicy, RecipeCostingDto, RecipeCostingQuery } from "@/features/recipes/types/recipe-cost";
import type { Unit } from "@/features/units/types/unit";
import type { Page } from "@/lib/api-client";
import {
  Field, Pagination, Status, UnitOptions, field, formGrid, input, money, optional, panel, primary, query, secondary, subtle,
  useCollection, useData, useMutation, useResource, type WorkspaceProps,
} from "./shared";
import { CostingOptions, selectedSuppliers } from "./costing-options";
import type { CostSnapshot } from "./types";

const costFields = [
  ["labor", "Mano de obra"], ["packaging", "Empaques"], ["utilities", "Servicios"], ["overhead", "Gastos indirectos"],
] as const;

export function Recipes({ tenantId, canEdit }: WorkspaceProps) {
  const [editor, setEditor] = useState<Recipe | "new" | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState<string>();
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const recipes = useResource<Page<Recipe>>(tenantId, `/api/v1/recipes${query({ search, page, limit: 20 })}`, revision);
  const detail = useData<Recipe>(tenantId, selected ? `/api/v1/recipes/${selected}` : null, revision);
  const mutation = useMutation(tenantId);

  async function archive(recipe: Recipe) {
    if (window.confirm(`¿Archivar ${recipe.name} y retirar sus platos publicados?`) &&
        await mutation.submit("DELETE", `/api/v1/recipes/${recipe.id}`)) {
      setEditor(null); setSelected(null); setPage(1); refresh(revision + 1);
    }
  }

  return <div className="space-y-5">
    <Status error={recipes.error || detail.error || mutation.error} loading={recipes.loading || detail.loading} />
    {editor && <RecipeEditor key={editor === "new" ? "new" : editor.id} tenantId={tenantId} recipe={editor === "new" ? undefined : editor}
      onClose={() => setEditor(null)} onSaved={(recipe) => { setEditor(null); setSelected(recipe.id); refresh(revision + 1); }} />}
    {detail.data && <CostSimulator key={detail.data.id} tenantId={tenantId} canEdit={canEdit} recipe={detail.data} onClose={() => setSelected(null)} />}
    <section className={`${panel} space-y-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form className="flex items-end gap-2" onSubmit={(event) => {
          event.preventDefault(); setSearch(optional(new FormData(event.currentTarget), "search")); setPage(1);
        }}>
          <Field label="Buscar receta"><input type="search" name="search" className={input} /></Field>
          <button className={secondary}>Buscar</button>
        </form>
        {canEdit && <button className={primary} onClick={() => { setSelected(null); setEditor("new"); }}>Nueva receta</button>}
      </div>
      {recipes.data?.data.length === 0 && <p className={subtle}>No hay recetas en esta lista.</p>}
      {recipes.data?.data.map((recipe) => <article key={recipe.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3 dark:border-zinc-800">
        <div className="flex items-center gap-3">
          {recipe.imageUrl && <Image unoptimized width={60} height={60} className="size-15 rounded-lg object-cover"
            src={recipe.imageUrl} referrerPolicy="no-referrer" alt={recipe.name} />}
          <div><h2 className="font-semibold">{recipe.name}</h2><p className={subtle}>
            {recipe.category && `${recipe.category} · `}{recipe.ingredients.length} ingredientes · {recipe.portionCount ?? "Sin definir"} porciones por lote
          </p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} onClick={() => { setSelected(recipe.id); setEditor(null); }}>Calcular porciones y costos</button>
          {canEdit && <>
            <button className={secondary} onClick={() => { setEditor(recipe); setSelected(null); }}>Editar</button>
            <button className={secondary} disabled={mutation.pending} onClick={() => archive(recipe)}>Archivar</button>
          </>}
        </div>
      </article>)}
      {recipes.data && <Pagination result={recipes.data} onPage={setPage} />}
    </section>
  </div>;
}

type Entry = { key: string; ingredientId: string; unitId: string; quantity: string; waste: string; note: string };
const blankEntry = (): Entry => ({ key: crypto.randomUUID(), ingredientId: "", unitId: "", quantity: "", waste: "", note: "" });

function RecipeEditor({ tenantId, recipe, onClose, onSaved }: {
  tenantId: string; recipe?: Recipe; onClose: () => void; onSaved: (recipe: Recipe) => void;
}) {
  const units = useCollection<Unit>(tenantId, "/api/v1/units");
  const ingredients = useCollection<Ingredient>(tenantId, "/api/v1/ingredients");
  const [lines, setLines] = useState<Entry[]>(() => recipe ? recipe.ingredients.map((item) => ({
    key: item.id, ingredientId: item.ingredientId, unitId: item.unit.id, quantity: String(item.quantity),
    waste: item.wastePercent ?? "", note: item.preparationNote ?? "",
  })) : [blankEntry()]);
  const mutation = useMutation(tenantId);

  function edit(key: string, values: Partial<Entry>) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...values } : line));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currencyCode = optional(form, "costCurrency");
    const values = Object.fromEntries(costFields.map(([key]) => [key, optional(form, key) ?? "0"]));
    const hasCosts = Object.values(values).some((value) => Number(value) > 0);
    const margin = optional(form, "targetMargin");
    const body: RecipeInput = {
      name: field(form, "name"), description: optional(form, "description"), category: optional(form, "category") ?? null,
      imageUrl: optional(form, "imageUrl") ?? null, portionCount: Number(field(form, "portions")),
      yieldUnitId: field(form, "yieldUnitId"), yieldQuantity: Number(field(form, "yieldQuantity")),
      preparationLossPercent: Number(field(form, "preparationLoss")),
      targetMargin: margin ? Math.round(Number(margin) * 100) / 10000 : null,
      additionalCosts: currencyCode || hasCosts ? {
        currencyCode: currencyCode ?? "", labor: values.labor, packaging: values.packaging, utilities: values.utilities, overhead: values.overhead,
      } : null,
      ingredients: lines.map((line) => ({
        ingredientId: line.ingredientId, unitId: line.unitId, quantity: Number(line.quantity),
        wastePercent: line.waste === "" ? null : Number(line.waste), preparationNote: line.note || undefined,
      })),
    };
    const result = await mutation.submit<Recipe>(recipe ? "PUT" : "POST", recipe ? `/api/v1/recipes/${recipe.id}` : "/api/v1/recipes", body);
    if (result) onSaved(result);
  }

  if (!units.data || !ingredients.data) {
    return <section className={panel}><Status error={units.error || ingredients.error} loading={units.loading || ingredients.loading} /></section>;
  }

  return <form className={`${panel} space-y-4`} onSubmit={save}>
    <h2 className="text-lg font-bold">{recipe ? "Editar receta" : "Nueva receta"}</h2>
    <Status error={units.error || ingredients.error || mutation.error} loading={units.loading || ingredients.loading} />
    {(!units.data?.length || !ingredients.data?.length) && <Link className={secondary} href="/dashboard/ingredientes">Gestionar ingredientes y unidades</Link>}
    <fieldset className={formGrid} disabled={mutation.pending}>
      <Field label="Nombre de la receta"><input className={input} name="name" defaultValue={recipe?.name} required maxLength={160} /></Field>
      <Field label="Categoría"><input className={input} name="category" defaultValue={recipe?.category ?? ""} maxLength={80} /></Field>
      <Field label="Imagen (URL HTTPS)"><input className={input} name="imageUrl" type="url" defaultValue={recipe?.imageUrl ?? ""} maxLength={2048} /></Field>
      <Field label="Descripción"><textarea className={input} name="description" defaultValue={recipe?.description ?? ""} maxLength={2000} /></Field>
      <Field label="Rendimiento neto del lote"><input className={input} name="yieldQuantity" type="number" min="0.0001" max="1000000" step="0.0001" defaultValue={recipe?.yieldQuantity ?? 1} required /></Field>
      <Field label="Unidad del rendimiento"><select className={input} name="yieldUnitId" defaultValue={recipe?.yieldUnit.id ?? ""} required>
        <option value="">Selecciona una unidad</option><UnitOptions units={units.data ?? []} />
      </select></Field>
      <Field label="Porciones por lote"><input className={input} name="portions" type="number" min="1" max="1000000" step="1" defaultValue={recipe?.portionCount ?? ""} required /></Field>
      <Field label="Pérdida de preparación (%)"><input className={input} name="preparationLoss" type="number" min="0" max="99.999" step="0.001" defaultValue={recipe?.preparationLossPercent ?? 0} required /></Field>
      <Field label="Margen objetivo (%)"><input className={input} name="targetMargin" type="number" min="0" max="99.99" step="0.01"
        defaultValue={recipe?.targetMargin != null ? Math.round(Number(recipe.targetMargin) * 10000) / 100 : ""} /></Field>
    </fieldset>
    <details open={Boolean(recipe?.additionalCosts) || undefined}>
      <summary className="cursor-pointer font-semibold">Costos adicionales por lote</summary>
      <fieldset className={`${formGrid} mt-3`} disabled={mutation.pending}>
        <Field label="Moneda de costos adicionales"><input name="costCurrency" className={input} maxLength={3} pattern="[A-Z]{3}" placeholder="COP"
          defaultValue={recipe?.additionalCosts?.currencyCode} /></Field>
        {costFields.map(([key, label]) => <Field key={key} label={label}>
          <input name={key} className={input} type="number" min="0" step="0.0001" defaultValue={recipe?.additionalCosts?.[key]} />
        </Field>)}
      </fieldset>
    </details>
    <div className="space-y-3">
      <h3 className="font-semibold">Ingredientes del lote</h3>
      <p className={subtle}>Indica las cantidades útiles requeridas. El cálculo añade la merma del ingrediente y la pérdida de preparación.</p>
      {lines.map((line) => <fieldset disabled={mutation.pending} key={line.key} className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-zinc-800">
        <div className={formGrid}>
          <Field label="Ingrediente"><select className={input} required value={line.ingredientId} onChange={(event) => {
            const item = ingredients.data?.find((entry) => entry.id === event.target.value);
            edit(line.key, { ingredientId: event.target.value, unitId: item?.consumptionUnit.id ?? "" });
          }}>
            <option value="">Selecciona un ingrediente</option>
            {line.ingredientId && ingredients.data && !ingredients.data.some((item) => item.id === line.ingredientId) &&
              <option value={line.ingredientId}>{recipe?.ingredients.find((item) => item.id === line.key)?.ingredientName} (archivado)</option>}
            {ingredients.data?.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></Field>
          <Field label="Cantidad útil"><input className={input} type="number" required min="0.0001" max="1000000" step="0.0001" value={line.quantity}
            onChange={(event) => edit(line.key, { quantity: event.target.value })} /></Field>
          <Field label="Unidad"><select className={input} required value={line.unitId} onChange={(event) => edit(line.key, { unitId: event.target.value })}>
            <option value="">Selecciona una unidad</option><UnitOptions units={units.data ?? []} />
          </select></Field>
          <Field label="Merma específica (%)"><input className={input} type="number" min="0" max="99.999" step="0.001" value={line.waste}
            placeholder="Usar la merma del ingrediente" onChange={(event) => edit(line.key, { waste: event.target.value })} /></Field>
          <Field label="Nota de preparación"><input className={input} maxLength={500} value={line.note} onChange={(event) => edit(line.key, { note: event.target.value })} /></Field>
        </div>
        {lines.length > 1 && <button className={secondary} type="button" onClick={() => setLines(lines.filter(({ key }) => key !== line.key))}>Quitar ingrediente</button>}
      </fieldset>)}
      <button className={secondary} type="button" disabled={lines.length >= 200} onClick={() => setLines([...lines, blankEntry()])}>Añadir ingrediente</button>
    </div>
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={mutation.pending || !units.data?.length || !ingredients.data?.length}>Guardar receta</button>
      <button className={secondary} type="button" onClick={onClose}>Cerrar</button>
    </div>
  </form>;
}

function CostSimulator({ tenantId, recipe, canEdit, onClose }: WorkspaceProps & { recipe: Recipe; onClose: () => void }) {
  const [policy, setPolicy] = useState<CostingPolicy>("LATEST_CONFIRMED_PURCHASE");
  const [settings, setSettings] = useState<RecipeCostingQuery>({ policy: "LATEST_CONFIRMED_PURCHASE" });
  const [revision, refresh] = useState(0);
  const [snapshotPage, setSnapshotPage] = useState(1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const path = `/api/v1/recipes/${recipe.id}/cost`;
  const result = useData<RecipeCostingDto>(tenantId, path + query({
    policy: settings.policy, targetMargin: settings.targetMargin, portions: settings.portions,
    portionSellingPrice: settings.portionSellingPrice, supplierOverrides: JSON.stringify(settings.supplierOverrides ?? {}),
  }), revision);
  const history = useResource<Page<CostSnapshot>>(tenantId, `${path}/snapshots?page=${snapshotPage}&limit=10`, revision);
  const mutation = useMutation(tenantId);

  function calculate(element: HTMLFormElement) {
    clearTimeout(timer.current);
    if (!element.checkValidity()) return;
    const form = new FormData(element);
    const count = optional(form, "portions");
    const target = optional(form, "targetMargin");
    setSettings({ policy: field(form, "costPolicy") as CostingPolicy, portions: count ? Number(count) : undefined, targetMargin: target ? Math.round(Number(target) * 100) / 10000 : undefined,
      portionSellingPrice: optional(form, "salePrice"), supplierOverrides: selectedSuppliers(form) });
    setDirty(false); setSaved(false); refresh((current) => current + 1);
  }

  return <section className={`${panel} space-y-4`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-xl font-bold">{recipe.name} · Porciones y rentabilidad</h2>
        <p className={subtle}>Lote de {recipe.yieldQuantity} {recipe.yieldUnit.abbreviation}
          {recipe.portionCount != null && ` · ${recipe.portionCount} porciones`}</p>
      </div>
      <button className={secondary} onClick={onClose}>Cerrar</button>
    </div>
    {recipe.description && <p>{recipe.description}</p>}
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); calculate(event.currentTarget); }} onChange={(event) => {
      const form = event.currentTarget;
      setDirty(true); setSaved(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => calculate(form), 350);
    }}>
      <CostingOptions tenantId={tenantId} recipe={recipe} policy={policy} onChange={setPolicy} />
      <div className={formGrid}>
        <Field label="Porciones a preparar"><input className={input} name="portions" placeholder={String(recipe.portionCount ?? "")}
          type="number" min="1" max="1000000" step="1" /></Field>
        <Field label="Margen objetivo (%)"><input className={input} name="targetMargin" type="number" min="0" max="99.99" step="0.01"
          placeholder={recipe.targetMargin != null ? String(Math.round(Number(recipe.targetMargin) * 10000) / 100) : undefined} /></Field>
        <Field label="Precio de venta por porción"><input className={input} name="salePrice" type="number" min="0.01" step="0.01" /></Field>
      </div>
      <button className={primary}>Calcular</button>
      {dirty && <span className={`ml-3 ${subtle}`}>Hay cambios pendientes de calcular.</span>}
    </form>
    <Status error={result.error || mutation.error} loading={result.loading} />
    {result.data && <CostBreakdown result={result.data} />}
    {canEdit && result.data?.isComplete && <div className="flex flex-wrap items-center gap-3">
      <button className={secondary} disabled={dirty || mutation.pending} onClick={async () => {
        if (await mutation.submit("POST", `${path}/snapshots`, settings)) { setSaved(true); setSnapshotPage(1); refresh(revision + 1); }
      }}>Guardar costeo histórico</button>
      <Link className={secondary} href={`/dashboard/menu?receta=${recipe.id}`}>Crear plato en el menú</Link>
      {saved && <span role="status" className={subtle}>Costeo guardado.</span>}
    </div>}
    <details>
      <summary className="cursor-pointer font-semibold">Costeos guardados</summary>
      <Status {...history} />
      {history.data?.data.length === 0 && <p className={subtle}>Aún no hay costeos guardados.</p>}
      <ul className="mt-3 space-y-2">
        {history.data?.data.map((snapshot) => <li key={snapshot.id}>
          <details className="rounded-lg border border-stone-200 p-3 dark:border-zinc-800">
            <summary className="cursor-pointer">{new Date(snapshot.createdAt).toLocaleString()} · {money(snapshot.result.totalCost, snapshot.result.currencyCode ?? "")}</summary>
            <CostBreakdown result={snapshot.result} />
          </details>
        </li>)}
      </ul>
      {history.data && <Pagination result={history.data} onPage={setSnapshotPage} />}
    </details>
  </section>;
}

const missingCost: Record<NonNullable<RecipeCostingDto["ingredients"][number]["unavailableReason"]>, string> = {
  MISSING_PRICE: "Sin precio para el origen elegido",
  AMBIGUOUS_SUPPLIER_OFFERS: "Selecciona un proveedor",
  INCOMPATIBLE_UNITS: "Unidades incompatibles",
  UNAVAILABLE_CONVERSION: "Conversión sin configurar",
  CURRENCY_MISMATCH: "Moneda incompatible",
};

function CostBreakdown({ result }: { result: RecipeCostingDto }) {
  const currency = result.currencyCode ?? "";
  const profitability = result.portionProfitability;
  return <div className="space-y-3">
    <p className={subtle}>{result.costBasis === "CONFIRMED_PURCHASE" ? "Precios de compras confirmadas" : "Estimación con cotizaciones vigentes"}
      {result.requestedPortions && ` · ${result.requestedPortions} porciones · Rendimiento ${result.scaledYieldQuantity} ${result.yieldUnit.abbreviation}`}
    </p>
    {!result.isComplete && <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
      {result.unavailableReason === "COST_CURRENCY_MISMATCH" ? "La moneda de los costos adicionales difiere de la de los ingredientes." :
        "Costeo incompleto. Revisa el origen de los precios y las unidades."}
    </p>}
    {result.isComplete && <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
      {[
        ["Ingredientes", money(result.ingredientCost, currency)], ["Otros costos", money(result.additionalCost, currency)],
        ["Costo total", money(result.totalCost, currency)], ["Costo por porción", money(result.costPerPortion, currency)],
        ...(result.suggestedSellingPrice?.suggestedPricePerPortion ? [["Precio sugerido por porción", money(result.suggestedSellingPrice.suggestedPricePerPortion, currency)]] : []),
        ...(profitability ? [
          ["Ganancia bruta por porción", money(profitability.grossProfit, currency)], ["Costo de alimentos", `${profitability.foodCostPercent} %`],
          ["Margen bruto", `${profitability.marginPercent} %`], ["Ganancia proyectada del lote", money(profitability.projectedBatchProfit, currency)],
        ] : []),
      ].map(([label, value]) => <div key={label} className="rounded-lg bg-stone-100 p-3 dark:bg-zinc-800">
        <dt className={subtle}>{label}</dt><dd className="font-bold tabular-nums">{value}</dd>
      </div>)}
    </dl>}
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b border-stone-200 dark:border-zinc-700">
          <th className="py-2 pr-3">Ingrediente</th><th className="pr-3">Cantidad útil</th><th className="pr-3">Con pérdidas</th><th>Costo</th>
        </tr></thead>
        <tbody>{result.ingredients.map((item) => <tr key={item.recipeIngredientId} className="border-b border-stone-200 dark:border-zinc-800">
          <td className="py-2 pr-3">{item.ingredientName}{item.priceSource && <p className={subtle}>{item.priceSource.supplierName}</p>}</td>
          <td className="py-2 pr-3">{item.scaledQuantity} {item.recipeUnit.abbreviation}</td>
          <td className="py-2 pr-3">{item.grossQuantity} {item.recipeUnit.abbreviation}</td>
          <td className="py-2">{item.unavailableReason ? missingCost[item.unavailableReason] : money(item.subtotalCost, currency)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}
