import { z } from "zod";
import { failure, success } from "@/server/api/responses/json";
import { paginationSchema, readIdempotencyKey, validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { createCostSnapshot, getCostSnapshots } from "@/server/features/recipes/costing/cost-snapshot-service";
import { snapshotInputSchema } from "@/server/features/recipes/costing/recipe-costing-schemas";
import { enforceRateLimit } from "@/server/security/rate-limit";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await resolveTenant(request);
    const { page, limit } = validate(paginationSchema, Object.fromEntries(new URL(request.url).searchParams));
    return Response.json(await getCostSnapshots(tenant, validate(z.uuid(), (await params).id), page, limit));
  } catch (error) { return failure(error, request); }
}

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const { user, tenant } = await resolveTenant(request, ["OWNER", "ADMIN"]);
    await enforceRateLimit("recipes.snapshot", `${tenant.tenantId}:${user.id}`, 30);
    const snapshot = await createCostSnapshot(tenant, validate(z.uuid(), (await params).id),
      validate(snapshotInputSchema, await request.json()), readIdempotencyKey(request));
    return success(snapshot.data, 201);
  } catch (error) { return failure(error, request); }
}
