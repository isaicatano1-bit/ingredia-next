# INGREDIA — GUÍA DE INICIO Y PASO A PASO

> **Guía práctica paso a paso para desarrolladores.**  
> Para consultar el contexto técnico completo, arquitectura, modelos y diseño de base de datos sin revisar archivo por archivo, consulta [`docs/architecture-context.md`](docs/architecture-context.md).

---

## 1. Requisitos Previos

- **Node.js:** Versión 20+ (recomendada v22 o v24).
- **Gestor de paquetes:** `npm` (incluido con Node.js).
- **Base de datos:** PostgreSQL 15+ local (vía Docker o servicio nativo).

---

## 2. Configuración del Entorno Local

Sigue este paso a paso para arrancar el entorno de desarrollo desde cero:

### Paso 1: Clonar el repositorio y configurar variables de entorno
Copia la plantilla de variables de entorno `.env.example` a `.env`:

```bash
cp .env.example .env
```

Asegúrate de que en `.env` la variable `JWT_SECRET` tenga una cadena aleatoria segura de al menos 32 caracteres. Las cadenas de conexión por defecto apuntan a la base de datos local de Docker:
- `DATABASE_URL`: Conexión de la aplicación a PostgreSQL con el esquema `public`.
- `DIRECT_URL`: Conexión directa utilizada por Prisma para aplicar migraciones.
- `TENANT_PROVISIONING_DATABASE_URL`: Conexión con privilegios para crear esquemas de nuevos restaurantes.
- `APP_BASE_URL`: Origen de la aplicación (por defecto `http://localhost:3000`).

Si también tienes un archivo `.env.local`, verifica que sus conexiones coincidan con las de `.env`. Next.js da prioridad a `.env.local` y Prisma CLI carga `.env`. Las variables exportadas en la terminal tienen prioridad para ambos.

### Paso 2: Levantar los servicios de infraestructura
Inicia la base de datos PostgreSQL mediante Docker Compose:

```bash
docker compose up -d
```

### Paso 3: Instalar dependencias y preparar la base de datos
Instala las dependencias del proyecto, genera el cliente de Prisma y aplica las migraciones globales:

```bash
npm install
npm run db:generate
npm run db:migrate
```

> **Nota sobre migraciones:** `npm run db:migrate` ejecuta `prisma migrate deploy` y aplica las migraciones compartidas del esquema `public`, incluidas `0008_seller_onboarding` y `0009_catalog_lookup`. Las migraciones de inquilinos (`prisma/tenant-migrations/`) se aplican de forma aislada al aprovisionar un restaurante. Para actualizar restaurantes existentes, ejecuta `npm run db:migrate:tenants -- --all` con las credenciales de aprovisionamiento del entorno.

### Paso 4: Iniciar el servidor de desarrollo
Arranca Next.js en modo desarrollo:

```bash
npm run dev
```

La aplicación estará disponible en [http://localhost:3000](http://localhost:3000).

---

## Producción en AWS EC2

El despliegue requiere HTTPS en Nginx, el origen público exacto en `APP_BASE_URL`, TLS de PostgreSQL y ledgers global y tenant al día. El procedimiento incluye los comandos de verificación, migración y rollback. [Runbook de EC2](docs/ec2-production.md) · [Auditoría del lanzamiento e inventario de API](docs/restaurant-release-audit.md)

## 3. Flujo de Trabajo y Comandos Habituales

| Comando | Descripción |
|---|---|
| `npm run dev` | Inicia el servidor de desarrollo de Next.js con recarga en caliente. |
| `npm run build` | Compila la aplicación para producción. |
| `npm run start` | Arranca el servidor compilado de producción. |
| `npm run lint` | Ejecuta el análisis estático de código con ESLint. |
| `npm test` | Ejecuta las pruebas unitarias y de integración con Vitest. |
| `npm run db:generate` | Regenera el cliente `@prisma/client` tras cambios en `prisma/schema.prisma`. |
| `npm run db:migrate` | Aplica migraciones globales pendientes al esquema `public`. |
| `npm run db:migrate:tenants -- --all` | Aplica migraciones pendientes a los esquemas de restaurantes existentes. |
| `npm run db:migrate:tenants -- --status --all` | Comprueba el ledger de cada restaurante sin escribir. Devuelve un error si hay versiones pendientes o inconsistentes. |
| `npm run db:seed` | Crea el administrador de plataforma con la contraseña de `ADMIN_SEED_PASSWORD`. |

### Ejecución de Pruebas de Integración con Base de Datos
Para ejecutar las pruebas completas de integración de aprovisionamiento de tenants y aislamiento PostgreSQL:
```bash
INGREDIA_ALLOW_DB_TESTS=1 INGREDIA_TEST_DATABASE_URL="postgresql://<usuario>:<password>@localhost:<puerto>/ingredia_test" npm test
```
*(El nombre de la base de datos debe terminar estrictamente en `_test`).*

---

## 4. Paso a Paso: Guía de Uso de la Aplicación

Para probar y verificar los flujos de la aplicación de extremo a extremo:

### 4.1 Registro, Inicio de Sesión y Recuperación de Cuenta
1. Ingresa a `http://localhost:3000/register`.
2. Introduce tu correo electrónico y una contraseña segura (mínimo 12 caracteres, máx 72 bytes UTF-8).
3. Tras registrarte, elige entre vendedor y dueño de restaurante en `/bienvenida`. El vendedor configura su negocio y accede a `/vendedor` para crear, editar y archivar productos con fotos y precios. El dueño solicita su restaurante desde `/dashboard`.
4. Para iniciar sesión posteriormente, ingresa a `/login`.
5. Si olvidaste tu contraseña, accede a `/forgot-password` para solicitar un enlace de restablecimiento seguro (expira en 1 hora).
6. Si tu cuenta no está verificada, recibirás un aviso en el dashboard con opción a reenviar el correo de verificación (`/verify-email`).
7. Ante sospecha de compromiso, puedes revocar todas tus sesiones activas inmediatamente desde el servicio de autenticación.

### 4.2 Aprovisionamiento de un Restaurante (Tenant)
1. En el panel principal (`/dashboard`), solicita un restaurante y completa los datos básicos del negocio.
2. Un administrador de plataforma revisa la solicitud en `/admin/tenant-requests`.
3. Al aprobarla, el backend aprovisiona de forma atómica:
   - El registro del restaurante en `public.tenants`.
   - Tu membresía con rol `OWNER` en `public.memberships`.
   - Un esquema PostgreSQL exclusivo (`tenant_<uuid_hex>`) con todas las tablas y restricciones de integridad del dominio gastronómico.
4. El solicitante recibe el rol `OWNER` y puede alternar entre restaurantes desde el selector.

Consulta [`docs/admin.md`](docs/admin.md) para el ciclo de aprobación y el procedimiento seguro para asignar al primer administrador.

### 4.3 Operación desde el panel del restaurante
Selecciona tu restaurante en `/dashboard`. Desde **Mercado** puedes comparar precios normalizados y vincular productos a ingredientes. Registra y confirma una compra en **Compras**, crea un lote con su rendimiento y sus porciones en **Recetas y costeo**, y publica el plato con su precio de venta en **Menú**. Las cotizaciones se recalculan con precios vigentes y las compras confirmadas y los costeos guardados conservan sus valores históricos. [Flujo, reglas, endpoints y actualización de entornos](docs/restaurant-operations.md)

### 4.4 Flujo Operativo de la API Backend (v1)
Las operaciones del restaurante también están disponibles mediante la API v1. Todas las peticiones a endpoints de negocio requieren:
- La cookie de sesión emitida tras el login.
- La cabecera `x-tenant-id` con el UUID de tu restaurante activo.
- Cabecera `Origin: http://localhost:3000` en peticiones de escritura (POST, PATCH, PUT, DELETE).
- Cabecera `Idempotency-Key` en operaciones de creación.

#### Secuencia recomendada para poblar datos:
1. **Unidades de Medida (`/api/v1/units`):**
   - Crea unidades base (p. ej., `Kilogramo` con abreviatura `kg` y tipo `MASS`, `Litro` con `L` y `VOLUME`, `Unidad` con `ud` y `COUNT`).
2. **Ingredientes e Insumos (`/api/v1/ingredients`):**
   - Registra tus insumos (p. ej., "Arroz", "Pechuga de Pollo") asociándolos al ID de su unidad de compra de referencia.
3. **Proveedores y Cotizaciones (`/api/v1/suppliers` y `/api/v1/supplier-ingredients`):**
   - Registra a tus distribuidores con sus datos de contacto.
   - Registra ofertas o cotizaciones de insumos vinculando el proveedor, el ingrediente, la unidad, el precio unitario pactado y el código de producto.
4. **Recetas, Fichas Técnicas y Costeo (`/api/v1/recipes`):**
   - Crea platos o preparaciones intermedias definiendo el rendimiento esperado y el desglose de ingredientes con sus cantidades.
   - Consulta el escandallo y costo automatizado en tiempo real mediante `GET /api/v1/recipes/[id]/cost`. Soporta márgenes brutos objetivo (`?targetMargin=0.35`), simulaciones de precio de venta (`?sellingPrice=...`) y políticas por cotización o compra confirmada.
5. **Compras y Albaranes (`/api/v1/purchases`):**
   - Registra un borrador de compra (`POST /api/v1/purchases`) con sus líneas de detalle y precios pagados.
   - Revisa o ajusta las líneas mientras la compra esté en estado `DRAFT`.
   - Confirma la compra (`POST /api/v1/purchases/:id/confirm`). Una vez confirmada, los disparadores de base de datos impiden cualquier edición o borrado, garantizando un historial inmutable.

---

## 5. Registro de Progreso (Development Progress Log)

### 2026-11-24 — Fase 4: Módulo de Proveedor (Seller) — Esquemas de Base de Datos
- **Estado:** IMPLEMENTED
- **Cambios:**
  - Auditoría completa de las entidades de base de datos existentes y relaciones faltantes para los roles Propietario (Owner) y Proveedor (Supplier/Seller).
  - Decisión arquitectónica: modelo centralizado en `public` (no esquema por proveedor) para habilitar descubrimiento global de catálogo por todos los tenants sin joins inter-esquema.
  - Implementación de 4 enums de PostgreSQL: `supplier_role`, `supplier_availability_status`, `supplier_relationship_status`, `measurement_type`.
  - Implementación de 6 tablas globales en `public`:
    - `supplier_profiles`: Entidad de negocio del proveedor.
    - `supplier_memberships`: RBAC Usuario ↔ Proveedor (roles: `OWNER`, `ADMIN`, `STAFF`).
    - `supplier_catalog_items`: Productos publicados por el proveedor (SKU único por proveedor).
    - `supplier_prices`: Precio actual activo (1-a-1 con catalog item, búsqueda O(1)).
    - `supplier_price_history`: Historial inmutable de precios con intervalo `[valid_from, valid_to)`.
    - `supplier_availabilities`: Estado de stock en tiempo real (1-a-1 con catalog item).
    - `supplier_restaurant_relationships`: Autorización B2B Proveedor ↔ Tenant con ciclo de vida (`PENDING → ACTIVE / REJECTED / BLOCKED`).
  - Migración tenant `004_supplier_integration.sql`:
    - `suppliers.global_supplier_id UUID`: referencia suelta a `public.supplier_profiles` (nullable, retrocompatible).
    - `supplier_ingredients.catalog_item_id UUID`: referencia suelta a `public.supplier_catalog_items` (nullable, retrocompatible).
    - Ambas columnas usan índices parciales (`WHERE col IS NOT NULL`).
    - Migración idempotente (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`).
  - Actualización de modelos Prisma con 7 nuevos modelos y 4 enums, tipados completamente.
  - Cliente Prisma regenerado y validado.
- **Archivos:**
  - `prisma/schema.prisma`
  - `prisma/migrations/0006_supplier_module/migration.sql`
  - `prisma/tenant-migrations/004_supplier_integration.sql`
  - `docs/supplier.md`
  - `docs/database.md`
  - `docs/architecture-context.md`
  - `README.md`
- **Tests ejecutados:**
  - `npx prisma validate`: Schema válido ✓
  - `npx prisma generate`: Cliente generado sin errores ✓
  - Migración `0006` aplicada a PostgreSQL local: 23 objetos creados sin errores ✓
  - Migraciones tenant `001–004` aplicadas en esquema de test: todas las tablas e índices creados ✓
  - Idempotencia de migración 004: re-ejecución exitosa con NOTICE-only (sin errores) ✓
  - Vitest: 91 tests pasados, 0 fallidos, 4 omitidos ✓
  - `npx tsc --noEmit`: 0 errores de tipos ✓
  - `npm run lint`: 0 errores ESLint ✓
  - `npm run build`: Compilación exitosa con Next.js 16 Turbopack ✓
- **Resultado:** Fase 4 completada. Fundación de base de datos de Propietario y Proveedor implementada, validada y documentada.

### 2026-11-24 — Fase 3: Autenticación Completa y Seguridad
- **Estado:** IMPLEMENTED
- **Cambios:**
  - Esquema de validación dedicado para login (`loginSchema`) que acepta contraseñas no vacías de hasta 72 bytes y permite credenciales históricas más cortas, mitigando enumeración de cuentas.
  - Validación estricta en registro (`registerSchema`): mínimo 12 caracteres, máximo 72 bytes UTF-8 (límite nativo de bcrypt) y normalización canónica de email.
  - Mitigación de Account Lockout DoS mediante rate limiting híbrido (IP global + IP+cuenta combinados), evitando que atacantes bloqueen usuarios legítimos.
  - Flujo de recuperación de contraseña (`/forgot-password`, `/reset-password` y endpoints `/api/v1/auth/forgot-password`, `/api/v1/auth/reset-password`) con tokens criptográficos uniuso (`crypto.randomBytes`), expiración a 1 hora, almacenamiento hasheado en DB (SHA-256) e invalidación de sesiones activas.
  - Flujo de verificación de correo electrónico (`/verify-email`, endpoints `/api/v1/auth/verify-email`, `/api/v1/auth/resend-verification`) con abstracción de proveedor de correos (`EmailService`), tokens hasheados uniuso y sin bloqueo de cuentas preexistentes (migración `0005` con backfill automático).
  - Gestión de sesiones y revocación masiva (`session_version` en `User` y claim `sv` en JWT) con renovación deslizante (sliding session) en `GET /me` y endpoint de revocación de todas las sesiones (`POST /api/v1/auth/revoke-all-sessions`).
  - Protección de rutas en el servidor con la convención de Next.js 16 (`src/proxy.ts`), protegiendo rutas privadas (`/dashboard/*`) con redirección a `/login` y rutas de auth cuando ya hay sesión activa.
  - Limpieza automática de tenant en sesión (`ingredia_tenant_id`) en `AuthContext` tras login exitoso para prevenir contaminación entre cuentas.
  - Migración de base de datos `0005_auth_security` (`password_reset_tokens`, `email_verification_tokens`, y columnas `email_verified_at`, `password_changed_at`, `session_version` en `users`).
- **Archivos:**
  - `src/server/auth/schemas/auth.ts`
  - `src/server/auth/session.ts`
  - `src/server/auth/authorization.ts`
  - `src/server/auth/auth-service.ts`
  - `src/server/security/client-ip.ts`
  - `src/server/email/email-service.ts`
  - `src/proxy.ts`
  - `src/app/api/v1/auth/*`
  - `src/app/(auth)/*`
  - `src/app/(dashboard)/dashboard/page.tsx`
  - `src/features/auth/services/auth-api.ts`
  - `src/features/auth/context/auth-context.tsx`
  - `prisma/schema.prisma`
  - `prisma/migrations/0005_auth_security/migration.sql`
  - `docs/authentication.md`
- **Tests ejecutados:**
  - Vitest: 17 suites ejecutadas (91 pruebas unitarias y de seguridad), 91 pasadas.
  - `npx tsc --noEmit` y `npm run lint`: 0 errores.
  - `npm run build`: Compilación exitosa en Next.js 16.
- **Resultado:** Fase 3 completada satisfactoriamente con calificación de producción y seguridad.

### 2026-11-05 — Fase 2: Dominio de Costeo de Recetas y Reglas de Negocio
- **Estado:** IMPLEMENTED
- **Cambios:**
  - Implementación del sistema canónico de conversión de unidades de medida (`src/server/features/units/unit-conversion.ts`) para masa, volumen y conteo, con rechazo estricto de conversiones interdimensionales e incompatibles (`OTHER`).
  - Implementación del motor de cálculo financiero en aritmética decimal de precisión arbitraria (`src/server/features/recipes/costing/recipe-costing-calculator.ts`) con fórmulas exactas para costos de línea, costo total, costo por ración, precio de venta sugerido ($P = \text{Costo} / (1 - m)$) y margen bruto real ($(\text{PVP} - \text{Costo}) / \text{PVP}$).
  - Implementación del servicio de costeo de recetas (`src/server/features/recipes/costing/recipe-costing-service.ts`) y repositorio (`recipe-costing-repository.ts`) con políticas `SUPPLIER_OFFER` y `LATEST_CONFIRMED_PURCHASE`.
  - Reglas antisesgo de proveedor: detección y reporte de ambigüedad (`AMBIGUOUS_SUPPLIER_OFFERS`) ante múltiples cotizaciones, resolución de oferta única o mediante parámetro explícito `supplierOverrides`.
  - Control de moneda: detección y bloqueo por discrepancia cambiaria (`CURRENCY_MISMATCH`) sin conversiones cambiarias arbitrarias.
  - Creación del Route Handler `GET /api/v1/recipes/[id]/cost`.
  - Redacción de la especificación técnica completa en `docs/recipe-costing.md`.
- **Archivos:**
  - `src/server/features/units/unit-conversion.ts`
  - `src/server/features/recipes/costing/recipe-costing-calculator.ts`
  - `src/server/features/recipes/costing/recipe-costing-types.ts`
  - `src/server/features/recipes/costing/recipe-costing-repository.ts`
  - `src/server/features/recipes/costing/recipe-costing-service.ts`
  - `src/app/api/v1/recipes/[id]/cost/route.ts`
  - `tests/unit/unit-conversion.test.ts`
  - `tests/unit/recipe-costing-calculator.test.ts`
  - `tests/unit/recipe-costing-service.test.ts`
  - `docs/recipe-costing.md`
  - `docs/implementation-plan.md`
  - `docs/architecture-context.md`
  - `README.md`
- **Tests ejecutados:**
  - Vitest: 13 suites ejecutadas (71 pruebas unitarias, de seguridad y de integración), 71 pasadas.
  - `npx tsc --noEmit` y `npm run lint`: 0 errores.
- **Resultado:** Fase 2 completada satisfactoriamente con 100% de pruebas aprobadas.

### 2026-11-05 — Fase 1: Estabilización de Base de Datos y Multitenencia
- **Estado:** IMPLEMENTED
- **Cambios:**
  - Auditoría exhaustiva de consistencia entre Prisma schema (`prisma/schema.prisma`), migraciones globales (`0001` a `0004`) y migraciones dinámicas por tenant (`001` a `003`).
  - Verificación y prueba de aislamiento de pool de conexiones PostgreSQL y descarte automático de `SET LOCAL search_path` tras `COMMIT` y `ROLLBACK`.
  - Corrección en el test de integración `tests/integration/tenant-provisioning.test.ts` para alinearlo con la restricción `NOT NULL` de `purchase_unit_id` en `supplier_ingredients` introducida en la migración `003_supplier_purchasing_lifecycle.sql`.
  - Ejecución de migraciones en base de datos PostgreSQL local aislada `ingredia_test` y verificación al 100% de la suite de pruebas (40/40 tests pasados).
  - Actualización de documentación de base de datos, multitenencia y plan de implementación.
- **Archivos:** `tests/integration/tenant-provisioning.test.ts`, `docs/database.md`, `docs/multitenancy.md`, `docs/implementation-plan.md`, `docs/architecture-context.md`, `README.md`.
- **Tests ejecutados:**
  - `npx prisma validate`: Schema válido.
  - `npx prisma migrate deploy` en base de datos local `ingredia_test`: 4 migraciones globales aplicadas sin errores.
  - Vitest: 10 suites ejecutadas (40 pruebas unitarias, de seguridad y de integración), 40 aprobadas.
  - `npx tsc --noEmit` y `npm run lint`: 0 errores.
- **Resultado:** Fase 1 verificada y estabilizada.

### 2026-11-04 — Módulo de Documentación Maestra (README)
- **Estado:** IMPLEMENTED
- **Cambios:** Creación de la documentación base de arquitectura, reglas de negocio e inventario de rutas.
- **Archivos:** `README.md`
- **Resultado:** Documentación inicial consolidada.

---

## 6. Referencias y Enlaces Rápidos

- [Contexto Técnico Completo y Arquitectura](docs/architecture-context.md) — Resumen sinóptico de modelos, endpoints, seguridad y reglas de negocio para agentes y desarrolladores.
- [Arquitectura Detallada](docs/architecture.md) — Organización modular y diagnóstico del monolito.
- [Base de Datos y Migraciones](docs/database.md) — Diccionario de datos y políticas de esquemas.
- [Multitenencia](docs/multitenancy.md) — Funcionamiento del aislamiento por esquemas y `withTenantClient`.
- [Compras y Proveedores](docs/purchasing.md) — Ciclo de vida y reglas de compras inmutables.
- [Autenticación](docs/authentication.md) — Gestión de sesiones, cookies y JWT.
- [Módulo de Proveedor](docs/supplier.md) — Esquemas, roles, catálogo, precios e integración B2B con restaurantes.

La matriz de soporte, el diagrama entidad-relación y los límites de la validación están en [Base de datos](docs/database.md#stabilization-audit).
