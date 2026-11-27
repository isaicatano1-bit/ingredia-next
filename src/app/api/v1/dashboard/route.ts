import { failure, success } from "@/server/api/responses/json";
import { resolveTenant } from "@/server/auth/authorization";
import { getDashboard } from "@/server/features/dashboard/dashboard-service";

export async function GET(request: Request) {
  try {
    const { tenant } = await resolveTenant(request);
    return success(await getDashboard(tenant));
  } catch (error) { return failure(error, request); }
}
