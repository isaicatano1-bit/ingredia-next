"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import type { Ingredient } from "@/features/ingredients/types/ingredient";
import type { Purchase, PurchaseDraftLineInput, PurchaseStatus } from "@/features/purchases/types/purchase";
import type { Supplier } from "@/features/suppliers/types/supplier";
import type { SupplierIngredient } from "@/features/suppliers/types/supplier-ingredient";
import type { Page } from "@/lib/api-client";
import {
  Field, Pagination, Status, field, formGrid, input, money, optional, panel, primary, query, secondary, subtle,
  useCollection, useData, useMutation, useResource, type WorkspaceProps,
} from "./shared";
import type { MarketplaceProduct } from "./types";

const statuses: Record<PurchaseStatus, string> = { DRAFT: "Borrador", CONFIRMED: "Confirmada", CANCELLED: "Cancelada" };

export function Purchases({ tenantId, canEdit }: WorkspaceProps) {
  const params = useSearchParams();
  const [selected, setSelected] = useState(params.get("compra"));
  const [editor, setEditor] = useState<Purchase | "new" | null>(null);
  const [status, setStatus] = useState<string>();
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const purchases = useResource<Page<Purchase>>(tenantId, `/api/v1/purchases${query({ status, page, limit: 20 })}`, revision);
  const detail = useData<Purchase>(tenantId, selected ? `/api/v1/purchases/${encodeURIComponent(selected)}` : null, revision);
  const mutation = useMutation(tenantId);

  async function confirm(item: Purchase) {
    if (window.confirm("¿Confirmar la compra y guardar sus precios en el historial?") &&
        await mutation.submit("POST", `/api/v1/purchases/${item.id}/confirm`)) refresh(revision + 1);
  }

  async function remove(item: Purchase) {
    if (window.confirm("¿Eliminar este borrador?") && await mutation.submit("DELETE", `/api/v1/purchases/${item.id}`)) {
      setSelected(null); setEditor(null); setPage(1); refresh(revision + 1);
    }
  }

  return <div className="space-y-5">
    <Status error={purchases.error || detail.error || mutation.error} loading={purchases.loading || detail.loading} />
    {editor && <PurchaseEditor key={editor === "new" ? "new" : editor.id} tenantId={tenantId}
      purchase={editor === "new" ? undefined : editor} onClose={() => setEditor(null)} onSaved={(purchase) => {
        setEditor(null); setSelected(purchase.id); refresh(revision + 1);
      }} />}
    {detail.data && <PurchaseDetail item={detail.data} canEdit={canEdit} busy={mutation.pending}
      onConfirm={confirm} onDelete={remove} onEdit={setEditor} onClose={() => setSelected(null)} />}
    <section className={`${panel} space-y-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="Estado"><select className={input} value={status ?? ""} onChange={(event) => {
          setStatus(event.target.value || undefined); setPage(1);
        }}>
          <option value="">Todas las compras</option>
          {Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></Field>
        {canEdit && <button className={primary} onClick={() => { setEditor("new"); setSelected(null); }}>Registrar compra</button>}
      </div>
      {purchases.data?.data.length === 0 && <p className={subtle}>No hay compras en esta lista.</p>}
      {purchases.data?.data.map((purchase) => <article key={purchase.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3 dark:border-zinc-800">
        <div><h2 className="font-semibold">{purchase.supplier.name}</h2><p className={subtle}>
          {purchase.purchaseDate.slice(0, 10)} · {statuses[purchase.status]} · {purchase.lines.length} líneas · {purchase.currencyCode}
          {purchase.invoiceNumber && ` · Factura ${purchase.invoiceNumber}`}
        </p></div>
        <button className={secondary} onClick={() => { setSelected(purchase.id); setEditor(null); }}>Ver compra</button>
      </article>)}
      {purchases.data && <Pagination result={purchases.data} onPage={setPage} />}
    </section>
  </div>;
}

function PurchaseDetail({ item, canEdit, busy, onClose, onConfirm, onEdit, onDelete }: {
  item: Purchase; canEdit: boolean; busy: boolean; onClose: () => void;
  onConfirm: (item: Purchase) => void; onEdit: (item: Purchase) => void; onDelete: (item: Purchase) => void;
}) {
  return <section className={`${panel} space-y-4`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-lg font-bold">{item.supplier.name} · {statuses[item.status]}</h2>
        <p className={subtle}>{item.purchaseDate.slice(0, 10)} {item.invoiceNumber && ` · Factura ${item.invoiceNumber}`}</p>
      </div>
      <button className={secondary} onClick={onClose}>Cerrar</button>
    </div>
    {item.notes && <p>{item.notes}</p>}
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b border-stone-200 dark:border-zinc-700"><th className="pb-2 pr-3">Insumo</th><th className="pb-2 pr-3">Cantidad</th><th className="pb-2 pr-3">Precio pagado</th><th className="pb-2">Subtotal</th></tr></thead>
        <tbody>{item.lines.map((line) => <tr key={line.id} className="border-b border-stone-200 dark:border-zinc-800">
          <td className="py-2 pr-3">{line.ingredientName}{line.catalogSnapshot && <p className={subtle}>{line.catalogSnapshot.name} · {line.catalogSnapshot.sku}</p>}</td>
          <td className="py-2 pr-3">{line.quantity} {line.catalogSnapshot
            ? `× presentación de ${line.catalogSnapshot.packageQuantity} ${line.catalogSnapshot.packageUnit}`
            : line.unit.abbreviation}</td>
          <td className="py-2 pr-3 whitespace-nowrap">{money(line.unitPrice, item.currencyCode)}</td>
          <td className="py-2 whitespace-nowrap">{money(line.lineTotal, item.currencyCode)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {canEdit && item.status === "DRAFT" && <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={busy} onClick={() => onConfirm(item)}>Confirmar compra</button>
      <button className={secondary} disabled={busy} onClick={() => onEdit(item)}>Editar borrador</button>
      <button className={secondary} disabled={busy} onClick={() => onDelete(item)}>Eliminar borrador</button>
    </div>}
  </section>;
}

type EditableLine = { key: string; selection: string; quantity: string; unitPrice: string; saved?: Purchase["lines"][number] };
const blankLine = (): EditableLine => ({ key: crypto.randomUUID(), selection: "", quantity: "1", unitPrice: "" });

function PurchaseEditor({ tenantId, purchase, onClose, onSaved }: {
  tenantId: string; purchase?: Purchase; onClose: () => void; onSaved: (purchase: Purchase) => void;
}) {
  const [supplierId, setSupplierId] = useState(purchase?.supplier.id ?? "");
  const [lines, setLines] = useState<EditableLine[]>(() => purchase ? purchase.lines.map((line) => ({
    key: line.id, selection: `saved:${line.id}`, quantity: line.quantity, unitPrice: line.unitPrice, saved: line,
  })) : [blankLine()]);
  const suppliers = useCollection<Supplier>(tenantId, "/api/v1/suppliers");
  const ingredients = useCollection<Ingredient>(tenantId, "/api/v1/ingredients");
  const offers = useResource<SupplierIngredient[]>(tenantId, supplierId ? `/api/v1/supplier-ingredients?supplierId=${supplierId}` : null, 0, true);
  const mutation = useMutation(tenantId);

  function changeLine(updated: EditableLine) {
    setLines((current) => current.map((line) => line.key === updated.key ? updated : line));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const resolved: PurchaseDraftLineInput[] = [];
    for (const line of lines) {
      const saved = line.selection.startsWith("saved:") ? line.saved : undefined;
      const offer = offers.data?.find(({ id }) => id === line.selection);
      if (!saved && !offer) return;
      resolved.push({
        lineId: purchase ? saved?.id ?? null : undefined,
        ingredientId: saved?.ingredientId ?? offer!.ingredientId,
        unitId: saved?.unit.id ?? offer!.purchaseUnit.id,
        catalogItemId: (saved ? saved.catalogSnapshot?.itemId : offer?.catalogItemId) ?? undefined,
        quantity: line.quantity, unitPrice: line.unitPrice || undefined,
      });
    }
    const body = {
      purchaseDate: new Date(`${field(values, "date")}T12:00:00`).toISOString(),
      invoiceNumber: optional(values, "invoiceNumber"),
      currencyCode: field(values, "currencyCode"),
      notes: optional(values, "notes"),
      lines: resolved,
    };
    const result = await mutation.submit<Purchase>(purchase ? "PATCH" : "POST",
      purchase ? `/api/v1/purchases/${purchase.id}` : "/api/v1/purchases",
      purchase ? { ...body, invoiceNumber: body.invoiceNumber ?? null, notes: body.notes ?? null } : { ...body, supplierId });
    if (result) onSaved(result);
  }

  const supplier = suppliers.data?.find((item) => item.id === supplierId);
  return <form className={`${panel} space-y-4`} onSubmit={save}>
    <h2 className="text-lg font-bold">{purchase ? "Editar borrador" : "Registrar compra"}</h2>
    <Status error={suppliers.error || offers.error || ingredients.error || mutation.error} loading={suppliers.loading || offers.loading || ingredients.loading} />
    <fieldset disabled={mutation.pending} className={formGrid}>
      {!purchase && <Field label="Proveedor"><select className={input} value={supplierId} required onChange={(event) => {
        setSupplierId(event.target.value); setLines([blankLine()]);
      }}>
        <option value="">Selecciona un proveedor</option>
        {suppliers.data?.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select></Field>}
      <Field label="Fecha de compra"><input className={input} type="date" name="date" required defaultValue={purchase?.purchaseDate.slice(0, 10) ?? new Date().toLocaleDateString("en-CA")} /></Field>
      <Field label="Moneda"><input className={input} name="currencyCode" maxLength={3} pattern="[A-Z]{3}" required placeholder="COP" defaultValue={purchase?.currencyCode} /></Field>
      <Field label="Número de factura"><input className={input} name="invoiceNumber" maxLength={160} defaultValue={purchase?.invoiceNumber ?? ""} /></Field>
      <Field label="Notas"><textarea className={input} name="notes" maxLength={4000} defaultValue={purchase?.notes ?? ""} /></Field>
    </fieldset>
    {supplierId && offers.data?.length === 0 && !purchase && <p className={subtle}>
      Vincula un producto desde el <Link href="/dashboard/mercado" className="underline">mercado</Link> o crea una cotización en <Link href="/dashboard/ingredientes" className="underline">ingredientes</Link>.
    </p>}
    {supplierId && <div className="space-y-3">
      <h3 className="font-semibold">Detalle {supplier && `· ${supplier.name}`}</h3>
      {lines.map((line) => <PurchaseLineEditor key={line.key} tenantId={tenantId} line={line} offers={offers.data ?? []}
        ingredients={ingredients.data ?? []} onChange={changeLine} busy={mutation.pending}
        onRemove={lines.length > 1 ? () => setLines((current) => current.filter((item) => item.key !== line.key)) : undefined} />)}
      <button className={secondary} type="button" disabled={lines.length >= 200 || mutation.pending || !offers.data?.length}
        onClick={() => setLines([...lines, blankLine()])}>Añadir línea</button>
    </div>}
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={mutation.pending || !supplierId || lines.some((line) => !line.selection)}>Guardar borrador</button>
      <button className={secondary} type="button" onClick={onClose}>Cerrar</button>
    </div>
  </form>;
}

function PurchaseLineEditor({ tenantId, line, offers, ingredients, onChange, onRemove, busy }: {
  tenantId: string; line: EditableLine; offers: SupplierIngredient[]; ingredients: Ingredient[];
  onChange: (line: EditableLine) => void; onRemove?: () => void; busy: boolean;
}) {
  const saved = line.selection.startsWith("saved:") ? line.saved : undefined;
  const offer = offers.find(({ id }) => id === line.selection);
  const catalogId = offer?.catalogItemId;
  const product = useData<MarketplaceProduct>(tenantId, catalogId ? `/api/v1/marketplace/products/${catalogId}` : null);
  const isCatalog = Boolean(catalogId || saved?.catalogSnapshot);
  const currentPrice = product.data?.currentPrice;

  return <fieldset disabled={busy} className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-zinc-800">
    <div className={formGrid}>
      <Field label="Ingrediente u oferta"><select className={input} required value={line.selection} onChange={(event) => {
        const selected = offers.find(({ id }) => id === event.target.value);
        onChange({ ...line, selection: event.target.value, unitPrice: selected?.quotedUnitPrice ?? "" });
      }}>
        <option value="">Selecciona una oferta</option>
        {line.saved && <option value={`saved:${line.saved.id}`}>{line.saved.ingredientName} · Línea registrada</option>}
        {offers.map((item) => {
          const ingredientName = ingredients.find((ingredient) => ingredient.id === item.ingredientId)?.name;
          if (!ingredientName) return null;
          return <option value={item.id} key={item.id}>{ingredientName} · {item.supplierProductCode ?? item.purchaseUnit.abbreviation}</option>;
        })}
      </select></Field>
      <Field label={isCatalog ? "Número de presentaciones" : "Cantidad"}>
        <input className={input} type="number" required min="0.0001" step="0.0001" value={line.quantity}
          onChange={(event) => onChange({ ...line, quantity: event.target.value })} />
      </Field>
      <Field label={isCatalog ? "Precio pagado por presentación" : "Precio pagado por unidad"}>
        <input className={input} type="number" required={!isCatalog} min="0.0001" step="0.0001" value={line.unitPrice}
          placeholder={currentPrice?.unitPrice} onChange={(event) => onChange({ ...line, unitPrice: event.target.value })} />
      </Field>
    </div>
    {currentPrice && <p className={subtle}>Cotización {money(currentPrice.unitPrice, currentPrice.currencyCode)} · Presentación de {currentPrice.packageQuantity} {currentPrice.packageUnit}</p>}
    {saved?.catalogSnapshot && <p className={subtle}>Presentación registrada de {saved.catalogSnapshot.packageQuantity} {saved.catalogSnapshot.packageUnit}</p>}
    <Status {...product} />
    {onRemove && <button className={secondary} type="button" onClick={onRemove}>Quitar línea</button>}
  </fieldset>;
}
