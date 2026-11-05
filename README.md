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
Copia la plantilla de variables de entorno `.env.example` a `.env.local`:

```bash
cp .env.example .env.local
```

Asegúrate de que en `.env.local` la variable `JWT_SECRET` tenga una cadena aleatoria segura de al menos 32 caracteres. Las cadenas de conexión por defecto apuntan a la base de datos local de Docker:
- `DATABASE_URL`: Conexión de la aplicación a PostgreSQL con el esquema `public`.
- `DIRECT_URL`: Conexión directa utilizada por Prisma para aplicar migraciones.
- `TENANT_PROVISIONING_DATABASE_URL`: Conexión con privilegios para crear esquemas de nuevos restaurantes.
- `APP_BASE_URL`: Origen de la aplicación (por defecto `http://localhost:3000`).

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

> **Nota sobre migraciones:** `npm run db:migrate` ejecuta `prisma migrate deploy`, aplicando las migraciones compartidas del esquema `public` (`0001_global` a `0004_revoked_sessions`). Las migraciones de inquilinos (`prisma/tenant-migrations/`) se aplican de forma aislada y automática cuando se aprovisiona un restaurante.

### Paso 4: Iniciar el servidor de desarrollo
Arranca Next.js en modo desarrollo:

```bash
npm run dev
```

La aplicación estará disponible en [http://localhost:3000](http://localhost:3000).

---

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

### Ejecución de Pruebas de Integración con Base de Datos
Para ejecutar las pruebas completas de integración de aprovisionamiento de tenants y aislamiento PostgreSQL:
```bash
INGREDIA_ALLOW_DB_TESTS=1 INGREDIA_TEST_DATABASE_URL="postgresql://<usuario>:<password>@localhost:<puerto>/ingredia_test" npm test
```
*(El nombre de la base de datos debe terminar estrictamente en `_test`).*

---

## 4. Paso a Paso: Guía de Uso de la Aplicación

Para probar y verificar los flujos de la aplicación de extremo a extremo:

### 4.1 Registro e Inicio de Sesión
1. Ingresa a `http://localhost:3000/register`.
2. Introduce tu correo electrónico y una contraseña segura (mínimo 8 caracteres).
3. Tras registrarte, serás redirigido al panel principal (`/dashboard`) con una sesión activa gestionada por cookie segura HTTP-only.
4. Para iniciar sesión posteriormente, ingresa a `/login`.

### 4.2 Aprovisionamiento de un Restaurante (Tenant)
1. En el panel principal (`/dashboard`), si aún no tienes un restaurante asignado o deseas crear uno nuevo, haz clic en **"Crear Restaurante"** en la barra superior.
2. Ingresa el nombre comercial de tu restaurante y confirma.
3. El backend aprovisionará de forma atómica:
   - El registro del restaurante en `public.tenants`.
   - Tu membresía con rol `OWNER` en `public.memberships`.
   - Un esquema PostgreSQL exclusivo (`tenant_<uuid_hex>`) con todas las tablas y restricciones de integridad del dominio gastronómico.
4. Puedes alternar entre tus diferentes restaurantes desde el selector en la esquina superior derecha.

### 4.3 Flujo Operativo de la API Backend (v1)
Actualmente, las operaciones del restaurante están expuestas en los endpoints de la API v1. Todas las peticiones a endpoints de negocio requieren:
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
