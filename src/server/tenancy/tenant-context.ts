import "server-only";

export type TenantContext = {
  tenantId: string;
  schemaName: string;
};

export { assertTenantId, schemaForTenantId, assertTenantSchema } from "./tenant-identifiers.mjs";
