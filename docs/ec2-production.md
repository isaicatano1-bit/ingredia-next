# Ingredia en EC2

## Incidente observado

La revisión por SSH se hizo en solo lectura sobre la revisión `0d2a169`. PM2 ejecuta `npm start` desde `/home/ubuntu/ingredia-next`, mientras el workflow anterior actualizaba `/var/www/ingredia`. La copia activa carga un `APP_BASE_URL` con protocolos y comillas combinados. El parser anterior lo interpretaba con el origen `https://"http`, que no puede coincidir con el `Origin` de una petición legítima. Nginx escuchaba en el puerto 80, enviaba `X-Forwarded-Proto: http` y conservaba `Host` desde la petición. No había un listener HTTPS en el host. Next escuchaba en todas las interfaces en el puerto 3000. No se comprobó la configuración de grupos de seguridad ni la existencia de un balanceador externo.

Un POST con cuerpo `{}` por Nginx devolvió `403 CSRF_REJECTED` antes de validar el JSON del registro y antes de escribir en la base. El liveness `/api/v1/health` seguía dando 200. El servidor necesita un dominio HTTPS válido que coincida exactamente con `APP_BASE_URL`, además de una base actualizada.

### Estado de la base

La aplicación activa usa **Amazon RDS PostgreSQL 18.3**. Verifiqué la identidad del servidor con la CA oficial RDS de `us-east-2` y transacciones de solo lectura desde node-postgres y Prisma. Las tres URLs del despliegue apuntaban a la misma conexión. El ledger tenía únicamente `0001`–`0004`. Están pendientes `0005_auth_security`, `0006_supplier_module`, `0007_global_admin`, `0008_seller_onboarding` y `0009_catalog_lookup`. Faltaban las extensiones de autenticación y roles de `users`, las tablas de recuperación y verificación, las de administración y todo el módulo de vendedores. No había esquemas de restaurantes con el formato gestionado. La cuenta inspeccionada tenía los permisos revisados sobre las tablas que existen y permiso de crear esquemas. Los permisos sobre las tablas futuras deben comprobarse tras aplicar las migraciones.

Las URLs de la máquina local apuntaban a Supabase y corresponden a otra conexión. El intento de conexión con verificación de certificado terminó en `SELF_SIGNED_CERT_IN_CHAIN` antes de poder consultar su esquema. Para verificarla se necesita la CA del proyecto o del pooler obtenida desde un canal de confianza. [SSL de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) · [Conexiones a Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres#ssl)

## Configuración necesaria

Usa Node 22 y el mismo directorio para el checkout, Prisma, el build y PM2. Guarda valores de producción en `.env.production.local` con permisos `0600` o inyéctalos con el gestor de secretos de EC2. Las variables del proceso prevalecen sobre los archivos. Elimina valores obsoletos del entorno de arranque de PM2 cuando cambies de método de configuración. Las comprobaciones de producción usan el mismo orden de carga que Next. [Entorno de PM2](https://pm2.keymetrics.io/docs/usage/environment/)

| Variable | Uso |
| --- | --- |
| `APP_BASE_URL` | Origen público HTTPS exacto. Ejemplo `https://ingredia.example.com`. Incluye el puerto solamente si forma parte de la URL pública. |
| `JWT_SECRET` | Secreto de sesión persistente de al menos 32 caracteres. Conservarlo al actualizar mantiene las sesiones válidas. |
| `DATABASE_URL` | Conexión Prisma y node-postgres para consultas, autenticación y rate limiting. Debe tener permisos sobre las tablas compartidas y acceso a los esquemas de restaurantes activos. |
| `DIRECT_URL` | Conexión de migraciones globales con permisos DDL. |
| `TENANT_PROVISIONING_DATABASE_URL` | Conexión de aprovisionamiento con permisos para crear y migrar esquemas. Si se omite, usa `DIRECT_URL`. |
| `EMAIL_PROVIDER=resend`, `EMAIL_FROM`, `RESEND_API_KEY` | Envío de verificación y recuperación. No estaban configurados en el proceso revisado. |
| `TRUST_PROXY_IP_HEADER` | El perfil PM2 lo habilita tras Nginx. El servicio debe quedar en loopback y el proxy debe sobrescribir `X-Real-IP`. En desarrollo queda apagado. |

Para RDS Ohio, instala el bundle oficial con el usuario que ejecuta PM2:

```bash
install -d -m 0700 "$HOME/.config/ingredia"
curl -fSs https://truststore.pki.rds.amazonaws.com/us-east-2/us-east-2-bundle.pem \
  -o "$HOME/.config/ingredia/rds-us-east-2-bundle.pem"
```

Conserva host, usuario, contraseña y base de las URLs de RDS. En cada URL usa `sslmode=require`, `sslaccept=strict` y `sslcert=/home/ubuntu/.config/ingredia/rds-us-east-2-bundle.pem`. Usa `?` para el primer parámetro y `&` para los siguientes. Prisma interpreta `sslcert` como CA. El adaptador pg de Ingredia lo traduce a `sslrootcert` y exige `verify-full`. [TLS en Prisma 6](https://www.prisma.io/docs/orm/v6/overview/databases/postgresql#configuring-an-ssl-connection)

## Actualización controlada

1. Integra el cambio de aplicación y la actualización separada de Next.js (`security/next-16.4.6`, commit `0cc538a`) en el release revisado antes de actualizar EC2. Programa una ventana de mantenimiento para este despliegue en el mismo directorio. Confirma un snapshot de RDS recuperable y registra el SHA anterior.
2. Configura el DNS del dominio público y un certificado válido. Adapta [la plantilla Nginx](../deploy/nginx/ingredia.conf.example) al certificado y dominio. El proxy HTTP observado se carga desde `/etc/nginx/sites-enabled/ingredia`. Sustitúyelo en la configuración por el bloque HTTPS y la redirección HTTP. Abre 80/443 en el grupo de seguridad para la topología que corresponda, mantén SSH restringido y el puerto 3000 fuera del acceso público. Si hay un ALB que termina TLS, comprueba el listener, los grupos de seguridad y la cadena de confianza antes de adaptar la plantilla. [Nginx proxy](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header) · [Grupos de seguridad de EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/security-group-rules-reference.html)

```bash
nginx_config=$(readlink -f /etc/nginx/sites-enabled/ingredia)
sudo install -d -m 0700 /var/backups/ingredia
sudo cp -a -- "$nginx_config" "/var/backups/ingredia/nginx-$(date +%Y%m%d%H%M%S).conf"
sudoedit "$nginx_config"
sudo nginx -t
```
3. Conéctate con el usuario dueño de PM2. Actualiza el checkout activo y verifica la configuración antes de migrar o reiniciar:

```bash
cd /home/ubuntu/ingredia-next
git status --short
previous_release=$(git rev-parse HEAD)
git pull --ff-only origin main
npm ci --include=dev
npm run db:generate
read -r -p 'Origen público HTTPS: ' public_origin
npm run production:check -- "$public_origin"
npm run production:db:status
```

El último comando se detiene si hay migraciones pendientes. Con el snapshot y la aprobación expresa del operador para aplicar `0005`–`0009`, ejecuta:

```bash
npm run production:db:migrate
npm run production:db:status
```

La aprobación de nuevos restaurantes crea sus esquemas y aplica `001`–`004` automáticamente. Si el estado cambia y aparecen esquemas ya existentes, comprueba su ledger antes de usar el migrador de tenants. [Ciclo de migraciones](database.md#tenant-schema-lifecycle)

4. Compila, valida el sitio Nginx y reemplaza la entrada histórica de PM2 durante el primer despliegue:

```bash
npm run build
sudo nginx -t
pm2 delete ingredia
pm2 start ecosystem.config.cjs --only ingredia
sudo systemctl reload nginx
pm2 describe ingredia
ss -ltn | awk '$4 ~ /:3000$/ { print $4 }'
```

Comprueba que PM2 usa el checkout y el ejecutable que aparecen en `ecosystem.config.cjs` y que Next escucha en `127.0.0.1:3000`. Una vez sustituida la entrada, usa `pm2 startOrRestart ecosystem.config.cjs --only ingredia --update-env` para los siguientes despliegues. Guarda el perfil tras la verificación.

5. Haz primero pruebas HTTPS que no creen datos:

```bash
curl -fsS "$public_origin/api/v1/health"
curl -sS -w '\n%{http_code}\n' \
  -H "Origin: $public_origin" -H 'Content-Type: application/json' --data '{}' \
  "$public_origin/api/v1/auth/register"
curl -sS -w '\n%{http_code}\n' \
  -H 'Origin: https://foreign.example.com' -H 'Content-Type: application/json' --data '{}' \
  "$public_origin/api/v1/auth/register"
```

Se esperan 200, 400 `VALIDATION_ERROR` y 403 `CSRF_REJECTED`, respectivamente. Desde el navegador comprueba el login con una cuenta autorizada y la cookie `__Host-ingredia_session` con `Secure`, `HttpOnly` y `SameSite=Lax`. Crear una cuenta de prueba y verificar correo requiere autorización del entorno. Guarda el arranque con `pm2 save` tras la comprobación. Para recuperar la versión de la aplicación durante la ventana, usa el SHA guardado, reconstruye sus dependencias y build y vuelve a iniciar PM2. Evalúa primero la compatibilidad del binario anterior con las migraciones ya aplicadas.

El workflow ahora es manual. Requiere `INGREDIA_PUBLIC_ORIGIN`, `EC2_HOST_FINGERPRINT` y los secretos SSH existentes. Opcionalmente admite `EC2_APP_DIR`. Solo instala un SHA de `main` revisado y detiene el despliegue si Prisma reporta migraciones pendientes. Conserva separado el paso que modifica la base.
