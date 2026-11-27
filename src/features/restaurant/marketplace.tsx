"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import type { Page } from "@/lib/api-client";
import type { Ingredient } from "@/features/ingredients/types/ingredient";
import type { Unit } from "@/features/units/types/unit";
import {
  Field, Pagination, Status, UnitOptions, field, formGrid, input, money, optional, panel, primary, query, secondary, subtle,
  useCollection, useData, useMutation, useResource, type WorkspaceProps,
} from "./shared";
import type { MarketplaceProduct, MarketplaceSupplier } from "./types";

const availability: Record<MarketplaceProduct["availability"], string> = {
  IN_STOCK: "Disponible", LOW_STOCK: "Pocas existencias", OUT_OF_STOCK: "Agotado",
  DISCONTINUED: "Descontinuado", UNKNOWN: "Sin confirmar",
};

function ProductImage({ id, name, tenantId, large = false }: { id: string; name: string; tenantId: string; large?: boolean }) {
  return <Image unoptimized src={`/api/v1/marketplace/images/${id}?tenantId=${tenantId}`} alt={name}
    width={large ? 480 : 320} height={large ? 320 : 180}
    className={`w-full rounded-xl bg-stone-100 object-cover dark:bg-zinc-800 ${large ? "aspect-3/2" : "aspect-video"}`} />;
}

function Rates({ product }: { product: MarketplaceProduct }) {
  const { currentPrice, normalizedPrice } = product;
  return <div>
    <p className="font-semibold">{currentPrice ? money(currentPrice.unitPrice, currentPrice.currencyCode) : "Sin precio"}</p>
    {currentPrice && <p className={subtle}>Presentación de {currentPrice.packageQuantity} {currentPrice.packageUnit}</p>}
    {normalizedPrice && <p className="mt-1 text-sm font-medium text-emerald-800 dark:text-emerald-300">
      {money(normalizedPrice.amount, normalizedPrice.currencyCode)} / {normalizedPrice.unit}
    </p>}
  </div>;
}

export function Marketplace({ tenantId, canEdit }: WorkspaceProps) {
  const [filters, setFilters] = useState<Record<string, string | undefined>>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [comparison, setComparison] = useState<MarketplaceProduct[]>([]);
  const suppliers = useCollection<MarketplaceSupplier>(tenantId, "/api/v1/marketplace/suppliers");
  const products = useResource<Page<MarketplaceProduct>>(tenantId, `/api/v1/marketplace/products${query({ ...filters, page, limit: 12 })}`);
  const detail = useData<MarketplaceProduct>(tenantId, selected ? `/api/v1/marketplace/products/${selected}` : null);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setFilters(Object.fromEntries(["search", "category", "supplierId", "currencyCode", "minPrice", "maxPrice", "availability"]
      .map((key) => [key, optional(values, key)])));
    setPage(1);
  }

  const comparable = comparison.length > 0 && comparison.every((item) => item.normalizedPrice &&
    item.normalizedPrice.unit === comparison[0].normalizedPrice?.unit &&
    item.normalizedPrice.currencyCode === comparison[0].normalizedPrice.currencyCode);

  return <div className="space-y-5">
    <section className={panel}>
      <form className={formGrid} onSubmit={search}>
        <Field label="Producto"><input className={input} name="search" type="search" placeholder="Nombre del producto" /></Field>
        <Field label="Categoría"><input className={input} name="category" maxLength={80} /></Field>
        <Field label="Proveedor"><select className={input} name="supplierId">
          <option value="">Todos los proveedores</option>
          {suppliers.data?.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name} ({supplier.countryCode})</option>)}
        </select></Field>
        <Field label="Moneda"><input className={input} name="currencyCode" placeholder="COP" maxLength={3} pattern="[A-Z]{3}" /></Field>
        <Field label="Precio mínimo por presentación"><input className={input} type="number" min="0" step="0.0001" name="minPrice" /></Field>
        <Field label="Precio máximo por presentación"><input className={input} type="number" min="0" step="0.0001" name="maxPrice" /></Field>
        <Field label="Disponibilidad"><select className={input} name="availability">
          <option value="">Cualquier estado</option>
          {Object.entries(availability).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select></Field>
        <div className="self-end"><button className={primary}>Buscar productos</button></div>
      </form>
      <Status error={suppliers.error} />
    </section>

    {comparison.length > 0 && <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Comparación de productos</h2>
        <button className={secondary} onClick={() => setComparison([])}>Limpiar selección</button>
      </div>
      <p className={`mt-2 ${subtle}`}>{comparable ? "Compara productos equivalentes por unidad de medida." : "Selecciona productos con precio en la misma moneda y unidad de medida."}</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {comparison.map((product) => <li key={product.id} className="rounded-lg border border-stone-200 p-3 dark:border-zinc-700">
          <div className="font-medium">{product.name}</div><p className={subtle}>{product.supplier.name}</p>
          {comparable && <Rates product={product} />}
          <button className="mt-2 text-sm underline" onClick={() => setComparison(comparison.filter((item) => item.id !== product.id))}>Quitar de la comparación</button>
        </li>)}
      </ul>
    </section>}

    <Status {...detail} />
    {detail.data && <ProductDetail key={detail.data.id} product={detail.data} tenantId={tenantId} canEdit={canEdit} onClose={() => setSelected(null)} />}
    <Status {...products} />
    {products.data?.data.length === 0 && <p className={subtle}>No encontramos productos con estos filtros.</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {products.data?.data.map((product) => {
        const added = comparison.some((item) => item.id === product.id);
        return <article key={product.id} className={`${panel} flex flex-col gap-3`}>
          {product.images[0] && <ProductImage id={product.images[0].id} name={product.name} tenantId={tenantId} />}
          <div className="grow">
            <h2 className="font-bold">{product.name}</h2>
            <p className={subtle}>{product.supplier.name} · {availability[product.availability]}</p>
          </div>
          <Rates product={product} />
          <div className="flex flex-wrap gap-2">
            <button className={primary} onClick={() => setSelected(product.id)}>Ver detalle</button>
            <button className={secondary} aria-pressed={added} disabled={!added && comparison.length >= 4}
              onClick={() => setComparison(added ? comparison.filter((item) => item.id !== product.id) : [...comparison, product])}>
              {added ? "Quitar" : "Comparar"}
            </button>
          </div>
        </article>;
      })}
    </div>
    {products.data && <Pagination result={products.data} onPage={setPage} />}
  </div>;
}

function ProductDetail({ product, tenantId, canEdit, onClose }: WorkspaceProps & { product: MarketplaceProduct; onClose: () => void }) {
  const ingredients = useCollection<Ingredient>(tenantId, "/api/v1/ingredients");
  const units = useCollection<Unit>(tenantId, "/api/v1/units");
  const mutation = useMutation(tenantId);
  const [linked, setLinked] = useState(false);

  async function associate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setLinked(Boolean(await mutation.submit("PUT", `/api/v1/marketplace/products/${product.id}/association`, {
      ingredientId: field(values, "ingredientId"), purchaseUnitId: optional(values, "purchaseUnitId"),
    })));
  }

  return <section className={`${panel} space-y-4`} aria-label={product.name}>
    <div className="flex flex-wrap justify-between gap-2">
      <div><h2 className="text-xl font-bold">{product.name}</h2><p className={subtle}>{product.supplier.name} · {product.supplier.countryCode} · SKU {product.sku}</p></div>
      <button className={secondary} onClick={onClose}>Cerrar detalle</button>
    </div>
    {product.images.length > 0 && <div className="grid gap-3 sm:grid-cols-3">
      {product.images.map((image) => <ProductImage key={image.id} id={image.id} name={product.name} tenantId={tenantId} large />)}
    </div>}
    <p>{product.description}</p>
    <p className={subtle}>{[product.category, product.brand, availability[product.availability]].filter(Boolean).join(" · ")}</p>
    <Rates product={product} />
    {canEdit && <>
      <Status error={ingredients.error || units.error || mutation.error} loading={ingredients.loading || units.loading} />
      {ingredients.data?.length === 0 && <Link href="/dashboard/ingredientes" className={secondary}>Crear un ingrediente</Link>}
      {Boolean(ingredients.data?.length) && <form className={formGrid} onSubmit={associate}>
        <Field label="Ingrediente del restaurante"><select className={input} name="ingredientId" required>
          <option value="">Selecciona un ingrediente</option>
          {ingredients.data?.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></Field>
        <Field label="Unidad de la oferta"><select className={input} name="purchaseUnitId">
          <option value="">Unidad de compra del ingrediente</option>
          <UnitOptions units={units.data?.filter((unit) => unit.measurementType === product.measurementType) ?? []} />
        </select></Field>
        <div className="self-end"><button disabled={mutation.pending} className={primary}>Vincular producto</button></div>
      </form>}
      {linked && <p role="status">Producto vinculado. <Link className="underline" href="/dashboard/compras">Registrar una compra</Link></p>}
    </>}
  </section>;
}
