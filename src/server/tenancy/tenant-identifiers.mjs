const SCHEMA_PATTERN = /^tenant_[a-f0-9]{32}$/;
const TENANT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {string} tenantId */
export function assertTenantId(tenantId) {
  if (!TENANT_ID_PATTERN.test(tenantId)) {
    throw new Error("Invalid internal tenant identifier");
  }
  return tenantId.toLowerCase();
}

/** @param {string} tenantId */
export function schemaForTenantId(tenantId) {
  const normalizedId = assertTenantId(tenantId);
  return assertTenantSchema(`tenant_${normalizedId.replaceAll("-", "")}`);
}

/** @param {string} schemaName */
export function assertTenantSchema(schemaName) {
  if (!SCHEMA_PATTERN.test(schemaName)) {
    throw new Error("Invalid tenant schema identifier");
  }
  return schemaName;
}
