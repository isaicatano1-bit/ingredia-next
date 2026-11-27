import { z } from "zod";
import { failure } from "@/server/api/responses/json";
import { validate } from "@/server/api/responses/validation";
import { resolveTenant } from "@/server/auth/authorization";
import { getMarketplaceImage } from "@/server/features/marketplace/marketplace-service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await resolveTenant(request);
    const image = await getMarketplaceImage(validate(z.uuid(), (await params).id));
    return new Response(image, { headers: {
      "Content-Type": "image/webp", "Content-Length": String(image.byteLength),
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) { return failure(error, request); }
}
