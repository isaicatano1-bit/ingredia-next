import "server-only";
import sharp from "sharp";
import { z } from "zod";
import { catalogImageLimits, catalogUnits } from "@/features/sellers/catalog-config";
import { AppError } from "@/server/api/errors/app-error";

const positiveDecimal = z.string().trim()
  .transform((value) => value.replace(",", "."))
  .pipe(z.string().regex(/^\d{1,10}(?:\.\d{1,4})?$/))
  .refine((value) => Number(value) > 0);

const productSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().min(1).max(64),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(80).optional(),
  unit: z.enum(Object.keys(catalogUnits) as (keyof typeof catalogUnits)[]).optional(),
  price: positiveDecimal,
  quantity: positiveDecimal,
  availability: z.enum(["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK", "DISCONTINUED", "UNKNOWN"])
    .transform((status) => status === "UNKNOWN" ? undefined : status).optional(),
  removePhotos: z.literal("true").optional(),
});

const maxBodyBytes = catalogImageLimits.count * catalogImageLimits.bytes + 64 * 1024;
const imageFormats = new Set(["jpeg", "png", "webp"]);

export async function readCatalogUpload(request: Request) {
  const contentType = request.headers.get("content-type");
  if (!request.body || !contentType?.startsWith("multipart/form-data;")) {
    throw new AppError("Envía el formulario del producto.", 415, "INVALID_CONTENT_TYPE");
  }
  if (Number(request.headers.get("content-length")) > maxBodyBytes) throw bodyTooLarge();

  let bytes = 0;
  const stream = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > maxBodyBytes) throw bodyTooLarge();
      controller.enqueue(chunk);
    },
  }));

  let form: FormData;
  try {
    form = await new Response(stream, { headers: { "Content-Type": contentType } }).formData();
  } catch (error) {
    if (bytes > maxBodyBytes) throw bodyTooLarge();
    if (error instanceof AppError) throw error;
    throw new AppError("No se pudo leer el formulario.", 400, "INVALID_FORM_DATA");
  }
  const fields = Object.fromEntries(Array.from(form.entries()).filter(([key]) => key !== "images"));
  const parsed = productSchema.safeParse(fields);
  if (!parsed.success) {
    throw new AppError("Revisa los datos del producto. El precio y la cantidad deben ser mayores que cero y tener hasta cuatro decimales.", 400, "VALIDATION_ERROR");
  }

  const uploads = form.getAll("images").filter((value) => typeof value === "string" || value.name !== "" || value.size > 0);
  if (uploads.length > catalogImageLimits.count) {
    throw new AppError("Puedes agregar hasta tres fotos por producto.", 400, "TOO_MANY_IMAGES");
  }
  const images: { position: number; data: Uint8Array<ArrayBuffer> }[] = [];
  for (const [position, file] of uploads.entries()) {
    if (typeof file === "string" || !file.size) {
      throw new AppError("Selecciona archivos de imagen válidos.", 400, "INVALID_IMAGE");
    }
    if (file.size > catalogImageLimits.bytes) {
      throw new AppError("Cada foto puede pesar hasta 2 MB.", 413, "IMAGE_TOO_LARGE");
    }
    images.push({ position, data: await convertImage(file) });
  }
  return { product: parsed.data, images };
}

function bodyTooLarge() {
  return new AppError("Las fotos superan el tamaño máximo del formulario.", 413, "UPLOAD_TOO_LARGE");
}

async function convertImage(file: File) {
  try {
    const image = sharp(await file.arrayBuffer(), { limitInputPixels: 20_000_000 });
    const { format, pages } = await image.metadata();
    if (!format || !imageFormats.has(format) || (pages ?? 1) > 1) throw new Error("Unsupported image");
    const converted = await image.autoOrient()
      .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    if (converted.byteLength > catalogImageLimits.bytes) {
      throw new AppError("La foto supera el tamaño permitido.", 413, "IMAGE_TOO_LARGE");
    }
    return new Uint8Array(converted);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Usa fotos JPG, PNG o WebP estáticas con un máximo de 20 megapíxeles.", 400, "INVALID_IMAGE");
  }
}
