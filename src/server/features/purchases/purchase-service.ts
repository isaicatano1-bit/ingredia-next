import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { AppError } from "@/server/api/errors/app-error";
import { withTenantClient } from "@/server/database/tenant-pool";
import type { AuthorizedTenant, Role } from "@/server/auth/authorization";
import { mapPurchase } from "./purchase-mapper";
import type { PurchaseDraftLineInput, PurchaseDraftUpdate, PurchaseDto, PurchaseInput, PurchaseStatus, ResolvedPurchaseLine } from "./purchase-types";
import { lockCatalogOffer } from "@/server/features/marketplace/marketplace-repository";
import { catalogUnit } from "@/server/features/marketplace/marketplace-mapper";
import { convertQuantity } from "@/server/features/units/unit-conversion";
import { convertForIngredient } from "@/server/features/units/ingredient-conversion";
import { findIngredientConsumptionUnit, findIngredientConversions, findUnitReference } from "@/server/features/units/unit-reference-repository";
import { validLineTotal } from "./schemas/purchase";
import type { PurchaseLineRow } from "./purchase-mapper";
import * as repository from "./purchase-repository";

const OPERATION = "purchases.create.v1";
const MANAGER_ROLES = new Set<Role>(["OWNER", "ADMIN"]);

function requireManager(tenant: AuthorizedTenant) {
  if (!MANAGER_ROLES.has(tenant.role)) {
    throw new AppError("You do not have permission for this operation.", 403, "FORBIDDEN");
  }
}

async function resolveLines(
  client: PoolClient, supplierId: string, currencyCode: string, lines: PurchaseDraftLineInput[],
  previous?: { currency: string; lines: PurchaseLineRow[] },
): Promise<ResolvedPurchaseLine[]> {
  if (!await repository.supplierIsActive(client, supplierId)) {
    throw new AppError("Supplier not found in this tenant.", 422, "INVALID_SUPPLIER");
  }
  const resolved: ResolvedPurchaseLine[] = [];
  const retainedIds = new Set<string>();
  const explicitIds = new Set(lines.flatMap((line) => line.lineId ? [line.lineId] : []));
  for (const line of lines) {
    const matches = (candidate: PurchaseLineRow) => !retainedIds.has(candidate.id)
      && (candidate.catalog_snapshot?.itemId ?? undefined) === line.catalogItemId
      && candidate.ingredient_id === line.ingredientId && candidate.unit_id === line.unitId;
    const saved = line.lineId
      ? previous?.lines.find((candidate) => candidate.id === line.lineId && matches(candidate))
      : line.catalogItemId && line.lineId === undefined
        ? previous?.lines.find((candidate) => !explicitIds.has(candidate.id) && matches(candidate)) : undefined;

    if (line.lineId && !saved) {
      throw new AppError("The specified draft line does not match this purchase and offer.", 422, "INVALID_DRAFT_LINE");
    }
    if (saved) retainedIds.add(saved.id);
    if (saved?.catalog_snapshot) {
      if (currencyCode !== previous?.currency) {
        throw new AppError("A catalog line must retain its snapshot currency.", 422, "CURRENCY_MISMATCH");
      }
      resolved.push({ ...line, lineId: saved.id, unitPrice: line.unitPrice ?? saved.unit_price, catalogSnapshot: saved.catalog_snapshot });
      continue;
    }

    const offer = line.catalogItemId
      ? await repository.findSupplierOffer(client, supplierId, line.ingredientId, line.unitId, line.catalogItemId)
      : await repository.findSupplierOffer(client, supplierId, line.ingredientId, line.unitId);
    if (!offer) {
      throw new AppError("Each purchase line must reference an active ingredient offered by this supplier in the selected purchase unit.", 422, "INVALID_PURCHASE_LINE");
    }
    const purchaseUnit = await findUnitReference(client, line.unitId);
    const consumptionUnit = await findIngredientConsumptionUnit(client, line.ingredientId);
    if (!purchaseUnit || !consumptionUnit) throw new AppError("Measurement unit not found.", 422, "INVALID_UNIT");
    const rules = await findIngredientConversions(client, line.ingredientId);
    try {
      convertForIngredient(1, purchaseUnit, consumptionUnit, consumptionUnit, rules);
    } catch (error) {
      if (error instanceof AppError && error.code === "INCOMPATIBLE_UNITS") {
        throw new AppError(error.message, 422, "INCOMPATIBLE_UNIT");
      }
      throw error;
    }
    if (line.catalogItemId) {
      const product = await lockCatalogOffer(client, line.catalogItemId);
      if (!product || product.supplier_id !== offer.global_supplier_id || !product.unit_price || !product.package_quantity ||
          !product.package_unit || product.status === "OUT_OF_STOCK" || product.status === "DISCONTINUED") {
        throw new AppError("The catalog product is unavailable for this supplier.", 422, "INVALID_CATALOG_ITEM");
      }
      if (product.currency_code !== currencyCode) throw new AppError("Purchase currency must match the catalog price.", 422, "CURRENCY_MISMATCH");
      const quantity = convertQuantity(product.package_quantity, catalogUnit(product.package_unit, product.measurement_type), purchaseUnit);
      resolved.push({
        ...line,
        lineId: undefined,
        unitPrice: line.unitPrice ?? product.unit_price,
        catalogSnapshot: { itemId: product.id, sku: product.sku, name: product.name, packageQuantity: product.package_quantity,
          packageUnit: product.package_unit, quantityInPurchaseUnit: quantity.toString() },
      });
    } else {
      if (offer.quote_currency && offer.quote_currency !== currencyCode) {
        throw new AppError("Purchase currency must match the supplier quote currency.", 422, "CURRENCY_MISMATCH");
      }
      if (line.unitPrice === undefined) throw new AppError("Enter the actual unit price.", 422, "MISSING_PRICE");
      resolved.push({ ...line, lineId: saved?.id, unitPrice: line.unitPrice });
    }
  }
  if (resolved.some((line) => !validLineTotal(line.quantity, line.unitPrice))) {
    throw new AppError("Quantity multiplied by unit price exceeds the supported line total.", 422, "INVALID_LINE_TOTAL");
  }
  return resolved;
}

async function loadPurchase(client: PoolClient, id: string): Promise<PurchaseDto> {
  const result = await repository.findPurchase(client, id);
  if (!result) throw new AppError("Purchase not found.", 404, "NOT_FOUND");
  return mapPurchase(result.header, result.lines);
}

export async function createPurchase(tenant: AuthorizedTenant, input: PurchaseInput, idempotencyKey: string) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    await repository.lockIdempotencyKey(client, `${tenant.tenantId}:${OPERATION}:${idempotencyKey}`);
    const previous = await repository.findIdempotencyRecord(client, tenant.tenantId, OPERATION, idempotencyKey);
    if (previous?.expires_at > new Date()) {
      if (previous.request_hash !== hash) {
        throw new AppError("Idempotency key was already used with different purchase data.", 409, "IDEMPOTENCY_CONFLICT");
      }
      if (previous.response_body) {
        return { purchase: previous.response_body, replayed: true, status: previous.response_status ?? 201 };
      }
      throw new AppError("A request with this key is still processing.", 409, "IDEMPOTENCY_IN_PROGRESS");
    }
    if (previous) await repository.deleteIdempotencyRecord(client, tenant.tenantId, OPERATION, idempotencyKey);

    const lines = await resolveLines(client, input.supplierId, input.currencyCode, input.lines);
    await repository.insertIdempotencyRecord(client, tenant.tenantId, OPERATION, idempotencyKey, hash);
    const id = await repository.insertPurchase(client, input);
    for (const line of lines) await repository.insertPurchaseLine(client, id, line);
    const purchase = await loadPurchase(client, id);
    await repository.saveIdempotencyResponse(client, tenant.tenantId, OPERATION, idempotencyKey, purchase);
    return { purchase, replayed: false, status: 201 };
  });
}

export async function listPurchases(tenant: AuthorizedTenant, options: { limit: number; offset: number; status?: PurchaseStatus }) {
  return withTenantClient(tenant, async (client) => {
    const page = await repository.listPurchaseIds(client, options.limit, options.offset, options.status);
    const items: PurchaseDto[] = [];
    for (const id of page.ids) items.push(await loadPurchase(client, id));
    return { items, total: page.total };
  });
}

export async function getPurchase(tenant: AuthorizedTenant, id: string) {
  return withTenantClient(tenant, (client) => loadPurchase(client, id));
}

export async function updatePurchaseDraft(tenant: AuthorizedTenant, id: string, input: PurchaseDraftUpdate) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    const current = await repository.findPurchase(client, id, true);
    if (!current) throw new AppError("Purchase not found.", 404, "NOT_FOUND");
    if (current.header.status !== "DRAFT") throw new AppError("Only draft purchases can be edited.", 409, "PURCHASE_FINALIZED");
    if (input.currencyCode && input.currencyCode !== current.header.currency_code && !input.lines) {
      throw new AppError("Replace the draft lines when changing its currency.", 422, "CURRENCY_REQUIRES_LINES");
    }
    const lines = input.lines && await resolveLines(client, current.header.supplier_id, input.currencyCode ?? current.header.currency_code,
      input.lines, { currency: current.header.currency_code, lines: current.lines });
    await repository.updatePurchaseHeader(client, id, input);
    if (lines) {
      await repository.deletePurchaseLines(client, id);
      for (const line of lines) await repository.insertPurchaseLine(client, id, line);
    }
    return loadPurchase(client, id);
  });
}

export async function confirmPurchase(tenant: AuthorizedTenant, id: string) {
  requireManager(tenant);
  return withTenantClient(tenant, async (client) => {
    const current = await repository.findPurchase(client, id, true);
    if (!current) throw new AppError("Purchase not found.", 404, "NOT_FOUND");
    if (current.header.status !== "DRAFT") throw new AppError("Only draft purchases can be confirmed.", 409, "PURCHASE_FINALIZED");
    if (current.lines.length === 0) throw new AppError("A purchase needs at least one line before confirmation.", 422, "EMPTY_PURCHASE");
    await repository.setPurchaseConfirmed(client, id);
    return loadPurchase(client, id);
  });
}

export async function deletePurchaseDraft(tenant: AuthorizedTenant, id: string) {
  requireManager(tenant);
  await withTenantClient(tenant, async (client) => {
    const current = await repository.findPurchase(client, id, true);
    if (!current) throw new AppError("Purchase not found.", 404, "NOT_FOUND");
    if (current.header.status !== "DRAFT") throw new AppError("Only draft purchases can be deleted.", 409, "PURCHASE_FINALIZED");
    await repository.deletePurchaseLines(client, id);
    await repository.deletePurchase(client, id);
  });
}
