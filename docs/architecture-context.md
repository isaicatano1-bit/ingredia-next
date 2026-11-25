# CONTEXTO TÉCNICO Y ARQUITECTURA DEL SISTEMA — INGREDIA

> **Documento de Contexto Rápido para Agentes de IA y Desarrolladores.**  
> Este documento condensa toda la información estructural, esquemas, modelos, rutas, servicios y reglas de negocio del repositorio para obtener contexto inmediato sin necesidad de inspeccionar archivo por archivo.

---

## 1. Visión y Modelo de Negocio

- **Ingredia** es un SaaS B2B multinquilino (*multitenant*) para restaurantes (especializado en menús del día y almuerzos ejecutivos).
- **Problema central:** Falta de control en costos de recetas (escandallos), variación desapercibida en precios de proveedores, y fijación empírica o desfasada de precios de venta.
- **Reglas de Oro del Negocio:**
  1. **Inmutabilidad de compras:** Bajo ninguna circunstancia se sobrescriben los precios de compras históricas confirmadas cuando un proveedor actualiza sus cotizaciones.
  2. **No reemplazo silencioso:** Las recomendaciones de insumos más baratos jamás sustituyen automáticamente al proveedor de preferencia elegido por el restaurante.
  3. **Costeo responsable:** El costo de recetas no se calcula ni se publica hasta disponer de factores de conversión física formalizados y políticas cambiarias (evita emitir costos engañosos).

---

## 2. Stack Tecnológico

| Capa | Herramienta | Versión | Rol |
|---|---|---|---|
| **Framework** | Next.js (App Router) | `16.4.2` | Enrutamiento web, Server Components, Route Handlers `/api/v1`. |
| **Lenguaje** | TypeScript | `^5` | Tipado estricto (`strict: true`). |
| **Frontend UI** | React / React DOM | `19.3.0` | Renderizado UI. |
| **Estilos** | Tailwind CSS / Turbopack | `^4` | Estilos y temas claro/oscuro. |
| **Base de Datos** | PostgreSQL (Supabase) | 15+ | Motor relacional (`public` y esquemas `tenant_<uuid>`). |
| **ORM Compartido** | Prisma ORM | `^6.19.3` | Modelado y migraciones exclusivas de `public`. |
| **Driver Tenant** | `pg` (node-postgres) | `^8.23.1` | Conexiones parametrizadas y control de `search_path` dinámico. |
| **Validaciones** | Zod | `^4.6.7` | Validación de payloads de entrada en servidor y contratos. |
| **Auth / Cripto** | `jose` / `bcryptjs` | `jose ^6.2`, `bcryptjs 3.0` | JWT HS256 en cookies HttpOnly y contraseñas (coste 12). |
| **Testing** | Vitest | `^3.2.7` | Tests unitarios, seguridad e integración. |

---

## 3. Multitenencia y Seguridad de Datos

### 3.1 Separación de Esquemas en PostgreSQL
- **Esquema `public` (Global - Prisma):**
  - `users`: Cuentas de usuario globales (`id` UUID, `email`, `password_hash`).
  - `tenants`: Maestro de restaurantes (`id` UUID, `name`, `schema_name`).
  - `memberships`: Roles por restaurante (`OWNER`, `ADMIN`, `MEMBER`).
  - `idempotency_records`: Idempotencia con ámbito `(tenant_id, operation, key)`.
  - `tenant_provisioning_requests`: Idempotencia de creación de tenant por usuario.
  - `rate_limit_buckets`: Control de tasa compartido en base de datos.
  - `revoked_sessions`: Lista negra de JWTs revocados (`jti`).
- **Esquemas `tenant_<uuid_hex32>` (Privados por restaurante - `pg`):**
  - Tablas: `units`, `ingredients`, `suppliers`, `supplier_ingredients`, `recipes`, `recipe_ingredients`, `purchases`, `purchase_lines`, `menu_items`, `price_proposals`, `_tenant_migrations`.
  - Ninguna FK cruza entre tenants ni hacia `public`.

### 3.2 Patrón de Aislamiento (`withTenantClient`)
- El cliente envía `x-tenant-id` (UUID). El cliente **nunca** envía ni conoce el nombre del esquema SQL.
- `resolveTenant(request, requiredRoles)`: Valida la cookie JWT, comprueba la pertenencia en `public.memberships` y el rol (`OWNER`, `ADMIN`, etc.).
- Derivación server-side: `schemaForTenantId(uuid)` genera `tenant_` + 32 caracteres hexadecimales. Valida con regex estricta: `/^tenant_[a-f0-9]{32}$/`.
- Ejecución con `withTenantClient`:
  ```sql
  BEGIN;
  SET LOCAL search_path TO "tenant_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", public;
  -- consultas parametrizadas ($1, $2, ...)
  COMMIT; -- o ROLLBACK en caso de error
  ```

### 3.3 Políticas de Seguridad
- **Cookies:** HttpOnly, `SameSite=Lax`, `Secure` en producción (`__Host-ingredia_session`).
- **CSRF:** Todas las mutaciones (POST, PATCH, PUT, DELETE) exigen cabecera `Origin` coincidente con `APP_BASE_URL`.
- **Idempotencia:** Exigida en creación (`Idempotency-Key`). Usa `pg_advisory_xact_lock` y hash SHA-256 del cuerpo. Repite respuesta en 24h o da `409` si el cuerpo difiere.
- **Precisión Monetaria:** Precios e insumos en `NUMERIC(14, 4)`, PVP en `NUMERIC(14, 2)`. Prohibido el uso de `FLOAT`/`DOUBLE`.

---

## 4. Arquitectura Backend por Capas

Flujo estricto en `src/server`:
$$\text{Route Handler} \longrightarrow \text{Zod Schema / Auth} \longrightarrow \text{Service} \longrightarrow \text{Repository} \longrightarrow \text{Mapper}$$

| Capa | Ubicación | Responsabilidad |
|---|---|---|
| **Route Handler** | `src/app/api/v1/...` | HTTP request/response, `assertSameOrigin`, `resolveTenant`, `enforceRateLimit`. |
| **Zod Schema** | `src/server/features/.../schemas/` | Validación estricta de entradas. |
| **Service** | `src/server/features/.../*-service.ts` | Reglas de negocio, coordinación de transacciones, advisory locks. |
| **Repository** | `src/server/features/.../*-repository.ts` | Acceso a DB (`prisma` para global, `withTenantClient` con SQL para tenant). |
| **Mapper** | `src/server/features/.../*-mapper.ts` | Conversión de filas SQL crudas (`snake_case`) a DTOs de dominio (`camelCase`). |

---

## 5. Inventario de Endpoints y Módulos de la API (v1)

Todos los endpoints bajo `/api/v1` retornan respuestas estándar estructuradas con `{ data, meta }` o `{ error: { code, message, details } }`.

### 5.1 Autenticación y Cuentas (`/api/v1/auth`)
- `POST /register`: Crea usuario (`User`) con contraseña hasheada (bcrypt 12, max 72 bytes). Aplica rate limiting por IP y correo. Emite cookie HTTP-only con JWT inicial y envía token de verificación de email.
- `POST /login`: Valida credenciales contra `loginSchema` (cualquier contraseña no vacía). Rate limit dual (por IP y por combinación IP+email para mitigar DoS por bloqueo). Emite JWT en cookie HttpOnly y limpia tenant activo previo en el cliente.
- `POST /logout`: Revoca el `jti` de la sesión en `public.revoked_sessions` y limpia la cookie de sesión.
- `GET /me`: Retorna usuario actual, estado de verificación (`emailVerifiedAt`) y membresías activas. Aplica rotación deslizante (sliding session) renovando la cookie si restan menos de 30 minutos de vigencia.
- `POST /forgot-password`: Inicia recuperación de contraseña. Genera token criptográfico uniuso (hasheado SHA-256 en DB con validez de 1 hora) y despacha email vía `EmailService`. Respuesta genérica 200 siempre para evitar enumeración.
- `POST /reset-password`: Restablece la contraseña mediante token válido, actualiza el hash bcrypt, marca el token como consumido, actualiza `password_changed_at` e incrementa `session_version` para revocar todas las sesiones previas.
- `POST /verify-email`: Valida token uniuso de verificación de correo y actualiza `email_verified_at` en el usuario.
- `POST /resend-verification`: Reenvía correo de verificación con nuevo token seguro (rate limited por cuenta e IP).
- `POST /revoke-all-sessions`: Incrementa `session_version` del usuario autenticado, invalidando instantáneamente todos los JWT emitidos anteriormente.

### 5.2 Restaurantes (`/api/v1/tenants`)
- `GET /`: Lista membresías del usuario autenticado.
- `POST /`: Deshabilitado para aprovisionamiento directo; devuelve `410 APPROVAL_REQUIRED`.
- `POST /switch`: Valida y confirma la selección de tenant del usuario.

### 5.3 Administración global (`/api/v1/admin`, PLATFORM_ADMIN)
- `GET /overview`, `/users`, `/users/[id]`, `/tenants`, `/tenants/[id]`, `/tenant-requests`, `/tenant-requests/[id]`.
- `POST /tenant-requests/[id]/approve` y `/reject`: validan rol global persistido, origen, estado, provisioning reintentable y audit log.
- `POST /api/v1/tenant-requests` y `GET /api/v1/tenant-requests`: creación y consulta personal de solicitudes.

### 5.3 Unidades de Medida (`/api/v1/units`)
- `GET /`: Lista unidades del tenant (`page`, `limit`, filtro por `type`).
- `POST /`: Crea unidad (`name`, `abbreviation`, `measurementType`: `MASS`, `VOLUME`, `COUNT`, `OTHER`).
- `GET /[id]`: Detalle de unidad.
- `PATCH /[id]`: Edita nombre o abreviatura (el tipo es inmutable).
- `DELETE /[id]`: Elimina unidad (protegido por `RESTRICT` ante claves foráneas activas).

### 5.4 Insumos e Ingredientes (`/api/v1/ingredients`)
- `GET /`: Búsqueda y listado paginado (`search`, `page`, `limit`).
- `POST /`: Creación idempotente (`name`, `purchaseUnitId`).
- `GET /[id]`: Detalle del ingrediente.
- `PATCH /[id]`: Actualiza nombre o unidad de compra de referencia.
- `DELETE /[id]`: Borrado lógico (`archived_at`).

### 5.5 Proveedores (`/api/v1/suppliers`)
- `GET /`: Búsqueda y listado paginado (`search`, `page`, `limit`).
- `POST /`: Creación idempotente (`name`, `contactName`, `email`, `phone`).
- `GET /[id]`: Detalle de proveedor.
- `PATCH /[id]`: Modificación de datos de contacto.
- `DELETE /[id]`: Borrado lógico (`archived_at`).

### 5.6 Ofertas de Proveedor (`/api/v1/supplier-ingredients`)
- `GET /`: Listado con filtros opcionales (`supplierId`, `ingredientId`, `page`, `limit`).
- `POST /`: Crea oferta/cotización (`supplierId`, `ingredientId`, `purchaseUnitId`, `lastKnownUnitPrice`, `currencyCode`, `supplierProductCode`, `minimumOrderQuantity`, `leadTimeDays`).
- `GET /[id]`: Detalle de la oferta.
- `PATCH /[id]`: Actualiza precios cotizados o condiciones comerciales.
- `DELETE /[id]`: Elimina la relación/oferta.

### 5.7 Recetas, Escandallos y Costeo (`/api/v1/recipes`)
- `GET /`: Listado paginado y búsqueda de recetas.
- `POST /`: Creación atómica de receta con ingredientes (`name`, `description`, `yieldQuantity`, `yieldUnitId`, `ingredients: [{ ingredientId, quantity, unitId, preparationNote }]`).
- `GET /[id]`: Detalle completo con desglose de ingredientes.
- `PATCH /[id]`: Edita metadatos de la receta.
- `PUT /[id]`: Reemplazo atómico total de receta y líneas de ingredientes.
- `DELETE /[id]`: Borrado lógico (`archived_at`).
- `GET /[id]/cost`: **Cálculo de costeo dinámico de la receta.** Soporta políticas `SUPPLIER_OFFER` y `LATEST_CONFIRMED_PURCHASE`, conversión de unidades automática, desglose por ingrediente, costo por ración, precio sugerido por margen objetivo (`targetMargin`) y margen real efectivo (`sellingPrice`). Detalle en [`docs/recipe-costing.md`](recipe-costing.md).

### 5.8 Compras y Albaranes (`/api/v1/purchases`)
- `GET /`: Listado de compras (`status`: `DRAFT`, `CONFIRMED`, `CANCELLED`).
- `POST /`: Creación de borrador con líneas (`supplierId`, `purchaseDate`, `currencyCode`, `invoiceNumber`, `lines: [{ ingredientId, quantity, unitId, unitPrice }]`). Exige `Idempotency-Key`.
- `GET /[id]`: Detalle de compra y líneas (totales calculados en PostgreSQL con columnas generadas `line_total = quantity * unitPrice`).
- `PATCH /[id]`: Modifica cabecera o reemplaza líneas (solo permitido en `DRAFT`).
- `DELETE /[id]`: Elimina compra (solo permitido en `DRAFT`).
- `POST /[id]/confirm`: Confirma compra y fija `finalized_at`.
- **Protección SQL:** Triggers `enforce_purchase_lifecycle` y `enforce_purchase_line_draft` bloquean a nivel de motor cualquier alteración posterior a la confirmación.

---

## 6. Estado Factual de Implementación

| Módulo | Backend (API / DB) | Frontend (UI) | Tests | Estado General |
|---|---|---|---|---|
| **Fase 1: DB y Multitenencia** | Completo (`prisma` + `pg` + `withTenantClient`) | N/A (infraestructura) | Unitarios + Integración (PostgreSQL local) | `IMPLEMENTED` |
| **Autenticación** | Completo (`/api/v1/auth/*`) | Páginas `/login` y `/register` funcionales | Unitarios/Seguridad verificados | `IMPLEMENTED` |
| **Tenants** | Completo (`/api/v1/tenants/*`) | Selector y modal de creación en `/dashboard` | Unitarios + Integración verificados | `IMPLEMENTED` |
| **Unidades** | Completo (`/api/v1/units/*`) | Cliente API listo; sin vista UI | Tests de esquema Zod verificados | `IMPLEMENTED` (API) |
| **Ingredientes** | Completo (`/api/v1/ingredients/*`) | Cliente API listo; sin vista UI | Tests unitarios y de ruta verificados | `IMPLEMENTED` (API) |
| **Proveedores** | Completo (`/api/v1/suppliers/*`) | Cliente API listo; sin vista UI | Cubierto por esquemas verificados | `IMPLEMENTED` (API) |
| **Ofertas Prov.** | Completo (`/api/v1/supplier-ingredients/*`) | Cliente API listo; sin vista UI | Tests de esquemas verificados | `IMPLEMENTED` (API) |
| **Recetas** | Completo (`/api/v1/recipes/*`) | Cliente API listo; sin vista UI | Tipado y esquemas validados | `IMPLEMENTED` (API) |
| **Compras** | Completo (`/api/v1/purchases/*`) | Cliente API listo; sin vista UI | Tests de servicio y esquemas verificados | `IMPLEMENTED` (API) |
| **Costeo Recetas**| Completo (`/api/v1/recipes/[id]/cost`) | Sin vista UI | Tests de conversión, cálculo y servicio | `IMPLEMENTED` (API) |
| **Menú y PVP** | Tablas SQL en migración 002 | No implementado | Ninguno | `PLANNED` |
| **Módulo Proveedor (Seller) — DB** | Completo: 7 modelos Prisma globales + migración tenant 004 | No implementado | Schema validado + migración aplicada | `IMPLEMENTED` (DB) |
| **Módulo Proveedor (Seller) — API** | No implementado (siguiente fase) | No implementado | Ninguno | `PLANNED` |
| **SIPSA / DANE** | No implementado | No implementado | Ninguno | `PLANNED` |

---

## 7. Instrucciones para Agentes de IA

1. **Usa este documento como mapa mental:** No necesitas leer todos los archivos de `src/server` para saber qué tablas o endpoints existen.
2. **El código es la verdad primaria:** Si vas a modificar un módulo específico, lee solo los archivos involucrados en ese flujo (`schemas/`, `service.ts`, `repository.ts`, `route.ts`).
3. **No alteres migraciones existentes:** `prisma/migrations` y `prisma/tenant-migrations` aplicadas son inmutables.
4. **Respeta la separación por capas:** Nunca pongas lógica de base de datos en componentes React ni saltes la capa de servicio en los Route Handlers.
5. **Mantén actualizado este archivo:** Si agregas un endpoint, tabla o cambio arquitectónico, actualiza la fila correspondiente en este documento.

