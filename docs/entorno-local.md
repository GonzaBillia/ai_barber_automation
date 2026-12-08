# Entorno local: n8n y PostgreSQL

Abrí Docker Desktop y esperá que el motor esté listo. Desde PowerShell en la raíz:

```powershell
docker compose version
docker compose config --quiet
docker compose up -d
docker compose ps
Invoke-RestMethod http://localhost:5678/healthz/readiness
```

Abrí http://localhost:5678 y completá la creación del usuario dueño de n8n.
Si el puerto está ocupado, cambiá N8N_LOCAL_PORT en .env y usá ese puerto en las URLs de arriba.

El .env es local, no se comparte ni se sube a Git. Si falta, copialo desde .env.example y asigná valores aleatorios distintos a POSTGRES_PASSWORD y N8N_ENCRYPTION_KEY antes del primer arranque. No cambies la clave de cifrado una vez guardadas credenciales, ni regeneres la contraseña sin actualizar también el usuario de Postgres.

- n8n se publica solo en 127.0.0.1 y Postgres no publica puertos al host.
- La base n8n guarda workflows, ejecuciones y credenciales cifradas. No es la agenda del negocio.
- Los volúmenes persisten. Para pausar: `docker compose stop`. Para diagnóstico: `docker compose logs --tail 60 n8n`.
- No usar `docker compose down -v` si querés conservar datos.
- Este entorno no configura WhatsApp, Google Calendar, Chatwoot, túneles ni servicios públicos.

[Referencia de PostgreSQL en n8n](https://docs.n8n.io/hosting/configuration/environment-variables/database/)

## Acceso local a la API

En n8n, abrir **Settings > n8n API** y crear una API key con etiqueta `codex-local` y vencimiento apropiado para el piloto. Guardarla en `.env.n8n.local` en la raíz, como `N8N_API_KEY=valor`, sin comillas. Este archivo queda excluido por `.gitignore`; no pegar la clave en chats ni workflows. No requiere reiniciar Docker ni agregar la clave al contenedor.

Para verificar acceso desde PowerShell sin mostrar la clave ni el contenido de workflows:

```powershell
$keyLine = Get-Content -LiteralPath .env.n8n.local | Where-Object { $_ -match '^N8N_API_KEY=' } | Select-Object -First 1
if (-not $keyLine) { throw 'Falta N8N_API_KEY en .env.n8n.local' }
$apiKey = $keyLine.Substring('N8N_API_KEY='.Length).Trim()
if (-not $apiKey) { throw 'N8N_API_KEY está vacía' }
try {
    $result = Invoke-RestMethod -Uri 'http://localhost:5678/api/v1/workflows?limit=1' -Headers @{ 'X-N8N-API-KEY' = $apiKey } -TimeoutSec 10
    Write-Output 'API autenticada correctamente (consulta de solo lectura).'
} catch {
    throw 'No se pudo verificar el acceso: revisar servicio, puerto, clave, vencimiento y permisos.'
} finally {
    $apiKey = $null
    $keyLine = $null
    $result = $null
}
```

Si se cambió `N8N_LOCAL_PORT`, ajustar el puerto de la consulta. Esta configuración no autoriza activar workflows ni operar sobre calendarios o canales reales.

[Autenticación de la API de n8n](https://docs.n8n.io/api/authentication/)
