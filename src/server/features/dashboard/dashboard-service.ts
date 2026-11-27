import "server-only";
import type { AuthorizedTenant } from "@/server/auth/authorization";
import { withTenantClient } from "@/server/database/tenant-pool";
import { readDashboard } from "./dashboard-repository";

export function getDashboard(tenant: AuthorizedTenant) {
  return withTenantClient(tenant, readDashboard);
}
