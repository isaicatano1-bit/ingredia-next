# INGREDIA — DOCUMENTACIÓN MAESTRA DEL PROYECTO

> **Fuente Única de Verdad (Single Source of Truth)**  
> Este documento representa el estado real, la arquitectura, los módulos, las decisiones técnicas y la hoja de ruta del proyecto Ingredia. Debe ser consultado y actualizado de forma continua por cualquier desarrollador o agente de Inteligencia Artificial antes y después de cualquier intervención.

---

## 1. Visión del Producto y Contexto de Negocio

### 1.1 ¿Qué es Ingredia?
**Ingredia** es una plataforma SaaS (Software as a Service) multinquilino (*multitenant*) orientada al sector gastronómico, con un foco prioritario en restaurantes que comercializan almuerzos ejecutivos, menús del día y comidas preparadas.

### 1.2 Problema que resuelve
Los restaurantes de menú diario operan típicamente con márgenes estrechos y alta volatilidad en los precios de los insumos agrícolas y cárnicos. Tradicionalmente gestionan sus compras, recetas y costos mediante hojas de cálculo o estimaciones empíricas, lo que genera:
- Desconocimiento del costo real por porción de cada plato (costeo ciego).
- Erosión de la rentabilidad debido al aumento no detectado en el precio de compra de los insumos.
- Fijación de precios de venta desfasados frente a la realidad del mercado y las variaciones de proveedores.
- Dificultad para comparar cotizaciones entre proveedores y registrar la trazabilidad histórica de los precios pactados.

### 1.3 Visión de Negocio a Largo Plazo
La meta de Ingredia es convertirse en el copiloto estratégico de compras y fijación de precios para los dueños de restaurantes:
1. **Control operativo interno:** Estandarización de insumos, unidades de medida, escandallos técnicos de recetas y registro inmutable de albaranes de compra.
2. **Inteligencia de compras:** Comparación continua entre proveedores activos y detección de variaciones en cotizaciones.
3. **Decisiones de venta con datos de mercado:** Recomendación inteligente de precios de venta basada en márgenes objetivos y contrastada contra referencias de mercado verificadas (p. ej., datos del SIPSA/DANE en Colombia).

---

## 2. Stack Tecnológico

El proyecto está construido como un **monolito modular** (*feature-first modular monolith*), verificado directamente en el archivo `package.json` y en el código fuente:

| Componente | Tecnología / Librería | Versión Exacta en `package.json` | Rol en el Proyecto |
|---|---|---|---|
| **Framework Web** | Next.js (App Router) | `16.4.2` | Enrutamiento, Route Handlers (`/api/v1`), Server Components y Client Components. |
| **Lenguaje** | TypeScript | `^5` | Tipado estricto en frontend y backend (`strict: true` en `tsconfig.json`). |
| **Librería de UI** | React / React DOM | `19.3.0` | Renderizado de interfaz de usuario. |
| **Estilos** | Tailwind CSS / Turbopack | `^4` / `@tailwindcss/turbopack ^4` | Diseño de interfaces, temas claro/oscuro y componentes visuales. |
| **Base de Datos** | PostgreSQL / Supabase | Compatible con PostgreSQL 15+ | Motor relacional para esquema compartido (`public`) y esquemas aislados por tenant. |
| **ORM (Esquema Global)** | Prisma ORM | `^6.19.3` (`@prisma/client` y `prisma`) | Modelado, migraciones (`prisma migrate`) y consultas sobre el esquema `public`. |
| **Driver SQL Tenant** | `pg` (node-postgres) | `^8.23.1` (`@types/pg ^8.23.1`) | Conexiones parametrizadas y control dinámico de `search_path` para esquemas de restaurantes. |
| **Validación de Esquemas** | Zod | `^4.6.7` | Validación autoritativa de payloads de entrada en el servidor y tipado derivado. |
| **Criptografía / Auth** | `jose` / `bcryptjs` | `jose: ^6.2.13`, `bcryptjs: 3.0.3` | Tokens JWT (HS256) en cookies HTTP-only y hashing de contraseñas con factor de coste 12. |
| **Testing** | Vitest | `^3.2.7` | Framework de pruebas unitarias, de seguridad y de integración. |
| **Linter** | ESLint / eslint-config-next | `^9` / `16.4.2` | Reglas estáticas de calidad de código. |

---

## 3. Arquitectura del Sistema

### 3.1 Patrón Backend por Capas
El backend en `src/server` sigue estrictamente el flujo desacoplado:

$$\text{Route Handler} \longrightarrow \text{Service} \longrightarrow \text{Repository} \longrightarrow \text{Mapper}$$

```mermaid
flowchart LR
    A["HTTP Request"] --> B["Route Handler\n(/api/v1/...)"]
    B --> C["Zod Schemas\n(Validación de entrada)"]
    B --> D["Auth & Tenancy\n(resolveTenant, Origin)"]
    D --> E["Service\n(Reglas de negocio)"]
    E --> F["Repository\n(Prisma / pg withTenantClient)"]
    F --> G["PostgreSQL\n(public / tenant_...)"]
    F --> H["Mapper\n(DB Record -> Domain DTO)"]
    H --> E
    E --> B
    B --> I["JSON Response\n(success / failure)"]
```

#### Responsabilidades de cada capa:
1. **Route Handler (`src/app/api/v1/...`):**
   - Recibe la solicitud HTTP (`Request`).
   - Verifica el origen de la solicitud (`assertSameOrigin`) en mutaciones para mitigar CSRF.
   - Resuelve la autenticación y la pertenencia al restaurante (`resolveTenant`) verificando los roles exigidos (`OWNER`, `ADMIN`, `MEMBER`).
   - Aplica límites de tasa (*rate limit*) compartidos en base de datos.
   - Parsea y valida los datos con el esquema Zod correspondiente.
   - Invoca al servicio de dominio y retorna respuestas JSON estructuradas (`success` o `failure`).
2. **Service (`src/server/features/...`):**
   - Implementa la lógica y reglas de negocio puras.
   - Coordina transacciones atómicas y verifica condiciones de dominio (p. ej. idempotencia con advisory locks, inmutabilidad de albaranes confirmados, control de existencias o referencias).
   - Orquesta llamadas a los repositorios correspondientes.
3. **Repository (`src/server/features/...`):**
   - Responsable exclusivo del acceso a datos.
   - Para entidades globales (`User`, `Tenant`, `Membership`, `RateLimitBucket`, `RevokedSession`): utiliza el cliente Prisma singleton (`src/server/database/prisma.ts`).
   - Para entidades de negocio del restaurante: utiliza `withTenantClient` con consultas SQL puras parametrizadas sobre el pool `pg`.
   - Implementa bloqueos a nivel de fila (`FOR UPDATE`) cuando se requiere consistencia de ciclo de vida.
4. **Mapper (`src/server/features/...`):**
   - Transforma los registros crudos devueltos por PostgreSQL (`snake_case`, tipos SQL `NUMERIC`, timestamps) en DTOs de dominio limpios (`camelCase`, cadenas numéricas o números normalizados).
5. **Schema (`src/server/features/.../schemas/`):**
   - Define los contratos de entrada mediante esquemas Zod rigurosos.
6. **Types (`src/server/features/.../*types.ts` y `src/features/.../types/`):**
   - Define interfaces y tipos compartidos en TypeScript para consumo interno del servidor y contratos seguros para clientes frontend.

*Excepciones encontradas en el código:*
- En el módulo de unidades (`src/app/api/v1/units`), las operaciones son simples y el Route Handler delega directamente en `src/server/features/units/unit-repository.ts` sin un archivo de servicio intermedio explícito.

### 3.2 Estructura Real del Repositorio

```text
ingredia-next/
├── docs/                                  # Especificaciones y análisis arquitectónicos
│   ├── architecture.md                    # Diagnóstico y diseño del monolito modular
│   ├── authentication.md                  # Especificación de sesiones y JWT
│   ├── backend-audit.md                   # Registro de auditoría previa
│   ├── database.md                        # Modelo relacional, políticas y ciclo de esquemas
│   ├── database-recovery-readiness.md     # Políticas de resiliencia y recuperación
│   ├── idempotency.md                     # Mecanismo de transacciones e idempotencia
│   ├── implementation-plan.md             # Plan de ejecución del backend
│   ├── multitenancy.md                    # Arquitectura de esquemas dinámicos
│   ├── purchasing.md                      # Especificación del ciclo de vida de compras
│   └── rate-limiting.md                   # Rate limiting compartido en PostgreSQL
├── prisma/
│   ├── schema.prisma                      # Modelos Prisma exclusivos del esquema público
│   ├── migrations/                        # Migraciones globales de Prisma (0001 a 0004)
│   └── tenant-migrations/                 # Migraciones SQL dinámicas por restaurante (001 a 003)
├── public/                                # Activos estáticos públicos
├── src/
│   ├── app/                               # Next.js App Router
│   │   ├── (auth)/                        # Rutas públicas de login y registro
│   │   │   ├── login/page.tsx             # Pantalla de inicio de sesión
│   │   │   └── register/page.tsx          # Pantalla de creación de cuenta
│   │   ├── (dashboard)/                   # Rutas privadas protegidas
│   │   │   ├── dashboard/page.tsx         # Dashboard principal con módulos
│   │   │   └── layout.tsx                 # Barra superior, selector de tenant y logout
│   │   ├── api/v1/                        # Endpoints de API REST
│   │   │   ├── auth/                      # Endpoints: register, login, logout, me
│   │   │   ├── health/                    # Chequeo de salud del servicio
│   │   │   ├── ingredients/               # CRUD de ingredientes
│   │   │   ├── purchases/                 # Creación, gestión y confirmación de compras
│   │   │   ├── recipes/                   # CRUD y reemplazo atómico de recetas
│   │   │   ├── supplier-ingredients/      # Cotizaciones/ofertas proveedor-insumo
│   │   │   ├── suppliers/                 # CRUD de proveedores
│   │   │   ├── tenants/                   # Listado, aprovisionamiento y switch de tenant
│   │   │   └── units/                     # CRUD de unidades de medida
│   │   ├── globals.css                    # Estilos globales Tailwind CSS v4
│   │   ├── layout.tsx                     # Layout raíz con AuthProvider
│   │   └── page.tsx                       # Landing page inicial de la aplicación
│   ├── features/                          # Clientes HTTP frontend, componentes y contextos UI
│   │   ├── auth/                          # Contexto AuthContext, selector y modal de tenants
│   │   ├── ingredients/                   # Clientes API y tipos frontend de ingredientes
│   │   ├── purchases/                     # Clientes API y tipos frontend de compras
│   │   ├── recipes/                       # Clientes API y tipos frontend de recetas
│   │   ├── suppliers/                     # Clientes API y tipos frontend de proveedores y ofertas
│   │   └── units/                         # Clientes API y tipos frontend de unidades
│   ├── lib/
│   │   └── api-client.ts                  # Cliente base wrapper con credenciales y x-tenant-id
│   └── server/                            # Código estrictamente de servidor ("server-only")
│       ├── api/                           # Gestión de errores (AppError) y respuestas JSON
│       ├── auth/                          # Servicios de autenticación, JWT y autorización
│       ├── config/                        # Validación de variables de entorno (env.ts)
│       ├── database/                      # Prisma Client, pool pg y aprovisionamiento de tenant
│       ├── features/                      # Lógica de dominio backend (services, repos, mappers)
│       ├── security/                      # Rate limiter y hash de contraseñas bcrypt
│       └── tenancy/                       # Contexto y validación de nombres de esquema tenant
└── tests/                                 # Pruebas automatizadas (unitarias, seguridad, integración)
    ├── integration/                       # Pruebas con base de datos real (tenant provisioning)
    ├── mocks/                             # Mocks para tests unitarios
    ├── security/                          # Pruebas de JWT, revocación y rutas protegidas
    └── unit/                              # Pruebas de esquemas Zod, contraseñas y lógica pura
```

---

## 4. Multitenencia y Seguridad de Datos

Ingredia implementa aislamiento estricto mediante **esquemas separados en PostgreSQL por cada restaurante**:

```mermaid
erDiagram
  %% Esquema public (Global / Compartido)
  User ||--o{ Membership : "tiene"
  Tenant ||--o{ Membership : "contiene"
  Tenant ||--o{ IdempotencyRecord : "delimita"
  User ||--o{ TenantProvisioningRequest : "reintenta"
  Tenant ||--o| TenantProvisioningRequest : "creado_por"
  RateLimitBucket ||--o{ User : "limita"
  RevokedSession ||--o{ User : "invalida"

  %% Esquema tenant_<uuid> (Datos privados del restaurante)
  Unit ||--o{ Ingredient : "unidad_compra_referencia"
  Unit ||--o{ Recipe : "unidad_rendimiento"
  Unit ||--o{ RecipeIngredient : "unidad_medida"
  Unit ||--o{ PurchaseLine : "unidad_comprada"
  Unit ||--o{ SupplierIngredient : "unidad_cotizada"
  Supplier ||--o{ SupplierIngredient : "ofrece"
  Ingredient ||--o{ SupplierIngredient : "suministrado_como"
  Recipe ||--o{ RecipeIngredient : "contiene"
  Ingredient ||--o{ RecipeIngredient : "utilizado_en"
  Supplier ||--o{ Purchase : "emite"
  Purchase ||--o{ PurchaseLine : "desglosa"
  Ingredient ||--o{ PurchaseLine : "insumo_adquirido"
  Recipe ||--o{ MenuItem : "publicado_en"
  Recipe ||--o{ PriceProposal : "costeado_en"
```

### 4.1 Esquema `public` (Plataforma Compartida)
Gestionado exclusivamente por Prisma ORM (`prisma/schema.prisma`):
- `users`: Cuentas de usuario globales (`id`, `email`, `password_hash`, timestamps).
- `tenants`: Registro maestro de restaurantes (`id` UUID, `name`, `schema_name`).
- `memberships`: Vinculación usuario-restaurante con rol (`OWNER`, `ADMIN`, `MEMBER`).
- `idempotency_records`: Registro de llaves de idempotencia por tenant, operación y hash del cuerpo.
- `tenant_provisioning_requests`: Idempotencia de aprovisionamiento de restaurantes por usuario creador.
- `rate_limit_buckets`: Contadores de ventana fija para control de tasa distribuido.
- `revoked_sessions`: Lista negra de identificadores de token JWT (`jti`) revocados tras logout.

### 4.2 Esquemas de Tenant (`tenant_<uuid_hex>`)
Datos operativos propios del restaurante gestionados con SQL dinámico vía `pg`:
- Tablas creadas: `units`, `ingredients`, `suppliers`, `supplier_ingredients`, `recipes`, `recipe_ingredients`, `purchases`, `purchase_lines`, `menu_items`, `price_proposals`, `_tenant_migrations`.
- Ninguna clave foránea (`FOREIGN KEY`) cruza las fronteras del esquema del tenant hacia `public` ni hacia otros tenants.

### 4.3 Funcionamiento de `withTenantClient` y `search_path`
Confirmado en `src/server/database/tenant-pool.ts`:
1. El cliente HTTP envía el UUID del tenant en la cabecera `x-tenant-id` (o parámetro en GET).
2. `resolveTenant` valida la sesión JWT del usuario, comprueba en `public.memberships` que el usuario pertenezca al tenant y verifica que posea el rol necesario (`OWNER` o `ADMIN` en escrituras).
3. El nombre del esquema se genera en el servidor a partir del UUID confiable normalizado: `tenant_` concatenado con los 32 caracteres hexadecimales en minúsculas (sin guiones).
4. `withTenantClient` verifica mediante expresión regular estricta (`/^tenant_[a-f0-9]{32}$/`) que el nombre sea seguro.
5. Se obtiene una conexión del pool `pg`, se inicia una transacción (`BEGIN`) y se ejecuta:
   ```sql
   SET LOCAL search_path TO "tenant_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", public;
   ```
6. Al completarse la función de consulta se emite `COMMIT`. En caso de cualquier error se emite `ROLLBACK`. Finalmente se libera la conexión al pool en el bloque `finally`.

### 4.4 Reglas y Garantías de Seguridad Implementadas
- **Prohibición de confianza en el cliente:** El cliente jamás envía ni puede manipular el nombre del esquema SQL. Un `tenantId` enviado por el cliente es solo un selector; la autorización se valida en cada petición contra la tabla `memberships` de `public`.
- **Mitigación de inyecciones SQL:** Identificadores validados con regex y entrecomillados dobles (`"tenant_..."`). Todas las consultas de datos utilizan parámetros vinculados (`$1, $2, ...`).
- **Aislamiento transaccional:** El `search_path` se aplica con `SET LOCAL`, lo que garantiza que solo aplica a esa transacción y conexión específica sin contaminar el pool compartido.
- **CSRF y Cookies Seguras:** Cookie `httpOnly`, `SameSite=Lax`, bandera `Secure` obligatoria en entornos de producción (`__Host-ingredia_session`). Validación estricta del encabezado `Origin` contra `APP_BASE_URL` en todas las peticiones POST/PATCH/PUT/DELETE.
- **Idempotencia transaccional:** Inserción y verificación de clave de idempotencia (`Idempotency-Key`) en la misma transacción PostgreSQL de la mutación de negocio, respaldada por `pg_advisory_xact_lock`.

---

## 5. Módulos Funcionales

### 5.1 Autenticación y Sesión
- **Propósito:** Gestión de cuentas de usuario, emisión de credenciales, autenticación por cookies HTTP-only y revocación inmediata de sesiones.
- **Estado:** `IMPLEMENTED` (Validado en código y pruebas unitarias de JWT/password; prueba de integración con base de datos real `UNVERIFIED`).
- **Endpoints encontrados:**
  - `POST /api/v1/auth/register`: Creación de cuenta de usuario con contraseña cifrada (`bcrypt` coste 12).
  - `POST /api/v1/auth/login`: Autenticación con credenciales, protección contra fuerza bruta y emisión de cookie de sesión.
  - `POST /api/v1/auth/logout`: Revocación del identificador `jti` en la tabla `public.revoked_sessions` y limpieza de la cookie de sesión.
  - `GET /api/v1/auth/me`: Perfil seguro del usuario conectado y listado de sus membresías activas.
- **Modelos de datos:** `public.users`, `public.revoked_sessions`.
- **Servicios y utilidades:** `src/server/auth/auth-service.ts`, `src/server/auth/session.ts`, `src/server/security/password.ts`.
- **Validación:** `src/server/auth/schemas/auth.ts` (email válido normalizado en minúsculas, contraseña entre 8 y 72 bytes UTF-8).
- **Tests asociados:** `tests/unit/password.test.ts`, `tests/security/session.test.ts`.
- **Limitaciones pendientes:** No existe flujo de refresh token ni recuperación de contraseña por correo electrónico.

### 5.2 Restaurantes (Tenants) y Membresías
- **Propósito:** Aprovisionamiento de nuevos restaurantes con su esquema PostgreSQL aislado, asignación de membresías y conmutación de contexto.
- **Estado:** `IMPLEMENTED` (Aprovisionamiento e idempotencia implementados; validación en base de datos real `UNVERIFIED`).
- **Endpoints encontrados:**
  - `GET /api/v1/tenants`: Lista los restaurantes a los que pertenece el usuario autenticado.
  - `POST /api/v1/tenants`: Aprovisiona un nuevo restaurante atómicamente creando el esquema y aplicando las migraciones SQL iniciales.
  - `POST /api/v1/tenants/switch`: Valida la membresía del usuario para el tenant solicitado y confirma el cambio de contexto.
- **Modelos de datos:** `public.tenants`, `public.memberships`, `public.tenant_provisioning_requests`.
- **Servicios y repositorios:** `src/server/database/tenant-provisioning.ts`, `src/server/auth/authorization.ts`.
- **Validación:** Requiere cabecera `Idempotency-Key` y nombre de restaurante no vacío (máximo 120 caracteres).
- **Tests asociados:** `tests/unit/tenant-context.test.ts`, `tests/integration/tenant-provisioning.test.ts` (opt-in con base de datos de test).
- **Limitaciones pendientes:** La eliminación o archivado de tenants no está expuesta en la API.

### 5.3 Unidades de Medida (`Units`)
- **Propósito:** Catálogo maestro local de unidades de medida por restaurante con tipado físico estricto (`MASS`, `VOLUME`, `COUNT`, `OTHER`).
- **Estado:** `IMPLEMENTED`.
- **Endpoints encontrados:**
  - `GET /api/v1/units`: Listado paginado de unidades del restaurante, con filtro opcional por `type`.
  - `POST /api/v1/units`: Creación de nueva unidad de medida (requiere rol `OWNER` o `ADMIN`).
  - `GET /api/v1/units/[id]`: Obtención de detalle de una unidad específica.
  - `PATCH /api/v1/units/[id]`: Modificación de nombre o abreviatura (el tipo de medida es inmutable para proteger el historial).
  - `DELETE /api/v1/units/[id]`: Eliminación física, protegida por `ON DELETE RESTRICT` si está referenciada por insumos o recetas.
- **Modelos de datos:** Tabla de tenant `units`.
- **Servicios y repositorios:** `src/server/features/units/unit-repository.ts`.
- **Validación:** `src/server/features/units/schemas/unit.ts` (nombre y abreviatura no vacíos, tipo dentro de la enumeración permitida).
- **Tests asociados:** `tests/unit/units.test.ts`.
- **Limitaciones pendientes:** No existe tabla de factores de conversión entre unidades de la misma magnitud (p. ej. gramos a kilogramos) ni conversiones masa/volumen basadas en densidad.

### 5.4 Insumos e Ingredientes (`Ingredients`)
- **Propósito:** Catálogo maestro de ingredientes de cada restaurante, asociados a su unidad de compra de referencia.
- **Estado:** `IMPLEMENTED`.
- **Endpoints encontrados:**
  - `GET /api/v1/ingredients`: Búsqueda y paginación de ingredientes activos del restaurante.
  - `POST /api/v1/ingredients`: Creación idempotente de insumo (requiere rol `OWNER` o `ADMIN` y cabecera `Idempotency-Key`).
  - `GET /api/v1/ingredients/[id]`: Detalle del insumo por ID.
  - `PATCH /api/v1/ingredients/[id]`: Actualización de nombre o unidad de compra de referencia.
  - `DELETE /api/v1/ingredients/[id]`: Borrado lógico (marcado con `archived_at` para preservar la integridad de recetas y albaranes históricos).
- **Modelos de datos:** Tabla de tenant `ingredients`.
- **Servicios y repositorios:** `src/server/features/ingredients/ingredient-service.ts`, `src/server/features/ingredients/ingredient-repository.ts`, `src/server/features/ingredients/ingredient-mapper.ts`.
- **Validación:** `src/server/features/ingredients/schemas/ingredient.ts`.
- **Tests asociados:** `tests/unit/ingredients.test.ts`, `tests/security/ingredient-route.test.ts`.

### 5.5 Proveedores (`Suppliers`)
- **Propósito:** Directorio y gestión de proveedores de alimentos e insumos para el restaurante.
- **Estado:** `IMPLEMENTED`.
- **Endpoints encontrados:**
  - `GET /api/v1/suppliers`: Búsqueda y listado paginado de proveedores activos.
  - `POST /api/v1/suppliers`: Creación idempotente de proveedor (requiere `Idempotency-Key` y rol `OWNER` o `ADMIN`).
  - `GET /api/v1/suppliers/[id]`: Consulta detallada de proveedor.
  - `PATCH /api/v1/suppliers/[id]`: Edición de datos de contacto (nombre, persona de contacto, email, teléfono).
  - `DELETE /api/v1/suppliers/[id]`: Archivado lógico (`archived_at`).
- **Modelos de datos:** Tabla de tenant `suppliers`.
- **Servicios y repositorios:** `src/server/features/suppliers/supplier-service.ts`, `src/server/features/suppliers/supplier-repository.ts`, `src/server/features/suppliers/supplier-mapper.ts`.
- **Validación:** `src/server/features/suppliers/schemas/supplier.ts`.
- **Tests asociados:** Validación Zod cubierta indirectamente; falta suite unitaria dedicada al servicio de proveedores.

### 5.6 Ofertas de Proveedor (`Supplier Ingredients`)
- **Propósito:** Registro y actualización de cotizaciones de insumos ofrecidas por proveedores específicos (código de producto, precio unitario de cotización, moneda, unidad de compra, cantidad mínima y tiempo de entrega en días).
- **Estado:** `IMPLEMENTED`.
- **Endpoints encontrados:**
  - `GET /api/v1/supplier-ingredients`: Listado paginado con filtros opcionales por `supplierId` e `ingredientId`.
  - `POST /api/v1/supplier-ingredients`: Creación de cotización de insumo para un proveedor.
  - `GET /api/v1/supplier-ingredients/[id]`: Detalle de una cotización.
  - `PATCH /api/v1/supplier-ingredients/[id]`: Actualización de precio cotizado, código, unidad o condiciones comerciales.
  - `DELETE /api/v1/supplier-ingredients/[id]`: Eliminación de la oferta activa.
- **Modelos de datos:** Tabla de tenant `supplier_ingredients`. Restricción única en `(supplier_id, ingredient_id)` y en código de producto por proveedor.
- **Servicios y repositorios:** `src/server/features/suppliers/supplier-ingredient-service.ts`, `src/server/features/suppliers/supplier-ingredient-repository.ts`, `src/server/features/suppliers/supplier-ingredient-mapper.ts`.
- **Validación:** `src/server/features/suppliers/schemas/supplier-ingredient.ts` (moneda ISO de 3 caracteres, precios positivos de hasta 4 decimales, validación de compatibilidad de unidad).
- **Tests asociados:** Esquemas probados en `tests/unit/purchasing-schemas.test.ts`.

### 5.7 Recetas y Fichas Técnicas (`Recipes`)
- **Propósito:** Creación y costeo estructural de platos y preparaciones intermedias, definiendo rendimiento (*yield*) e ingredientes necesarios con sus cantidades y unidades.
- **Estado:** `IN_PROGRESS` (CRUD y reemplazo atómico de ingredientes implementado; cálculo de costo y validación de conversiones `PENDING`).
- **Endpoints encontrados:**
  - `GET /api/v1/recipes`: Listado paginado y búsqueda de recetas activas.
  - `POST /api/v1/recipes`: Creación de receta con su lista de ingredientes en una única transacción atómica.
  - `GET /api/v1/recipes/[id]`: Detalle de receta incluyendo todas sus líneas de ingredientes.
  - `PATCH /api/v1/recipes/[id]`: Actualización de metadatos (nombre, descripción, rendimiento, unidad de rendimiento).
  - `PUT /api/v1/recipes/[id]`: Reemplazo atómico integral de la receta y toda su lista de ingredientes.
  - `DELETE /api/v1/recipes/[id]`: Archivado lógico (`archived_at`).
- **Modelos de datos:** Tablas de tenant `recipes` y `recipe_ingredients`.
- **Servicios y repositorios:** `src/server/features/recipes/recipe-service.ts`, `src/server/features/recipes/recipe-repository.ts`, `src/server/features/recipes/recipe-mapper.ts`.
- **Validación:** `src/server/features/recipes/schemas/recipe.ts` (cantidades positivas con hasta 4 decimales).
- **Limitaciones identificadas:** El endpoint de recetas intencionalmente no devuelve costos calculados. Al no haber factores de conversión formalizados ni política cambiaria multimoneda, emitir un costo numérico sería engañoso para el negocio.

### 5.8 Compras y Albaranes (`Purchases`)
- **Propósito:** Registro del ciclo de vida de aprovisionamiento de insumos, preservando de forma inmutable los precios reales pagados en cada compra histórica.
- **Estado:** `IMPLEMENTED`.
- **Endpoints encontrados:**
  - `GET /api/v1/purchases`: Listado paginado de compras y sus líneas con filtro por estado (`DRAFT`, `CONFIRMED`, `CANCELLED`).
  - `POST /api/v1/purchases`: Creación de borrador de compra con cabecera y líneas de insumos; exige `Idempotency-Key`.
  - `GET /api/v1/purchases/[id]`: Consulta de detalle del albarán de compra.
  - `PATCH /api/v1/purchases/[id]`: Modificación de cabecera o reemplazo de líneas en estado `DRAFT`.
  - `DELETE /api/v1/purchases/[id]`: Eliminación física permitida exclusivamente en estado `DRAFT`.
  - `POST /api/v1/purchases/[id]/confirm`: Confirmación final del albarán de compra.
- **Modelos de datos:** Tablas de tenant `purchases` y `purchase_lines`. Disparadores de base de datos (`enforce_purchase_lifecycle` y `enforce_purchase_line_draft`) que impiden a nivel de PostgreSQL modificar o eliminar compras confirmadas.
- **Servicios y repositorios:** `src/server/features/purchases/purchase-service.ts`, `src/server/features/purchases/purchase-repository.ts`, `src/server/features/purchases/purchase-mapper.ts`.
- **Regla de oro de negocio:** **Bajo ninguna circunstancia se sobrescriben los precios de las compras históricas confirmadas** cuando un proveedor altera sus precios de cotización.
- **Tests asociados:** `tests/unit/purchase-service.test.ts`, `tests/unit/purchasing-schemas.test.ts`.

---

## 6. Funcionalidades del Producto y Estado de Implementación

Matriz de estado detallada:

| Módulo / Funcionalidad | Estado Actual | Ubicación en el Repositorio / Detalle |
|---|---|---|
| **Registro de usuario** | `IMPLEMENTED` | `src/app/api/v1/auth/register/route.ts` |
| **Inicio de sesión (Login)** | `IMPLEMENTED` | `src/app/api/v1/auth/login/route.ts` |
| **Cierre de sesión y revocación** | `IMPLEMENTED` | `src/app/api/v1/auth/logout/route.ts` + `public.revoked_sessions` |
| **Perfil del usuario (`/me`)** | `IMPLEMENTED` | `src/app/api/v1/auth/me/route.ts` |
| **Aprovisionamiento de Tenant** | `IMPLEMENTED` | `src/server/database/tenant-provisioning.ts` |
| **Conmutador de Tenant (`switch`)** | `IMPLEMENTED` | `src/app/api/v1/tenants/switch/route.ts` |
| **Catálogo de Unidades** | `IMPLEMENTED` | `src/app/api/v1/units/route.ts` |
| **Catálogo de Ingredientes** | `IMPLEMENTED` | `src/app/api/v1/ingredients/route.ts` |
| **Directorio de Proveedores** | `IMPLEMENTED` | `src/app/api/v1/suppliers/route.ts` |
| **Ofertas de Proveedor** | `IMPLEMENTED` | `src/app/api/v1/supplier-ingredients/route.ts` |
| **Fichas Técnicas de Recetas** | `IMPLEMENTED` | `src/app/api/v1/recipes/route.ts` |
| **Gestión de Compras (Borrador/Confirmar)**| `IMPLEMENTED` | `src/app/api/v1/purchases/route.ts` + `.../confirm` |
| **Protección contra Inmutabilidad en DB** | `IMPLEMENTED` | Triggers PostgreSQL en `prisma/tenant-migrations/003_...` |
| **Control de Tasa (Rate Limiting en DB)** | `IMPLEMENTED` | `src/server/security/rate-limit.ts` + `public.rate_limit_buckets` |
| **Idempotencia de Peticiones** | `IMPLEMENTED` | `public.idempotency_records` + transacciones con advisory lock |
| **UI: Login y Registro** | `IMPLEMENTED` | `src/app/(auth)/login` y `src/app/(auth)/register` |
| **UI: Dashboard y Selector de Tenant** | `IMPLEMENTED` | `src/app/(dashboard)/dashboard` y `src/features/auth/components` |
| **UI: Gestión Operativa de Negocio** | `PENDING` | Las pantallas de CRUD para ingredientes, recetas y compras no están construidas en React. |
| **Cálculo Automático de Costo de Receta**| `PENDING` | Diseñado en especificación; no implementado por falta de conversiones formales. |
| **Recomendador de Precios de Venta** | `PLANNED` | Tablas base (`menu_items`, `price_proposals`) existen en SQL; endpoints y lógica pendientes. |
| **Integración SIPSA / DANE** | `PLANNED` | Integración no iniciada. No existen endpoints ni clientes de terceros. |
| **Menú Público del Restaurante** | `PLANNED` | Ruta pública de visualización no implementada. |
| **Panel de Proveedores (SaaS B2B)** | `PLANNED` | Visión futura de publicación de catálogos multirrestaurante. |
| **Panel de Superadministrador Ingredia** | `PLANNED` | Gestión de tenants a nivel plataforma no implementada. |

---

## 7. Decisiones Técnicas y Reglas de Desarrollo

Todo futuro desarrollo debe acatar las siguientes directrices arquitectónicas:

1. **Tipado Estricto de TypeScript:** Todo código debe compilar limpiamente bajo `npx tsc --noEmit` sin errores ni elusión de tipos con `any`.
2. **Arquitectura en Capas Inviolable:**
   - La lógica de negocio jamás reside en los Route Handlers ni en componentes de interfaz.
   - Los componentes cliente jamás importan código de `src/server` ni acceden directamente a bases de datos o variables privadas.
3. **Validación Temprana:** Toda entrada externa se valida de inmediato con Zod en la frontera del servidor.
4. **Protección Multinquilino Estricta:**
   - El identificador del restaurante se autentica y autoriza en cada petición contra `public.memberships`.
   - Se prohíbe confiar en nombres de esquema provistos por el cliente. Todo acceso a datos de restaurante pasa por `withTenantClient` con parámetros enlazados.
5. **Seguridad en Manejo de Sesiones:**
   - Tokens JWT emitidos exclusivamente en cookies HTTP-only con SameSite Lax/Strict y bandera Secure en producción.
   - Revocación atómica registrada en base de datos al cerrar sesión.
6. **Manejo de Moneda y Precisión Numérica:**
   - Cantidades y precios unitarios en tablas de tenant usan `NUMERIC(14, 4)`.
   - Precios de venta al público usan `NUMERIC(14, 2)`.
   - Se prohíbe el uso de tipos de coma flotante binaria (`FLOAT`, `DOUBLE`) para importes contables con el fin de evitar errores de redondeo.
7. **Inmutabilidad de Datos Financieros:**
   - Los precios reales de compra pagados en albaranes confirmados jamás se alteran ni recalculan retroactivamente.
   - Las recomendaciones de compra jamás reemplazan en silencio al proveedor predilecto del restaurante.
8. **Idempotencia Obligatoria en Escrituras Críticas:**
   - Las operaciones de creación (`POST /ingredients`, `/suppliers`, `/purchases`, `/tenants`) exigen cabecera `Idempotency-Key` y garantizan reproducibilidad segura de respuestas ante reintentos de red.
9. **Políticas de Base de Datos y Migraciones:**
   - Jamás modificar migraciones globales (`prisma/migrations`) ya aplicadas.
   - Las migraciones por tenant (`prisma/tenant-migrations`) deben ser aditivas y ejecutarse a través de `migrateTenantSchema` en entornos controlados.
   - Queda terminantemente prohibido ejecutar sentencias destructivas (`DROP SCHEMA`, `DROP DATABASE`, etc.) o migraciones contra entornos remotos sin expresa confirmación.

---

## 8. Hoja de Ruta de Desarrollo (Roadmap)

### Prioridad Inmediata
- **Auditoría y Validación Integral del Backend:**
  - Resolver la incompatibilidad de entorno Node.js / Vite que bloquea la ejecución de Vitest.
  - Ejecutar y verificar al 100% las suites unitarias y de seguridad.
  - Configurar base de datos local efímera de pruebas (`_test`) para ejecutar la suite de integración de aprovisionamiento de tenants.

### Próximas Prioridades (Corto y Medio Plazo)
1. **Verificación de conectividad en staging:** Validar conexión a PostgreSQL/Supabase y verificar la aplicación de las migraciones globales `0003_rate_limits` y `0004_revoked_sessions`.
2. **Motor de Conversión de Unidades:**
   - Implementar tabla de equivalencias canónicas (gramo a kilogramo, mililitro a litro).
   - Crear validaciones de compatibilidad física de unidades en recetas y compras.
3. **Servicio de Costeo Automático de Recetas:**
   - Diseñar la política de costeo de insumos (último precio de compra confirmado vs. promedio ponderado).
   - Exponer endpoint de cálculo de costo por lote y costo por porción (*portion cost*).
4. **Construcción de Interfaz de Usuario para Operaciones:**
   - Formularios y tablas interactivas para gestión de Unidades e Ingredientes.
   - Vista de gestión de Proveedores y Cotizaciones.
   - Editor visual interactivo de Recetas (escandallos).
   - Flujo de creación y confirmación de albaranes de Compras.
5. **Endpoints de Menú y Propuestas de Precios:**
   - Implementar Route Handlers y servicios para `menu_items` y `price_proposals`.

### Visión Futura (Largo Plazo)
1. **Recomendador Inteligente de Precios de Venta:** Sugerencias basadas en márgenes porcentuales fijados por el dueño.
2. **Integración con Datos de Mercado (SIPSA / DANE):** Benchmarking de precios de referencia para Colombia.
3. **Menú Digital Público:** Portal web ligero y optimizado (`/menu/[restaurant-slug]`) para clientes finales del restaurante.
4. **Plataforma de Proveedores:** Acceso para que los distribuidores actualicen directamente sus catálogos y tarifas.

---

## 9. Registro de Progreso (Development Progress Log)

### 2026-11-04 — Módulo de Documentación Maestra (README)
- **Estado:** IMPLEMENTED
- **Cambios:** Creación del `README.md` integral como fuente única de verdad del proyecto. Documentación detallada del stack tecnológico real, arquitectura por capas, mecanismo multinquilino con aislamiento por esquemas, endpoints implementados, estado módulo por módulo, directrices de seguridad y roadmap.
- **Archivos:** `README.md`
- **Tests ejecutados:** Verificación estática con `npx tsc --noEmit` y `npm run lint` (ambos pasaron satisfactoriamente sin errores). Ejecución de `npm test` bloqueada en el entorno local debido a incompatibilidad de Node.js v18.19.1 con la distribución ESM de Vite/Vitest (`ERR_REQUIRE_ESM`).
- **Resultado:** TypeScript y ESLint exitosos (código 0). Pruebas unitarias pendientes de ejecución en entorno con Node.js compatible o configuración Vitest ajustada.
- **Trabajo restante:** Resolver la ejecución local de pruebas en el entorno de desarrollo y habilitar la base de datos de test para validar las migraciones y el aprovisionamiento de tenants.

### 2026-10-22 — UI de Autenticación y Dashboard
- **Estado:** IMPLEMENTED
- **Cambios:** Implementación de pantallas de Login, Registro, Dashboard principal, modal de aprovisionamiento de restaurante y selector interactivo de tenant conectado a `AuthContext`.
- **Archivos:** `src/app/(auth)/*`, `src/app/(dashboard)/*`, `src/features/auth/*`
- **Tests ejecutados:** `tests/unit/auth-client.test.ts`
- **Resultado:** Componentes de autenticación y gestión de estado frontend verificados.

### 2026-10-22 — Módulos de Proveedores, Cotizaciones y Compras
- **Estado:** IMPLEMENTED
- **Cambios:** Implementación de servicios, repositorios, mappers, endpoints de API v1 y triggers en PostgreSQL (`003_supplier_purchasing_lifecycle.sql`) para compras inmutables y cotizaciones de insumos.
- **Archivos:** `src/app/api/v1/purchases/*`, `src/app/api/v1/supplier-ingredients/*`, `src/server/features/purchases/*`, `src/server/features/suppliers/*`
- **Tests ejecutados:** `tests/unit/purchase-service.test.ts`, `tests/unit/purchasing-schemas.test.ts`
- **Resultado:** Reglas de validación, inmutabilidad y cálculo de totales verificadas en especificación y lógica de dominio.

---

## 10. Instrucciones Obligatorias para Agentes de IA (Instructions for AI Agents)

Cualquier agente de inteligencia artificial que trabaje en el repositorio de Ingredia debe cumplir obligatoriamente con el siguiente protocolo de actuación:

1. **Lectura Previa Obligatoria:** Leer este archivo `README.md` en su totalidad antes de efectuar cualquier modificación o propuesta de código.
2. **Inspección Factual del Código:** El código existente en el repositorio es la fuente primaria de verdad. Jamás asumir que una funcionalidad existe solo porque esté mencionada en el roadmap. Si un aspecto no puede comprobarse directamente, debe marcarse como `UNVERIFIED`.
3. **Mantenimiento del Contexto Persistente:** Considerar este documento como el contexto de memoria del proyecto. Si se implementa, refactoriza o elimina un componente, endpoint, modelo o flujo, el `README.md` **debe actualizarse en la misma sesión**.
4. **Registro de Pruebas Realmente Ejecutadas:** Registrar únicamente pruebas que hayan sido ejecutadas en el entorno con sus resultados verídicos. Nunca inventar un resultado exitoso de prueba.
5. **No Ejecución de Acciones Destructivas:** Jamás ejecutar migraciones destructivas ni comandos que alteren bases de datos remotas de producción o staging sin expresa orden humana.
6. **Preservación Histórica:** No eliminar ni sobrescribir las entradas anteriores del `Development Progress Log`. Agregar nuevas entradas al inicio o final de forma cronológica.
7. **Separación Estricta:** Mantener siempre delimitada la línea entre lo que está implementado (`IMPLEMENTED`), en progreso (`IN_PROGRESS`), pendiente (`PENDING`), no verificado (`UNVERIFIED`) y planificado a futuro (`PLANNED`).
