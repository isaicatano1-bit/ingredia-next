# Authentication & Session Security

Ingredia utilizes an enterprise-grade, stateful-JWT authentication architecture combined with PostgreSQL security primitives, single-use token hashes, and Next.js 16 Proxy route protection.

---

## 1. Credentials, Passwords, and Schemas

- **Password Storage:** Hashed with `bcryptjs` using Work Factor 12 (`$2b$12$...`).
- **Cryptographic Limitations:** Bcrypt naturally truncates input at 72 bytes. Ingredia rigorously validates `new TextEncoder().encode(password).byteLength <= 72` and rejects inputs exceeding this boundary in `src/server/security/password.ts`.
- **New passwords:** Registration, password reset and the admin seed require at least 12 Unicode code points and at most 72 UTF-8 bytes. The browser and server share the same validation.
- **Login:** A non-empty password may contain at most 72 UTF-8 bytes. Accounts with a shorter legacy password can still authenticate and use password reset to adopt the current policy.
- **Email Normalization:** All emails are trimmed and converted to lowercase (`trim().email().toLowerCase()`) on both client and server before lookup or persistence.
- **Timing Attack Mitigation:** When an unrecognized email attempts to log in, the backend computes a dummy `hashPassword()` before returning `401 INVALID_CREDENTIALS`, preventing email enumeration via response timing discrepancies.

---

## 2. JWT Sessions and Cookies

- **Token Type:** One-hour HS256 JWT issued via `jose`.
- **Claims:**
  - `sub`: User UUID (`users.id`).
  - `iss`: `"ingredia"`.
  - `aud`: `"ingredia-api"`.
  - `jti`: Random UUID identifying the individual session token.
  - `sv`: `sessionVersion` integer matching `users.session_version`.
  - `iat` / `exp`: Issued-at and expiration timestamps (3600 seconds).
- **Cookie Attributes:**
  - **Name:** `__Host-ingredia_session` in production (`NODE_ENV === "production"`); `ingredia_session` in local development.
  - **Flags:** `HttpOnly; SameSite=Lax; Path=/; Max-Age=3600`. In production, includes `; Secure`.
- **Sliding Sessions:**
  - On `GET /api/v1/auth/me`, if more than 15 minutes have elapsed since issue, a refreshed session token is reissued via `Set-Cookie`, providing seamless sliding sessions for active users while ensuring abandoned sessions expire cleanly after 60 minutes.

---

## 3. Session Revocation and Account Compromise

Ingredia supports two levels of session revocation:
1. **Single Session Revocation (`POST /api/v1/auth/logout`):**
   - The token's `jti` is inserted into `public.revoked_sessions` (`expires_at`, `revoked_at`).
   - `readSessionDetails` checks this table on every request and rejects blacklisted tokens with 401 `AUTH_REQUIRED`.
   - Expired blacklist rows are cleaned up opportunistically (2% probability).
2. **Global Session Revocation (`POST /api/v1/auth/revoke-all-sessions` / Password Reset):**
   - Atomically increments `users.session_version`.
   - Any token issued with an older `sv` claim is instantly rejected by `authenticate()` across all servers and clusters without needing to blacklist each individual `jti`.

---

A sliding refresh preserves the session identifier. Logout revokes that identifier for the remaining lifetime of any refreshed token, up to one hour from revocation. The session-version mechanism still revokes sessions that have different identifiers. The production preflight checks the HTTPS origin, session secret, verified PostgreSQL TLS and the login schema before restarting the service. [Production incident and recovery runbook](ec2-production.md)

## 4. Password Recovery & Reset (P1)

- **Request Endpoint (`POST /api/v1/auth/forgot-password`):**
  - Rate limited by client IP (10/h) and email (3/h).
  - Generates a 256-bit cryptographically secure raw token (`crypto.randomBytes(32).toString("hex")`).
  - Stores only the SHA-256 hash in `public.password_reset_tokens` with a 1-hour expiration.
  - Deletes prior unconsumed tokens for the user.
  - Returns a generic 200 message regardless of whether the email exists, preventing account enumeration.
- **Reset Endpoint (`POST /api/v1/auth/reset-password`):**
  - Validates single-use token hash (`used_at IS NULL AND expires_at > now()`).
  - Atomically updates password hash, sets `password_changed_at = now()`, increments `session_version` (revoking all existing sessions), and marks the token `used_at = now()`.
  - Clears current cookie in response header.

---

## 5. Email Verification (P1)

- **Token Storage:** Single-use SHA-256 hash stored in `public.email_verification_tokens` (24-hour expiration).
- **Verification Endpoint (`POST /api/v1/auth/verify-email`):**
  - Validates token hash and marks `users.email_verified_at = now()`.
- **Resend Endpoint (`POST /api/v1/auth/resend-verification`):**
  - Accepts authenticated caller or email body. Rate limited by IP and email.
- **Non-Breaking Policy for Existing Accounts:**
  - Existing accounts are backfilled as verified in migration `0005_auth_security`.
  - Unverified accounts can still access `/dashboard`, where a non-intrusive alert banner prompts verification without breaking operations.

---

## 6. Server-Side Route Protection (Next.js 16 Proxy)

- **File:** `src/proxy.ts` (Next.js 16 file convention replacing deprecated `middleware.ts`).
- **Behavior:**
  - Unauthenticated requests to `/dashboard`, `/dashboard/*`, `/ingredients/*`, `/suppliers/*`, `/purchases/*`, `/recipes/*` are redirected to `/login?callbackUrl=...` before any page rendering occurs.
  - The login and signup screens use the server-validated session to select the workspace. An expired cookie does not redirect visitors away from the login page.
  - Backend API route authentication remains strictly mandatory and independent of proxy routing.

---

## 7. Rate Limiting and Client IP

- **Client IP Extraction (`src/server/security/client-ip.ts`):** Safely extracts and validates IPv4/IPv6 from `x-forwarded-for` (leftmost IP) or `x-real-ip`.
- **Limits:**
  - **Login:** Max 25 attempts / 15 min per IP; max 6 attempts / 15 min per (IP + Email) tuple. Prevents cross-IP account lockout attacks.
  - **Register:** Max 5 registrations / hour per IP; max 5 per email.
  - **Recovery:** Max 10 requests / hour per IP; max 3 per email.

## 8. Platform administrator role

`users.global_role` is independent of restaurant `MembershipRole` and `SupplierRole`. Every admin API handler authenticates the existing HTTP-only session and reads the current global role from PostgreSQL on each request. A request payload, tenant membership, supplier membership, or browser storage value cannot grant platform privileges. See [`admin.md`](admin.md) for the operator-only first-admin bootstrap process.

Reset uses a conditional write for the unused, unexpired token in the same transaction that increments the user session version. PostgreSQL integration tests verify that concurrent use of the same token changes the password once. Production mail requires a configured Resend transport. Password reset and verification URLs appear in the console only for nonproduction environments.

Production mutations require the configured public HTTPS origin. Proxy headers are useful for deployment diagnostics and have no role in authorizing the origin. Nginx overwrites the client-IP header when the private upstream listener explicitly trusts it. [EC2 production runbook](ec2-production.md)
