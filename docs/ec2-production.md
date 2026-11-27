# Ingredia en EC2

## Incidente observado

La inspección histórica por SSH se hizo en solo lectura sobre la revisión `0d2a169`. La auditoría actual reprodujo los problemas en local y conserva ese último estado remoto observado. PM2 ejecuta `npm start` desde `/home/ubuntu/ingredia-next`, mientras el workflow anterior actualizaba `/var/www/ingredia`. La copia activa carga un `APP_BASE_URL` con protocolos y comillas combinados. El parser anterior lo interpretaba con el origen `https://"http`, que no puede coincidir con el `Origin` de una petición legítima. Nginx escuchaba en el puerto 80, enviaba `X-Forwarded-Proto: http` y conservaba `Host` desde la petición. No había un listener HTTPS en el host. Next escuchaba en todas las interfaces en el puerto 3000. No se comprobó la configuración de grupos de seguridad ni la existencia de un balanceador externo.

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

Un `POST /api/v1/auth/login` puede fallar antes de consultar al usuario si `DATABASE_URL` tiene `sslmode=require` sin la CA de RDS. El límite de intentos de login usa node-postgres y esa conexión puede rechazar el certificado con `SELF_SIGNED_CERT_IN_CHAIN` aunque Prisma pueda consultar el esquema. `npm run production:check` comprueba TLS, acceso a las relaciones y columnas de login con pg y Prisma, y permisos del rol de ejecución sobre cada esquema activo. Tras corregir las URLs, comprueba el entorno y reinicia PM2 para que el proceso cargue los cambios.

## Actualización controlada

Ejecutar durante una ventana autorizada. Integra primero el cambio de aplicación y el commit separado de seguridad `0cc538a` de `security/next-16.4.6` en el SHA revisado de `main`. Valida en staging el build, las credenciales del rol runtime y el mismo origen que se le configurará al proxy. Si una instalación anterior del proceso PM2 usaba otra ruta o un comando diferente, verifica esa diferencia con `pm2 describe ingredia` antes de intervenir.

### Respaldo y preparación de Nginx

Confirma en AWS que la instancia RDS y su destino corresponden al entorno. Obtén un snapshot previo y registra el punto de recuperación. Los siguientes comandos usan el perfil y región ya configurados de AWS CLI.

```bash
read -r -p 'Identificador de RDS: ' rds_instance
read -r -p 'Nombre del snapshot previo: ' rds_snapshot
aws rds create-db-snapshot --db-instance-identifier "$rds_instance" --db-snapshot-identifier "$rds_snapshot"
aws rds wait db-snapshot-available --db-snapshot-identifier "$rds_snapshot"
```

Configura DNS y el certificado para el origen público. Ajusta [la plantilla Nginx](../deploy/nginx/ingredia.conf.example) al dominio. El sitio usa el formato de log declarado en el contexto `http`, conserva el `Origin`, elimina consultas y referers del log de accesos y envía las solicitudes a loopback. Restringe el grupo de seguridad a SSH autorizado y a los listeners previstos. Si un ALB termina TLS, comprueba su ruta y las cabeceras de confianza antes de habilitar los límites por IP. [AWS RDS backups](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateSnapshot.html) · [Configuración HTTPS de Nginx](https://nginx.org/en/docs/http/ngx_http_ssl_module.html)

```bash
nginx_config=$(readlink -f /etc/nginx/sites-enabled/ingredia)
sudo install -d -m 0700 /var/backups/ingredia
nginx_backup="/var/backups/ingredia/nginx-$(date +%Y%m%d%H%M%S).conf"
sudo cp -a -- "$nginx_config" "$nginx_backup"
sudoedit "$nginx_config"
sudo nginx -t
```

### Release y migraciones

Conéctate como el usuario propietario de PM2. El procedimiento manual detiene el proceso antes de cambiar sus archivos. Conserva una copia de `.env.production.local` o las referencias a los secretos fuera del repositorio, así como el SHA conocido para rollback.

```bash
set -eu
cd /home/ubuntu/ingredia-next
test -z "$(git status --porcelain)"
read -r -p 'SHA revisado de main: ' release_sha
read -r -p 'Origen público HTTPS: ' public_origin
git fetch origin main
test "$(git rev-parse origin/main)" = "$release_sha"
install -d -m 0700 "$HOME/.config/ingredia"
(umask 077 && git rev-parse HEAD > "$HOME/.config/ingredia/previous-release")
pm2 stop ingredia
git merge --ff-only "$release_sha"
test "$(git rev-parse HEAD)" = "$release_sha"
npm ci --include=dev
npm run db:generate
```

Revisa cada estado antes de escribir. El estado devuelve un código distinto de cero cuando hay migraciones pendientes. Si detecta un checksum distinto, una versión desconocida, una migración fallida o un salto del ledger, detén el avance y reconcilia la causa con el esquema respaldado.

```bash
if ! npm run production:db:status; then
  printf '%s\n' 'Revisa el estado del ledger global.'
fi
if ! NODE_ENV=production npm run db:migrate:tenants -- --status --all; then
  printf '%s\n' 'Revisa las versiones pendientes o inconsistentes por tenant.'
fi
```

Con aprobación expresa y el respaldo disponible, aplica primero los SQL globales pendientes. Si el ledger conserva 0001–0004, corresponden 0005–0009. Después actualiza los tenants que existan. El migrador tenant aplica todas las pendientes, incluidas `005_restaurant_operations` y `006_purchase_history_guards`. Para un ensayo acotado sustituye `--all` por `--tenant <uuid>`. Una versión ya registrada se verifica por checksum.

```bash
npm run production:db:migrate
npm run production:db:status
NODE_ENV=production npm run db:migrate:tenants -- --all
NODE_ENV=production npm run db:migrate:tenants -- --status --all
```

El aprovisionamiento aplica las versiones 001–006 en la transacción que crea un restaurante. Si los usuarios de aprovisionamiento y ejecución difieren, verifica que el runtime tenga `USAGE` y los permisos de las tablas de cada esquema. El [inventario de permisos que usa el chequeo](../scripts/database-readiness.mjs) enumera las operaciones requeridas. Conserva los permisos DDL en el rol de aprovisionamiento.

Verifica el release y arráncalo con el perfil PM2 correcto. En la primera migración del servicio legado reemplaza su entrada detenida con `pm2 delete ingredia` y `pm2 start ecosystem.config.cjs --only ingredia`. Para una entrada que ya usa el perfil ejecuta lo siguiente.

```bash
npm run production:check -- "$public_origin"
npm run build
sudo nginx -t
pm2 startOrRestart ecosystem.config.cjs --only ingredia --update-env
sudo systemctl reload nginx
pm2 describe ingredia
test "$(ss -H -ltn 'sport = :3000' | awk '{print $4}')" = '127.0.0.1:3000'
```

### Smoke test

```bash
curl -fsS "$public_origin/api/v1/health"
curl -sS -w '\n%{http_code}\n' \
  -H "Origin: $public_origin" -H 'Content-Type: application/json' --data '{}' \
  "$public_origin/api/v1/auth/login"
curl -sS -w '\n%{http_code}\n' \
  -H 'Origin: https://foreign.example.com' -H 'Content-Type: application/json' --data '{}' \
  "$public_origin/api/v1/auth/login"
```

Se esperan 200, 400 `VALIDATION_ERROR` y 403 `CSRF_REJECTED`. Valida el login por HTTPS con una cuenta autorizada y comprueba los atributos `__Host-ingredia_session`, `Secure`, `HttpOnly` y `SameSite=Lax`. Un login con credenciales válidas actualiza el límite de intentos. Registra el ID de solicitud si devuelve 503 o 500 y busca solo el evento correlacionado en los logs de PM2. Después abre el resumen y una compra confirmada y valida correo con el dominio de Resend configurado. Guarda el arranque con `pm2 save` al finalizar.

El workflow de GitHub Actions es una alternativa manual al arranque desde EC2. Requiere `INGREDIA_PUBLIC_ORIGIN`, `EC2_HOST_FINGERPRINT`, secretos SSH y opcionalmente `EC2_APP_DIR`. Ejecuta `gh workflow run deploy.yml --ref main` solo con las migraciones aplicadas y la ventana preparada. El workflow verifica el SHA, ambos ledgers y las conexiones, construye en el checkout activo y verifica el origen y el listener después del reinicio. [Entorno y reinicio de PM2](https://pm2.keymetrics.io/docs/usage/process-management/)

### Rollback

**Aplicación.** Detén el proceso y vuelve al último artefacto verificado o recompila su SHA guardado. Conserva las migraciones aditivas si el release anterior es compatible y los datos permanecen íntegros. Verifica la compatibilidad del binario anterior con el esquema actual en staging antes de volver a usarlo.

```bash
cd /home/ubuntu/ingredia-next
test -z "$(git status --porcelain)"
previous_release=$(cat "$HOME/.config/ingredia/previous-release")
git cat-file -e "$previous_release^{commit}"
pm2 stop ingredia
git switch --detach "$previous_release"
npm ci --include=dev
npm run db:generate
npm run build
pm2 startOrRestart ecosystem.config.cjs --only ingredia --update-env
curl -fsS "$public_origin/api/v1/health"
```

Si el release anterior usaba un perfil PM2 distinto, restaura el comando verificado de ese release antes del último paso. Si el problema está en Nginx, restaura el respaldo registrado con `sudo cp -a -- "$nginx_backup" "$nginx_config"`, luego ejecuta `sudo nginx -t` y `sudo systemctl reload nginx`. Repite los smoke tests y verifica el SHA y la ruta PM2 antes de reanudar el tráfico.

**Base de datos.** Si falla una migración tenant se revierte su transacción. Revisa el ledger y corrige la causa antes de reintentar. Para una corrupción confirmada, detén escrituras y restaura la copia verificada en una instancia RDS nueva. Revisa qué escrituras del intervalo de recuperación requieren reconciliarse antes de cambiar conexiones.

```bash
read -r -p 'Instancia nueva de recuperación: ' recovery_instance
read -r -p 'Grupo de subredes de RDS: ' recovery_subnets
read -r -p 'Security group de RDS: ' recovery_security_group
aws rds restore-db-instance-from-db-snapshot \
  --db-instance-identifier "$recovery_instance" --db-snapshot-identifier "$rds_snapshot" \
  --db-subnet-group-name "$recovery_subnets" --vpc-security-group-ids "$recovery_security_group"
aws rds wait db-instance-available --db-instance-identifier "$recovery_instance"
aws rds describe-db-instances --db-instance-identifier "$recovery_instance" \
  --query 'DBInstances[0].Endpoint.Address' --output text
```

Valida el nuevo endpoint y la CA contra los tres DSN, la versión correcta de la aplicación y los datos restaurados antes de cambiar tráfico. Prisma Migrate y el migrador tenant no tienen scripts de reversión para este release. Mantén intacta la instancia de origen y el ledger para auditoría y reconciliación. Usa PITR si el incidente requiere un punto posterior al snapshot. [Restauración de snapshot de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_RestoreFromSnapshot.html) · [Recuperación a un punto en el tiempo](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html)
