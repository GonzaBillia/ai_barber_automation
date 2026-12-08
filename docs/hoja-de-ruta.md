# Hoja de ruta del piloto

Actualizada: 2026-12-07. Este documento reúne el estado del proyecto y el orden de trabajo acordado. Los detalles de implementación y las pruebas históricas permanecen en las guías de cada hito.

## Objetivo y decisiones vigentes

Construir un flujo reutilizable de reservas por WhatsApp. Cada negocio aporta su configuración; se comparte la lógica, no las credenciales ni los datos. n8n orquesta, Google Calendar es la agenda, Chatwoot conserva la conversación y controla la intervención humana, y Postgres guarda configuración publicada y datos operativos justificados.

No se construirá un panel propio para administrar información y reglas. Se usará Google Sheets como lugar de edición y solicitud de publicación; n8n validará y publicará una versión en Postgres. El futuro agente de IA recibirá información de esa versión y utilizará herramientas que apliquen las reglas en código. Ver [gestión de información, reglas y publicación](configuracion-y-reglas.md).

## Estado resumido

| Hito | Estado | Entregable |
| --- | --- | --- |
| H01 · Disponibilidad | Completado | Cálculo independiente por profesional, escenarios simulados y lectura de Google Calendar de prueba. |
| H02 · Reservas simuladas | Completado | Revalidación, deduplicación, conflictos e intentos inciertos con adaptadores en memoria. |
| H03 · Reservas en Google de prueba | Completado para el alcance de prueba | Registro persistente, coordinación entre ejecuciones y reserva real ficticia recuperada sin duplicación. |
| H04 · Configuración y publicación desde Sheets | Pendiente; diseño acordado | Planilla editable, botón de publicación, validación y versiones publicadas en Postgres. |
| H05 · Conversación simulada completa | Pendiente | Recorrido conversacional de servicio a confirmación con recuperación y correcciones. |
| H06 · WhatsApp y Chatwoot | Pendiente | Una entrada del canal, historial y derivación humana con suspensión del bot. |
| H07 · Piloto controlado y preparación productiva | Pendiente | Operación acordada con recepción, recuperación, respaldos y despliegue autorizado. |

Al incorporar la gestión de reglas como H04, los hitos originalmente conversados como 4 (conversación), 5 (canal) y 6 (piloto) pasan a ser H05, H06 y H07. Los hitos completados conservan su numeración.

## H01 · Disponibilidad

Completado y validado el 2026-12-05. Configuración ficticia separada de la lógica y de los adaptadores; un calendario por profesional. Se respetan jornadas, duración completa, cobertura verificada y límites de solapamiento. Un calendario fallido no se considera libre.

Evidencia: tres escenarios en n8n, con 11, 12 y 6 opciones. En Google de prueba, el bloqueo de Nico a las 16:00 no impidió ofrecer a Juan; ambos aparecieron a las 16:30. La integración inicial es de solo lectura.

Guías: [primer hito](primer-hito.md), [plan de implementación](plan-primer-hito.md), [prueba manual](prueba-manual.md) y [lectura de Google](google-calendar.md).

## H02 · Reservas simuladas

Completado el 2026-12-07. Reutiliza disponibilidad, valida anticipación y registra solicitudes para evitar duplicados. Confirma únicamente después de recuperar el evento simulado; los resultados inciertos quedan pendientes. Prueba competencia por intervalos, independencia de profesionales y cambios de recepción antes de insertar.

Evidencia al cierre: 76 pruebas locales y 12 escenarios en n8n. La memoria de este simulador se reinicia por ejecución; la persistencia corresponde al H03.

Guía: [segundo hito](segundo-hito.md).

## H03 · Reservas en Google Calendar de prueba

Completado el 2026-12-07 dentro de su alcance de prueba. Usa el Postgres existente para identidad de solicitudes, intervalos de exclusión operativa e intentos de escritura. Persiste la intención antes del POST y recupera el mismo evento ante repeticiones. Comprueba el evento y las superposiciones visibles antes de confirmar.

Evidencia al cierre:

- 97 pruebas locales aprobadas.
- Pruebas de concurrencia en Postgres con procesos independientes y esquema aislado.
- Dos ejecuciones de n8n con Postgres real y Google simulado: la segunda no intentó crear de nuevo.
- Con autorización, reserva ficticia en el calendario de prueba de Nico para el 14/12/2026, 15:00–15:30, hora argentina. Una segunda ejecución real recuperó el mismo ID sin otro POST.
- El evento quedó en Google; el borrador quedó inactivo y la escritura de prueba volvió a quedar deshabilitada.

Límite: la exclusión coordina escritores del flujo, no las ediciones directas de Google Calendar. La prueba se realizó en una ventana sin ediciones manuales. No implica que la operación con clientes o recepción simultánea esté lista.

Guía: [tercer hito](tercer-hito.md).

## H04 · Configuración y publicación desde Sheets

Estado: planificado, no implementado. Es el próximo hito propuesto.

Entregables:

1. Definir el contrato de configuración y una planilla por negocio, con datos estructurados de negocio, servicios, profesionales, jornadas, reglas y preguntas frecuentes.
2. Separar campos editables de identificadores y configuración técnica; conservar secretos y referencias sensibles fuera de celdas y prompts.
3. Implementar un botón **Validar y publicar** en Sheets mediante Apps Script. La planilla también mostrará estado, versión publicada, fecha y errores.
4. Implementar la solicitud autenticada, su identificador único, la captura de una versión concreta del borrador y la validación en n8n.
5. Publicar de forma atómica en Postgres, conservar versiones e historial y devolver el resultado a Sheets. Los errores mantienen la versión anterior.
6. Hacer que disponibilidad y reserva consuman la configuración publicada. Una conversación con una oferta antigua deberá revalidarse antes de confirmar.
7. Probar permisos, doble clic, reintentos, publicaciones simultáneas, errores de validación, cortes de comunicación y recuperación de una versión anterior.

Criterios de cierre: un cambio válido se publica una sola vez; uno inválido no cambia el negocio activo; las ediciones posteriores al clic no se mezclan con la solicitud; la planilla distingue solicitud recibida de publicación completada; la lógica usa la versión publicada sin consultar Sheets por cada mensaje.

Dependencia de conectividad: Apps Script no puede llamar directamente al n8n actual en `localhost`. Para el botón inmediato se requiere un endpoint HTTPS accesible y autenticado, con autorización para exponerlo y activar el workflow correspondiente. Como alternativa local, el botón registra una solicitud y n8n la consulta al ejecutar el importador o mediante sondeo autorizado. No se desplegará infraestructura solo por documentar este plan.

Detalle y decisiones por cerrar: [configuración y reglas](configuracion-y-reglas.md).

## H05 · Conversación simulada completa

Depende del contrato de configuración de H04 y de las herramientas de reserva existentes. El primer recorrido seguirá siendo determinista; no exige incorporar IA.

Entregables: servicio → fecha/franja → profesional → opciones verificadas → elección → confirmación. Permitir corregir datos, recuperar conversaciones interrumpidas y responder cuando un horario dejó de estar disponible. Definir dónde vive el estado mínimo del proceso sin duplicar el historial que luego conservará Chatwoot.

Criterios de cierre: el recorrido completo funciona con entradas simuladas; los reintentos no reservan dos veces; una respuesta pendiente o incierta nunca se presenta como confirmada; un cambio de configuración se comunica y se revalida antes de reservar.

## H06 · WhatsApp y Chatwoot

Conectar una sola entrada del canal a la conversación probada en H05. Definir el enlace técnico entre WhatsApp Cloud API, Chatwoot y n8n antes de activar; no crear caminos paralelos que respondan dos veces.

Entregables: recepción y envío autorizados de mensajes de prueba, identificación y deduplicación de entradas, historial en Chatwoot, derivación a recepción y retorno explícito al bot.

Criterios de cierre: un usuario de prueba completa una reserva; cada entrada se procesa una sola vez; al tomar la conversación una persona, el bot deja de responder hasta una devolución explícita. Probar mensajes repetidos, fallos y conversaciones interrumpidas.

## H07 · Piloto controlado y preparación productiva

Consolidar el sistema con usuarios de prueba y procedimientos claros antes de atender clientes. El entorno productivo y su despliegue requieren autorización explícita.

Entregables y condiciones de cierre:

- Acordar cómo recepción crea y modifica turnos. Sheets administra configuración; no resuelve por sí misma las escrituras simultáneas en Calendar. No se presupone construir una pantalla propia: elegir un mecanismo operativo compatible con herramientas existentes o una política de exclusión documentada.
- Resolver o acotar explícitamente las ediciones directas de Google Calendar. Mientras sean independientes del flujo no se garantiza ausencia de superposiciones con el bot.
- Definir revisión de pendientes, conflictos y fallos, responsables y procedimiento de recuperación. No liberar intentos inciertos a ciegas.
- Probar respaldos y restauración de Postgres, configuración, workflows y credenciales; conservar las claves necesarias para recuperar las credenciales cifradas.
- Establecer permisos, acceso HTTPS, alertas, retención de datos y diagnóstico sin exposición de secretos.
- Comprobar que n8n, Postgres y las dependencias externas estén disponibles; decidir qué hace el sistema cuando no puede verificar configuración o agenda.
- Verificar el recorrido completo con el negocio y documentar la operación cotidiana y la derivación humana.
- Preparar un entorno aislado por empresa para clientes reales, compartiendo la plantilla y lógica reutilizable.

## Evoluciones posteriores, sin compromiso de implementación actual

- Agente de IA para lenguaje natural, utilizando configuración publicada y herramientas verificables. Evaluarlo con conversaciones de prueba antes de habilitar acciones. No es un requisito para completar el recorrido determinista.
- Cancelaciones y reprogramaciones coordinadas con Calendar y los registros operativos, incluida la liberación segura de intervalos.
- Recordatorios.
- Google Docs como fuente editorial si las políticas o explicaciones crecen; no es necesario para la primera planilla.
- Recuperación selectiva de conocimiento si el contenido deja de ser pequeño; inicialmente no se necesita una base vectorial.

## Decisiones pendientes antes de implementar H04

Elegir quién puede editar y publicar; confirmar si se necesita publicar desde móvil; definir campos y reglas iniciales, conducta ante configuración no accesible o vencida, protocolo de publicación coherente y modalidad de conexión al n8n local. Ninguna de estas decisiones autoriza activar workflows, exponer servicios o conectar un canal real.

## Cómo mantener esta hoja de ruta

Al cerrar un hito, actualizar su estado, guía, fecha, pruebas ejecutadas y límites pendientes en el mismo cambio. Los recuentos de pruebas anteriores son evidencia histórica, no necesariamente el total actual. Las ideas planificadas no deben presentarse como funciones implementadas.

Revisión documental del 2026-12-07: se ejecutó `node --test tests/*.test.cjs`, con 97 pruebas aprobadas, y se comprobaron 34 enlaces relativos en los 11 archivos Markdown del README y `docs/`, sin destinos faltantes. En esta revisión no se repitieron integraciones con Postgres/n8n ni escrituras en Google; tampoco se ejecutaron pruebas de canal. El cambio fue exclusivamente documental.
