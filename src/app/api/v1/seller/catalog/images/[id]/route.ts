import { z } from "zod";
import { AppError } from "@/server/api/errors/app-error";
import { failure } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { getCatalogImage } from "@/server/features/sellers/catalog-service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const user = await authenticate(request);
    const parsed = z.uuid().safeParse((await params).id);
    if (!parsed.success) throw missingImage();
    const image = await getCatalogImage(parsed.data, user.id);
    return new Response(image.data, {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(image.data.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error, request);
  }
}

function missingImage() {
  return new AppError("La foto no está disponible.", 404, "IMAGE_NOT_FOUND");
}
