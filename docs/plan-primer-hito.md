# Plan del primer hito: disponibilidad simulada

Estado: implementado y probado con datos ficticios. Ver [guía de ejecución y validación](prueba-manual.md).

Decisión de implementación: el workflow manual invoca una copia generada del subflujo mediante **Source: Define Below**. Esto permite probar por CLI en n8n 3.4.4 sin publicar workflows. El JSON independiente y el embebido se generan desde las mismas fuentes; los cambios en el borrador independiente no se propagan automáticamente. La guía explica la regeneración y actualización.

## Objetivo y alcance

Construir un subflujo reutilizable que responda qué horarios están disponibles y con qué profesional, acompañado de un workflow manual para probarlo con datos simulados. Consultar disponibilidad no reserva un turno.

Este plan desarrolla los criterios de [primer-hito.md](primer-hito.md) y respeta las decisiones de [piloto-barberia.md](piloto-barberia.md).

Quedan fuera las reservas, cancelaciones, WhatsApp, Chatwoot, IA y conexiones reales a Google Calendar. Los workflows se prepararán como borradores sin activar. No hacen falta servicios, dependencias ni tablas nuevas en Postgres para este diseño.

## Estructura de los workflows

### Workflow de prueba

1. Ejecutar manualmente.
2. Preparar la consulta y el escenario ficticio.
3. Invocar el subflujo de disponibilidad.
4. Comparar el resultado con lo esperado.

Los escenarios se podrán cambiar sin modificar la lógica de disponibilidad.

### Subflujo de disponibilidad

| Etapa | Responsabilidad |
| --- | --- |
| Recibir consulta | Recibir negocio, fecha, servicio y, opcionalmente, profesional y franja. |
| Cargar configuración | Obtener zona horaria, jornadas, servicios, duraciones y profesionales habilitados. |
| Validar | Rechazar fechas inválidas, servicios desconocidos y configuraciones incompletas. |
| Consultar calendarios simulados | Obtener bloques ocupados ficticios por profesional, con una respuesta conceptualmente compatible con FreeBusy. |
| Normalizar respuestas | Distinguir un calendario consultado sin bloqueos de uno faltante, inválido o con error. |
| Calcular disponibilidad | Generar candidatos por profesional y descartar los que incumplan las reglas. |
| Devolver resultado | Entregar opciones verificadas, estado de consulta y errores por profesional. |

## Separación de responsabilidades

- **Configuración del negocio:** nombres, identificadores, zona horaria, jornadas, servicios, duraciones y profesionales habilitados. Puede comenzar como datos ficticios en un nodo dedicado.
- **Adaptador de calendario:** convierte los datos simulados a un formato común. Más adelante podrá reemplazarse por Google Calendar sin reescribir el cálculo.
- **Cálculo de disponibilidad:** recibe datos normalizados; no contiene nombres de barberos, IDs reales, credenciales ni detalles de Google.

La lógica probada fuera de n8n será la misma que utilice el workflow. No mantener dos implementaciones independientes del cálculo.

## Entrada conceptual

```json
{
  "businessId": "barberia-demo",
  "date": "2026-12-07",
  "serviceId": "corte",
  "professionalId": null,
  "timeWindow": {
    "start": "15:00",
    "end": "18:00"
  }
}
```

`professionalId: null` consulta todos los profesionales habilitados para el servicio. La duración se obtiene de la configuración; no la decide quien envía la consulta. La selección del escenario simulado pertenece al workflow de prueba, no a la futura entrada del cliente.

Antes de implementar se concretarán los formatos de configuración, respuesta del adaptador y salida del subflujo.

## Reglas de disponibilidad

1. Usar la intersección de la jornada del local, la jornada del profesional y la franja solicitada.
2. Exigir que la duración completa del servicio quepa dentro de esa ventana.
3. Evaluar los bloqueos de cada profesional de forma independiente.
4. Descartar cualquier candidato que se superponga con un bloqueo, incluso si comienza antes del bloqueo y termina dentro de él.
5. Comparar intervalos como `[inicio, fin)`: un turno puede terminar justo cuando comienza un bloqueo o comenzar justo cuando termina.
6. No interpretar errores, calendarios faltantes ni respuestas inválidas como disponibilidad libre.
7. Usar explícitamente `America/Argentina/Cordoba` y devolver fechas con desplazamiento horario.
8. Mantener separados el intervalo entre candidatos y la duración del servicio. Ambos son 30 minutos en el ejemplo, pero representan conceptos diferentes.

## Salida y tratamiento de errores

La respuesta contendrá opciones con identificador de profesional, inicio y fin, además del estado de la consulta y los errores por profesional.

- Si todas las consultas necesarias se verifican, devolver el resultado completo, aunque no haya opciones libres.
- Si falla un profesional, excluir sus opciones y conservar las verificadas de los demás, indicando un resultado parcial.
- Si fallan todos, indicar que la disponibilidad no pudo verificarse.

Una agenda verificada sin horarios libres es diferente de una disponibilidad no verificable. Ninguno de estos resultados confirma una reserva.

## Escenario principal

- Fecha fija: lunes 2026-12-07.
- Zona: `America/Argentina/Cordoba`.
- Jornada del local, Nico y Juan: 15:00–18:00.
- Servicio: Corte, 30 minutos.
- Candidatos cada 30 minutos.
- Nico ocupado de 16:00 a 16:30; Juan sin bloques ocupados.

| Inicio | Nico | Juan |
| --- | --- | --- |
| 15:00 | Disponible | Disponible |
| 15:30 | Disponible | Disponible |
| 16:00 | Ocupado | Disponible |
| 16:30 | Disponible | Disponible |
| 17:00 | Disponible | Disponible |
| 17:30 | Disponible | Disponible |

No ofrecer las 18:00: el servicio terminaría fuera de jornada.

## Casos de prueba

- Escenario principal: el bloqueo de Nico no afecta a Juan.
- Calendarios verificados sin bloqueos.
- Candidato que comienza antes de un bloqueo y termina dentro.
- Turno que termina justo cuando comienza un bloqueo.
- Turno que comienza justo cuando termina un bloqueo.
- Servicio que excede el cierre.
- Diferencias entre jornada del local y del profesional.
- Error de un calendario y error de todos.
- Calendario faltante o bloques ocupados inválidos.
- Datos de entrada inválidos.
- Consulta limitada a un profesional.

Las pruebas se ejecutarán sin credenciales. Al implementar, documentar los comandos reproducibles desde PowerShell usando las herramientas disponibles en el repo.

## Orden de implementación

1. Definir los formatos de configuración, consulta, respuesta del adaptador y salida.
2. Implementar el cálculo con pruebas reproducibles desde PowerShell.
3. Integrar la misma lógica en el subflujo de n8n.
4. Crear el workflow manual de escenarios y verificar resultados.
5. Guardar los workflows exportados y las instrucciones en el repo, sin secretos ni datos reales.

El hito estará terminado cuando el cálculo y los workflows de prueba cumplan los casos de aceptación y la ejecución pueda reproducirse desde el repo. La prueba posterior con calendarios de Google requiere autorización y calendarios de prueba, según el documento del primer hito.
