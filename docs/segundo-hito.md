# Hito 02 · Reservas simuladas

Estado: implementado y validado en Node.js y n8n local el 2026-12-07.

## Alcance

Seleccionar un horario, revalidarlo, crear un evento simulado y confirmar solo después de recuperarlo del calendario simulado. Se reutiliza `src/availability.cjs` sin modificar sus reglas. No hay escrituras en Google, mensajes, activación de workflows, dependencias nuevas ni tablas en Postgres.

## Archivos y responsabilidades

- `src/booking.cjs`: servicio de reserva con adaptadores, almacén operativo y reloj inyectados.
- `src/booking-simulator.cjs`: calendario ficticio, registro de solicitudes y exclusión mutua en memoria.
- `fixtures/reservas.json`: solicitud ficticia, reloj fijo, anticipación y expectativas.
- `src/booking-scenarios.cjs`: ejecución y verificación compartidas por las pruebas y n8n.
- `scripts/build-booking-workflow.cjs`: genera `workflows/prueba-reservas.json` desde las mismas fuentes.
- `tests/booking.test.cjs`: casos de aceptación y validaciones adicionales.

La configuración de jornadas, servicios y profesionales sigue en `config/negocio-demo.json`. La prueba agrega `booking.minimumNoticeMinutes: 30` desde el fixture, sin alterar los ejemplos del hito 1. La duración siempre proviene del servicio configurado; el cliente no decide el fin del turno.

## Solicitud y respuesta

```json
{
  "requestId": "solicitud-demo-01",
  "businessId": "barberia-demo",
  "date": "2026-12-07",
  "serviceId": "corte",
  "professionalId": "prof-01",
  "start": "2026-12-07T16:00:00-03:00"
}
```

El inicio debe coincidir con una opción válida de la grilla del negocio. Fecha y horario deben corresponder; se admiten timestamps equivalentes en UTC. El reloj es obligatorio y se inyecta: la prueba usa las 14:00 del día del fixture, no la hora de la máquina. Una reserva nueva debe comenzar después del momento actual y cumplir la anticipación mínima, que se vuelve a verificar después de la consulta.

| Estado | Significado |
| --- | --- |
| `confirmed` | Se recuperó un evento con ID y datos coincidentes. Incluye `requestId` y `event` con ID, profesional, inicio y fin. |
| `unavailable` | El horario ya está ocupado. Incluye alternativas verificadas del profesional elegido, filtradas por anticipación y solicitudes pendientes. |
| `unverifiable` | Falló la lectura o la cobertura del calendario; no se intentó crear. |
| `pending` | La creación todavía no pudo reconciliarse (`creation_unresolved`) o existe otra solicitud incierta solapada (`slot_pending`). No confirma. |
| `rejected` | Anticipación insuficiente, ID reutilizado con otros datos, creación rechazada o conflicto detectado por el adaptador. |

Entradas y configuración inválidas producen un error antes de escribir. Un resultado `rejected` incluye un código; no todos los rechazos se registran: solo los intentos que llegaron a creación. Un fallo de lectura, horario ocupado o anticipación insuficiente se puede volver a evaluar con el mismo ID. Una solicitud que llegó a creación conserva su identidad y resultado; cambiar su elección exige un ID nuevo.

## Idempotencia, concurrencia e incertidumbre

La identidad de una solicitud combina negocio e ID. Se compara el servicio, profesional e intervalo normalizado. Una repetición confirmada devuelve la misma referencia, incluso si el horario ya pasó; reutilizar el ID con otra elección se rechaza. No se crean dos eventos para una misma solicitud.

El almacén operativo serializa las operaciones por negocio dentro de la instancia compartida. Dos solicitudes concurrentes por intervalos solapados dejan una sola reserva; intervalos adyacentes y profesionales distintos pueden reservarse. El calendario simulado vuelve a comprobar conflictos al insertar, lo que permite probar un bloqueo de recepción introducido después de leer disponibilidad.

Antes de llamar a creación se registra un intento pendiente. La respuesta de creación por sí sola no confirma: se recupera el evento por la clave de solicitud y se comprueba su identidad completa. Si hay un timeout pero el evento existe, se confirma sin repetir la escritura. Si la consulta de reconciliación falla, devuelve otro evento o no encuentra nada, se conserva `pending`. Una repetición solo intenta recuperar el evento; no vuelve a crear, aun cuando la búsqueda devuelva ausencia. Esto evita asumir que una escritura incierta terminó sin efecto. Los intervalos pendientes se excluyen de nuevas reservas y alternativas.

Un error marcado `definitive: true` por el adaptador certifica que no hubo escritura; queda como rechazo terminal. El simulador usa esa marca solo para rechazos y conflictos previos a insertar. No trasladar esta clasificación automáticamente a errores de red reales.

### Límites explícitos

- Cada escenario crea su propia instancia aislada; cada ejecución de n8n comienza desde cero. No hay persistencia entre ejecuciones, reinicios ni procesos. Recrear el servicio conservando la misma instancia del almacén sí permite reconciliar un pendiente.
- Los 12 escenarios corren dentro de un nodo Code para compartir el mismo contexto durante cada simulación. Las solicitudes concurrentes se lanzan con `Promise.all`; no son ejecuciones independientes de n8n.
- La comprobación e inserción indivisibles del calendario simulado son un supuesto del adaptador de prueba. No demuestran que Google Calendar impida reservas solapadas ni resuelven escrituras simultáneas desde recepción.
- Un pendiente sin evento recuperable requiere una futura política de reconciliación operativa. No expira automáticamente ni se libera a ciegas.
- No hay datos de clientes, conversación, cancelación ni reprogramación. Tampoco se cambia el filtro temporal de disponibilidad del hito 1: este hito filtra al reservar y al devolver alternativas.

Para el hito 3 se debe diseñar persistencia de deduplicación, coordinación entre ejecuciones y escrituras manuales, reconciliación tras reinicios y adaptación de errores reales. Google Calendar seguirá siendo la agenda; un registro operativo no debe convertirse en otra agenda.

## Reproducir desde PowerShell

Desde la raíz, sin credenciales ni Docker:

```powershell
node scripts/build-booking-workflow.cjs
node --test tests/*.test.cjs
```

Detenerse si falla algún comando. El generador solo escribe el JSON local; las pruebas verifican su coincidencia con las fuentes y ejecutan también el código embebido.

Con n8n local disponible y la API key existente en `.env.n8n.local`:

```powershell
node scripts/install-drafts.cjs --booking
node scripts/test-n8n.cjs --booking
```

El instalador crea únicamente **H02 - Prueba manual de reservas simuladas**, inactivo, y verifica sus nodos y conexiones por API. Registra su ID como `booking` en `.local/n8n-workflows.json`. Si ya existe, solo lo verifica. Para reemplazar explícitamente ese borrador después de modificar las fuentes, usar `node scripts/install-drafts.cjs --booking --update`; esto reemplaza sus cambios hechos en el editor.

La prueba CLI requiere Docker y el puerto interno 5681 libre. Guarda resumen y diagnóstico en `.local/booking-test-summary.json` y `.local/booking-test.log`, excluidos de Git. Genera historial de ejecución local, pero no activa el workflow ni consulta Google.

Desde la interfaz, abrir el borrador, dejar `scenarioId: "todos"` en **Elegir escenario de reserva** y ejecutar manualmente. **Simular y verificar reservas** debe devolver 12 items con `verification.passed: true`. Puede elegirse un ID de `fixtures/reservas.json` para ejecutar un caso; el verificador CLI exige todos.

## Escenarios y validación

Los 12 escenarios cubren reserva simple, repetición, duplicados simultáneos, competencia por un horario, profesionales independientes, horario ocupado, calendario fallido, rechazo de creación, timeout con evento creado, timeout incierto, recuperación de confirmación y bloqueo de recepción antes de insertar.

Validación del 2026-12-07:

- 76 pruebas locales aprobadas: los 48 casos anteriores y 28 casos nuevos de reservas.
- Los 12 escenarios aprobados en el motor real de n8n mediante CLI; todas las escrituras fueron al simulador en memoria.
- Borrador recuperado por API, contenido comparado con las fuentes y estado inactivo verificado.
- No se probaron escrituras en Google, concurrencia distribuida, persistencia tras reiniciar el proceso, WhatsApp ni Chatwoot. No se ejecutó la interfaz mediante clics.
