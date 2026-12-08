# Instrucciones para Codex

Este repo contiene un piloto de turnos por WhatsApp para una barbería. El objetivo es reutilizar el flujo en otros negocios cambiando configuración, no copiando lógica.

## Antes de editar
- Leé `README.md` y `docs/piloto-barberia.md`. Si la tarea es el primer hito, leé también `docs/primer-hito.md`.
- Revisá lo que ya existe. Reutilizá convenciones, código y herramientas de prueba del repo; no reemplaces archivos que ya cumplen la función sin revisar su contenido.
- Trabajá sobre el hito pedido. No agregues servicios, dependencias ni infraestructura si no resuelven ese hito.

## Reglas del proyecto
- n8n orquesta; el canal se integra a través de una sola entrada. Chatwoot conserva el historial y controla la derivación humana. Para el primer hito se usan entradas simuladas, no WhatsApp real.
- Google Calendar es la agenda: un calendario por profesional. Postgres no replica turnos ni mensajes; si se usa, queda para configuración y datos operativos justificados.
- No ofrecer un horario fuera de jornada, que no alcance para todo el servicio o cuya disponibilidad no se pudo verificar.
- Mantener separados los datos del negocio, la lógica de disponibilidad y los adaptadores externos. No poner nombres de barberos ni IDs reales dentro de la lógica.
- No subir tokens, archivos .env reales, datos personales ni credenciales en JSON de workflows. Usar datos ficticios y variables documentadas.
- No desplegar, activar workflows, escribir en calendarios reales ni enviar WhatsApps sin autorización explícita.

## Antes de dar por terminada una tarea
- Corré las pruebas disponibles y anotá cuáles corriste y cuáles no. Si creaste lógica nueva, agregá casos de prueba que puedan ejecutarse sin credenciales.
- Documentá cómo reproducir la prueba desde el repo. Si cambia una decisión de arquitectura, actualizá el documento correspondiente en el mismo cambio.
