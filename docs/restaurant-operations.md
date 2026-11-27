# Operación del restaurante

## Flujo en el panel

1. El proveedor publica un producto en `/vendedor` con precio por presentación, contenido, unidad, fotos y disponibilidad.
2. En **Ingredientes**, el restaurante agrega sus unidades, registra el insumo y define una unidad de consumo y una merma. En **Mercado**, busca el producto, compara el precio normalizado y lo vincula al insumo.
3. En **Compras**, el restaurante selecciona el proveedor y una oferta vinculada, completa la factura y registra las cantidades. Confirma el borrador para incorporar sus precios al historial.
4. En **Recetas y costeo**, el restaurante crea un lote y registra sus ingredientes, rendimiento neto, número de porciones, pérdidas y costos adicionales. El simulador permite cambiar el número de porciones, la fuente del costo, el margen objetivo y el precio de venta por porción.
5. En **Menú**, el restaurante fija el precio vigente del plato y lo publica con un costeo completo. La publicación guarda un costeo histórico. El resumen muestra los platos publicados, los ingredientes y recetas activos y el gasto confirmado por moneda.

La publicación se gestiona en el menú del restaurante. La aplicación no ofrece una carta pública para comensales. Las imágenes de recetas se especifican mediante una URL HTTPS que carga el navegador. Un restaurante puede mantener una oferta activa por combinación de proveedor e ingrediente y asociar el mismo ingrediente a varios proveedores.

## Datos e integridad

| Esquema | Datos y relaciones |
|---|---|
| `public` | Prisma administra perfiles, membresías, productos, precios, historial, disponibilidad e imágenes de proveedores. Un perfil tiene varios productos y cada producto tiene como máximo un precio vigente y un estado de disponibilidad. |
| `tenant_…` | Los proveedores, ingredientes y ofertas existentes conservan sus claves. Las ofertas de catálogo enlazan con el producto global mediante un UUID validado junto con su proveedor. El acceso de escritura al catálogo y a la oferta se coordina en PostgreSQL al tomar el precio de una compra. |
| `tenant_…` | Cada ingrediente referencia su unidad de compra y puede indicar una unidad de consumo distinta. Las reglas `ingredient_conversions` relacionan un ingrediente con unidades de origen. Cada factor indica cuántas unidades de consumo representa una unidad de origen. |
| `tenant_…` | Una compra pertenece a un proveedor y tiene una o más líneas. Una línea de catálogo conserva el identificador, SKU, nombre y contenido de la presentación, además de la cantidad de presentaciones, el precio pagado por presentación y la moneda de la compra. Confirmar conserva esos datos y activa las restricciones de inmutabilidad. |
| `tenant_…` | La receta conserva el rendimiento físico del lote y la cantidad de porciones. Cada receta tiene líneas de ingredientes y puede tener varios costeos históricos. Cada plato del menú referencia una receta y puede guardar el identificador del costeo con el que se publicó. La clave compuesta de PostgreSQL exige que el costeo pertenezca a la misma receta. |

El catálogo de proveedores activos es compartido entre restaurantes autorizados. Cada lectura y escritura de datos privados resuelve la membresía del restaurante en el servidor y usa su esquema. Las operaciones de escritura requieren rol `OWNER` o `ADMIN` del restaurante. Una membresía de proveedor concede acceso al negocio vendedor. La asociación con un restaurante no concede acceso a sus compras ni a su información financiera. Los enlaces globales se verifican en la aplicación y las referencias privadas se protegen mediante claves foráneas locales.

## Reglas de precios y costeo

- El precio del catálogo corresponde a una presentación. El mercado muestra también el precio por kg, litro o unidad. La comparación requiere la misma unidad normalizada y moneda. El usuario selecciona los productos equivalentes.
- Una compra de catálogo usa el precio vigente si el cliente omite el precio pagado. Si lo incluye, se guarda el precio indicado. Editar una línea identificada por `lineId` conserva su presentación original. En PATCH, `lineId: null` registra una línea nueva al precio vigente si se omite el precio pagado. Confirmar usa los datos del borrador. Los productos agotados o descontinuados se excluyen al incorporar líneas nuevas y al calcular estimaciones. El catálogo heredado puede mostrar disponibilidad sin confirmar.
- La política `SUPPLIER_OFFER` estima con cotizaciones activas. Una oferta vinculada consulta el precio actual del catálogo. Una oferta manual usa el precio ingresado por el restaurante. Si hay varias ofertas elegibles, el cliente debe indicar el proveedor por ingrediente. No hay selección por precio mínimo.
- La política `LATEST_CONFIRMED_PURCHASE` usa la última línea de compra confirmada según fecha de compra, fecha de registro e identificadores. La cantidad y el contenido de la presentación se toman del registro histórico. Los borradores quedan fuera de esta política.
- La conversión estándar admite kg, g, l, mL y unidades, entre otras medidas reconocidas. Una regla explícita permite convertir, por ejemplo, cajas a kg o litros a kg para un ingrediente concreto. Cambiar la semántica de una unidad ya referenciada requiere crear una nueva unidad.
- El costo normalizado es el precio dividido entre la cantidad expresada en la unidad de consumo. El costo efectivo se divide también entre la fracción utilizable del ingrediente. El cálculo de receta escala las cantidades útiles y las ajusta por merma del ingrediente y pérdida de preparación. Los costos de mano de obra, empaque, servicios y gastos indirectos se configuran por lote y se escalan proporcionalmente.
- El costo por porción divide el costo del lote entre las porciones producidas. El precio sugerido usa `costo por porción / (1 − margen objetivo)` y se redondea hacia arriba al centavo. La ganancia bruta resta el costo total por porción al precio de venta. El porcentaje de costo de alimentos usa solo ingredientes. El margen bruto usa el costo total. Se usa aritmética decimal y los campos monetarios nuevos del API se devuelven como cadenas.
- Cuando falta un precio, una conversión o coinciden varias cotizaciones sin selección, el costeo devuelve el detalle y los totales quedan vacíos. Mezclar monedas también impide guardar un costeo o publicar. No se aplica conversión de moneda. Las recetas existentes deben registrar un número de porciones para publicar.
- El costo actual se recalcula al consultarlo. Los costeos guardados y los usados al publicar son copias inmutables del resultado, incluidas sus fuentes y desglose. Modificar el precio, la moneda o la receta del plato devuelve la publicación al estado de borrador.

## Endpoints

Todas las rutas usan el prefijo `/api/v1`. Se requiere cookie de sesión y `x-tenant-id`, excepto que las URLs de fotos aceptan `tenantId` en la consulta. Las escrituras validan `Origin`.

| Método y ruta | Operación |
|---|---|
| `GET /dashboard` | Conteos operativos y gasto acumulado por moneda. |
| `GET /marketplace/suppliers` | Proveedores activos, con paginación. |
| `GET /marketplace/products` | Catálogo paginado. Filtros `search`, `category`, `supplierId`, `currencyCode`, `minPrice`, `maxPrice`, `availability`. El filtro de precio exige moneda. |
| `GET /marketplace/products/:id`, `GET /marketplace/images/:id` | Detalle y fotos. |
| `PUT /marketplace/products/:id/association` | Vincula `ingredientId` y opcionalmente `purchaseUnitId`. Repetir el mismo vínculo devuelve el existente. |
| `GET/POST /ingredients`, `GET/PATCH/DELETE /ingredients/:id` | Mantiene ingredientes, unidades de referencia, merma y reglas. |
| `GET /ingredients/:id/pricing` | Cotizaciones normalizadas e historial paginado de compras confirmadas, con referencia a la compra. |
| `GET/POST /purchases`, `GET/PATCH/DELETE /purchases/:id`, `POST /purchases/:id/confirm` | Compra manual o de catálogo. Una línea de catálogo incluye `catalogItemId`, `ingredientId`, `unitId`, `quantity` (presentaciones) y opcionalmente `unitPrice`. |
| `GET/POST /recipes`, `GET/PUT/PATCH/DELETE /recipes/:id` | Recetas y porciones del lote. |
| `GET /recipes/:id/cost` | Parámetros `policy`, `supplierOverrides` (JSON), `portions`, `targetMargin` (fracción) y `portionSellingPrice`. Los parámetros y campos históricos por rendimiento físico siguen disponibles. |
| `GET/POST /recipes/:id/cost/snapshots` | Consulta y guarda costeos. El POST recibe las opciones del simulador como JSON. |
| `GET/POST /menu`, `GET/PUT/DELETE /menu/:id` | Lista, crea, modifica o archiva platos con su precio por porción. |
| `POST/DELETE /menu/:id/publication` | Publica con el nuevo costeo o retira el plato. |

La creación de compras, ingredientes y proveedores, la creación de platos, la publicación y el guardado de costeos requieren `Idempotency-Key`. La creación de recetas acepta esa cabecera y mantiene la compatibilidad con clientes existentes. Los reintentos válidos conservan la respuesta original durante 24 horas.

## Actualización de entornos existentes

1. Genera el cliente de Prisma con `npm run db:generate` y aplica las migraciones globales pendientes por el procedimiento habitual. El módulo usa el catálogo público existente y no agrega una migración global.
2. Con las credenciales de aprovisionamiento del entorno, aplica las migraciones pendientes hasta `006_purchase_history_guards`, incluida `005_restaurant_operations`, antes de reiniciar la aplicación. Ejecuta `npm run db:migrate:tenants -- --all` o usa `--tenant <uuid>` para una actualización escalonada. Configura `NODE_ENV=production` al usar los archivos de entorno de producción.
3. Ejecuta el build y reinicia la aplicación según el procedimiento del entorno. Comprueba el resumen y abre un costeo y una compra confirmada de un restaurante existente.

El comando usa el mismo aplicador transaccional y las mismas sumas de verificación que el aprovisionamiento. Cada esquema se confirma por separado y el comando se detiene ante el primer error. Corregido el error, se puede reejecutar sin repetir migraciones registradas. Si el usuario de ejecución y el de aprovisionamiento son distintos, configura los permisos de ejecución para las tablas nuevas según la política de roles del entorno. [Base de datos](database.md) · [Procedimiento EC2](ec2-production.md)

## Validación local

Las pruebas de PostgreSQL cubren la ruta completa desde el producto del vendedor hasta el plato publicado y verifican los límites entre restaurantes y proveedores. También prueban la actualización de cotizaciones y presentaciones, la conservación de compras y costeos, los reintentos y las restricciones de la base de datos. Usa una base desechable terminada en `_test` como indica el README.
