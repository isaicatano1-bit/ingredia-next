"use client";

import { useState, type FormEvent } from "react";
import type { Ingredient, CreateIngredientInput } from "@/features/ingredients/types/ingredient";
import type { Supplier } from "@/features/suppliers/types/supplier";
import type { SupplierIngredient } from "@/features/suppliers/types/supplier-ingredient";
import type { Unit } from "@/features/units/types/unit";
import type { Page } from "@/lib/api-client";
import {
  Field, Pagination, Status, UnitOptions, field, formGrid, input, money, optional, panel, primary, query, secondary, subtle,
  useCollection, useData, useMutation, useResource, type WorkspaceProps,
} from "./shared";
import type { IngredientPrice, IngredientPricing } from "./types";

const defaults = [
  { name: "Kilogramo", abbreviation: "kg", measurementType: "MASS" },
  { name: "Gramo", abbreviation: "g", measurementType: "MASS" },
  { name: "Litro", abbreviation: "l", measurementType: "VOLUME" },
  { name: "Mililitro", abbreviation: "ml", measurementType: "VOLUME" },
  { name: "Unidad", abbreviation: "unit", measurementType: "COUNT" },
];

export function Ingredients({ tenantId, canEdit }: WorkspaceProps) {
  const [revision, refresh] = useState(0);
  const [editor, setEditor] = useState<Ingredient | "new" | null>(null);
  const [detail, setDetail] = useState<Ingredient | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState<string>();
  const units = useCollection<Unit>(tenantId, "/api/v1/units", revision);
  const ingredients = useResource<Page<Ingredient>>(tenantId, `/api/v1/ingredients${query({ search, page, limit: 20 })}`, revision);
  const mutation = useMutation(tenantId);

  async function save(event: FormEvent<HTMLFormElement>, existing: Ingredient | "new") {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ruleUnits = form.getAll("ruleUnit");
    const factors = form.getAll("factor");
    const values: CreateIngredientInput = {
      name: field(form, "name"), category: optional(form, "category") ?? null,
      purchaseUnitId: field(form, "purchaseUnitId"), consumptionUnitId: optional(form, "consumptionUnitId") ?? null,
      wastePercent: Number(field(form, "wastePercent")),
      conversions: ruleUnits.map((unitId, index) => ({ unitId: String(unitId), factor: String(factors[index]) })),
    };
    const saved = await mutation.submit<Ingredient>(existing === "new" ? "POST" : "PATCH",
      existing === "new" ? "/api/v1/ingredients" : `/api/v1/ingredients/${existing.id}`, values);
    if (saved) { setDetail(saved); setEditor(null); refresh(revision + 1); }
  }

  async function archive(item: Ingredient) {
    if (!window.confirm(`¿Archivar ${item.name}?`)) return;
    if (await mutation.submit("DELETE", `/api/v1/ingredients/${item.id}`)) {
      setDetail(null); setEditor(null); setPage(1); refresh(revision + 1);
    }
  }

  return <div className="space-y-5">
    <Status error={ingredients.error || units.error || mutation.error} loading={ingredients.loading || units.loading} />
    {canEdit && units.data && <UnitSetup tenantId={tenantId} units={units.data} onSaved={() => refresh((previous) => previous + 1)} />}
    {editor && units.data && <IngredientForm key={editor === "new" ? "new" : editor.id} item={editor === "new" ? undefined : editor}
      units={units.data} busy={mutation.pending} onSubmit={(event) => save(event, editor)} onClose={() => setEditor(null)} />}
    {detail && <IngredientDetail key={detail.id} item={detail} tenantId={tenantId} canEdit={canEdit}
      units={units.data ?? []} revision={revision} onClose={() => setDetail(null)} />}
    <section className={`${panel} space-y-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form className="flex items-end gap-2" onSubmit={(event) => {
          event.preventDefault(); setSearch(optional(new FormData(event.currentTarget), "search")); setPage(1);
        }}>
          <Field label="Buscar ingrediente"><input type="search" name="search" className={input} /></Field>
          <button className={secondary}>Buscar</button>
        </form>
        {canEdit && <button className={primary} disabled={!units.data?.length} onClick={() => { setEditor("new"); setDetail(null); }}>Nuevo ingrediente</button>}
      </div>
      {ingredients.data?.data.length === 0 && <p className={subtle}>No hay ingredientes en esta lista.</p>}
      {ingredients.data?.data.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3 dark:border-zinc-800">
        <div><h2 className="font-semibold">{item.name}</h2><p className={subtle}>
          {item.category && `${item.category} · `}Compra en {item.purchaseUnit.abbreviation} · Consumo en {item.consumptionUnit.abbreviation} · Rendimiento {item.usableYieldPercent} %
        </p></div>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} onClick={() => setDetail(item)}>Precios y proveedores</button>
          {canEdit && <>
            <button className={secondary} onClick={() => { setEditor(item); setDetail(null); }}>Editar</button>
            <button className={secondary} disabled={mutation.pending} onClick={() => archive(item)}>Archivar</button>
          </>}
        </div>
      </article>)}
      {ingredients.data && <Pagination result={ingredients.data} onPage={setPage} />}
    </section>
  </div>;
}

function UnitSetup({ tenantId, units, onSaved }: { tenantId: string; units: Unit[]; onSaved: () => void }) {
  const mutation = useMutation(tenantId);
  const addMissing = defaults.filter((item) => !units.some((unit) => unit.abbreviation === item.abbreviation));
  async function add(unit: typeof defaults[number]) {
    if (await mutation.submit("POST", "/api/v1/units", unit)) onSaved();
  }
  return <details className={panel} open={units.length === 0 || undefined}>
    <summary className="cursor-pointer font-semibold">Unidades de medida</summary>
    <div className="mt-3 space-y-3">
      <p className={subtle}>{units.length ? units.map((unit) => unit.abbreviation).join(" · ") : "Agrega una unidad para crear tu primer ingrediente."}</p>
      <div className="flex flex-wrap gap-2">
        {addMissing.map((unit) => <button key={unit.abbreviation} disabled={mutation.pending} className={secondary} onClick={() => add(unit)}>Agregar {unit.abbreviation}</button>)}
      </div>
      <Status error={mutation.error} />
      <form className={formGrid} onSubmit={async (event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        await add({ name: field(values, "name"), abbreviation: field(values, "abbreviation"), measurementType: field(values, "type") });
      }}>
        <Field label="Nombre de unidad"><input className={input} required name="name" maxLength={80} /></Field>
        <Field label="Abreviatura"><input className={input} required name="abbreviation" maxLength={16} /></Field>
        <Field label="Tipo"><select className={input} name="type">
          <option value="OTHER">Empaque u otro</option><option value="MASS">Masa</option>
          <option value="VOLUME">Volumen</option><option value="COUNT">Conteo</option>
        </select></Field>
        <div><button className={primary} disabled={mutation.pending}>Crear unidad</button></div>
      </form>
    </div>
  </details>;
}

function IngredientForm({ item, units, busy, onSubmit, onClose }: {
  item?: Ingredient; units: Unit[]; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void;
}) {
  const [rules, setRules] = useState(() => (item?.conversions ?? []).map((rule) => ({ ...rule, key: crypto.randomUUID() })));
  return <form className={`${panel} space-y-4`} onSubmit={onSubmit}>
    <h2 className="text-lg font-bold">{item ? "Editar ingrediente" : "Nuevo ingrediente"}</h2>
    <fieldset disabled={busy} className={formGrid}>
      <Field label="Nombre"><input className={input} name="name" defaultValue={item?.name} required maxLength={120} /></Field>
      <Field label="Categoría"><input className={input} name="category" defaultValue={item?.category ?? ""} maxLength={80} /></Field>
      <Field label="Unidad de compra"><select className={input} name="purchaseUnitId" defaultValue={item?.purchaseUnitId} required><UnitOptions units={units} /></select></Field>
      <Field label="Unidad de consumo"><select className={input} name="consumptionUnitId"
        defaultValue={item?.consumptionUnit.id === item?.purchaseUnitId ? "" : item?.consumptionUnit.id}>
        <option value="">Igual a la unidad de compra</option><UnitOptions units={units} />
      </select></Field>
      <Field label="Merma del ingrediente (%)"><input className={input} name="wastePercent" type="number" min="0" max="99.999" step="0.001" defaultValue={item?.wastePercent ?? 0} required /></Field>
    </fieldset>
    <section className="space-y-3">
      <h3 className="font-semibold">Conversiones específicas</h3>
      <p className={subtle}>Indica cuántas unidades de consumo contiene una unidad de origen, por ejemplo, 5 kg por caja.</p>
      {rules.map((rule) => <div key={rule.key} className={formGrid}>
        <Field label="Unidad de origen"><select className={input} required name="ruleUnit" defaultValue={rule.unitId}>
          <option value="">Selecciona una unidad</option><UnitOptions units={units} />
        </select></Field>
        <Field label="Unidades de consumo por unidad de origen"><input className={input} type="number" min="0.000000000001" step="any" name="factor" required defaultValue={rule.factor} /></Field>
        <div className="self-end"><button className={secondary} type="button" onClick={() => setRules(rules.filter((row) => row.key !== rule.key))}>Quitar regla</button></div>
      </div>)}
    </section>
    <div className="flex flex-wrap gap-2">
      <button className={secondary} type="button" disabled={rules.length >= 30} onClick={() => setRules([...rules, { key: crypto.randomUUID(), unitId: "", factor: "" }])}>Añadir conversión</button>
      <button className={primary} disabled={busy}>Guardar ingrediente</button>
      <button className={secondary} type="button" onClick={onClose}>Cerrar</button>
    </div>
  </form>;
}

function IngredientDetail({ tenantId, canEdit, item, units, revision, onClose }: WorkspaceProps & {
  item: Ingredient; units: Unit[]; revision: number; onClose: () => void;
}) {
  const [localRevision, refresh] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [editingOffer, setEditingOffer] = useState<SupplierIngredient | null>(null);
  const mutation = useMutation(tenantId);
  const suppliers = useCollection<Supplier>(tenantId, "/api/v1/suppliers", localRevision);
  const linked = useCollection<SupplierIngredient>(tenantId, `/api/v1/supplier-ingredients?ingredientId=${item.id}`, localRevision);
  const pricing = useData<IngredientPricing>(tenantId, `/api/v1/ingredients/${item.id}/pricing?page=${historyPage}&limit=10`, localRevision + revision);

  async function addSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const values = new FormData(element);
    if (await mutation.submit("POST", "/api/v1/suppliers", { name: field(values, "name") })) { element.reset(); refresh(localRevision + 1); }
  }

  async function addOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const values = new FormData(element);
    const quoted = optional(values, "quote");
    const payload = {
      purchaseUnitId: field(values, "unitId"),
      quotedUnitPrice: quoted ? Number(quoted) : null, currencyCode: quoted ? field(values, "currencyCode") : null,
    };
    const saved = editingOffer
      ? await mutation.submit("PATCH", `/api/v1/supplier-ingredients/${editingOffer.id}`, payload)
      : await mutation.submit("POST", "/api/v1/supplier-ingredients", {
        ...payload, supplierId: field(values, "supplierId"), ingredientId: item.id,
        quotedUnitPrice: payload.quotedUnitPrice ?? undefined, currencyCode: payload.currencyCode ?? undefined,
      });
    if (saved) { element.reset(); setEditingOffer(null); refresh(localRevision + 1); }
  }

  return <section className={`${panel} space-y-4`}>
    <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{item.name} · Precios y proveedores</h2>
      <button className={secondary} onClick={onClose}>Cerrar</button></div>
    <Status error={suppliers.error || linked.error || pricing.error || mutation.error} loading={pricing.loading} />
    <div>
      <h3 className="font-semibold">Cotizaciones actuales</h3>
      <PriceList items={pricing.data?.quotations ?? []} unit={item.consumptionUnit.abbreviation} />
    </div>
    <div>
      <h3 className="font-semibold">Historial de compras confirmadas</h3>
      <PriceList items={pricing.data?.history.data ?? []} unit={item.consumptionUnit.abbreviation} />
      {pricing.data && <Pagination result={pricing.data.history} onPage={setHistoryPage} />}
    </div>
    {canEdit && <>
      <details>
        <summary className="cursor-pointer font-semibold">Vínculos y cotizaciones manuales</summary>
        <ul className="my-3 space-y-2">
          {linked.data?.map((offer) => <li key={offer.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{suppliers.data?.find((supplier) => supplier.id === offer.supplierId)?.name ?? "Proveedor archivado"} · {offer.catalogItemId ? "Catálogo" : "Manual"} {offer.supplierProductCode}</span>
            {!offer.catalogItemId && <button className={secondary} onClick={() => setEditingOffer(offer)}>Editar cotización</button>}
            <button className={secondary} disabled={mutation.pending} onClick={async () => {
              if (window.confirm("¿Quitar este vínculo?") && await mutation.submit("DELETE", `/api/v1/supplier-ingredients/${offer.id}`)) {
                setEditingOffer(null); refresh(localRevision + 1);
              }
            }}>Quitar vínculo</button>
          </li>)}
        </ul>
        <form className={`${formGrid} mt-4`} onSubmit={addSupplier}>
          <Field label="Nombre del proveedor local"><input className={input} required name="name" maxLength={160} /></Field>
          <div className="self-end"><button className={secondary} disabled={mutation.pending}>Crear proveedor local</button></div>
        </form>
        <form key={editingOffer?.id ?? "new"} className={`${formGrid} mt-4`} onSubmit={addOffer}>
          {!editingOffer && <Field label="Proveedor"><select className={input} name="supplierId" required>
            <option value="">Selecciona un proveedor</option>
            {suppliers.data?.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select></Field>}
          <Field label="Unidad cotizada"><select className={input} required name="unitId" defaultValue={editingOffer?.purchaseUnit.id ?? item.purchaseUnitId}><UnitOptions units={units} /></select></Field>
          <Field label="Precio por unidad"><input className={input} name="quote" type="number" min="0.0001" step="0.0001" defaultValue={editingOffer?.quotedUnitPrice ?? ""} /></Field>
          <Field label="Moneda del precio"><input className={input} name="currencyCode" placeholder="COP" pattern="[A-Z]{3}" maxLength={3} defaultValue={editingOffer?.currencyCode ?? ""} /></Field>
          <div className="flex flex-wrap items-end gap-2">
            <button className={primary} disabled={mutation.pending || !units.length}>{editingOffer ? "Guardar cotización" : "Añadir cotización"}</button>
            {editingOffer && <button type="button" className={secondary} onClick={() => setEditingOffer(null)}>Cancelar</button>}
          </div>
        </form>
      </details>
    </>}
  </section>;
}

function PriceList({ items, unit }: { items: IngredientPrice[]; unit: string }) {
  if (!items.length) return <p className={subtle}>No hay precios registrados.</p>;
  return <ul className="divide-y divide-stone-200 dark:divide-zinc-800">
    {items.map(({ source, normalizedUnitCost, effectiveUnitCost }) => <li key={source.type === "SUPPLIER_OFFER" ? source.offerId : source.purchaseLineId ?? source.purchaseId}
      className="py-2 text-sm">
      <span className="font-semibold">{source.supplierName}</span> · {money(source.unitPrice, source.currencyCode)}
      {source.type === "LATEST_CONFIRMED_PURCHASE" && <> · {source.purchaseDate.slice(0, 10)} · <a className="underline" href={`/dashboard/compras?compra=${source.purchaseId}`}>Ver compra</a></>}
      <p className={subtle}>{normalizedUnitCost == null ? "Conversión no disponible" :
        `${money(normalizedUnitCost, source.currencyCode)} / ${unit} · Con merma ${money(effectiveUnitCost, source.currencyCode)} / ${unit}`}</p>
    </li>)}
  </ul>;
}
