# Ejecutar el primer hito

## Qué está implementado

- Configuración ficticia en `config/negocio-demo.json`.
- Consulta, respuestas simuladas y resultados esperados en `fixtures/escenarios.json`.
- Cálculo sin dependencias externas en `src/availability.cjs`.
- Dos workflows generados en `workflows/`, sin credenciales, conexiones externas ni activación.
- Pruebas con el runner incorporado de Node.js y prueba de integración con n8n.

Requisitos: Node.js disponible en PowerShell (validado con v26.14.0). Para la integración, el entorno Docker del repo levantado (validado con n8n 3.4.4). No hay que ejecutar `npm install`.

## Probar sin Docker ni credenciales

Desde la raíz del repo:

```powershell
node --test tests/*.test.cjs
```

Las pruebas cubren el cálculo, datos inválidos, errores por calendario, límites de los intervalos, jornadas, zonas horarias, coincidencia entre fuentes y JSON generados, y la cadena de nodos Code con varios items. Esta última prueba es una simulación de los nodos; la integración con el motor real se verifica por separado.

## Crear los borradores en n8n local

La API key debe estar en `.env.n8n.local`, según [entorno-local.md](entorno-local.md). El instalador usa exclusivamente `localhost` y el puerto de `.env` (5678 si no se especifica).

```powershell
node scripts/build-workflows.cjs
node --test tests/*.test.cjs
node scripts/install-drafts.cjs
```

Detenerse si falla algún comando. El instalador crea los workflows como borradores y muestra sus URLs. Guarda los IDs en `.local/n8n-workflows.json`, excluido de Git. No activa ni ejecuta workflows. Una segunda ejecución verifica los borradores existentes sin sobrescribirlos.

También se pueden importar los JSON desde la interfaz de n8n. En ese caso el workflow manual funciona directamente porque incluye el subflujo como parámetro; para usar el verificador CLI, registrar sus IDs en `.local/n8n-workflows.json` con las claves `subworkflow` y `manual`.

## Prueba desde la interfaz

1. Abrir **H01 - Prueba manual de disponibilidad**.
2. Abrir el nodo **Elegir prueba**. En su JSON se pueden editar `scenarioId`, `verifyExpected` y `query`.
3. Dejar `scenarioId: "todos"` y `verifyExpected: true` para comprobar los tres escenarios originales.
4. Pulsar **Execute workflow**. No hace falta publicar ni activar.
5. Abrir la salida del nodo **Verificar resultados**. Debe devolver tres items, cada uno con `verification.passed: true`.

| scenarioId | Estado | Opciones (profesional + horario) |
| --- | --- | --- |
| `nico-ocupado-1600` | `complete` | 11: cinco de Nico y seis de Juan |
| `ambos-libres` | `complete` | 12: seis de cada profesional |
| `error-nico` | `partial` | 6: solo Juan |

Para ejecutar un solo escenario, cambiar `todos` por uno de esos identificadores.

Para explorar otra consulta, poner `verifyExpected: false`. Por ejemplo, cambiar `query.professionalId` a `prof-02` consulta solo a Juan; `null` consulta todos los habilitados. La salida indicará que la comparación fue deshabilitada, sin marcar falsamente la prueba como aprobada. Para conservar una nueva prueba, agregar su expectativa en el repo.

La fecha de los fixtures es fija: `2026-12-07`. Si se consulta otro día sin cambiar la cobertura simulada, el resultado será `unverifiable`; los bloques de otro día no permiten afirmar que el calendario esté libre.

## Cómo se conectan los workflows

El subflujo tiene los nodos:

`Recibir consulta → Cargar negocio ficticio → Validar consulta y jornadas → Consultar calendario simulado → Normalizar calendarios → Calcular y devolver opciones`.

El workflow manual usa **Execute Sub-workflow**, con **Source: Define Below**, y le pasa el JSON del subflujo generado. Es una opción nativa de n8n. Ambos artefactos se generan desde la misma fuente: no hay una segunda implementación manual del cálculo.

Motivo: en n8n 3.4.4 la ejecución por CLI de un subflujo por ID exige una versión publicada. La prueba inicial por ID falló con `Workflow is not active and cannot be executed`. El modo embebido permite verificar los nodos reales sin publicar. La prueba desde el editor tiene un modo de ejecución diferente de la CLI.

**Editar el borrador independiente del subflujo en n8n no actualiza la copia embebida en el workflow manual.** Para cambios duraderos, editar los archivos fuente y regenerar ambos JSON. Más adelante, al definir el ciclo de publicación, se podrá pasar a una referencia por ID.

Referencia: [Execute Sub-workflow](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.executeworkflow/).

## Repetir la integración en el motor real

Con Docker levantado y los borradores instalados, mantener **Elegir prueba** con los valores originales (`todos`, `verifyExpected: true`, consulta original):

```powershell
node scripts/test-n8n.cjs
```

El script ejecuta el workflow manual mediante `docker compose exec`, verifica los tres resultados y muestra un resumen. Usa el puerto 5681 para el broker temporal de la CLI, sin cambiar el servicio n8n que ya está corriendo. Requiere ese puerto interno libre y acceso al motor Docker.

Guarda el resultado en `.local/n8n-test-summary.json` y la salida de diagnóstico en `.local/n8n-test.log`. Los archivos quedan excluidos de Git; la clave API no se pasa a la CLI ni a los nodos. La ejecución sí genera historial local en n8n.

## Cambiar configuración o lógica

1. Editar `config/negocio-demo.json`, `fixtures/escenarios.json` o `src/availability.cjs` según corresponda.
2. Si cambia el resultado esperado, ajustar las expectativas y agregar pruebas relevantes. El verificador de los tres ejemplos usa la fecha y zona del fixture de Córdoba y la duración de 30 minutos; es código de prueba, no una regla del cálculo.
3. Regenerar y verificar:

```powershell
node scripts/build-workflows.cjs
node --test tests/*.test.cjs
```

4. Revisar los cambios de los borradores. Para reemplazarlos explícitamente con las versiones del repo:

```powershell
node scripts/install-drafts.cjs --update
node scripts/test-n8n.cjs
```

`--update` reemplaza nodos y conexiones de estos dos borradores, incluidos ajustes hechos en el editor. El script rechaza workflows activos o con otro nombre. No borrar `.local/n8n-workflows.json` para reinstalar: si falta y hay nombres coincidentes, el instalador se detiene para evitar duplicados.

## Contrato y decisiones del cálculo

- Entrada del subflujo: `{ query, scenarioId, verifyExpected }`. `query` contiene negocio, fecha y servicio, con profesional y franja opcionales. `scenarioId` y `verifyExpected` son controles de la prueba, no campos de un futuro cliente de WhatsApp.
- El negocio aporta duración, zona IANA, paso de candidatos, jornadas y servicios habilitados por profesional. Se exige un calendario distinto por profesional.
- Una jornada ausente para un día significa cerrado; un objeto de jornada faltante es configuración inválida. Se admiten varias franjas por día para descansos.
- Las franjas son del mismo día, con horas `00:00`–`23:59`; no se admiten jornadas nocturnas que crucen medianoche ni franjas superpuestas. Son límites explícitos de este hito.
- La grilla se ancla al inicio de cada franja del local. Con apertura a las 15:00 y paso de 30 minutos, una consulta desde 15:15 empieza a ofrecer a las 15:30.
- El adaptador exige cobertura desde el comienzo del día hasta el comienzo del siguiente en la zona del negocio. Respuestas incompletas, fallidas, faltantes o con bloques inválidos excluyen al profesional afectado.
- Se interpretan los bloques ocupados como `[inicio, fin)`. No se ofrece un servicio que termine fuera de la intersección entre jornadas y franja solicitada.
- La lógica usa reglas IANA, no un desplazamiento fijo. Horas locales ambiguas, inexistentes o cambios de desplazamiento durante un turno producen un error conservador, sin devolver opciones de esa ejecución.
- Una consulta o configuración inválida detiene el flujo con error. Una falla de calendario produce errores estructurados por profesional y permite conservar opciones verificadas de los demás.
- Salida: `{ scenarioId, query, verifyExpected, result }`. `result` contiene `businessId`, `date`, `serviceId`, `timezone`, `status`, `slots` y `errors`. Cada opción tiene `professionalId`, `start` y `end` con desplazamiento horario.
- Estados: `complete` (todas las consultas seleccionadas verificadas), `partial` (algunas fallaron) y `unverifiable` (ninguna seleccionada pudo verificarse). Una lista vacía con estado completo es distinta de una consulta fallida.
- Es una prueba histórica de fecha fija: no aplica filtro por la hora actual, anticipación mínima, feriados ni reservas concurrentes. No debe usarse para confirmar turnos reales.

## Validación realizada

El 2026-12-05:

- 36 pruebas locales aprobadas con `node --test tests/*.test.cjs`.
- Tres escenarios aprobados en el motor n8n con `node scripts/test-n8n.cjs`: 11, 12 y 6 opciones.
- Borradores recuperados por API y comparados con los nodos y conexiones generados; ambos inactivos.
- No se probó con Google Calendar, WhatsApp ni Chatwoot. No se comprobó mediante clics en el navegador; la integración se ejecutó por CLI.

El log del entorno indica que Postgres 16 tiene soporte de compatibilidad y que no hay runner Python. La prueba utilizó el runner JavaScript y terminó correctamente. No se cambiaron las versiones ni la infraestructura durante este hito.
