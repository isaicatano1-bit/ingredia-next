import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/server/database/prisma";
import { AppError } from "@/server/api/errors/app-error";
import { provisionTenant } from "@/server/database/tenant-provisioning";
import type { TenantRequestStatus } from "@prisma/client";
import { z } from "zod";

const uuid = z.uuid();

export async function createTenantRequest(applicantUserId: string, data: {
  businessName: string; legalName?: string; businessType: string; country: string;
  city: string; address?: string; contactPhone?: string; businessEmail?: string; description?: string;
}) {
  return prisma.tenantCreationRequest.create({ data: { ...data, applicantUserId } });
}

export async function listMyTenantRequests(userId: string, page: number, limit: number) {
  const where = { applicantUserId: userId };
  const [data, total] = await prisma.$transaction([
    prisma.tenantCreationRequest.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: "desc" }, select: { id: true, businessName: true, businessType: true, status: true, rejectionReason: true, provisioningError: true, tenantId: true, createdAt: true, reviewedAt: true } }),
    prisma.tenantCreationRequest.count({ where }),
  ]);
  return { data, meta: { page, limit, total } };
}

export async function listTenantRequests(page: number, limit: number, status?: TenantRequestStatus, search?: string) {
  const where = {
    ...(status ? { status } : {}),
    ...(search ? { OR: [{ businessName: { contains: search, mode: "insensitive" as const } }, { applicant: { email: { contains: search, mode: "insensitive" as const } } }] } : {}),
  };
  const [data, total] = await prisma.$transaction([
    prisma.tenantCreationRequest.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: "desc" }, include: { applicant: { select: { id: true, email: true } }, reviewer: { select: { id: true, email: true } } } }),
    prisma.tenantCreationRequest.count({ where }),
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getTenantRequest(id: string) {
  const row = await prisma.tenantCreationRequest.findUnique({ where: { id }, include: { applicant: { select: { id: true, email: true, emailVerifiedAt: true } }, reviewer: { select: { id: true, email: true } }, tenant: { select: { id: true, name: true } } } });
  if (!row) throw new AppError("Tenant request not found.", 404, "NOT_FOUND");
  const history = await prisma.adminAuditEvent.findMany({ where: { targetType: "TenantCreationRequest", targetId: id }, orderBy: { createdAt: "asc" }, select: { action: true, createdAt: true, actor: { select: { id: true, email: true } }, metadata: true } });
  return { ...row, history };
}

export async function decideTenantRequest(actorId: string, id: string, decision: "approve" | "reject", reason?: string) {
  const request = await prisma.tenantCreationRequest.findUnique({ where: { id } });
  if (!request) throw new AppError("Tenant request not found.", 404, "NOT_FOUND");
  if (request.applicantUserId === actorId) throw new AppError("You cannot review your own tenant request.", 403, "SELF_REVIEW_FORBIDDEN");

  if (decision === "reject") {
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.tenantCreationRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", rejectionReason: reason, reviewedByUserId: actorId, reviewedAt: new Date() } });
      if (!claimed.count) throw new AppError("Only pending requests can be rejected.", 409, "REQUEST_NOT_PENDING");
      await tx.adminAuditEvent.create({ data: { actorUserId: actorId, action: "TENANT_REQUEST_REJECTED", targetType: "TenantCreationRequest", targetId: id } });
      return tx.tenantCreationRequest.findUniqueOrThrow({ where: { id } });
    });
    return result;
  }

  if (request.status === "PENDING") {
    await prisma.tenantCreationRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: "PROVISIONING", provisioningError: null, reviewedByUserId: actorId, reviewedAt: new Date() } });
  } else if (request.status !== "PROVISIONING") {
    throw new AppError("Only pending requests can be approved.", 409, "REQUEST_NOT_PENDING");
  }
  const current = await prisma.tenantCreationRequest.findUniqueOrThrow({ where: { id } });
  if (current.status !== "PROVISIONING") throw new AppError("The request is already being reviewed.", 409, "REQUEST_NOT_PENDING");

  // The request UUID is the stable tenant ID and the provisioner records it transactionally.
  const tenant = await provisionTenant({
    tenantId: id, name: current.businessName, ownerUserId: current.applicantUserId, idempotencyKey: `tenant-request:${id}`,
  }).catch(async (error: unknown) => {
    await recordProvisioningFailure(id).catch(() => undefined);
    throw error;
  });
  const result = await prisma.$transaction(async (tx) => {
    const finalized = await tx.tenantCreationRequest.updateMany({
      where: { id, status: "PROVISIONING" },
      data: { status: "APPROVED", tenantId: tenant.tenantId, provisioningError: null, reviewedByUserId: actorId, reviewedAt: new Date() },
    });
    if (!finalized.count) throw new AppError("The request already has a final decision.", 409, "REQUEST_NOT_PENDING");
    await tx.adminAuditEvent.create({ data: { actorUserId: actorId, action: "TENANT_REQUEST_APPROVED", targetType: "TenantCreationRequest", targetId: id, metadata: { tenantId: tenant.tenantId } } });
    return tx.tenantCreationRequest.findUniqueOrThrow({ where: { id } });
  });
  return { ...result, tenant: { id: tenant.tenantId, name: current.businessName } };
}

async function recordProvisioningFailure(id: string) {
  await prisma.tenantCreationRequest.updateMany({ where: { id, status: "PROVISIONING" }, data: { provisioningError: "Provisioning failed. An administrator can retry approval." } });
}

export async function getAdminOverview() {
  const [users, tenants, pending, approved, rejected, suppliers, recentUsers, recentTenants, recentRequests] = await prisma.$transaction([
    prisma.user.count(), prisma.tenant.count(),
    prisma.tenantCreationRequest.count({ where: { status: "PENDING" } }),
    prisma.tenantCreationRequest.count({ where: { status: "APPROVED" } }),
    prisma.tenantCreationRequest.count({ where: { status: "REJECTED" } }),
    prisma.supplierProfile.count({ where: { archivedAt: null } }),
    prisma.user.findMany({ take: 5, orderBy: { createdAt: "desc" }, select: { id: true, email: true, globalRole: true, emailVerifiedAt: true, createdAt: true } }),
    prisma.tenant.findMany({ take: 5, orderBy: { createdAt: "desc" }, select: { id: true, name: true, createdAt: true, _count: { select: { memberships: true } } } }),
    prisma.tenantCreationRequest.findMany({ take: 5, orderBy: { createdAt: "desc" }, select: { id: true, businessName: true, status: true, createdAt: true, applicant: { select: { email: true } } } }),
  ]);
  return { metrics: { totalUsers: users, activeTenants: tenants, pendingRequests: pending, approvedRequests: approved, rejectedRequests: rejected, supplierBusinesses: suppliers }, recentUsers, recentTenants, recentRequests };
}

export async function listAdminUsers(page: number, limit: number, search?: string, verified?: boolean, from?: Date, to?: Date) {
  const where = { ...(search ? { OR: [{ email: { contains: search, mode: "insensitive" as const } }, ...(uuid.safeParse(search).success ? [{ id: search }] : [])] } : {}), ...(verified === undefined ? {} : { emailVerifiedAt: verified ? { not: null } : null }), ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) };
  const [data, total] = await prisma.$transaction([
    prisma.user.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: "desc" }, select: { id: true, email: true, emailVerifiedAt: true, globalRole: true, createdAt: true, _count: { select: { memberships: true, supplierMemberships: true } } } }),
    prisma.user.count({ where }),
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getAdminUser(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, emailVerifiedAt: true, globalRole: true, createdAt: true, memberships: { select: { role: true, createdAt: true, tenant: { select: { id: true, name: true, schemaName: true, createdAt: true } } } }, supplierMemberships: { select: { role: true, createdAt: true, supplierProfile: { select: { id: true, name: true, isVerified: true } } } } } });
  if (!user) throw new AppError("User not found.", 404, "NOT_FOUND");
  return user;
}

export async function listAdminTenants(page: number, limit: number, search?: string) {
  const where = search ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, ...(uuid.safeParse(search).success ? [{ id: search }] : [])] } : {};
  const [data, total] = await prisma.$transaction([
    prisma.tenant.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: "desc" }, select: { id: true, name: true, schemaName: true, createdAt: true, memberships: { where: { role: "OWNER" }, take: 1, select: { user: { select: { id: true, email: true } } } }, _count: { select: { memberships: true } }, creationRequest: { select: { status: true, provisioningError: true } } } }),
    prisma.tenant.count({ where }),
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getAdminTenant(id: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id }, select: { id: true, name: true, schemaName: true, createdAt: true, memberships: { select: { role: true, createdAt: true, user: { select: { id: true, email: true } } } }, creationRequest: { select: { status: true, provisioningError: true, createdAt: true } } } });
  if (!tenant) throw new AppError("Tenant not found.", 404, "NOT_FOUND");
  return tenant;
}

export const newRequestId = () => randomUUID();
