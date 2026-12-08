# Automatizaciones de WhatsApp · Piloto de barbería

Base reutilizable para tomar turnos. El primer objetivo es demostrar que un bloqueo en la agenda de un barbero no quita ese horario de la agenda de otro.

## Por dónde empezar
- [Hoja de ruta: hitos completados y pendientes](docs/hoja-de-ruta.md)
- [Alcance y decisiones del piloto](docs/piloto-barberia.md)
- [Plan de información y reglas: Sheets, publicación en Postgres y agente de IA](docs/configuracion-y-reglas.md)
- [Primer hito: disponibilidad para dos barberos](docs/primer-hito.md)
- [Segundo hito: reservas simuladas, duplicados y conflictos](docs/segundo-hito.md)
- [Tercer hito: reservas en Google Calendar de prueba y coordinación persistente](docs/tercer-hito.md)
- [Ejecutar la prueba manual y las pruebas automáticas](docs/prueba-manual.md)
- [Consultar calendarios de prueba de Google desde n8n](docs/google-calendar.md)
- [Archivos de workflows y cómo regenerarlos](workflows/README.md)
- [Instrucciones para Codex](AGENTS.md)

La ficha de [Notion](https://app.notion.com/p/42ae31e0843f81e78a63fc26d96aabf1) conserva el historial de diseño, incluidas propuestas reemplazadas. Para implementar el piloto, seguir las decisiones de este repo.

El repo incluye el entorno local de n8n y PostgreSQL, disponibilidad y reservas simuladas, y una reserva validada en Google Calendar de prueba con deduplicación persistente. Los workflows son borradores manuales. La escritura de prueba queda bloqueada por defecto. La conversación, WhatsApp, Chatwoot, coordinación con ediciones manuales en producción y despliegue siguen pendientes.

Los hitos H01–H03 están completados dentro de sus alcances de prueba. El próximo hito planificado, H04, incorpora la configuración del negocio en Google Sheets y un botón **Validar y publicar**, con validación en n8n y versiones publicadas en Postgres, sin construir un panel propio. Este mecanismo todavía no está implementado. Luego siguen H05 (conversación simulada), H06 (WhatsApp/Chatwoot) y H07 (piloto y preparación productiva). La hoja de ruta conserva criterios de cierre, dependencias y límites pendientes.

Desde PowerShell en la raíz, con Node.js disponible:

```powershell
node --test tests/*.test.cjs
```

Ver [la guía de prueba](docs/prueba-manual.md) para generar los JSON, crear los borradores en n8n y ejecutar los escenarios.
