import { z } from "zod";
import { failure, success } from "@/server/api/responses/json";
import { validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { calculateRecipeCost } from "@/server/features/recipes/costing/recipe-costing-service";
import { costQuerySchema } from "@/server/features/recipes/costing/recipe-costing-schemas";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { tenant } = await resolveTenant(request);
    const id = validate(z.uuid(), (await params).id);
    const query = validate(costQuerySchema, Object.fromEntries(new URL(request.url).searchParams));
    return success(await calculateRecipeCost(tenant, id, query));
  } catch (error) { return failure(error, request); }
}
