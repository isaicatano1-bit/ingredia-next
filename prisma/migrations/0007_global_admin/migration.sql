CREATE TYPE "public"."GlobalRole" AS ENUM ('USER', 'PLATFORM_ADMIN');
CREATE TYPE "public"."TenantRequestStatus" AS ENUM ('PENDING', 'PROVISIONING', 'APPROVED', 'REJECTED');

ALTER TABLE "public"."users" ADD COLUMN "global_role" "public"."GlobalRole" NOT NULL DEFAULT 'USER';

CREATE TABLE "public"."tenant_creation_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "applicant_user_id" UUID NOT NULL,
  "business_name" TEXT NOT NULL,
  "legal_name" TEXT,
  "business_type" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "address" TEXT,
  "contact_phone" TEXT,
  "business_email" TEXT,
  "description" TEXT,
  "status" "public"."TenantRequestStatus" NOT NULL DEFAULT 'PENDING',
  "rejection_reason" TEXT,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ,
  "tenant_id" UUID,
  "provisioning_error" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tenant_creation_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenant_creation_requests_applicant_fkey" FOREIGN KEY ("applicant_user_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "tenant_creation_requests_reviewer_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "tenant_creation_requests_tenant_fkey" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "tenant_creation_requests_tenant_key" UNIQUE ("tenant_id"),
  CONSTRAINT "tenant_creation_requests_fields_check" CHECK (length(btrim("business_name")) > 0 AND length(btrim("business_type")) > 0 AND length(btrim("country")) > 0 AND length(btrim("city")) > 0)
);
CREATE INDEX "tenant_creation_requests_status_created_idx" ON "public"."tenant_creation_requests"("status", "created_at");
CREATE INDEX "tenant_creation_requests_applicant_created_idx" ON "public"."tenant_creation_requests"("applicant_user_id", "created_at");
CREATE UNIQUE INDEX "tenant_creation_requests_one_open_per_applicant_key"
  ON "public"."tenant_creation_requests"("applicant_user_id")
  WHERE "status" IN ('PENDING', 'PROVISIONING');

CREATE TABLE "public"."admin_audit_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "actor_user_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" UUID NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_audit_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admin_audit_events_actor_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "admin_audit_events_created_idx" ON "public"."admin_audit_events"("created_at");
CREATE INDEX "admin_audit_events_target_idx" ON "public"."admin_audit_events"("target_type", "target_id");
