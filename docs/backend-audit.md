# Auditoría del backend Ingredia

La [auditoría de lanzamiento del 27 de noviembre de 2026](restaurant-release-audit.md) contiene el inventario más reciente, con los 80 métodos de API y los cambios posteriores al módulo de restaurante. Los resultados siguientes conservan la línea base histórica.

## Auditoría de API y producción en EC2

El diagnóstico de la revisión `0d2a169` está en [el procedimiento de recuperación de EC2](ec2-production.md). La causa del 403 fue el origen público malformado de la copia activa. La instancia solo tenía Nginx en HTTP y PM2 servía otra ruta distinta del checkout de CI. La conexión verificada de producción es RDS PostgreSQL 18.3 y tiene `0001`–`0004`. Faltan `0005`–`0009` y no hay tenants aprovisionados. El Supabase local es un destino diferente y su certificado no pasó la verificación desde el equipo de desarrollo.

### Inventario de rutas

Todas las rutas tienen prefijo `/api/v1`. **Funcional** indica que se ejercitó el camino principal de esa ruta en pruebas locales, con la evidencia indicada. **Parcial** conserva el contrato revisado y describe el recorrido pendiente. **Bloqueado en EC2** aplica a registro e inicio de sesión por la configuración observada. Las rutas de sesión y negocio requieren el esquema posterior a `0004` y tampoco se declaran operativas en EC2. El liveness sí respondió.

El smoke test HTTPS sobre Nginx cubrió los 64 handlers en 40 archivos. Hay 25 rutas funcionales y 15 parciales en local. Los GET protegidos respondieron 401 sin sesión y las mutaciones respondieron 403 sin `Origin`. Se probaron también HTTP → HTTPS, rechazo de origen ajeno aunque se envíen cabeceras de proxy, y paso a la validación de registro con el origen permitido.

| Ruta | Métodos | Acceso | Estado local | Evidencia y límite |
| --- | --- | --- | --- | --- |
| `/admin/overview` | GET | Administrador global | Parcial | Protección por rol comprobada; resumen revisado en código. |
| `/admin/tenant-requests/:id/approve` | POST | Administrador global | Funcional | Aprobación y aprovisionamiento con SQL tenant; carrera y rechazo al usuario común cubiertos. |
| `/admin/tenant-requests/:id/reject` | POST | Administrador global | Funcional | Rechazo, motivo y auditoría en integración PostgreSQL. |
| `/admin/tenant-requests/:id` | GET | Administrador global | Parcial | Consulta, detalle e historial revisados; faltan casos de éxito dedicados. |
| `/admin/tenant-requests` | GET | Administrador global | Parcial | Validación de filtros, paginación y guard revisados. |
| `/admin/tenants/:id` | GET | Administrador global | Parcial | Detalle de tenant revisado; falta un caso HTTP autenticado dedicado. |
| `/admin/tenants` | GET | Administrador global | Parcial | Paginación, búsqueda y rol revisados. |
| `/admin/users/:id` | GET | Administrador global | Parcial | Detalle y selección de datos revisados; no expone hashes. |
| `/admin/users` | GET | Administrador global | Funcional | Búsqueda autenticada comprobada sobre PostgreSQL. |
| `/auth/forgot-password` | POST | Público, mismo origen | Parcial | Respuesta genérica y token en código y pruebas. Envío real de correo pendiente. |
| `/auth/login` | POST | Público, mismo origen | Funcional | Inicio normal y de administrador, cookie segura y compatibilidad de contraseña comprobados. |
| `/auth/logout` | POST | Mismo origen, sesión opcional | Funcional | Cierre y nuevo inicio en navegador. Revocación y errores cubiertos por pruebas. |
| `/auth/me` | GET | Sesión | Funcional | Sesión real, perfil y membresías detrás de Nginx. |
| `/auth/onboarding` | POST | Sesión | Funcional | Ambas opciones, propiedad del negocio e idempotencia con PostgreSQL. |
| `/auth/register` | POST | Público, mismo origen | Funcional | Alta, duplicados, persistencia y cookie detrás de Nginx. Correo real pendiente. |
| `/auth/resend-verification` | POST | Mismo origen, sesión o correo | Parcial | Validación y flujo revisados. Entrega a un proveedor real pendiente. |
| `/auth/reset-password` | POST | Token, mismo origen | Funcional | Consumo único concurrente y revocación de sesiones comprobados en PostgreSQL. |
| `/auth/revoke-all-sessions` | POST | Sesión | Funcional | Incremento de versión de sesión probado a nivel de ruta con Prisma simulado. |
| `/auth/verify-email` | POST | Token, mismo origen | Funcional | Validación de token probado y nuevo control de origen comprobado por Nginx. |
| `/health` | GET | Público | Funcional | Liveness 200 local y por Nginx en EC2. No comprueba PostgreSQL. |
| `/ingredients/:id` | GET, PATCH, DELETE | Lectura por miembro; escritura dueño/admin | Parcial | Separación entre dos tenants comprobada; las ramas de edición y archivo se revisaron en código. |
| `/ingredients` | GET, POST | Lectura por miembro; alta dueño/admin | Funcional | Alta transaccional con clave de idempotencia y listado con membresía real. |
| `/purchases/:id/confirm` | POST | Dueño/admin del restaurante | Funcional | Confirmación e inmutabilidad validadas sobre PostgreSQL. |
| `/purchases/:id` | GET, PATCH, DELETE | Lectura por miembro; escritura dueño/admin | Parcial | Rechazo de edición de confirmada probado; faltan casos HTTP de edición y borrado de borrador. |
| `/purchases` | GET, POST | Lectura por miembro; alta dueño/admin | Funcional | Alta, encabezado y líneas probados. Paginación y estados revisados. |
| `/recipes/:id/cost` | GET | Miembro del restaurante | Funcional | Costo desde compra confirmada validado por HTTP. Políticas y conversión cubiertas en pruebas. |
| `/recipes/:id` | GET, PATCH, PUT, DELETE | Lectura por miembro; escritura dueño/admin | Parcial | Detalle, edición de metadatos, reemplazo transaccional y archivo revisados en código. |
| `/recipes` | GET, POST | Lectura por miembro; alta dueño/admin | Funcional | Alta con ingredientes y unidades probada por Nginx. |
| `/seller/catalog/:id` | GET, PATCH, DELETE | Lectura por miembro; escritura dueño/admin vendedor | Funcional | Detalle, edición, historial, archivo y aislamiento comprobados en PostgreSQL y navegador. |
| `/seller/catalog/images/:id` | GET | Miembro vendedor | Funcional | Imagen WebP, autorización, tamaño y revocación al archivar comprobados. |
| `/seller/catalog` | GET, POST | Lectura por miembro; alta dueño/admin vendedor | Funcional | Paginación, alta con fotos e aislamiento probados en integración y navegador. |
| `/supplier-ingredients/:id` | GET, PATCH, DELETE | Lectura por miembro; escritura dueño/admin | Parcial | Edición de vínculo verificada en servicio. Ramas de detalle y DELETE revisadas. |
| `/supplier-ingredients` | GET, POST | Lectura por miembro; alta dueño/admin | Funcional | Alta HTTP y vínculo global válido o inválido comprobados. |
| `/suppliers/:id` | GET, PATCH, DELETE | Lectura por miembro; escritura dueño/admin | Parcial | Validación de edición de vínculo comprobada en servicio; detalle y archivo revisados. |
| `/suppliers` | GET, POST | Lectura por miembro; alta dueño/admin | Funcional | Alta HTTP con idempotencia; validación de UUID de proveedor global en integración. |
| `/tenant-requests` | POST, GET | Sesión, solicitudes propias | Funcional | Alta mediante formulario y API comprobada. GET filtra por usuario. |
| `/tenants` | GET, POST | Sesión | Parcial | GET devuelve membresías. POST legado se mantiene en 410 por migración a la cola de solicitudes. |
| `/tenants/switch` | POST | Sesión y membresía destino | Funcional | Dos restaurantes reales. Ahora el ID del cuerpo prevalece sobre la cabecera de selección anterior. |
| `/units/:id` | GET, PATCH, DELETE | Lectura por miembro; escritura dueño/admin | Parcial | Validación y restricciones referenciales revisadas. Edición y borrado no se ejercitaron en HTTP con sesión. |
| `/units` | GET, POST | Lectura por miembro; alta dueño/admin | Funcional | Alta HTTP verificada y consultas acotadas al esquema. |

### Cambios y validación

- **Origen.** El esquema ahora exige un origen HTTPS sin ruta, credenciales, query ni fragmento en producción. La comprobación de origen no se deriva de `Host` ni de `X-Forwarded-*`. El log de rechazo distingue ausencia y discrepancia de origen y registra comparaciones booleanas.
- **Configuración.** El workflow de EC2 es manual y apunta al checkout que ejecuta PM2. El perfil nuevo limita el listener a loopback. La plantilla Nginx termina TLS, sobrescribe las cabeceras de transporte y preserva el `Origin` original. El límite del proxy cubre el máximo del formulario de fotos.
- **Registro y sesión.** El alta de usuario y el token de verificación se escriben juntos. Se valida la configuración de sesión antes de persistir. Verificar correo aplica la misma regla de origen. La presencia de una cookie expirada deja de impedir que se abra el formulario de login.
- **Compatibilidad.** Se corrigió la selección de tenant cuando la cabecera conserva el ID anterior y se validaron los UUID de la sustitución de ofertas en costeo. Las tarjetas de restaurante sin interfaz propia ya no enlazan a un 404.
- **Base.** El adaptador pg reconoce la CA configurada para Prisma, verifica host y certificado y limita la espera de conexión. El pool descarta conexiones cuyo rollback falla. En la base local se aplicaron `0001`–`0009` y el diff con Prisma quedó vacío. Los tests verifican también los ledgers e integridad de `001`–`004` por tenant.
- **Build y logs.** Sin credenciales configuradas en una copia de la versión anterior se reprodujeron diez eventos. Los diez tenían digest `NEXT_PRERENDER_INTERRUPTED` al acceder a datos de petición durante el prerender. El adaptador vuelve a entregar esas señales a Next. El build corregido de Next 16.4.6 obtuvo cero eventos. Los errores reales tienen ID, grupo, método y código seguro del conector. Se omiten los mensajes crudos, URLs sensibles y credenciales.
- **Resultados.** ESLint, TypeScript, generación de Prisma y 119 pruebas pasaron. Con Chromium detrás de Nginx se verificaron registro, selección de espacio, CRUD de catálogo e inicio de sesión con cookie HTTPS. La prueba HTTP también levantó dos restaurantes, cambió de tenant, validó el aislamiento y calculó un costo real desde una compra confirmada. El servidor de producción se inspeccionó en modo lectura. La instalación y migración de la corrección en EC2 quedan para la ventana autorizada.

### Archivos modificados

<details>
<summary>Inventario del cambio local</summary>

- `.github/workflows/deploy.yml`
- `README.md`
- `deploy/nginx/ingredia.conf.example`
- `docs/backend-audit.md`
- `docs/ec2-production.md`
- `ecosystem.config.cjs`
- `package.json`
- `scripts/production.mjs`
- `src/app/(dashboard)/dashboard/page.tsx`
- `src/app/(dashboard)/layout.tsx`
- `src/app/api/v1/admin/overview/route.ts`
- `src/app/api/v1/admin/tenant-requests/[id]/approve/route.ts`
- `src/app/api/v1/admin/tenant-requests/[id]/reject/route.ts`
- `src/app/api/v1/admin/tenant-requests/[id]/route.ts`
- `src/app/api/v1/admin/tenant-requests/route.ts`
- `src/app/api/v1/admin/tenants/[id]/route.ts`
- `src/app/api/v1/admin/tenants/route.ts`
- `src/app/api/v1/admin/users/[id]/route.ts`
- `src/app/api/v1/admin/users/route.ts`
- `src/app/api/v1/auth/forgot-password/route.ts`
- `src/app/api/v1/auth/login/route.ts`
- `src/app/api/v1/auth/logout/route.ts`
- `src/app/api/v1/auth/me/route.ts`
- `src/app/api/v1/auth/onboarding/route.ts`
- `src/app/api/v1/auth/register/route.ts`
- `src/app/api/v1/auth/resend-verification/route.ts`
- `src/app/api/v1/auth/reset-password/route.ts`
- `src/app/api/v1/auth/revoke-all-sessions/route.ts`
- `src/app/api/v1/auth/verify-email/route.ts`
- `src/app/api/v1/ingredients/[id]/route.ts`
- `src/app/api/v1/ingredients/route.ts`
- `src/app/api/v1/purchases/[id]/confirm/route.ts`
- `src/app/api/v1/purchases/[id]/route.ts`
- `src/app/api/v1/purchases/route.ts`
- `src/app/api/v1/recipes/[id]/cost/route.ts`
- `src/app/api/v1/recipes/[id]/route.ts`
- `src/app/api/v1/recipes/route.ts`
- `src/app/api/v1/seller/catalog/[id]/route.ts`
- `src/app/api/v1/seller/catalog/images/[id]/route.ts`
- `src/app/api/v1/seller/catalog/route.ts`
- `src/app/api/v1/supplier-ingredients/[id]/route.ts`
- `src/app/api/v1/supplier-ingredients/route.ts`
- `src/app/api/v1/suppliers/[id]/route.ts`
- `src/app/api/v1/suppliers/route.ts`
- `src/app/api/v1/tenant-requests/route.ts`
- `src/app/api/v1/tenants/route.ts`
- `src/app/api/v1/tenants/switch/route.ts`
- `src/app/api/v1/units/[id]/route.ts`
- `src/app/api/v1/units/route.ts`
- `src/lib/app-origin.mjs`
- `src/proxy.ts`
- `src/server/api/responses/json.ts`
- `src/server/auth/auth-service.ts`
- `src/server/auth/session.ts`
- `src/server/config/env.ts`
- `src/server/database/pg-connection.mjs`
- `src/server/database/tenant-pool.ts`
- `src/server/database/tenant-provisioning.ts`
- `src/server/security/client-ip.ts`
- `src/server/security/rate-limit.ts`
- `tests/security/auth-endpoints.test.ts`
- `tests/security/ingredient-route.test.ts`
- `tests/security/production-origin.test.ts`
- `tests/unit/pg-connection.test.ts`
- `tests/unit/proxy.test.ts`

</details>

## Stabilization review — 26 November 2026

### Estado y correcciones

La base global conserva Prisma y cada restaurante conserva sus tablas SQL en un esquema propio. La [auditoría de base de datos](database.md#stabilization-audit) incluye el inventario de entidades, el ERD, el soporte por módulo y las relaciones que faltan para los flujos planificados.

| Hallazgo | Corrección |
| --- | --- |
| Tres pruebas de autenticación bloqueadas por el límite anterior de 15 caracteres | Registro, seed y reset comparten un mínimo de 12 caracteres Unicode y un máximo de 72 bytes UTF-8. El login permite contraseñas históricas más cortas y aplica el máximo de bcrypt. |
| Dos usos concurrentes de un token podían cambiar la contraseña dos veces | El consumo verifica que el token siga vigente y sin usar dentro de la transacción que cambia el hash y revoca sesiones. |
| La búsqueda de usuarios o restaurantes trataba cualquier texto como UUID | Se aplica el filtro por UUID solo cuando el dato es válido. |
| Dos aprobaciones podían registrar dos decisiones de auditoría | El cambio condicional de estado y el evento de auditoría ocurren en la misma transacción. |
| El listado y la consulta individual de ingredientes enviaban SQL sin `SELECT` | Las consultas se corrigieron y el test ahora verifica acceso al listado usando una membresía real. |
| Los campos de migración 004 carecían de validación en la aplicación | Se validan el perfil, la pertenencia del artículo al proveedor, su estado y la dimensión. La desvinculación y los cambios de dimensión preservan la coherencia de las referencias existentes. |
| Una receta podía dejar de contar un ingrediente archivado | El costeo conserva todos los componentes de la receta y usa un desempate estable para el último precio confirmado. |
| El catálogo de vendedores solo cubría altas y listado | Se agregaron detalle, edición y archivado. Las actualizaciones conservan el historial de precios y las fotos se reemplazan en una sola transacción. |
| Nombres de restricciones e índices divergían entre Prisma y SQL | Se mapearon los nombres existentes. `0009_catalog_lookup` aporta el índice de paginación del catálogo. |
| La plantilla incluía una conexión no local y producción podía mostrar enlaces de autenticación en logs | La plantilla usa el PostgreSQL local de Docker. En producción se requiere un transporte Resend configurado y el origen canónico controla los enlaces. |

### Seguridad y entrega

- Las operaciones de administrador verifican el rol persistido en PostgreSQL. El rol global, la membresía de restaurante y la membresía de proveedor son autorizaciones distintas. Las pruebas cubren solicitudes de un usuario ordinario, dos aprobaciones concurrentes y acceso HTTP a un restaurante con y sin membresía.
- El catálogo valida origen y sesión en las mutaciones y limita los permisos de escritura a dueño y administrador del proveedor. Las fotos se limitan a tres archivos de 2 MiB, se validan por su contenido, se recodifican a WebP y se sirven con autorización privada y `nosniff`.
- Next.js 16.4.5 incorporó los parches publicados en noviembre. Next.js 16.4.6 es la release estable consultada e incluye esos cambios. La actualización de `next`, `@next/env` y `eslint-config-next` está en el commit local `0cc538a` de `security/next-16.4.6`. Se compiló la actualización aislada y también una copia con los cambios de negocio. [Publicación de seguridad](https://nextjs.org/blog/november-2026-security-release) · [Next.js 16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- `npm audit --omit=dev` en el worktree de seguridad reportó cuatro alertas altas asociadas a la cadena de herramientas de Prisma. La corrección propuesta por npm requiere una versión mayor de Prisma y queda para una actualización independiente. [Aviso de deepmerge-ts](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) · [Aviso de Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- Revisar la credencial de la antigua plantilla y rotarla si llegó a usarse. El historial de Git debe tratarse como una posible exposición. Verificar el transporte de correo y los permisos de los roles de PostgreSQL en el entorno destino.
- Las migraciones se ejecutaron en PostgreSQL local efímero. Sigue pendiente inspeccionar el estado de migraciones del entorno destino en un despliegue autorizado. El flujo de despliegue por SSH debe coordinar las migraciones antes de habilitar la compilación nueva.

### Validación y límites

La ejecución completa con PostgreSQL 18 dejó 108 pruebas aprobadas en 20 archivos. Incluye la política de contraseñas, el seed y su repetición, la búsqueda de usuarios, rechazo y aprobación, concurrencia, membresía, actualización de restaurante existente, aislamiento, FK, compras inmutables, referencias globales inválidas, CRUD de catálogo, histórico y fotos. La instalación desde cero y la actualización de `0007` a `0009` terminaron con Prisma sin diferencias y con las cuentas antiguas clasificadas por sus membresías o solicitudes. Pasaron generación de Prisma, TypeScript y ESLint. El build de Next.js 16.4.2 pasó tras reintentar por el aviso del CLI. El build integrado con 16.4.6 pasó y se probó en navegador el acceso de administrador, las dos opciones de registro y crear, editar y archivar un producto. La imagen Docker integrada también se construyó localmente con Node 22. CI inicia un PostgreSQL desechable y ejecuta las integraciones con las migraciones aplicadas.

Los flujos web de menú, publicación y propuesta de venta, descubrimiento de vendedores, comparación de precios globales, disponibilidad y relaciones comerciales requieren APIs y pantallas. La [matriz de soporte](database.md#support-matrix) distingue qué partes ya están modeladas. También quedan por medir las consultas de listados en carga real y definir cómo reconciliar enlaces durante importaciones SQL o purgas administrativas.

### Inventario para revisión de Git

Los cambios de negocio permanecen locales en `main`. El commit de seguridad separado contiene solo `package.json` y `package-lock.json`. Para el commit de estabilización, incluir los archivos de código, migración, pruebas, documentación y configuración enumerados aquí tras revisar el diff. Las variables locales, credenciales, certificados, fotos y artefactos de build quedan fuera del commit.

<details>
<summary>Archivos nuevos o modificados en main</summary>

- `.env.example`
- `.github/workflows/ci.yml`
- `Dockerfile`
- `README.md`
- `docs/admin.md`
- `docs/architecture.md`
- `docs/authentication.md`
- `docs/backend-audit.md`
- `docs/database.md`
- `docs/multitenancy.md`
- `docs/supplier.md`
- `package-lock.json`
- `package.json`
- `prisma/migrations/0008_seller_onboarding/migration.sql`
- `prisma/migrations/0009_catalog_lookup/migration.sql`
- `prisma/schema.prisma`
- `prisma/seed.mjs`
- `src/app/(auth)/login/page.tsx`
- `src/app/(auth)/register/page.tsx`
- `src/app/(auth)/reset-password/page.tsx`
- `src/app/(dashboard)/dashboard/page.tsx`
- `src/app/(dashboard)/layout.tsx`
- `src/app/api/v1/admin/tenant-requests/[id]/approve/route.ts`
- `src/app/api/v1/auth/me/route.ts`
- `src/app/api/v1/auth/onboarding/route.ts`
- `src/app/api/v1/seller/catalog/[id]/route.ts`
- `src/app/api/v1/seller/catalog/images/[id]/route.ts`
- `src/app/api/v1/seller/catalog/route.ts`
- `src/app/bienvenida/page.tsx`
- `src/app/vendedor/page.tsx`
- `src/features/auth/components/account-onboarding.tsx`
- `src/features/auth/context/auth-context.tsx`
- `src/features/auth/services/auth-api.ts`
- `src/features/auth/workspace-path.ts`
- `src/features/sellers/catalog-config.ts`
- `src/features/sellers/catalog-types.ts`
- `src/features/sellers/product-form.tsx`
- `src/features/sellers/seller-portal.tsx`
- `src/features/suppliers/types/supplier-ingredient.ts`
- `src/features/suppliers/types/supplier.ts`
- `src/lib/api-client.ts`
- `src/lib/password-policy.mjs`
- `src/proxy.ts`
- `src/server/api/responses/json.ts`
- `src/server/auth/auth-service.ts`
- `src/server/auth/authorization.ts`
- `src/server/auth/schemas/auth.ts`
- `src/server/email/email-service.ts`
- `src/server/features/admin/admin-service.ts`
- `src/server/features/ingredients/ingredient-repository.ts`
- `src/server/features/ingredients/ingredient-service.ts`
- `src/server/features/recipes/costing/recipe-costing-repository.ts`
- `src/server/features/recipes/recipe-repository.ts`
- `src/server/features/sellers/catalog-mapper.ts`
- `src/server/features/sellers/catalog-repository.ts`
- `src/server/features/sellers/catalog-service.ts`
- `src/server/features/sellers/catalog-upload.ts`
- `src/server/features/suppliers/schemas/supplier-ingredient.ts`
- `src/server/features/suppliers/schemas/supplier.ts`
- `src/server/features/suppliers/supplier-ingredient-mapper.ts`
- `src/server/features/suppliers/supplier-ingredient-repository.ts`
- `src/server/features/suppliers/supplier-ingredient-service.ts`
- `src/server/features/suppliers/supplier-ingredient-types.ts`
- `src/server/features/suppliers/supplier-mapper.ts`
- `src/server/features/suppliers/supplier-repository.ts`
- `src/server/features/suppliers/supplier-service.ts`
- `src/server/features/suppliers/supplier-types.ts`
- `tests/integration/admin-and-integrity.test.ts`
- `tests/integration/seller-catalog.test.ts`
- `tests/security/auth-endpoints.test.ts`
- `tests/unit/admin-service.test.ts`

</details>

## Auditoría histórica del 22 de octubre de 2026

## Estado factual

| Área | Estado | Evidencia y límite |
| --- | --- | --- |
| Registro y login | Implementado pero no probado de extremo a extremo | `src/app/api/v1/auth/{register,login}/route.ts`, `src/server/auth/auth-service.ts`. Normaliza email, bcrypt work factor 12 y respuesta de login genérica; no hay test de rutas con Prisma real. |
| Hash/verify de contraseña | Implementado y verificado | `src/server/security/password.ts`; `tests/unit/password.test.ts` comprueba hash y comparación correcta/incorrecta. |
| Firma, claims y caducidad JWT | Implementado y verificado a nivel unitario | `src/server/auth/session.ts`; `tests/security/session.test.ts` verifica issuer, audience, subject, jti y expiry. |
| Cookie y logout | Implementado; verificación de persistencia pendiente | Cookie HttpOnly, SameSite=Lax, Secure en producción y atributos coincidentes al borrar. Logout registra `jti` revocado y el lector lo rechaza. Test con Prisma simulado; falta comprobar la tabla en PostgreSQL. |
| CSRF / origen | Parcialmente implementado | Las escrituras requieren `Origin`; en producción `APP_BASE_URL` y HTTPS se comprueban al usar auth/origen. El fallback local compara contra el origin de la solicitud. Falta test de rutas para origen permitido/rechazado y revisar los proxies usados en despliegue. |
| Tenant resolver, membresía y roles | Implementado pero no probado con DB | `src/server/auth/authorization.ts`; las rutas tenant usan `resolveTenant` y los roles OWNER/ADMIN se exigen para escrituras. No existe prueba de API con un usuario real y dos tenants. |
| Cambio de tenant | Parcialmente implementado | `src/app/api/v1/tenants/switch/route.ts` valida membership y devuelve la selección. No cambia estado de sesión; el cliente debe enviar `x-tenant-id` en cada llamada. |
| Nombre de esquema / SQL tenant | Implementado y verificado en lógica pura | `src/server/tenancy/tenant-context.ts`, `src/server/database/tenant-pool.ts`; nombre derivado del UUID, regex estricta, comillas y `SET LOCAL` dentro de transacción. `tests/unit/tenant-context.test.ts` pasa. No se probó el aislamiento desde el runtime contra PostgreSQL. |
| Modelos globales / Prisma | Implementados y verificados estáticamente | `prisma/schema.prisma`; `npx prisma validate` y `npx prisma generate` pasaron con Prisma 6.19.3. |
| Historial global de migraciones | Implementado; estado remoto bloqueado | `prisma/migrations/0001_global` a `0004_revoked_sessions`. `npx prisma migrate status` alcanzó el pooler Supabase pero el motor devolvió `Schema engine error` sin detalle; no se afirma que 0003 o 0004 estén aplicadas. |
| SQL por tenant / constraints | Implementado, parte probado | `prisma/tenant-migrations/001_ingredients.sql` y `002_restaurant_domain.sql` definen unidades, ingredientes, proveedores, compras, recetas, menú y propuestas, con checks, FKs, índices y `RESTRICT`. Los tests de migración/constraint existen pero los 4 casos se omitieron al faltar DB de pruebas. |
| Provisioning y migraciones tenant futuras | Implementado; DB no disponible | `src/server/database/tenant-provisioning.ts` crea tenant/membership/esquema y aplica migraciones con checksum y advisory lock en una transacción. Tests cubren retry/concurrencia, migración futura e aislamiento en código, pero no se ejecutaron en esta sesión. |
| Unidades | Implementado; requiere prueba DB | `src/app/api/v1/units/` y `src/server/features/units/unit-repository.ts` permiten listar, crear, editar nombre/abreviatura y borrar sujeto a FK restrict. Test de schema pasa. Los tipos de medida son inmutables desde PATCH para no reinterpretar historial. |
| Ingredientes | Implementado pero no probado con DB | `src/app/api/v1/ingredients/` ofrece GET/POST/PATCH/DELETE (archivado), búsqueda, paginación, referencia a unidad tenant-local e idempotencia en POST. Solo se probó rechazo de una petición anónima; sin CRUD/aislamiento con DB. |
| Proveedores | Implementado pero no probado con DB | `src/app/api/v1/suppliers/` tiene CRUD y archivado, pero no endpoints para `supplier_ingredients` ni validación de duplicados de esa relación. |
| Recetas | Parcialmente implementado | `src/app/api/v1/recipes/` tiene CRUD, `PUT` reemplaza ingredientes transaccionalmente y valida referencias/cantidades. No valida compatibilidad física/conversión de unidades, no implementa costing y no tiene idempotencia en creación. |
| Compras y líneas | Faltante en API | Tablas `purchases` y `purchase_lines` existen en SQL con precios históricos y restricciones, pero no hay Route Handlers ni servicios. |
| Menú y propuestas de precio | Faltante en API | `menu_items` y `price_proposals` existen en SQL; faltan endpoints y reglas de autorización/estado. |
| Idempotencia | Implementada; DB pendiente | Ingredientes y proveedores guardan hash, status y body en transacción y serializan por advisory lock. Provisioning usa tabla owner/key. Concurrencia de estas rutas no tiene test ejecutado. |
| Rate limit | Implementado; migración pendiente de confirmación | `src/server/security/rate-limit.ts` usa ventanas fijas en PostgreSQL compartido y responde 429 con `Retry-After`. `0003_rate_limits` crea la tabla; sin `migrate status` exitoso no se sabe si existe en Supabase. |
| Errores y logging | Parcialmente implementado | `src/server/api/responses/json.ts` oculta errores inesperados y genera request ID; mapea errores Prisma/PostgreSQL comunes. El log contiene ID/evento, pero no hay integración de observabilidad ni tests de mapeos. |
| Variables y secretos | Parcialmente implementado | `src/server/config/env.ts` valida forma; JWT_SECRET se exige al usar sesión y producción exige APP_BASE_URL HTTPS. Faltan pruebas de configuración de producción y rotación/gestión de secretos del despliegue. No encontré usos `NEXT_PUBLIC_*` de secretos en las rutas inspeccionadas. |
| TypeScript y ESLint | Implementado y verificado | `npx tsc --noEmit` y `npm run lint` terminaron con código 0. |
| Tests | Parcialmente implementados | `npm test`: 21 pasaron y 4 de integración PostgreSQL se omitieron. Falta cobertura para rutas auth exitosas, roles, aislamiento por repositorio, FK desde endpoints, idempotencia concurrente y límites 429. |
| Build de producción | Bloqueado por red del entorno | `npm run build` falla porque `next/font/google` no consigue descargar Geist/Geist Mono de `fonts.googleapis.com`, no por un error reportado de TypeScript. |
| Docker y CI | Parcialmente implementados | Existen `Dockerfile`, `docker-compose.yml` y `.github/workflows/ci.yml`. Docker build llama a `next build`; CI no arranca PostgreSQL, no aplica migraciones ni corre integración. La build CI también depende de Google Fonts. |
| Documentación | Parcialmente implementada | README y docs cubren auth, multitenancy, migraciones y rate limit; `docs/architecture.md` aún conserva texto obsoleto que dice que ingredientes rechaza escrituras. Falta OpenAPI y despliegue de migraciones por tenant automatizado con control operativo. |

## Próximas prioridades

1. **Seguridad y aislamiento:** desplegar y verificar 0003/0004 en staging; ejecutar tests auth y autorización con DB aislada; confirmar que el runtime usa un rol PostgreSQL sin permisos globales innecesarios. Probar CSRF detrás del proxy real.
2. **Base y provisioning:** ejecutar migraciones en DB de prueba, verificar status y repetir provisioning/concurrencia. Añadir prueba de revocación JWT en PostgreSQL y validar recuperación operativa de errores.
3. **Completar módulos:** implementar SupplierIngredient, Purchase/PurchaseLine, MenuItem y PriceProposal. Definir conversiones y política de costing antes de publicar costos.
4. **Confiabilidad:** probar 429/Retry-After e idempotencia concurrente de rutas. Añadir límites/filtros de paginación y transacciones donde correspondan.
5. **Entrega:** self-host de fuentes o eliminar dependencia de red del build; actualizar arquitectura/OpenAPI y ampliar CI para migraciones y PostgreSQL efímero. Revisar alertas de vulnerabilidad del árbol npm antes de desplegar.

## Comandos ejecutados en la auditoría

- Correctos: `npx prisma format`, `npx prisma generate`, `npx prisma validate`, `npx tsc --noEmit`, `npm run lint`, `npm test`.
- `npm test`: 21 passed, 4 skipped.
- Bloqueado: `npx prisma migrate status` (error del motor contra el pooler Supabase, sin detalle); no se aplicó ninguna migración.
- Bloqueado: `npm run build` (descarga de Google Fonts no disponible).
