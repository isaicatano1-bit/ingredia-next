"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/context/auth-context";
import { workspacePath } from "@/features/auth/workspace-path";
import { ApiError, apiRequest, queryString, type Page } from "@/lib/api-client";
import type { CatalogProduct, SellerBusiness } from "./catalog-types";
import { ProductForm } from "./product-form";

const buttonClass = "rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900";
const secondaryClass = "rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold hover:bg-stone-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

export function SellerPortal() {
  const router = useRouter();
  const { user, tenants, isLoading, logout } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState("");
  const businesses = user?.sellerBusinesses ?? [];
  const business = businesses.find(({ id }) => id === selectedId) ?? businesses[0];
  const destination = user ? workspacePath(user) : "/login";

  useEffect(() => {
    if (!isLoading && !business && destination !== "/vendedor") router.replace(destination);
  }, [isLoading, business, destination, router]);

  if (isLoading || !user || (!business && destination !== "/vendedor")) {
    return <main className="grid min-h-screen place-items-center"><p role="status">Cargando tu catálogo…</p></main>;
  }

  async function signOut() {
    setLogoutError("");
    try {
      await logout();
      router.replace("/login");
    } catch {
      setLogoutError("No se pudo cerrar la sesión. Intenta de nuevo.");
    }
  }

  return (
    <div className="min-h-screen bg-stone-100 text-stone-950 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-stone-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Link href="/vendedor" className="text-lg font-bold tracking-tight">Ingredia <span className="text-emerald-800 dark:text-emerald-300">Vendedor</span></Link>
          <div className="flex flex-wrap items-center gap-3">
            {tenants.length > 0 && <Link className={secondaryClass} href="/dashboard">Restaurantes</Link>}
            {user.globalRole === "PLATFORM_ADMIN" && <Link className={secondaryClass} href="/admin">Administración</Link>}
            <button type="button" className={secondaryClass} onClick={() => void signOut()}>Cerrar sesión</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        {logoutError && <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-300">{logoutError}</p>}
        {business ? (
          <>
            {businesses.length > 1 && (
              <label className="mb-5 flex flex-wrap items-center gap-2 text-sm font-medium">
                Negocio
                <select value={business.id} onChange={(event) => setSelectedId(event.target.value)} className={`${secondaryClass} bg-white dark:bg-zinc-900`}>
                  {businesses.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            )}
            <SellerCatalog key={business.id} business={business} />
          </>
        ) : (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <h1 className="text-2xl font-bold">Catálogo de vendedor</h1>
            <p className="mt-2 text-sm text-stone-600 dark:text-zinc-400">Tu cuenta no tiene negocios de venta activos.</p>
          </div>
        )}
      </main>
    </div>
  );
}

function SellerCatalog({ business }: { business: SellerBusiness }) {
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState<Page<CatalogProduct> | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [formProduct, setFormProduct] = useState<CatalogProduct | "new" | null>(null);
  const [archiving, setArchiving] = useState(false);
  const showForm = formProduct !== null;
  const [notice, setNotice] = useState("");
  const canCreate = business.role !== "STAFF";

  useEffect(() => {
    const controller = new AbortController();
    const query = queryString({ supplierId: business.id, page });
    apiRequest<{ data: Page<CatalogProduct> }>(`/api/v1/seller/catalog${query}`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setCatalog(data);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof ApiError ? cause.message : "No se pudo cargar el catálogo.");
        }
      });
    return () => controller.abort();
  }, [business.id, page, version]);

  function openForm(product: CatalogProduct | "new" = "new") {
    setNotice("");
    setFormProduct(product);
  }

  async function archive(product: CatalogProduct) {
    if (archiving || !window.confirm(`¿Archivar ${product.name}?`)) return;
    setArchiving(true);
    setError("");
    try {
      await apiRequest(`/api/v1/seller/catalog/${product.id}?supplierId=${business.id}`, { method: "DELETE" });
      setNotice("Producto archivado.");
      reload(1);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "No se pudo archivar el producto.");
    } finally {
      setArchiving(false);
    }
  }

  function reload(nextPage: number) {
    setError("");
    setCatalog(null);
    setPage(nextPage);
    setVersion((value) => value + 1);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-6 dark:border-zinc-800">
        <div className="min-w-0">
          <p className="wrap-break-word text-sm font-semibold text-emerald-800 dark:text-emerald-300">{business.name}</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Catálogo de productos</h1>
        </div>
        {canCreate && !showForm && <button type="button" className={buttonClass} onClick={() => openForm()}>Nuevo producto</button>}
      </header>

      {formProduct && (
        <ProductForm
          business={business}
          key={formProduct === "new" ? "new" : formProduct.id}
          product={formProduct === "new" ? undefined : formProduct}
          onCancel={() => setFormProduct(null)}
          onSaved={() => {
            setFormProduct(null);
            setNotice(formProduct === "new" ? "Producto agregado al catálogo." : "Producto actualizado.");
            reload(formProduct === "new" ? 1 : page);
          }}
        />
      )}
      {notice && <p role="status" className="rounded-xl bg-emerald-100 px-4 py-3 text-sm font-medium text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200">{notice}</p>}
      {error && (
        <div className="rounded-xl border border-stone-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
          <button type="button" className={`mt-3 ${secondaryClass}`} onClick={() => reload(page)}>Reintentar</button>
        </div>
      )}
      {!error && !catalog && <p role="status" className="text-sm text-stone-600 dark:text-zinc-400">Cargando productos…</p>}
      {catalog && (
        <section aria-label="Productos del catálogo">
          {catalog.meta.total === 0 ? (
            !showForm && (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-lg font-semibold">Aún no hay productos</h2>
                {canCreate && <p className="mt-1 text-sm text-stone-600 dark:text-zinc-400">Agrega el primero con su precio y fotos.</p>}
              </div>
            )
          ) : (
            <>
              <p className="mb-3 text-sm font-medium text-stone-600 dark:text-zinc-400">
                {catalog.meta.total} {catalog.meta.total === 1 ? "producto" : "productos"}
              </p>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {catalog.data.map((product) => (
                  <li key={product.id}>
                    <ProductCard product={product}>
                      {canCreate && (
                        <div className="flex flex-wrap gap-2 pt-2">
                          <button type="button" disabled={showForm || archiving} className={secondaryClass} onClick={() => openForm(product)}>Editar</button>
                          <button type="button" disabled={showForm || archiving} className={secondaryClass} onClick={() => void archive(product)}>Archivar</button>
                        </div>
                      )}
                    </ProductCard>
                  </li>
                ))}
              </ul>
              {catalog.meta.total > catalog.meta.limit && (
                <nav aria-label="Páginas del catálogo" className="mt-5 flex flex-wrap items-center justify-end gap-3">
                  <button type="button" className={secondaryClass} disabled={page === 1} onClick={() => reload(page - 1)}>Anterior</button>
                  <span className="text-sm">Página {page}</span>
                  <button type="button" className={secondaryClass} disabled={page * catalog.meta.limit >= catalog.meta.total} onClick={() => reload(page + 1)}>Siguiente</button>
                </nav>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function ProductCard({ product, children }: { product: CatalogProduct; children?: ReactNode }) {
  const [activeImage, setActiveImage] = useState(0);
  const photo = product.images[activeImage];
  const price = product.currentPrice;
  const formattedPrice = price && new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: price.currencyCode,
    currencyDisplay: "code",
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(Number(price.unitPrice));

  return (
    <article className="h-full overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="relative grid aspect-4/3 place-items-center bg-stone-200 dark:bg-zinc-800">
        {photo ? <Image fill unoptimized src={imagePath(photo.id)} alt={`${product.name} · Foto ${activeImage + 1}`} className="object-cover" /> :
          <span className="text-sm text-stone-600 dark:text-zinc-400">Sin fotos</span>}
      </div>
      {product.images.length > 1 && (
        <div className="flex gap-2 px-4 pt-3" aria-label="Fotos del producto">
          {product.images.map(({ id }, index) => (
            <button
              key={id}
              type="button"
              aria-label={`Ver foto ${index + 1} de ${product.name}`}
              aria-pressed={activeImage === index}
              onClick={() => setActiveImage(index)}
              className="relative size-10 overflow-hidden rounded-lg outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-emerald-700"
            >
              <Image fill unoptimized src={imagePath(id)} alt="" className="object-cover" />
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2 p-4">
        <p className="wrap-break-word text-xs font-medium text-stone-600 dark:text-zinc-400">
          {[product.category, product.brand, product.sku].filter(Boolean).join(" · ")}
        </p>
        <h2 className="wrap-break-word text-lg font-bold leading-tight">{product.name}</h2>
        {price ? (
          <p className="wrap-break-word text-sm text-stone-600 dark:text-zinc-400">
            <strong className="text-base font-semibold text-emerald-800 dark:text-emerald-300">{formattedPrice}</strong>
            {" · "}{price.packageQuantity} {price.packageUnit === "unit" ? "ud." : price.packageUnit}
          </p>
        ) : <p className="text-sm text-stone-600 dark:text-zinc-400">Sin precio</p>}
        {product.description && <p className="whitespace-pre-line wrap-break-word text-sm text-stone-600 dark:text-zinc-400">{product.description}</p>}
        {children}
      </div>
    </article>
  );
}

function imagePath(id: string) {
  return `/api/v1/seller/catalog/images/${id}`;
}
