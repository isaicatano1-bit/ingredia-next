import "server-only";
import type { PoolClient } from "pg";
import { AppError } from "@/server/api/errors/app-error";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { withTenantClient } from "@/server/database/tenant-pool";
import { createOnce } from "@/server/database/idempotency/create-once";
import { saveCostSnapshot } from "@/server/features/recipes/costing/cost-snapshot-service";
import { mapMenuItem } from "./menu-mapper";
import * as repository from "./menu-repository";
import type { MenuInput, Publication } from "./menu-schemas";

const notFound = () => new AppError("Menu item not found.", 404, "NOT_FOUND");

function requireManager(tenant: AuthorizedTenant) {
  if (tenant.role === "MEMBER") throw new AppError("You do not have permission for this operation.", 403, "FORBIDDEN");
}

async function load(client: PoolClient, id: string) {
  const row = await repository.findMenuItem(client, id);
  if (!row) throw notFound();
  return mapMenuItem(row);
}

async function requireRecipe(client: PoolClient, id: string) {
  if (!await repository.lockActiveRecipe(client, id)) throw new AppError("Select an active recipe in this restaurant.", 422, "INVALID_RECIPE");
}

export function listMenu(tenant: AuthorizedTenant, page: number, limit: number) {
  return withTenantClient(tenant, async (client) => {
    const { rows, total } = await repository.listMenuItems(client, limit, (page - 1) * limit);
    return { data: rows.map(mapMenuItem), meta: { page, limit, total } };
  });
}

export function getMenuItem(tenant: AuthorizedTenant, id: string) {
  return withTenantClient(tenant, (client) => load(client, id));
}

export function createMenuItem(tenant: AuthorizedTenant, input: MenuInput, key: string) {
  requireManager(tenant);
  return withTenantClient(tenant, (client) => createOnce(client, tenant.tenantId, "menu.create.v1", key, input, async () => {
    await requireRecipe(client, input.recipeId);
    return load(client, await repository.insertMenuItem(client, input));
  }));
}

export function editMenuItem(tenant: AuthorizedTenant, id: string, input: MenuInput) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    await requireRecipe(client, input.recipeId);
    if (!await repository.updateMenuItem(client, id, input)) throw notFound();
    return load(client, id);
  });
}

export function publishMenuItem(tenant: AuthorizedTenant, id: string, input: Publication, key: string) {
  requireManager(tenant);
  return withTenantClient(tenant, (client) => createOnce(client, tenant.tenantId, "menu.publish.v1", key, { id, input }, async () => {
    const observed = await repository.findMenuItem(client, id);
    if (!observed) throw notFound();
    // Acquire the recipe lock before the menu lock, as recipe archival does.
    await requireRecipe(client, observed.recipe_id);
    const item = await repository.findMenuItem(client, id, true);
    if (!item) throw notFound();
    if (item.recipe_id !== observed.recipe_id) throw new AppError("The menu item changed. Retry publishing.", 409, "MENU_CHANGED");
    const snapshot = await saveCostSnapshot(client, item.recipe_id, { ...input, portionSellingPrice: item.sale_price }, item.currency_code);
    await repository.publishMenuItem(client, id, snapshot.id);
    return load(client, id);
  }));
}

export function unpublishMenuItem(tenant: AuthorizedTenant, id: string, archive = false) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    if (!await repository.unpublishMenuItem(client, id, archive)) throw notFound();
  });
}
