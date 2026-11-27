# Auditoría de lanzamiento de Ingredia

**27 de noviembre de 2026.** La verificación usó PostgreSQL 18 local desechable, Node 22.23.5 y una copia de lanzamiento con Next.js 16.4.6. Incluyó Chromium, Nginx con HTTPS y PM2 en loopback. El estado de EC2 y RDS procede de la inspección histórica documentada. No se contactó ni modificó la infraestructura de producción durante esta auditoría. [Procedimiento de EC2 y rollback](ec2-production.md)

## Prioridades

| Prioridad | Estado | Hallazgo y alcance |
|---|---|---|
| P0 | Bloqueo para el estado de EC2 observado | El checkout histórico tenía un origen inválido, Nginx servía por HTTP, PM2 usaba otra ruta y RDS registraba solo migraciones globales 0001–0004. Confirmar el estado actual y preparar HTTPS, secretos, CA y esquema antes del lanzamiento. |
| P0 | Resuelto en cambio aislado, pendiente de integrar al release | El commit `0cc538a` de `security/next-16.4.6` actualiza `next`, `@next/env` y `eslint-config-next`. El audit del registro y el build combinado confirmaron ausencia de hallazgos de Next.js para ese lockfile. El checkout de aplicación conserva el pin original para revisión separada. |
| P1 | Corregido y verificado | El despliegue podía reiniciar la app con 005 pendiente. El workflow ahora verifica el ledger global y todos los ledgers tenant antes del build y reinicio. El chequeo de producción prueba pg, Prisma, esquema de login y permisos de ejecución. |
| P1 | Corregido y verificado | Al agregar una línea de catálogo a un borrador, se podía reutilizar el precio y contenido de otra línea del mismo producto. El PATCH identifica las líneas conservadas por `lineId` y usa `lineId: null` para una línea nueva. La aplicación conserva el UUID y el snapshot de las líneas retenidas. |
| P1 | Corregido y verificado | PostgreSQL aceptaba la confirmación de una compra vacía, el alta directa en estado final y valores `NaN` en cantidades y precios. La migración 006 protege las escrituras nuevas y conserva los datos existentes. |
| P1 | Corregido y verificado | La renovación JWT cambiaba el identificador de revocación. Ahora lo mantiene y el logout bloquea todos los tokens renovados de esa sesión. Las respuestas de API usan `no-store` y la plantilla Nginx evita registrar consultas y referers con enlaces de recuperación. |
| P1 | Parcial | Los roles distintos de base requieren configurar permisos de ejecución al aprovisionar cada esquema. El chequeo detecta permisos u objetos faltantes. Los roles de EC2 deben verificarse durante el preflight autorizado. |
| P1 | Parcial | El workflow sigue actualizando el checkout activo en el mismo directorio. Un fallo de instalación o build puede dejar archivos del release nuevo aunque aún no haya reinicio. El procedimiento manual usa ventana de mantenimiento con parada y recuperación por SHA. |
| P2 | Parcial | El costeo de lectura usa una vista consistente de PostgreSQL. Los guardados de snapshot protegen la edición concurrente de la receta con un lock, pero usan sentencias READ COMMITTED para reglas y precios. Someter la publicación a pruebas de carga y consistencia temporal antes de prometer un instante exacto para todas las fuentes. |
| P2 | Parcial | Las listas de compras y recetas consultan detalles por fila. Los selectores de la interfaz cargan todas las páginas de unidades, recetas u ofertas. La búsqueda global por texto puede escanear el catálogo. La revisión de índices y los fixtures locales no miden volumen de producción. |
| P2 | Parcial | Hay clientes HTTP de dominio con contratos duplicados por pantallas que hacen llamadas directas al cliente genérico. También coexisten varios envoltorios de idempotencia para creaciones. Conviene consolidarlos cuando se modifiquen esos contratos. |
| P2 | Pendiente | El audit completo aún registra avisos en las cadenas de Prisma, Vitest y ESLint. Vitest se ejecuta localmente en modo de prueba y el repositorio no habilita su servidor API. Resolver los saltos de versión del toolchain por separado. |

[Release de Next.js 16.4.5 con los parches](https://github.com/vercel/next.js/releases/tag/v16.4.5) · [Release verificado de Next.js 16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)

## Diagnóstico del HTTP 500 de login

Se verificaron tres causas independientes con fixtures locales.

1. Una solicitud con origen ajeno se rechaza con 403 antes de leer la base. La inspección histórica reprodujo este caso con el origen EC2 malformado. La aplicación actual responde 503 `SECURITY_CONFIGURATION_ERROR` si el origen HTTPS o el secreto de sesión son inválidos.
2. Sin una CA reconocida, node-postgres no establece la conexión TLS usada por el rate limiter, incluso antes de que Prisma busque la cuenta. El chequeo reprodujo `UNABLE_TO_VERIFY_LEAF_SIGNATURE` y pasó al configurar la CA.
3. Con un origen válido, conexión TLS verificada y solo migraciones globales 0001–0004, una solicitud de login llegó a Prisma y falló con `P2022`, porque faltaban columnas de 0005. El mapeo anterior respondía 500 para ese código. Ahora responde 503 `DEPENDENCY_UNAVAILABLE` y registra `database_schema_unavailable`, grupo `auth` e ID de solicitud. Un login válido con el esquema actualizado emitió la cookie HTTPS.

La falta de columnas reproduce una causa compatible con el 500 reportado. Sin el log de esa solicitud en EC2 no se puede atribuir el incidente original a una sola causa. `GET /api/v1/health` solo comprueba que Next atiende solicitudes. Para preparación real usa los checks del runbook y un login autorizado. [Variables, recuperación y pruebas de EC2](ec2-production.md)

## Datos, integridad y migraciones

Comparar los nueve SQL globales aplicados en una base vacía con `prisma/schema.prisma` mediante `prisma migrate diff --exit-code` produjo un diff vacío. La inspección de `pg_catalog` confirmó 19 tablas públicas de dominio y 12 tenant por restaurante, además de un ledger en cada esquema. En la base local el inventario físico, con ledgers, tenía 66 índices públicos y 41 por tenant. PostgreSQL registró 22 claves foráneas públicas y 19 de restaurante. Se revisaron las restricciones de unicidad, checks, triggers y el alcance del esquema por separado del diff de Prisma. Las referencias de auditoría, revisión y cambio de precio a usuarios carecen de índices líderes en las columnas de esas FKs. En tenant, el índice parcial de unidad de consumo excluye NULL y `menu_items` tiene índice por receta. Esos casos son candidatos a medición en borrado o mantenimiento, sin evidencia de un problema de rendimiento en las consultas verificadas.

| Datos | Relaciones y validaciones revisadas |
|---|---|
| Usuarios, tenants y membresías | Membresías y solicitudes acotadas a usuario, IDs de esquemas derivados del UUID, roles y referencias de auditoría. Los tokens de recuperación y verificación se guardan por hash; los identificadores revocados y buckets tienen índices de retención. |
| Aprovisionamiento e idempotencia | Una clave de reintento se limita a propietario o restaurante y operación. Bloqueo transaccional y devolución de la respuesta guardada. Los checksums verifican el prefijo de migraciones, versiones desconocidas y saltos en el ledger. |
| Proveedores y catálogo global | Membresía de vendedor, SKU único por proveedor, una fila de precio y disponibilidad por producto, historial separado y posiciones de imagen únicas. Índices por proveedor y estado de archivo. |
| Proveedores y ofertas privadas | Una oferta por proveedor e ingrediente, código de producto único por proveedor e índices de unión. Los enlaces globales son UUID verificados en la aplicación. Un borrado físico privilegiado de productos debe reconciliar enlaces. |
| Unidades e ingredientes | FKs de compra, consumo y reglas. La clave `(ingredient_id,unit_id)` identifica la conversión. El costeador rechaza conversiones sin factor compatible y unidades en uso no pueden cambiar de escala. |
| Compras y líneas | FK a proveedor, ingrediente y unidad. El total almacenado usa PostgreSQL `NUMERIC(18,4)`. Confirmación bajo lock y triggers de inmutabilidad. 005 conserva el tamaño y la identidad de cada presentación. 006 exige compra nueva en borrador, líneas antes de confirmar y cantidades y precios finitos en nuevos escritos. |
| Recetas, menú y snapshots | Líneas bajo la receta, porciones y rendimiento separados, menús con FKs a receta y a snapshot de esa misma receta, snapshots inmutables e índice por fecha. `price_proposals` permanece en el esquema sin un flujo de producto separado. |
| Límites de base | El rol de aplicación PostgreSQL atiende a varios tenants. El aislamiento se aplica con sesión, membresía verificada y `SET LOCAL search_path`. La base no aísla por usuario final con RLS. El proveedor solo consulta sus datos del catálogo o los de un restaurante en el que tiene una membresía válida. |

El caso de upgrade cargó 001–004 y creó harina, una compra confirmada de `3.1250 × 2.3759 USD`, una receta y un menú publicado. La actualización preservó la compra y su total `7.4247`, dejó `catalog_snapshot` y `portion_count` en NULL y mantuvo publicado el registro legado. Se verificaron además un tenant nuevo, dos migraciones concurrentes del mismo tenant, chequeo sin escritura, rechazo de huecos del ledger y ausencia de propagación entre esquemas. Las restricciones finitas de 006 se agregan con `NOT VALID`. El motor las aplica a nuevas escrituras y conserva las filas históricas hasta una revisión explícita.

## Inventario API y frontend

Prefijo `/api/v1`. Se ejercitaron los **80 métodos declarados en 51 rutas** tanto en Vitest como por HTTP a través de Nginx y el build de producción. El control común cubrió 35 lecturas privadas sin sesión, 44 escrituras sin origen permitido y el liveness público. La tabla distingue qué caminos exitosos tienen recorrido de navegador o integración y qué funciones están limitadas a la API.

| Rutas | Integración y resultado |
|---|---|
| `GET /health` | Funcional como liveness. Nginx 200 y redirect HTTP 308 verificados. |
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/register` | Conectadas a login, registro y sesión de frontend. Inicios de vendedor y dueño, cookie segura y preflight comprobados. El logout y la renovación se prueban en unidad. |
| `POST /auth/onboarding`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/verify-email`, `POST /auth/resend-verification`, `POST /auth/revoke-all-sessions` | Onboarding y pantallas de recuperación/verificación conectados. Revocación masiva solo API. Flujo y tokens comprobados por pruebas; entrega real con Resend pendiente. |
| `GET /admin/overview`, `GET /admin/users`, `GET /admin/users/:id`, `GET /admin/tenants`, `GET /admin/tenants/:id` | Consola conectada a listados y detalles, acceso por rol global. Login admin y consulta de usuarios ejercitados; falta cobertura dedicada de éxito HTTP para cada detalle. |
| `GET /admin/tenant-requests`, `GET /admin/tenant-requests/:id`, `POST /admin/tenant-requests/:id/approve`, `POST /admin/tenant-requests/:id/reject` | Consola conectada a la cola. Aprobación concurrente, rechazo, auditoría y aprovisionamiento probados en PostgreSQL. |
| `GET/POST /tenant-requests`, `GET/POST /tenants`, `POST /tenants/switch` | Solicitar restaurante y cambio de espacio conectados. El POST legado de `/tenants` responde 410 y remite a la cola de aprobación. |
| `GET/POST /seller/catalog`, `GET/PATCH/DELETE /seller/catalog/:id`, `GET /seller/catalog/images/:id` | Catálogo conectado. Carga de foto, precio, edición, archivo, historial y pertenencia comprobados con pruebas o navegador. La pantalla controla el estado de disponibilidad, no la cantidad de inventario. |
| `GET /dashboard`, `GET /marketplace/suppliers`, `GET /marketplace/products`, `GET /marketplace/products/:id`, `GET /marketplace/images/:id`, `PUT /marketplace/products/:id/association` | Resumen y mercado conectados. Filtros, detalle, foto, comparación $/kg y asociación privada comprobados. Catálogo disponible para miembros de restaurantes autorizados. |
| `GET/POST /units`, `GET/PATCH/DELETE /units/:id`, `GET/POST /ingredients`, `GET/PATCH/DELETE /ingredients/:id`, `GET /ingredients/:id/pricing` | Alta de unidades, CRUD de ingredientes y precios conectados. Editar/borrar unidades solo API. Merma, reglas explícitas, incompatibilidad y referencias de compra comprobadas. |
| `GET/POST /suppliers`, `GET/PATCH/DELETE /suppliers/:id`, `GET/POST /supplier-ingredients`, `GET/PATCH/DELETE /supplier-ingredients/:id` | Se crean proveedores manuales y se mantienen ofertas desde Ingredientes. Editar o archivar un proveedor local solo API. Integridad de pertenencia de producto verificada. |
| `GET/POST /purchases`, `GET/PATCH/DELETE /purchases/:id`, `POST /purchases/:id/confirm` | Compra, edición, eliminación de borrador y confirmación conectadas. Compra histórica y draft nuevo retenido a precios distintos comprobados. El estado `CANCELLED` existe en SQL, sin flujo para cancelar. |
| `GET/POST /recipes`, `GET/PUT/PATCH/DELETE /recipes/:id`, `GET /recipes/:id/cost`, `GET/POST /recipes/:id/cost/snapshots` | CRUD, porciones, margen, simulación y guardado conectados. La UI usa PUT para edición completa y PATCH sigue disponible para clientes de metadatos. Precios ambiguos, mermas, moneda, disponibilidad, escala y beneficio cubiertos. |
| `GET/POST /menu`, `GET/PUT/DELETE /menu/:id`, `POST/DELETE /menu/:id/publication` | Editor y publicación del menú privado conectados. Publicar requiere costeo completo compatible con la moneda. Menú público, pedidos y cobros quedan fuera de la funcionalidad actual. |

También quedan sin interfaz ni servicio activo la relación comercial B2B de `supplier_restaurant_relationships` y las propuestas persistentes de `price_proposals`. El flujo de compras registra facturas y precios pagados. No envía órdenes al proveedor ni reserva stock. [Reglas de producto](restaurant-operations.md)

## Evidencia de verificación

- **133 pruebas en 25 suites** con PostgreSQL 18 local y Node 22.23.5. TypeScript, ESLint, `prisma validate`, generación de Prisma, diff de esquema público y build de producción pasaron en la copia combinada con Next.js 16.4.6.
- **Flujo de negocio realista.** Chromium completó la creación de producto con foto, asociación, compra, simulación y publicación detrás de Nginx y PM2. Las pruebas también usaron dos cotizaciones de café con tamaños distintos, precio vigente actualizado, disponibilidad agotada, deduplicación de compras, conversión de gramos y cajas, 20 % de merma y pérdida de preparación, escala, costos adicionales, precio de venta y publicación. Se probaron actores de otro restaurante y del proveedor y escritura directa inválida contra la base desechable.
- **Nginx y PM2.** `nginx -t`, HTTPS, redirect, proceso Next en loopback, acceso sin sesión, protección de origen, redacción de tokens y cabeceras de caché comprobados. El caso de login con esquema legado reprodujo el error del conector. El chequeo de runtime pasó con TLS verificado y falló sin la CA. El gate tenant devolvió error para 005/006 pendientes y pasó después de migrar.
- **Despliegue.** GitHub Actions y Dockerfile fueron revisados en el repositorio. No se ejecutó un deploy remoto, un build Docker ni una restauración RDS. Los DNS, grupos de seguridad, estado del proveedor de correo y permisos de RDS deben verificarse en la ventana autorizada.

[Comandos de lanzamiento, comprobación y rollback](ec2-production.md#actualización-controlada)
