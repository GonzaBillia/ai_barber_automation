# Workflows como código

Estos JSON contienen nodos, conexiones, parámetros y código de los workflows. Se pueden inspeccionar, comparar en Git e importar en n8n.

| Archivo | Contenido |
| --- | --- |
| [disponibilidad-simulada.json](disponibilidad-simulada.json) | Subflujo reutilizable de disponibilidad con calendarios ficticios. |
| [prueba-manual.json](prueba-manual.json) | Ejecución manual de los tres escenarios y comparación con sus expectativas; incluye el subflujo generado como parámetro. |
| [prueba-google-calendar.example.json](prueba-google-calendar.example.json) | Variante de lectura de Google Calendar con referencias ficticias a calendarios y credencial. |
| [prueba-reservas.json](prueba-reservas.json) | Hito 2: 12 escenarios de reservas simuladas, duplicados, conflictos y reconciliación. |
| [reserva-google-calendar.example.json](reserva-google-calendar.example.json) | Hito 3: reserva en calendario de prueba con registro persistente. Referencias ficticias y escritura bloqueada por defecto. |

## Fuentes y regeneración

Editar las fuentes y regenerar los JSON para mantener sincronizados el cálculo, las pruebas y el subflujo embebido:

- `src/availability.cjs`: validación y cálculo compartidos.
- `src/google-freebusy.cjs`: adaptación de la respuesta de Google.
- `src/verify-scenario.cjs`: comparación con las expectativas de prueba.
- `config/negocio-demo.json`: configuración ficticia del negocio.
- `fixtures/escenarios.json`: consultas, calendarios simulados y expectativas.
- `scripts/build-workflows.cjs` y `scripts/build-google-workflow.cjs`: estructura y parámetros de los nodos.

Desde PowerShell en la raíz del repo:

```powershell
node scripts/build-workflows.cjs
node scripts/build-google-workflow.cjs
node scripts/build-booking-workflow.cjs
node scripts/build-google-booking-workflow.cjs
node --test tests/*.test.cjs
```

Estos comandos no requieren credenciales, no contactan Google ni modifican n8n. Las pruebas comprueban que los JSON coincidan con las fuentes.

## Usar los archivos en n8n

Se pueden importar desde el editor de n8n mediante la opción de importar un archivo. La prueba simulada es autónoma. Para la variante Google hay que seleccionar la credencial y completar los calendarios; la plantilla no tiene acceso a cuentas reales.

Para instalar con la configuración local existente, seguir [la guía simulada](../docs/prueba-manual.md) o [la guía de Google Calendar](../docs/google-calendar.md). Los instaladores guardan borradores inactivos y verifican su contenido.

La configuración real de Google está en `.local/google-calendar.json`, excluida de Git. No copiar tokens, secretos, IDs reales ni historial de ejecuciones a estos JSON. Los cambios hechos directamente en el editor de n8n no se sincronizan automáticamente con el repo; trasladarlos a las fuentes antes de regenerar o actualizar los borradores.

Para reservas simuladas, seguir [la guía del hito 2](../docs/segundo-hito.md). Las fuentes son `src/booking.cjs`, `src/booking-simulator.cjs`, `src/booking-scenarios.cjs` y `fixtures/reservas.json`. El generador embebe esas mismas funciones junto con disponibilidad; la memoria de la simulación se reinicia en cada ejecución. Instalar y probar con `--booking` no modifica los borradores del hito 1.

Los hitos 2 y 3 comparten `src/booking-input.cjs`. Para la reserva Google y la prueba de persistencia, seguir [la guía del hito 3](../docs/tercer-hito.md). `--booking-google` instala el borrador real; `--booking-persistent-sim` genera otro borrador con Postgres real y respuestas Google ficticias, sin nodos HTTP. Cada variante tiene su propio ID local y solo se actualiza explícitamente. La prueba real exige autorización para la reserva concreta y una ventana sin ediciones manuales.
