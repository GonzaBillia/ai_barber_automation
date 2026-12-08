# Hito 01 · Disponibilidad para dos barberos

Ver el [plan de implementación del workflow](plan-primer-hito.md): estructura, entradas y salidas, reglas, escenarios de prueba y orden de trabajo.

Implementación local disponible: [cómo ejecutar y reproducir las pruebas](prueba-manual.md).

## Entregable
Una forma ejecutable y probada de calcular disponibilidad con datos ficticios de calendario. Empezar con una respuesta simulada compatible conceptualmente con FreeBusy; no pedir credenciales. Si el repo ya tiene n8n local, el cálculo puede entrar como subflujo de borrador. Si no, elegir la forma más simple de probarlo, sin instalar infraestructura por adelantado.

## Ejemplo y criterios de aceptación
- Día fijo de prueba: lunes 2026-12-07, zona `America/Argentina/Cordoba`.
- Local, Nico y Juan: 15:00–18:00. Servicio «Corte»: 30 min. Para el ejemplo, candidatos cada 30 min.
- Ocupado para Nico: 16:00–16:30. Juan no tiene bloques ocupados.
- **Dado** ese bloqueo, **cuando** se consulta disponibilidad, **entonces** Juan aparece a las 16:00 y Nico no. Ambos pueden aparecer a las 16:30.
- Un intervalo que empieza antes de un bloqueo y termina dentro de él tampoco es válido. Un turno puede comenzar justo cuando termina un bloqueo. Comparar intervalos como `[inicio, fin)`.
- Si falla la consulta de Nico, no ofrecer a Nico; seguir mostrando opciones verificadas de Juan. Un fin que excede el horario de trabajo tampoco se ofrece.
- El cálculo no escribe reservas ni envía mensajes. Dejar instrucciones reproducibles para correr las pruebas desde PowerShell usando las herramientas presentes en el repo.

## Segunda prueba, después de la local

Variante implementada y validada: [consulta de solo lectura a Google Calendar](google-calendar.md).
Con autorización y dos calendarios de prueba, cargar el bloqueo manualmente solo en Nico y repetir el caso. No usar calendarios de clientes reales.

## Pedido inicial para Codex
> Leé AGENTS.md y docs/primer-hito.md. Revisá qué hay instalado y qué estructura ya tiene el repo. Implementá solo el cálculo de disponibilidad con un calendario simulado y pruebas reproducibles, sin introducir infraestructura por adelantado. No conectes WhatsApp ni modifiques Google Calendar.
