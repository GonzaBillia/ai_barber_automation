'use strict';

function prepareBookingInput(availability, config, request) {
  if (!request || typeof request.requestId !== 'string' || !request.requestId.trim() ||
      typeof request.professionalId !== 'string' || !request.professionalId.trim()) throw new Error('Solicitud inválida');
  const prepared = availability.prepare(config, request);
  const lead = config.booking?.minimumNoticeMinutes;
  if (!Number.isInteger(lead) || lead < 0) throw new Error('Anticipación mínima inválida');
  if (typeof request.start !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(request.start) ||
      !Number.isFinite(Date.parse(request.start)) || new Date(request.start.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== request.start.slice(0, 10)) throw new Error('Inicio inválido');
  const selected = prepared.professionals[0];
  const empty = { timeMin: prepared.timeMin, timeMax: prepared.timeMax,
    calendars: { [selected.calendarRef]: { status: 'ok', busy: [] } } };
  const possible = availability.calculate(prepared, availability.normalize(prepared, empty)).slots;
  const slot = possible.find(s => Date.parse(s.start) === Date.parse(request.start));
  if (!slot) throw new Error('Horario fuera de jornada, fecha o grilla');
  const key = JSON.stringify([config.id, request.requestId]);
  const identity = JSON.stringify([config.id, request.serviceId, slot.professionalId, slot.start, slot.end]);
  const event = { ...slot, businessId: config.id, serviceId: request.serviceId, requestKey: key };
  return { prepared, lead, slot, key, identity, event };
}

module.exports = { prepareBookingInput };
