"use client";

import { useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "@/lib/api-client";
import { catalogImageLimits, catalogUnits } from "./catalog-config";
import type { CatalogProduct, SellerBusiness } from "./catalog-types";

const fieldClass = "mt-1.5 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-sm focus:border-emerald-700 focus:outline-2 focus:outline-emerald-700 dark:border-zinc-700 dark:bg-zinc-950";
const decimalPattern = "[0-9]{1,10}([.,][0-9]{1,4})?";

export function ProductForm({ business, product, onCancel, onSaved }: {
  business: SellerBusiness;
  onCancel: () => void;
  product?: CatalogProduct;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fileNames, setFileNames] = useState<string[]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const payload = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const path = product ? `/api/v1/seller/catalog/${product.id}` : "/api/v1/seller/catalog";
      await apiRequest(`${path}?supplierId=${business.id}`, { method: product ? "PATCH" : "POST", body: payload });
      onSaved();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "CONFLICT") {
        setError("Ya existe un producto con este SKU en tu catálogo.");
      } else {
        setError(cause instanceof ApiError ? cause.message : "No se pudo guardar el producto. Intenta de nuevo.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900" aria-labelledby="product-form-title">
      <h2 id="product-form-title" className="text-xl font-bold">{product ? "Editar producto" : "Nuevo producto"}</h2>
      <form onSubmit={submit} className="mt-4">
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <legend className="sr-only">Datos del producto</legend>
          <label className="text-sm font-medium sm:col-span-2">
            Nombre del producto
            <input name="name" defaultValue={product?.name ?? ""} required maxLength={120} className={fieldClass} />
          </label>
          <label className="text-sm font-medium">
            SKU o código interno
            <input name="sku" defaultValue={product?.sku ?? ""} required maxLength={64} placeholder="Ej. CAF-001" className={fieldClass} />
          </label>
          <label className="text-sm font-medium">
            Categoría (opcional)
            <input name="category" defaultValue={product?.category ?? ""} maxLength={80} className={fieldClass} />
          </label>
          <label className="text-sm font-medium">
            Marca (opcional)
            <input name="brand" defaultValue={product?.brand ?? ""} maxLength={80} className={fieldClass} />
          </label>
          <label className="text-sm font-medium">
            Unidad de medida
            {product ? <span className="mt-1.5 block px-3 py-2.5">{product.baseUnit}</span> : (
            <select name="unit" className={fieldClass}>
              {Object.entries(catalogUnits).map(([unit, { label }]) => <option key={unit} value={unit}>{label}</option>)}
            </select>
            )}
          </label>
          <label className="text-sm font-medium">
            Cantidad por presentación
            <input name="quantity" required inputMode="decimal" pattern={decimalPattern} defaultValue={product?.currentPrice?.packageQuantity ?? "1"} maxLength={15} className={fieldClass} />
          </label>
          <label className="text-sm font-medium">
            Precio ({product?.currentPrice?.currencyCode ?? business.defaultCurrencyCode})
            <input name="price" defaultValue={product?.currentPrice?.unitPrice ?? ""} required inputMode="decimal" pattern={decimalPattern} maxLength={15} className={fieldClass} />
          </label>
          <label className="text-sm font-medium">
            Disponibilidad
            <select name="availability" className={fieldClass} defaultValue={product?.availability ?? "IN_STOCK"}>
              {product?.availability === "UNKNOWN" && <option value="UNKNOWN">Sin confirmar</option>}
              <option value="IN_STOCK">Disponible</option>
              <option value="LOW_STOCK">Pocas existencias</option>
              <option value="OUT_OF_STOCK">Agotado</option>
              <option value="DISCONTINUED">Descontinuado</option>
            </select>
          </label>
          <label className="text-sm font-medium sm:col-span-2 lg:col-span-3">
            Descripción (opcional)
            <textarea name="description" defaultValue={product?.description ?? ""} rows={3} maxLength={2000} className={fieldClass} />
          </label>
          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="product-photos" className="text-sm font-medium">Fotos del producto (opcional)</label>
            <p id="product-photo-hint" className="mt-1 text-xs text-stone-600 dark:text-zinc-400">
              Hasta 3 fotos JPG, PNG o WebP de 2 MB cada una. La primera será la foto principal. {product && "Las fotos nuevas reemplazan a las actuales."}
            </p>
            <input
              id="product-photos"
              type="file"
              name="images"
              multiple
              accept={catalogImageLimits.mimeTypes.join(",")}
              aria-describedby="product-photo-hint"
              className="mt-2 block w-full rounded-xl border border-dashed border-stone-300 p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-emerald-100 file:px-3 file:py-2 file:font-semibold file:text-emerald-950 dark:border-zinc-700"
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                setError("");
                if (files.length > catalogImageLimits.count || files.some((file) => file.size > catalogImageLimits.bytes)) {
                  setError("Selecciona hasta tres fotos de 2 MB cada una.");
                  event.currentTarget.value = "";
                  setFileNames([]);
                  return;
                }
                setFileNames(files.map((file) => file.name));
              }}
            />
            {Boolean(product?.images.length) && (
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" name="removePhotos" value="true" />
                Eliminar las fotos actuales
              </label>
            )}
            {fileNames.length > 0 && <p className="mt-2 wrap-break-word text-xs text-stone-600 dark:text-zinc-400">{fileNames.join(", ")}</p>}
          </div>
        </fieldset>

        {error && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50">
            {busy ? "Guardando…" : "Guardar producto"}
          </button>
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold hover:bg-stone-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}
