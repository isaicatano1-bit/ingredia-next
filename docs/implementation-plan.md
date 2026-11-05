# Implementation plan

## Phase 1: Database and Multitenancy Stabilization (Status: STABILIZED / COMPLETE LOCALLY)
- [x] Prisma schema validation and client generation (`prisma/schema.prisma`).
- [x] Global migration verification: `0001_global`, `0002_global_integrity`, `0003_rate_limits`, `0004_revoked_sessions`.
- [x] Tenant dynamic SQL migrations: `001_ingredients.sql`, `002_restaurant_domain.sql`, `003_supplier_purchasing_lifecycle.sql`.
- [x] Dynamic schema derivation with `/^tenant_[a-f0-9]{32}$/` regex security.
- [x] Connection pooling and search path safety via `SET LOCAL search_path` in `withTenantClient`.
- [x] Server-side tenant authorization and membership verification via `resolveTenant`.
- [x] Integration test verification on local PostgreSQL 18 instance with `INGREDIA_ALLOW_DB_TESTS=1`.

## Phase 2: Recipe Costing Domain and Business Rules (Status: COMPLETED)
- [x] Canonical unit conversion system (`src/server/features/units/unit-conversion.ts`) with dimensional safety.
- [x] Exact decimal arithmetic financial engine (`src/server/features/recipes/costing/recipe-costing-calculator.ts`).
- [x] Multi-policy recipe costing service (`SUPPLIER_OFFER` and `LATEST_CONFIRMED_PURCHASE`).
- [x] Supplier selection rules: explicit override, single-supplier resolution, and ambiguity detection (`AMBIGUOUS_SUPPLIER_OFFERS`).
- [x] Currency mismatch rejection without unauthorized FX speculation.
- [x] Suggested selling price based on target gross margin ($P = \text{Cost} / (1 - m)$).
- [x] Actual gross margin calculation based on proposed selling price.
- [x] Cost per serving calculation based on recipe yield.
- [x] Versioned API Endpoint: `GET /api/v1/recipes/[id]/cost`.
- [x] Unit test suites with 100% pass rate covering conversions, calculator formulas, and service workflows.

## Phase 3: Web User Interface (Restaurant Operations)
1. Ingredient catalog management interface.
2. Supplier directory and offer management interface.
3. Recipe/escandallo technical sheet interactive editor.
4. Purchase draft, line item management, and confirmation interface.

## Phase 4: Production Deployment & External Integrations
1. Verify Supabase staging/production connectivity and deploy global migrations `0003` and `0004`.
2. Tune connection pooling limits against Supabase transaction/session poolers.
3. Selling price recommendations and SIPSA/DANE market benchmark integration.
