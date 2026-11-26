import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { GlobalRole, Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { isNewPasswordValid } from "../src/lib/password-policy.mjs";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

async function seedAdmin() {
  const email = (process.env.ADMIN_SEED_EMAIL ?? "admin@ingredia.example").trim().toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD;

  if (!z.email().max(254).safeParse(email).success) {
    throw new Error("ADMIN_SEED_EMAIL debe ser un correo válido.");
  }
  if (!password || !isNewPasswordValid(password)) {
    throw new Error("ADMIN_SEED_PASSWORD debe tener al menos 12 caracteres y un máximo de 72 bytes.");
  }

  const prisma = new PrismaClient();
  try {
    const id = randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);

    await prisma.user.create({
      data: {
        id,
        email,
        passwordHash,
        globalRole: GlobalRole.PLATFORM_ADMIN,
        emailVerifiedAt: new Date(),
        adminAuditEvents: {
          create: {
            action: "PLATFORM_ADMIN_BOOTSTRAPPED",
            targetType: "User",
            targetId: id,
            metadata: { method: "prisma_seed" },
          },
        },
      },
    });
    console.log(`Administrador creado: ${email}`);
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { globalRole: true, passwordHash: true },
    });
    if (!existingUser) throw error;
    if (existingUser.globalRole !== GlobalRole.PLATFORM_ADMIN) {
      throw new Error(`El correo ${email} ya pertenece a una cuenta sin rol de administrador.`);
    }
    if (!(await bcrypt.compare(password, existingUser.passwordHash))) {
      throw new Error(`El administrador ${email} ya existe con otra contraseña.`);
    }
    console.log(`El administrador ${email} ya existe.`);
  } finally {
    await prisma.$disconnect();
  }
}

seedAdmin().catch((error) => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2021", "P2022"].includes(error.code)) {
    console.error("El esquema de la base de datos está incompleto. Verifica que se hayan aplicado 0007_global_admin y las migraciones globales pendientes antes de ejecutar el seed.");
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});
