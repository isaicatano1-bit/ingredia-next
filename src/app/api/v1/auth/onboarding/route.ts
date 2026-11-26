import { z } from "zod";
import { AppError } from "@/server/api/errors/app-error";
import { failure, success } from "@/server/api/responses/json";
import { authenticate } from "@/server/auth/authorization";
import { assertSameOrigin } from "@/server/auth/session";
import { prisma } from "@/server/database/prisma";
import { enforceRateLimit } from "@/server/security/rate-limit";

const onboardingSchema = z.discriminatedUnion("accountType", [
  z.strictObject({ accountType: z.literal("RESTAURANT_OWNER") }),
  z.strictObject({
    accountType: z.literal("SELLER"),
    businessName: z.string().trim().min(2).max(120),
    countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
    currencyCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  }),
]);

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await authenticate(request);
    await enforceRateLimit("onboarding.complete", user.id, 15, 3600);
    const parsed = onboardingSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new AppError("Revisa los datos de tu espacio de trabajo.", 400, "VALIDATION_ERROR");
    }
    const choice = parsed.data;

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.user.updateMany({
        where: { id: user.id, accountType: null, globalRole: "USER" },
        data: { accountType: choice.accountType },
      });
      if (claimed.count === 0) {
        const existing = await tx.user.findUnique({
          where: { id: user.id },
          select: { accountType: true },
        });
        if (existing?.accountType === choice.accountType) return;
        throw new AppError("Tu cuenta ya tiene un espacio de trabajo asignado.", 409, "ACCOUNT_TYPE_ALREADY_SET");
      }
      if (choice.accountType === "SELLER") {
        await tx.supplierProfile.create({
          data: {
            name: choice.businessName,
            countryCode: choice.countryCode,
            defaultCurrencyCode: choice.currencyCode,
            memberships: { create: { userId: user.id, role: "OWNER" } },
          },
        });
      }
    });

    return success({ accountType: choice.accountType });
  } catch (error) {
    return failure(error, request);
  }
}
