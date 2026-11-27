"use client";

import type { CostingPolicy } from "@/features/recipes/types/recipe-cost";
import type { Recipe } from "@/features/recipes/types/recipe";
import type { Supplier } from "@/features/suppliers/types/supplier";
import type { SupplierIngredient } from "@/features/suppliers/types/supplier-ingredient";
import { Field, Status, formGrid, input, useCollection } from "./shared";

export function CostingOptions({ tenantId, recipe, policy, onChange }: {
  tenantId: string; recipe: Recipe; policy: CostingPolicy; onChange: (policy: CostingPolicy) => void;
}) {
  const suppliers = useCollection<Supplier>(tenantId, "/api/v1/suppliers");
  const offers = useCollection<SupplierIngredient>(tenantId, "/api/v1/supplier-ingredients");
  const ingredients = [...new Map(recipe.ingredients.map((item) => [item.ingredientId, item.ingredientName])).entries()];
  return <div className="space-y-3">
    <div className={formGrid}>
      <Field label="Origen de costos"><select className={input} name="costPolicy" value={policy} onChange={(event) => onChange(event.target.value as CostingPolicy)}>
        <option value="LATEST_CONFIRMED_PURCHASE">Última compra confirmada por ingrediente</option>
        <option value="SUPPLIER_OFFER">Cotizaciones vigentes</option>
      </select></Field>
      {policy === "SUPPLIER_OFFER" && ingredients.map(([id, name]) => {
        const candidates = suppliers.data?.filter((supplier) => offers.data?.some((offer) =>
          offer.supplierId === supplier.id && offer.ingredientId === id && (offer.catalogItemId || offer.quotedUnitPrice))) ?? [];
        if (candidates.length === 0) return null;
        return <Field key={id} label={`Proveedor de ${name}`}><select className={input} name={`supplier:${id}`}>
          <option value="">Usar solo si hay una cotización elegible</option>
          {candidates.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </select></Field>;
      })}
    </div>
    {policy === "SUPPLIER_OFFER" && <Status error={suppliers.error || offers.error} loading={suppliers.loading || offers.loading} />}
  </div>;
}

export function selectedSuppliers(values: FormData) {
  return Object.fromEntries([...values.entries()].filter(([key, value]) => key.startsWith("supplier:") && value)
    .map(([key, value]) => [key.slice("supplier:".length), String(value)]));
}
