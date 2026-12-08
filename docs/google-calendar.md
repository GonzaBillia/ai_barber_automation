# Prueba de disponibilidad con Google Calendar

La variante **H01 - Prueba Google Calendar (solo lectura)** consulta los calendarios de prueba desde n8n mediante FreeBusy y usa el mismo cálculo que la prueba simulada. Es un workflow manual, inactivo, sin creación, edición ni eliminación de eventos.

## Configuración

1. Crear el proyecto de Google Cloud, habilitar Calendar API y configurar OAuth para la instancia local de n8n.
2. Si la app está en modo externo de prueba, agregar la cuenta de la barbería en **Google Auth Platform → Audience → Test users** antes de autorizarla.
3. En n8n, conectar una credencial **Google Calendar OAuth2 API**. Client Secret y tokens permanecen en el almacén de credenciales de n8n; no incluirlos en archivos del repo.
4. Copiar `config/google-calendar.example.json` a `.local/google-calendar.json`. Completar el ID y nombre de la credencial de n8n y los IDs de calendario. `prof-01` corresponde a Nico y `prof-02` a Juan en la configuración ficticia actual.

El archivo `.local/google-calendar.json` está excluido de Git. Los IDs reales se incorporan al borrador local de n8n, pero no a la plantilla versionable. El generador exige un calendario diferente para cada profesional.

El workflow usa la credencial existente. El alcance efectivo de OAuth es el autorizado en Google; que esta prueba sea de solo lectura no significa que la credencial esté limitada técnicamente a lectura.

Referencias: [OAuth de Google en n8n](https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/) y [consulta FreeBusy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query).

## Crear o verificar el borrador

Desde PowerShell en la raíz, con la API key de n8n en `.env.n8n.local`:

```powershell
node scripts/build-google-workflow.cjs
node --test tests/*.test.cjs
node scripts/install-drafts.cjs --google
```

Detenerse si falla algún comando. La generación produce `workflows/prueba-google-calendar.example.json` con referencias ficticias. El instalador construye el borrador real en memoria usando `.local/google-calendar.json`, lo guarda mediante la API y verifica que siga inactivo y coincida con la fuente. Su ID se registra como `google` en `.local/n8n-workflows.json`.

Para reemplazar explícitamente ese borrador con cambios del repo, usar `node scripts/install-drafts.cjs --google --update`. Esto sobrescribe sus nodos y conexiones, incluidas las modificaciones del editor. No afecta a los dos workflows simulados.

## Flujo

`Ejecutar consulta real → Elegir consulta → Preparar consulta real → Consultar Google FreeBusy → Adaptar respuesta de Google → Devolver disponibilidad real`.

- **Elegir consulta:** permite editar fecha, servicio, profesional y franja. Por defecto usa el lunes `2026-12-07`, Corte, ambos profesionales y 15:00–18:00.
- **Preparar consulta real:** valida la consulta usando la configuración del negocio. Solicita desde el comienzo del día hasta el siguiente, en la zona del negocio, únicamente para los profesionales seleccionados. Esta prueba admite una consulta por ejecución.
- **Consultar Google FreeBusy:** realiza `POST https://www.googleapis.com/calendar/v3/freeBusy` con los IDs en `items`. Aunque el método HTTP sea POST, la operación solo consulta intervalos ocupados. No obtiene nombres de clientes ni títulos de eventos.
- **Adaptar respuesta de Google:** convierte el resultado al contrato del cálculo, conservando la cobertura temporal devuelta y los errores por calendario. Google no devuelve el campo ficticio `status`; el adaptador lo determina a partir de la respuesta.
- **Devolver disponibilidad real:** reutiliza `prepare`, `normalize` y `calculate` de `src/availability.cjs`. Devuelve consulta, diagnóstico de transporte y resultado de disponibilidad, sin exponer IDs reales en la salida final.

Un error HTTP, de credenciales, de red o una respuesta no reconocida no equivale a calendario libre. La salida será `unverifiable` sin opciones. Si Google responde con un error para un solo calendario, se conservan las opciones verificadas del otro y el estado es `partial`. La salida `transport` ayuda a distinguir una ejecución del flujo exitosa de una consulta de disponibilidad exitosa.

## Ejecutar

Desde la interfaz, abrir el workflow e iniciar **Execute workflow**. Revisar **Devolver disponibilidad real**. No publicar ni activar.

O desde PowerShell, con Docker disponible:

```powershell
node scripts/test-n8n.cjs --google
```

Este comando efectúa una consulta real de solo lectura a Google. Verifica HTTP 200 y estado `complete`; muestra las opciones observadas, pero no impone una cantidad fija porque el calendario puede cambiar. Devuelve error si algún calendario no pudo verificarse. El modo sin `--google` continúa ejecutando únicamente los tres escenarios simulados.

El resumen y el diagnóstico se guardan en `.local/google-test-summary.json` y `.local/google-test.log`, excluidos de Git. El historial de ejecución de n8n también contiene la consulta y los IDs de los calendarios; no exportar ese historial a Git.

## Reproducir el caso de independencia

1. En Google Calendar, cargar manualmente un evento de prueba **Ocupado** solo en el calendario de Nico, el 2026-12-07 de 16:00 a 16:30, hora argentina.
2. Dejar el calendario de Juan sin bloqueos en 15:00–18:00.
3. Ejecutar el workflow con la consulta por defecto.
4. Comprobar que Juan aparece a las 16:00, Nico no, y ambos aparecen a las 16:30. Con jornadas de 15:00–18:00 y duración de 30 minutos habrá 11 opciones (profesional + horario).

Esta prueba mantiene los límites del cálculo documentados en [prueba-manual.md](prueba-manual.md): fecha de ejemplo fija, sin filtro por hora actual, sin confirmación de reservas ni control de concurrencia.

## Validación realizada el 2026-12-05

- 48 pruebas locales aprobadas, incluidas las 36 anteriores y 12 verificaciones del adaptador y workflow Google.
- Ejecución real desde n8n 3.4.4: HTTP 200, ambos calendarios verificados, sin errores y 11 opciones para el 2026-12-07.
- Se comprobó el resultado contra el escenario principal: Juan disponible a las 16:00, Nico excluido, ambos disponibles a las 16:30.
- El borrador quedó inactivo. No se crearon ni modificaron eventos desde n8n.
- Errores HTTP, respuestas malformadas y fallas por calendario se probaron con datos ficticios; no se provocaron errores de permisos ni revocaciones en Google.
