# Piloto de barbería: alcance y decisiones

## Objetivo
El cliente elige servicio, franja y profesional; el bot consulta horarios reales, revalida el elegido y confirma solo cuando el evento existe. Recepción trabaja sobre la misma agenda y puede seguir la conversación si recibe una derivación.

Ver la [hoja de ruta](hoja-de-ruta.md) para hitos completados, pendientes y criterios de cierre. La [gestión de información y reglas](configuracion-y-reglas.md) documenta el diseño acordado para la siguiente etapa.

## Responsabilidades
- **n8n:** orquesta disponibilidad y reservas; los primeros hitos son deterministas, sin IA. La publicación de configuración desde Sheets será otro flujo separado, todavía pendiente.
- **WhatsApp Cloud API y Chatwoot:** una sola entrada del canal. Chatwoot conserva mensajes e historial y permite derivación a recepción. Durante la atención humana, el bot no responde, hasta un retorno explícito. El primer hito no requiere conectar el canal ni decidir dónde almacenar el paso del bot.
- **Google Calendar:** fuente de turnos y bloqueos. Un calendario por profesional, visible en conjunto para recepción. El bot y recepción operan sobre los mismos calendarios. Un calendario de cierres generales es una extensión prevista, no un requisito del primer hito.
- **Postgres:** no es la agenda ni almacena una copia del chat. Puede guardar configuración, referencias o deduplicación operativa cuando la implementación lo necesite. La configuración ficticia puede empezar en un archivo.
- **Despliegue:** un entorno aislado por empresa para clientes reales; compartir el código y la plantilla, no las credenciales ni los datos.

## Regla de disponibilidad
Una franja es ofrecible solo dentro de la jornada del local y del profesional, si cabe la duración completa del servicio y no se superpone con un evento ocupado. Usar la zona del negocio. Un calendario que devuelve un error no se interpreta como libre. Si se incorpora un calendario de cierres generales y no se puede leer, no ofrecer turnos hasta verificarlo.

## Integración de prueba de Google Calendar

La segunda prueba usa una variante manual de n8n que consulta FreeBusy con una credencial OAuth guardada en n8n. El mapeo real profesional–calendario vive en `.local/google-calendar.json`, excluido de Git. Los errores se normalizan por calendario antes de reutilizar el cálculo. Ver [integración de prueba con Google Calendar](google-calendar.md).

## Fuera del primer hito
Crear o cancelar turnos, coordinar escrituras simultáneas, lidiar con cambios manuales durante una confirmación, conectar WhatsApp y Chatwoot, IA, recordatorios, panel de administración y despliegue. Resolver concurrencia y reintentos antes de confirmar reservas reales.

## Segundo hito: reservas simuladas

El [hito 2](segundo-hito.md) implementa revalidación, creación y recuperación de eventos ficticios, idempotencia por solicitud y coordinación en memoria por negocio. La lógica recibe calendario, almacén operativo y reloj como adaptadores; reutiliza el cálculo de disponibilidad. No se agregan tablas ni se replica la agenda en Postgres.

Un intento de creación incierto conserva una referencia pendiente y bloquea nuevas solicitudes solapadas hasta reconciliarse. La simulación no persiste entre ejecuciones ni coordina procesos distintos. Su comprobación e inserción indivisibles no equivalen a una garantía de Google Calendar. Antes de reservar en calendarios reales, definir persistencia operativa, coordinación con recepción y recuperación de intentos inciertos; la agenda continúa en Google.

## Tercer hito: prueba de escritura y coordinación persistente

El [hito 3](tercer-hito.md) incorpora un esquema operativo separado en el Postgres existente y una credencial limitada de n8n. Guarda referencias, identidad de solicitudes e intervalos de exclusión necesarios para deduplicar y coordinar intentos; no contiene clientes, mensajes ni una copia de los eventos. La disponibilidad se consulta siempre a Google Calendar.

Un intento de escritura se registra de forma persistente antes del POST. Las repeticiones recuperan el mismo ID de evento sin repetir creación. La confirmación exige recuperar el evento y verificar que no haya otra ocupación visible en el intervalo. Los pendientes no se liberan por vencimiento ni por ausencia en una lectura.

La exclusión solo coordina escritores de este flujo. La prueba real requiere una ventana acordada sin ediciones manuales en calendarios de prueba; el control conjunto con recepción en producción sigue pendiente. No activar ni desplegar estos borradores. La prueba del 2026-12-07 creó una reserva ficticia de Nico para el 14/12, 15:00–15:30, y una segunda ejecución recuperó el mismo evento sin crearlo otra vez.

## Gestión de información y reglas: decisión para H04

No construir un panel propio. El negocio editará una Google Sheet y solicitará la publicación mediante un botón **Validar y publicar**. Apps Script enviará una solicitud autenticada a n8n; el flujo validará una copia coherente y publicará una versión en Postgres. Los errores mantendrán la versión anterior y se mostrarán en Sheets. Deben controlarse duplicados, publicaciones concurrentes y respuestas inciertas.

Sheets será la fuente editorial y Postgres la fuente de configuración publicada. Los flujos no leerán la planilla por cada mensaje. Google Docs es opcional para contenido extenso; inicialmente basta una planilla. Secretos e identificadores técnicos sensibles permanecen fuera de las celdas y del prompt. La configuración vigente sigue en archivos hasta implementar y probar H04.

El futuro agente recibirá instrucciones estables y contexto de la versión publicada. Las reglas que afectan reservas se ejecutarán en herramientas y código, aunque también se expliquen al modelo. No se usará el prompt como fuente única de condiciones ni se incorporará una base vectorial de inicio.

Apps Script no puede llamar al `localhost` actual. El disparo inmediato requiere HTTPS accesible y autenticado; como alternativa local, registrar solicitudes en Sheets y recogerlas desde n8n. La publicación/activación de ese endpoint requiere autorización y aún no se realizó. El botón de dibujo funciona en navegador, no en la app móvil; definir otra interacción si publicar desde móvil es necesario.

Esta decisión reemplaza la propuesta de un panel para administrar configuración. No resuelve ni decide una interfaz de reservas para recepción: acordar ese procedimiento y su coordinación con Calendar sigue siendo condición del piloto productivo. Detalles, alternativas, permisos y criterios de aceptación en [configuración y reglas](configuracion-y-reglas.md).
