# Hito 03 · Reservas en Google Calendar de prueba

Estado: implementado y validado el 2026-12-07. Reserva ficticia creada y recuperada desde Google en dos ejecuciones independientes de n8n. Borrador inactivo y autorización de escritura deshabilitada al finalizar.

## Alcance y arquitectura

n8n orquesta los nodos de Postgres y HTTP. Google Calendar conserva el evento y es la fuente de disponibilidad. Se reutilizan las jornadas, servicios, zona horaria y cálculo del hito 1. `src/booking-input.cjs` contiene la validación de solicitudes compartida por los hitos 2 y 3; el hito 2 mantiene su simulador en memoria.

El Postgres existente aloja un esquema separado, `barberia_booking`, para deduplicación y exclusión operativa entre ejecuciones. No guarda clientes, conversaciones, títulos ni una copia de los eventos de Google. Cada intento guarda clave de solicitud, huella de su identidad y calendario, referencia del evento, propietario de ejecución, estado y el intervalo necesario para impedir intentos solapados. Su resultado mínimo permite auditar la reconciliación. La disponibilidad nunca se obtiene de esta tabla.

Una credencial específica de n8n usa `barberia_booking_runner`, con permiso de uso del esquema y ejecución de sus funciones. No tiene permisos directos de lectura/escritura sobre las tablas operativas ni acceso concedido a las tablas de n8n. El secreto queda en el almacén de credenciales de n8n. Las funciones usan un `search_path` fijo y tablas calificadas; las llamadas del workflow usan parámetros SQL.

## Flujo de una reserva

1. **Preparar reserva:** validar negocio, servicio, profesional, inicio y duración; comprobar las dos condiciones de prueba: escritura autorizada y ventana exclusiva sin ediciones manuales. El reloj es real, no el fixture histórico del hito 2.
2. **Reclamar solicitud:** una función transaccional serializa la adquisición por negocio. El ID de solicitud identifica una sola elección, incluyendo el calendario mapeado. Un UUID persistido se convierte en ID válido de evento Google; no se genera otro al reintentar.
3. **Revalidar Google:** consultar FreeBusy y ejecutar el cálculo compartido. Un error o cobertura insuficiente no se interpreta como libre. Un rechazo anterior a escritura libera el intervalo y deja el intento abortado; usar un ID nuevo para una nueva elección o intento tras ese rechazo.
4. **Registrar intento de escritura:** transición única `claimed → creating`, condicionada a la ejecución propietaria y a la anticipación mínima. La transacción se confirma antes del POST. Otro proceso no puede habilitar una segunda escritura.
5. **Crear evento de prueba:** un solo POST de n8n, sin reintentos automáticos, con el ID persistido, datos ficticios, sin invitados y con recordatorios deshabilitados. Se usa `sendUpdates=none`. Los fallos de transporte no liberan el intervalo.
6. **Recuperar y comprobar:** GET por ID y listado de eventos en el intervalo, incluyendo instancias recurrentes. Verificar identidad, profesional, servicio, inicio, fin, estado confirmado y ausencia de otros eventos ocupados. No basta con la respuesta al POST.
7. **Guardar reconciliación:** confirmar solo tras esas verificaciones. Error, ausencia, cancelación, cambios de evento o listado incompleto dejan `pending`; una superposición detectada devuelve `conflict` para revisión manual. No se borra ningún evento automáticamente.

Una solicitud repetida salta directamente a la recuperación y comprobación: no reconsulta para crear ni vuelve a ejecutar el POST. Incluso una confirmación previa se vuelve a verificar en Google, por lo que una cancelación o cambio manual posterior no se confirma a partir de un resultado guardado.

### Estados operativos

| Estado en Postgres | Significado y recuperación |
| --- | --- |
| `claimed` | Intervalo adquirido, aún sin habilitar POST. Solo la ejecución original puede habilitarlo o abortarlo antes de escribir. Si se pierde esa ejecución, queda pendiente para revisión; no hay toma automática de control. |
| `creating` | Intención de escritura persistida. Ante caída o timeout, recuperar por el mismo ID; nunca reenviar POST automáticamente. |
| `confirmed` | Evento verificado en Google. Se conserva la referencia y la exclusión operativa del intento. Una repetición vuelve a comprobar Google. |
| `review` | Resultado incierto, evento alterado o conflicto. Mantener el intervalo excluido mientras se revisa. |
| `aborted` | Se abortó antes de habilitar POST. El intervalo está liberado; la clave conserva su resultado terminal. |

No hay expiración automática de intentos inciertos. Que un GET devuelva 404 no prueba que una escritura en tránsito no vaya a completarse. Tampoco se reutilizan los intervalos de intentos confirmados tras una cancelación manual: la liberación y cancelación coordinadas requieren un hito posterior. Es una restricción conservadora del piloto, no una agenda alternativa.

## Límite de concurrencia con recepción

La exclusión en Postgres coordina ejecuciones de este flujo. No bloquea la interfaz de Google Calendar ni otros clientes externos. La comprobación posterior detecta conflictos que ya son visibles, pero una escritura manual posterior puede crear otro.

Por eso este hito se ejecuta solo con calendarios de prueba y una ventana acordada sin ediciones manuales. Para producción, recepción debe reservar mediante el mismo mecanismo de coordinación o adoptarse otra política operativa que resuelva estas carreras. No se afirma una garantía distribuida de ausencia de solapamientos con editores externos.

El ID persistido ayuda a recuperar un evento; no se usa como sustituto del control de escrituras. Google advierte que su sistema distribuido no garantiza detectar todas las colisiones de ID en el momento de creación. Se generan IDs basados en UUID y se permite un único intento de POST por solicitud.

## Archivos

- `src/booking-input.cjs`: validación compartida.
- `src/google-booking.cjs`: construcción y comprobación de eventos, decisión de disponibilidad.
- `sql/booking-operations.sql`: esquema y funciones idempotentes, sin extensiones nuevas.
- `scripts/setup-booking-operations.cjs`: preparación local y credencial limitada.
- `scripts/build-google-booking-workflow.cjs`: plantilla real y variante con respuestas de Google simuladas.
- `config/booking-google.example.json`: solicitud ficticia, anticipación y banderas deshabilitadas.
- `workflows/reserva-google-calendar.example.json`: JSON versionable con referencias ficticias.
- `tests/google-booking.test.cjs` y `scripts/test-booking-postgres.cjs`: pruebas locales y de concurrencia persistente.

Configuración local excluida de Git:

- `.local/google-calendar.json`: mapeo real de calendarios y referencia OAuth ya existentes.
- `.local/booking-postgres.json`: referencia de la credencial operativa, sin contraseña.
- `.local/booking-google.json`: referencia Postgres, solicitud de prueba y autorización por ejecución de prueba.
- `.local/n8n-workflows.json`: IDs de borradores, incluidas `googleBooking` y `persistentSimulation`.

## Reproducir las pruebas

Desde PowerShell en la raíz, detenerse si falla cualquier comando.

### Sin credenciales

```powershell
node scripts/build-booking-workflow.cjs
node scripts/build-google-booking-workflow.cjs
node --test tests/*.test.cjs
```

### Con Docker, sin Google

```powershell
node scripts/test-booking-postgres.cjs
```

La prueba crea un esquema temporal `booking_test_<hex>`, utiliza procesos y conexiones independientes para competir por solicitudes e intervalos y elimina únicamente ese esquema al terminar. No opera sobre los intentos del piloto. Verifica deduplicación, reanudación con el mismo ID, exclusión de solapamientos, independencia de profesionales, adyacencia, propiedad del intento y liberación exclusivamente anterior a escritura.

Preparar el esquema operativo real y la credencial local requiere el Postgres/n8n existentes y `.env.n8n.local`:

```powershell
node scripts/setup-booking-operations.cjs --apply
node scripts/install-drafts.cjs --booking-persistent-sim
node scripts/test-n8n.cjs --booking-persistent-sim
node scripts/test-n8n.cjs --booking-persistent-sim
```

La primera ejecución de una solicitud nueva debe indicar `insertAttempted: true`; la segunda, `false`, con el mismo ID de evento. Son ejecuciones independientes que comparten Postgres, con respuestas de Google ficticias dentro de nodos Code. La variante usa un identificador de negocio distinto para no ocupar las exclusiones de la prueba real. Si ya existe esa solicitud, ambas ejecuciones recuperan el intento existente; no borrar registros para forzar otra escritura. Para probar de nuevo una creación, usar una solicitud y un intervalo futuros diferentes.

### Reserva real en calendario de prueba

Instalar el borrador no lo ejecuta ni habilita escritura:

```powershell
node scripts/install-drafts.cjs --booking-google
```

Revisar la solicitud concreta en `.local/booking-google.json`. Debe tener fecha futura, profesional y horario dentro de jornada. La autorización del usuario para esa prueba y la ventana sin ediciones manuales son necesarias antes de poner `allowTestWrite` y `exclusiveTestWindow` en `true`.

Con esas condiciones cumplidas:

```powershell
node scripts/install-drafts.cjs --booking-google --update
node scripts/test-n8n.cjs --booking-google --allow-test-write --exclusive-test-window
node scripts/test-n8n.cjs --booking-google --allow-test-write --exclusive-test-window
```

Comparar el ID y `insertAttempted` de ambas ejecuciones. Si falla la primera, conservar el ID de solicitud y revisar el resultado: cambiarlo podría crear otra intención sobre una escritura incierta. No activar el workflow, configurar reintentos automáticos ni repetir manualmente solo el nodo de creación. La recuperación se hace ejecutando el flujo completo desde su inicio.

Al terminar la ventana autorizada, volver ambas banderas a `false` en el archivo local y actualizar el borrador con `--booking-google --update`. Esto no cancela ni borra el evento de prueba. `--update` reemplaza nodos y conexiones del borrador seleccionado, incluidos cambios del editor; no modifica los otros workflows.

Los resúmenes y diagnósticos están en `.local/google-booking-test-summary.json`, `.local/google-booking-test.log` y sus equivalentes `persistent-booking-*`. El verificador también conserva futuras entradas de resumen en `*-test-history.jsonl`. El historial de n8n y los logs pueden incluir IDs reales de calendario; no exportarlos a Git.

## Validación realizada

El 2026-12-07:

- 97 pruebas locales aprobadas, incluidos los 76 casos anteriores.
- Integración con Postgres aprobada en un esquema aislado y procesos independientes.
- n8n con Postgres real y Google simulado: primera ejecución confirmó con intento de creación; segunda confirmó el mismo ID sin intento de creación.
- Con autorización del usuario, Google creó **PRUEBA H03 - Reserva ficticia** en el calendario de prueba de Nico, **14/12/2026, 15:00–15:30, hora argentina**. GET y listado del intervalo verificaron el evento sin superposiciones.
- Una segunda ejecución real recuperó y confirmó el mismo ID, con `insertAttempted: false`. No se creó otro evento.
- El evento quedó en el calendario de prueba. El borrador quedó inactivo y sus banderas de escritura/exclusividad volvieron a `false`.
- No se provocaron errores reales de permisos, revocación OAuth ni cortes de red en Google; esas respuestas y conflictos se verificaron con datos ficticios. No se probaron escritores manuales simultáneos reales, uso con clientes, WhatsApp, Chatwoot ni despliegue. No se reinició el contenedor Postgres: la recuperación se comprobó con procesos y conexiones independientes, usando almacenamiento persistente del contenedor existente.

## Referencias técnicas

- [Google Calendar: crear eventos e IDs](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).
- [Google Calendar: listar eventos, paginación y recurrencias](https://developers.google.com/workspace/calendar/api/v3/reference/events/list).
- [n8n: consultas PostgreSQL parametrizadas](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.postgres/).
