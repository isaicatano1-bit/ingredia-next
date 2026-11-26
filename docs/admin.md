# Global administration and tenant approval

Ingredia platform administration uses the existing user accounts and HTTP-only session. `User.globalRole` is `USER` by default; only `PLATFORM_ADMIN` grants global administration. Restaurant membership roles and supplier membership roles do not imply platform privileges.

## First administrator bootstrap

After generating the Prisma client and running `npm run db:migrate` for the current global schema, use the seed to create a platform administrator. Configure `ADMIN_SEED_PASSWORD` in the environment or in the untracked `.env.local` file, then run:

```bash
npm run db:seed
```

The seed loads the same environment files as Next.js and uses `DATABASE_URL`. It defaults to `admin@ingredia.example` for local testing. Set `ADMIN_SEED_EMAIL` to a mailbox you control for a persistent environment. The password must have at least 12 characters and fit in 72 UTF-8 bytes. The seed saves a bcrypt hash, marks the email as verified, and writes an audit event in the same transaction. Rerunning the seed with the same credentials is safe. The seed rejects a collision with an account that has a different role or password.

Sign in at `/login` to open the admin overview at `/admin`.

### Promoting an existing account

An authorized database operator can use the following transaction in a trusted database console after verifying the target account email and identity. The audit row records the promoted account as the bootstrap actor.

```sql
BEGIN;
WITH promoted AS (
  UPDATE public.users
     SET global_role = 'PLATFORM_ADMIN'
   WHERE email = 'verified-admin@example.com'
     AND global_role = 'USER'
   RETURNING id
)
INSERT INTO public.admin_audit_events (actor_user_id, action, target_type, target_id, metadata)
SELECT id, 'PLATFORM_ADMIN_BOOTSTRAPPED', 'User', id, '{"method":"operator_sql"}'::jsonb
FROM promoted;
-- Confirm exactly one row was inserted before committing.
COMMIT;
```

If the account is not found or is already an administrator, the CTE inserts no audit row. The operator must confirm the affected-row count and inspect the resulting role before ending the session. Revoke the role through an operator-controlled database change if needed; no user-facing interface can assign it.

## Request lifecycle

1. A signed-in user submits business name, type, country, city, and optional legal name, address, phone, business email, and description at `POST /api/v1/tenant-requests`.
2. Requests are stored in `public.tenant_creation_requests`. At most one request per applicant may be `PENDING` or `PROVISIONING`; prior decisions remain in history.
3. The applicant can see their own requests at `GET /api/v1/tenant-requests`.
4. A platform administrator reviews all submitted details at `/admin/tenant-requests/[id]` and either approves or rejects with a reason.
5. Approval first claims the request as `PROVISIONING`, then calls the existing `provisionTenant` service with request UUID as tenant UUID and a stable request-scoped idempotency key. This creates the tenant, `OWNER` membership, schema, and all current tenant migrations through `004_supplier_integration`.
6. Once provisioning succeeds, the request becomes `APPROVED`; reviewer, review time, tenant link, and audit event are saved. The stored `OWNER` membership is the restaurant-owner permission in the current schema.
7. On provisioning failure, the request stays `PROVISIONING` and records a safe retry message. A platform admin can retry approval. The provisioner transaction rolls back partial tenant work; its stable ID and key make an already-completed provisioning operation return the same tenant.
8. Rejection requires a reason of at least 10 characters. Request data remains preserved, with reviewer, decision time, and an audit event.

No email notification adapter for tenant decisions exists today. The request dashboard is the source of status; approval does not send an email.

## Admin API

Every `/api/v1/admin/*` route re-authenticates the existing session and checks `global_role` from `public.users` on every call. Mutations also require the configured same-origin check and rate limit.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/admin/overview` | Global counts and recent records |
| GET | `/api/v1/admin/users?page=&limit=&search=&verified=&from=&to=` | Paginated user metadata |
| GET | `/api/v1/admin/users/[id]` | User and membership metadata |
| GET | `/api/v1/admin/tenants?page=&limit=&search=` | Paginated restaurant metadata |
| GET | `/api/v1/admin/tenants/[id]` | Tenant schema name, owner and members |
| GET | `/api/v1/admin/tenant-requests?page=&limit=&status=&search=` | Paginated approval queue |
| GET | `/api/v1/admin/tenant-requests/[id]` | Submitted details and decision history |
| POST | `/api/v1/admin/tenant-requests/[id]/approve` | Provision and approve a pending or recoverable request |
| POST | `/api/v1/admin/tenant-requests/[id]/reject` | Reject a pending request; body `{ "reason": "..." }` |
| POST | `/api/v1/tenant-requests` | Submit a request as the signed-in user |
| GET | `/api/v1/tenant-requests` | List only the signed-in user's requests |

The old `POST /api/v1/tenants` direct provisioning route returns `410 APPROVAL_REQUIRED`; `GET` and tenant switching remain available. Tenant creation should proceed only through the approval workflow.

## Pages and data boundaries

- `/admin`: global counts and recent users, tenants, and requests.
- `/admin/users` and `/admin/users/[id]`: account and restaurant/supplier membership metadata.
- `/admin/tenants` and `/admin/tenants/[id]`: tenant name, ID, generated schema, owner, membership count, and provisioning state.
- `/admin/tenant-requests` and `/admin/tenant-requests/[id]`: queue, review details, approval confirmation, rejection reason, and retry state.

Admin repositories query Prisma's `public` schema only. They never call `withTenantClient` and do not return tenant operational data such as recipes, cost margins, purchases, or ingredient prices. The UI role check is for navigation only; the API authorization is authoritative. `src/proxy.ts` redirects unauthenticated `/admin` visits, while APIs independently authenticate and authorize.

There is no tenant suspension field or safe deactivation behavior in the current schema. Tenant suspension is therefore not exposed. The current user model has no separate account-disabled state or last-activity timestamp; filters and details expose email verification and account creation data that exist today.

## Database and migration

Migration `0007_global_admin` is additive and targets only `public`. It adds `User.globalRole`, `TenantCreationRequest`, `TenantRequestStatus`, and `AdminAuditEvent`. No tenant migration is needed. Run `npm run db:generate` and deploy the reviewed global migration with `npm run db:migrate` in the target environment. Do not run that migration against production as part of code review.

Audit events record approval, rejection, and bootstrap without submitted payloads or secrets. The audit table has no user-facing edit/delete API.

Approval finalizes only a request still in `PROVISIONING`. This conditional transition and the audit insert are atomic. An overlapping request gets a conflict after the first decision commits. The provisioning idempotency key still identifies the same restaurant across retries.
