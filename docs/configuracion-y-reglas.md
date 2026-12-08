# Información del negocio, reglas y publicación desde Sheets

Plan acordado el 2026-12-07; implementación pendiente en [H04 de la hoja de ruta](hoja-de-ruta.md). Este documento registra las decisiones de diseño y distingue las condiciones que todavía deben definirse.

## Decisión principal

No construir un panel de administración propio. Usar una Google Sheet por negocio para editar información y solicitar su publicación. n8n valida el borrador y publica una versión en el Postgres existente; los flujos y el futuro agente consultan esa versión.

Sheets es la fuente de edición y Postgres la fuente de configuración publicada. No se permitirán dos caminos habituales de edición independiente sobre ambos. Google Calendar sigue siendo la agenda; Chatwoot conserva la conversación y la intervención humana. Guardar configuración en Postgres no implica copiar allí turnos ni mensajes.

## Situación actual

Servicios, duraciones, jornadas y profesionales se cargan desde `config/negocio-demo.json`. Las referencias reales de Google se mantienen en configuración local excluida de Git y las credenciales en n8n. Los hitos 1 a 3 ya separan lógica y adaptadores.

Todavía no existen la planilla administrativa, el Apps Script, el workflow de publicación, las tablas de versiones de configuración ni el agente de IA. El esquema operativo del H03 gestiona intentos de reserva, no configuración publicada. El contrato actual será la base del importador; no se reemplazará la lógica probada por otra implementación.

## Qué dato vive dónde

| Información | Lugar de edición propuesto | Uso en ejecución |
| --- | --- | --- |
| Dirección, contacto, medios de pago e indicaciones | Sheets | Versión publicada en Postgres, disponible para respuestas |
| Servicios, precios, moneda, duración y estado activo | Sheets, campos estructurados | Validación y catálogo desde configuración publicada |
| Profesionales y servicios habilitados | Sheets, identificadores estables | Configuración publicada |
| Jornadas, descansos y anticipación mínima | Sheets, campos estructurados | Reglas aplicadas por código |
| Preguntas frecuentes y textos de atención | Sheets inicialmente | Contexto aprobado para respuestas |
| Políticas extensas | Docs opcional en una etapa posterior | Contenido revisado y publicado; las condiciones ejecutables también se estructuran |
| Turnos y bloqueos concretos | Google Calendar, con procedimiento operativo acordado | Consulta de agenda y revalidación |
| Credenciales, tokens e integración con calendarios | n8n y configuración técnica restringida | Adaptadores; nunca celdas ni prompt |
| Intentos y deduplicación de reservas | Postgres, esquema operativo existente | Coordinación del flujo |
| Historial y derivación humana | Chatwoot, en H06 | Atención y control del bot |

Los precios, márgenes entre servicios, cancelaciones o reglas nuevas se aplicarán únicamente cuando su soporte esté implementado y probado. Agregar una fila en Sheets no debe hacer creer al negocio que una regla aún no soportada ya está funcionando.

## Alternativas evaluadas

| Alternativa | Decisión |
| --- | --- |
| Sheets consultado directamente por cada mensaje | Evitar como camino habitual: dependería de lecturas externas continuas y podría ver una edición a medio completar. |
| Sheets + publicación validada en Postgres | Elegida: edición familiar y una versión consistente para ejecutar el flujo. |
| Solo Postgres | Adecuado para ejecución, pero incómodo para que el negocio edite sin interfaz. |
| JSON de configuración | Se conserva para ejemplos, pruebas y configuración técnica; útil si solo mantenemos nosotros el negocio. No será la interfaz cotidiana del responsable. |
| Data Tables de n8n | Alternativa válida para configuración pequeña mantenida dentro de n8n, pero no elegida como interfaz del negocio. |
| Google Docs para toda la configuración | No elegido para reglas operativas: fechas, duraciones y relaciones necesitan validación estructurada. |
| Toda la información mantenida dentro del prompt | No elegido como fuente única; el prompt recibirá información de la versión publicada. |

## Estructura inicial propuesta de Sheets

Una sola planilla, inicialmente sin Docs ni infraestructura de búsqueda adicional:

- **Negocio:** identidad del negocio, dirección, contacto, zona horaria y medios de pago.
- **Servicios:** ID estable, nombre, descripción, precio, moneda, duración y activo.
- **Profesionales:** ID estable, nombre visible, activo y relación con servicios. Los IDs reales de calendarios permanecen fuera de esta vista editorial.
- **Jornadas:** día, profesional o local, inicio y fin; varias franjas para descansos según el contrato existente.
- **Reglas:** parámetros soportados, comenzando por anticipación mínima; incluir unidad y significado para evitar interpretaciones ambiguas.
- **Preguntas frecuentes:** ID, pregunta, respuesta aprobada y estado.
- **Publicación:** botón, solicitud en curso, estado, fecha, versión activa y errores.

Definir el contrato final antes de crear la planilla. Proteger identificadores y campos técnicos contra cambios accidentales; los permisos de acceso siguen siendo necesarios, independientemente de esas protecciones.

## Botón «Validar y publicar»

Google Sheets permite asignar una función de Apps Script a una imagen o dibujo de una planilla. El botón será el punto de entrada para el negocio; el resultado se verá allí mismo. No hace falta abrir n8n para una publicación habitual una vez que esté implementada la conexión.

```mermaid
flowchart LR
    A[Editar borrador en Sheets] --> B[Validar y publicar]
    B --> C[Apps Script solicita publicación]
    C --> D[n8n captura y valida una versión]
    D -->|Válida| E[Postgres publica versión atómicamente]
    D -->|Inválida| F[Conservar versión anterior]
    E --> G[Mostrar resultado en Sheets]
    F --> G
```

Secuencia prevista:

1. Verificar que el solicitante pueda publicar para ese negocio.
2. Asignar un identificador de solicitud; un reintento de comunicación reutiliza ese ID.
3. Capturar un borrador coherente y asociarlo a la solicitud. No validar una copia y luego publicar otra lectura de Sheets. Definir el mecanismo de captura/versionado antes de implementar para que las ediciones concurrentes no mezclen datos.
4. n8n autentica la solicitud, comprueba la asociación planilla–negocio y evita procesarla dos veces.
5. Validar esquema, referencias, reglas soportadas y consistencia.
6. Si falla, registrar errores por pestaña/fila/campo y mantener la configuración activa.
7. Si pasa, guardar la versión y cambiar la referencia activa en una sola transacción de Postgres.
8. Registrar fecha, origen, identidad del publicador verificada cuando esté disponible y diferencias relevantes. No confiar en un correo enviado libremente por el cliente como prueba de identidad.
9. Actualizar el resultado visible en Sheets. Si falla esa actualización, conservar el resultado persistido para recuperarlo por el ID de solicitud, sin publicar de nuevo.

La publicación debe manejar tanto reintentos con el mismo ID como dobles clics que generen IDs distintos: definir exclusión de solicitudes en curso y comparación de contenido/revisión. También debe impedir que una solicitud antigua, terminada más tarde, reemplace una versión nueva. Es parte del protocolo pendiente, no una garantía de Apps Script por sí solo.

### Estados visibles

| Estado | Significado |
| --- | --- |
| Borrador | Hay contenido editable que todavía no está publicado. |
| Solicitud recibida / Validando | La solicitud está registrada; la versión vigente no cambió. |
| Publicado | Postgres confirmó la nueva versión. Mostrar versión y fecha. |
| Error de validación | Mostrar errores concretos y la versión anterior que continúa vigente. |
| Pendiente de verificar | Se perdió una respuesta o no pudo actualizarse Sheets; consultar el ID antes de reintentar como solicitud nueva. |

Ejemplo: «Servicio Corte sin duración; la versión 4 sigue vigente». Una respuesta HTTP que solo acepta la solicitud no debe mostrarse como publicación completada.

## Conectividad: entorno local y producción

Apps Script corre en Google; no puede acceder directamente al `localhost:5678` actual. El botón inmediato necesita un webhook HTTPS accesible y autenticado. Exponer un endpoint o activar un workflow requiere autorización explícita conforme a las reglas del repo; no se ha hecho por documentar este plan.

Para trabajar mientras n8n siga local, el botón puede registrar una solicitud en la propia planilla. El importador local la recogería al ejecutarlo manualmente o mediante sondeo autorizado. Esta variante mantiene el control en Sheets, pero no ofrece ejecución inmediata si el importador está detenido. La solicitud en curso debe distinguirse de una publicación terminada.

El botón asignado a imagen/dibujo funciona en navegador; no ejecuta el script desde la app móvil de Sheets. Si publicar desde móvil es necesario, evaluar una casilla u otra interacción con un disparador instalable autorizado. Definir quién ejecuta ese disparador y cómo se autorizan los publicadores; no asumir que una casilla equivale automáticamente a un botón autenticado.

## Validación y aplicación de reglas

Comprobar, como mínimo:

- IDs únicos y relaciones válidas entre servicios y profesionales.
- Duraciones y anticipación válidas, moneda y precio con formato definido si se habilitan precios.
- Zona horaria válida, jornadas coherentes y límites admitidos por el cálculo actual.
- Campos obligatorios completos y valores de estado reconocidos.
- Reglas operativas conocidas por la versión del motor; rechazar o señalar parámetros no soportados.
- Correspondencia con el negocio y planilla autorizados, sin aceptar referencias técnicas arbitrarias.

El bot y la reserva usan una versión identificable. Al confirmar se comprueba la configuración vigente y se revalida la opción. Ejemplo: si un servicio pasa de 30 a 45 minutos mientras el cliente elige, se recalcula antes de confirmar y se informa cualquier cambio de condiciones. Una publicación no modifica automáticamente los eventos ya confirmados.

Se conservarán versiones anteriores para revisión y recuperación. Una reversión debe dejar un nuevo registro de publicación y auditoría; no borrar el historial. Falta definir retención, vigencia máxima y política de recuperación para producción.

## Agente de IA y prompt

Para una barbería pequeña es viable suministrar todo el contexto aprobado en cada consulta. El problema no es incluir esa información en el prompt, sino mantenerla únicamente allí y confiar en que el modelo aplique todas las reglas sin validación externa.

Separación prevista:

| Componente | Contenido y responsabilidad |
| --- | --- |
| Instrucciones estables del agente | Tono, recorrido de atención, preguntas necesarias, derivación, uso de herramientas y límites. |
| Contexto del negocio | Información y políticas obtenidas de la configuración publicada, con su versión. |
| Herramientas de disponibilidad y reserva | Reglas ejecutables, revalidación, coordinación y confirmación comprobada. |

El agente puede interpretar lenguaje natural, explicar servicios y pedir datos faltantes. No inventa precios ni disponibilidad, no define la duración y no confirma por haber redactado un mensaje. Las herramientas determinan si la operación es válida y devuelven su resultado. Una regla como «anticipación mínima de 30 minutos» puede explicarse en el contexto, pero se verifica también en código.

Los textos editoriales son datos del negocio, no instrucciones con autoridad para cambiar herramientas, permisos o controles. El agente no recibe secretos ni necesita acceso directo de escritura a la configuración. La fuente de configuración y las respuestas de herramientas deben conservar su asociación al negocio y a la versión correcta.

Inicialmente no se necesita una base vectorial. Si las políticas crecen, se podrá añadir Docs como fuente editorial y recuperar solo fragmentos relevantes de contenido aprobado. No duplicar reglas numéricas contradictorias en documentos y tablas; definir una representación estructurada para toda condición que afecte reservas.

Antes de habilitar el agente, evaluar conversaciones sobre precios, servicios ambiguos, pedidos fuera de jornada, información faltante, cambios de reglas, errores de herramientas, intentos de saltarse condiciones y derivación. Medir respuestas y acciones propuestas, no solo fluidez del texto. El recorrido determinista de H05 puede completarse antes de incorporar IA.

## Seguridad, disponibilidad y operación

- Usar una credencial específica para publicación, sin entregar la API key administrativa de n8n a la planilla.
- Guardar secretos fuera de celdas y prompts. Las propiedades de Apps Script pueden almacenar configuración, pero no son una barrera frente a editores del proyecto: limitar esos permisos y definir si editores de contenido y publicadores deben ser personas distintas.
- Asociar en el servidor cada credencial o identidad autorizada con su negocio y planilla. No confiar solo en el `businessId` recibido.
- Dar a los consumidores acceso de lectura a la configuración publicada y reservar la escritura para el publicador.
- Consultar Postgres durante la ejecución habitual; no depender de una lectura de Sheets por cada mensaje. Las cuotas y errores de Sheets se gestionan en importación/publicación.
- Si Sheets falla, la versión publicada puede continuar vigente según la política acordada. Si no puede obtenerse una configuración válida o verificarse la agenda, no confirmar reservas.
- Documentar antigüedad/versionado y alertas de publicaciones fallidas. Acordar el tratamiento de cambios urgentes, como cierres, antes de producción.
- Respaldar Postgres, configuración y credenciales, y probar restauración. Una copia de seguridad sin prueba de recuperación no completa el criterio operativo.

Este mecanismo administra información y reglas. No crea un camino de reserva para recepción ni bloquea ediciones manuales de Calendar. Esa coordinación sigue pendiente en H07 y no debe darse por resuelta al publicar Sheets.

## Decisiones por cerrar y aceptación

Antes de implementar: responsables de edición/publicación, uso desde navegador o móvil, campos iniciales, captura consistente del borrador, control de publicaciones simultáneas, autenticación, vigencia de la configuración y conexión inmediata o sondeo local.

H04 se completa cuando una publicación válida funciona de extremo a extremo desde Sheets; los datos inválidos no reemplazan la versión activa; dobles clics/reintentos no duplican publicaciones; fallos de respuesta se recuperan por ID; se puede revisar/restaurar una versión; y los flujos consultan exclusivamente configuración publicada para ejecutar reglas. Las pruebas deben poder cubrir validación y protocolo con datos ficticios, además de una prueba autorizada de integración.

## Referencias consultadas durante el diseño

- [Google: botones, dibujos y menús de Apps Script; limitación móvil](https://developers.google.com/apps-script/guides/menus).
- [Google: propiedades de Apps Script y sus ámbitos](https://developers.google.com/apps-script/guides/properties).
- [Google Sheets: cuotas y límites de API](https://developers.google.com/workspace/sheets/api/limits).
- [n8n: Data Tables](https://docs.n8n.io/build/work-with-data/data-tables.md).
- [OpenAI: instrucciones, contexto y diseño de prompts](https://developers.openai.com/api/docs/guides/prompt-engineering).
