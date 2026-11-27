"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import type { Recipe } from "@/features/recipes/types/recipe";
import type { CostingPolicy } from "@/features/recipes/types/recipe-cost";
import type { Page } from "@/lib/api-client";
import {
  Field, Pagination, Status, field, formGrid, input, money, panel, primary, secondary, subtle,
  useCollection, useData, useMutation, useResource, type WorkspaceProps,
} from "./shared";
import { CostingOptions, selectedSuppliers } from "./costing-options";
import type { MenuItem } from "./types";

export function Menu({ tenantId, canEdit }: WorkspaceProps) {
  const params = useSearchParams();
  const preselectedRecipe = params.get("receta") ?? undefined;
  const [editor, setEditor] = useState<MenuItem | "new" | null>(canEdit && preselectedRecipe ? "new" : null);
  const [publish, setPublish] = useState<MenuItem | null>(null);
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const menu = useResource<Page<MenuItem>>(tenantId, `/api/v1/menu?page=${page}&limit=20`, revision);
  const recipes = useCollection<Recipe>(tenantId, "/api/v1/recipes");
  const mutation = useMutation(tenantId);

  async function save(event: FormEvent<HTMLFormElement>, existing: MenuItem | "new") {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (await mutation.submit(existing === "new" ? "POST" : "PUT",
      existing === "new" ? "/api/v1/menu" : `/api/v1/menu/${existing.id}`, {
        name: field(values, "name"), recipeId: field(values, "recipeId"),
        salePrice: field(values, "salePrice"), currencyCode: field(values, "currencyCode"),
      })) {
      setEditor(null); refresh(revision + 1);
    }
  }

  async function remove(item: MenuItem) {
    if (window.confirm(`¿Archivar ${item.name}?`) && await mutation.submit("DELETE", `/api/v1/menu/${item.id}`)) {
      setPage(1); refresh(revision + 1);
    }
  }

  return <div className="space-y-5">
    <Status error={menu.error || recipes.error || mutation.error} loading={menu.loading || recipes.loading} />
    {editor && recipes.data && <form key={editor === "new" ? "new" : editor.id} className={`${panel} space-y-4`} onSubmit={(event) => save(event, editor)}>
      <h2 className="text-lg font-bold">{editor === "new" ? "Nuevo plato" : "Editar plato"}</h2>
      {recipes.data?.length === 0 && <Link href="/dashboard/recetas" className={secondary}>Crear una receta</Link>}
      <fieldset disabled={mutation.pending} className={formGrid}>
        <Field label="Nombre en el menú"><input className={input} name="name" maxLength={160} required defaultValue={editor === "new"
          ? recipes.data?.find((recipe) => recipe.id === preselectedRecipe)?.name : editor.name} /></Field>
        <Field label="Receta"><select className={input} name="recipeId" required defaultValue={editor === "new" ? preselectedRecipe ?? "" : editor.recipeId}>
          <option value="">Selecciona una receta</option>
          {recipes.data?.map((recipe) => <option value={recipe.id} key={recipe.id}>{recipe.name}</option>)}
        </select></Field>
        <Field label="Precio de venta por porción"><input className={input} name="salePrice" type="number" min="0.01" step="0.01" required
          defaultValue={editor === "new" ? undefined : editor.salePrice} /></Field>
        <Field label="Moneda"><input className={input} name="currencyCode" maxLength={3} pattern="[A-Z]{3}" required placeholder="COP"
          defaultValue={editor === "new" ? undefined : editor.currencyCode} /></Field>
      </fieldset>
      {editor !== "new" && editor.isPublished && <p className={subtle}>Si cambias la receta, el precio o la moneda, deberás publicar el plato de nuevo.</p>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={mutation.pending || !recipes.data?.length}>Guardar plato</button>
        <button className={secondary} type="button" onClick={() => setEditor(null)}>Cerrar</button>
      </div>
    </form>}
    {publish && <PublishForm key={publish.id} tenantId={tenantId} item={publish} onClose={() => setPublish(null)}
      onSaved={() => { setPublish(null); refresh(revision + 1); }} />}
    <section className={`${panel} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Platos del menú</h2>
        {canEdit && <button className={primary} onClick={() => { setEditor("new"); setPublish(null); }}>Nuevo plato</button>}
      </div>
      {menu.data?.data.length === 0 && <p className={subtle}>Aún no hay platos en el menú.</p>}
      {menu.data?.data.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3 dark:border-zinc-800">
        <div>
          <h3 className="font-semibold">{item.name}</h3>
          <p className={subtle}>{item.recipeName} · {money(item.salePrice, item.currencyCode)} por porción · {item.isPublished ? "Publicado" : "Borrador"}</p>
          {item.publishedCost && <p className={subtle}>
            Costo al publicar {money(item.publishedCost.costPerPortion, item.currencyCode)}
            {item.publishedCost.profitability && ` · Margen ${item.publishedCost.profitability.marginPercent} %`}
            {item.publishedCost.costBasis === "ESTIMATED_QUOTATION" && " · Estimación por cotizaciones"}
          </p>}
        </div>
        {canEdit && <div className="flex flex-wrap gap-2">
          <button className={primary} onClick={() => { setEditor(null); setPublish(item); }}>{item.isPublished ? "Actualizar costeo publicado" : "Publicar"}</button>
          {item.isPublished && <button className={secondary} disabled={mutation.pending} onClick={async () => {
            if (await mutation.submit("DELETE", `/api/v1/menu/${item.id}/publication`)) refresh(revision + 1);
          }}>Retirar</button>}
          <button className={secondary} onClick={() => { setPublish(null); setEditor(item); }}>Editar</button>
          <button className={secondary} disabled={mutation.pending} onClick={() => remove(item)}>Archivar</button>
        </div>}
      </article>)}
      {menu.data && <Pagination result={menu.data} onPage={setPage} />}
    </section>
  </div>;
}

function PublishForm({ tenantId, item, onClose, onSaved }: {
  tenantId: string; item: MenuItem; onClose: () => void; onSaved: () => void;
}) {
  const recipe = useData<Recipe>(tenantId, `/api/v1/recipes/${item.recipeId}`);
  const [policy, setPolicy] = useState<CostingPolicy>("LATEST_CONFIRMED_PURCHASE");
  const mutation = useMutation(tenantId);
  return <form className={`${panel} space-y-4`} onSubmit={async (event) => {
    event.preventDefault();
    if (await mutation.submit("POST", `/api/v1/menu/${item.id}/publication`, {
      policy, supplierOverrides: selectedSuppliers(new FormData(event.currentTarget)),
    })) onSaved();
  }}>
    <h2 className="text-lg font-bold">{item.isPublished ? "Actualizar costeo de" : "Publicar"} {item.name}</h2>
    <p className={subtle}>Precio de venta {money(item.salePrice, item.currencyCode)} por porción. La publicación guarda el costeo usado.</p>
    <Status error={recipe.error || mutation.error} loading={recipe.loading} />
    {recipe.data && <CostingOptions tenantId={tenantId} recipe={recipe.data} policy={policy} onChange={setPolicy} />}
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={!recipe.data || mutation.pending}>{item.isPublished ? "Guardar nuevo costeo" : "Publicar plato"}</button>
      <button className={secondary} type="button" onClick={onClose}>Cerrar</button>
    </div>
  </form>;
}
