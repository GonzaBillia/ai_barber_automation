'use strict';

// Pure Google request/response adapter. n8n owns HTTP and Postgres operations.
function createGoogleBooking() {
  function eventBody(context, eventId) {
    return { id: eventId, summary: 'PRUEBA H03 - Reserva ficticia', status: 'confirmed', transparency: 'opaque',
      start: { dateTime: context.slot.start, timeZone: context.prepared.timezone },
      end: { dateTime: context.slot.end, timeZone: context.prepared.timezone },
      reminders: { useDefault: false },
      extendedProperties: { private: { pilot: 'h03', operationId: eventId, businessId: context.event.businessId,
        professionalId: context.slot.professionalId, serviceId: context.event.serviceId } } };
  }
  function availabilityDecision(availability, adapt, context, http, now) {
    const result = availability.calculate(context.prepared, availability.normalize(context.prepared, adapt(http, context.prepared)));
    if (result.status !== 'complete') return { canCreate: false, result: { status: 'unverifiable', code: 'calendar_unavailable' } };
    const current = Date.parse(now);
    if (!Number.isFinite(current)) throw new Error('Reloj inválido');
    if (Date.parse(context.slot.start) <= current || Date.parse(context.slot.start) < current + context.lead * 60000) {
      return { canCreate: false, result: { status: 'rejected', code: 'minimum_notice' } };
    }
    if (!result.slots.some(s => s.start === context.slot.start)) return { canCreate: false, result: { status: 'unavailable', code: 'slot_occupied' } };
    return { canCreate: true };
  }
  function reconcile(context, eventId, getResponse, listResponse) {
    const pending = code => ({ status: 'pending', code });
    const event = getResponse?.body;
    if (getResponse?.statusCode !== 200 || !event) return pending('event_unverified');
    const privateData = event.extendedProperties?.private;
    if (event.kind !== 'calendar#event' || event.id !== eventId || event.status !== 'confirmed' || event.transparency === 'transparent' ||
        Date.parse(event.start?.dateTime) !== Date.parse(context.slot.start) || Date.parse(event.end?.dateTime) !== Date.parse(context.slot.end) ||
        privateData?.pilot !== 'h03' || privateData?.operationId !== eventId || privateData?.businessId !== context.event.businessId ||
        privateData?.professionalId !== context.slot.professionalId || privateData?.serviceId !== context.event.serviceId) return pending('event_mismatch');
    const list = listResponse?.body;
    // A partial page cannot certify absence of other appointments.
    if (listResponse?.statusCode !== 200 || list?.kind !== 'calendar#events' || !Array.isArray(list.items) || list.nextPageToken) return pending('conflicts_unverified');
    let foundOwn = false;
    for (const item of list.items) {
      if (!item || typeof item.id !== 'string' || !item.id) return pending('invalid_event_list');
      if (item.id === eventId) {
        if (item.status !== 'confirmed' || item.transparency === 'transparent' ||
            Date.parse(item.start?.dateTime) !== Date.parse(context.slot.start) || Date.parse(item.end?.dateTime) !== Date.parse(context.slot.end)) return pending('event_changed');
        foundOwn = true; continue;
      }
      if (item.status === 'cancelled' || item.transparency === 'transparent') continue;
      // All-day or malformed events returned in the requested window are conservative conflicts.
      const start = Date.parse(item.start?.dateTime), end = Date.parse(item.end?.dateTime);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
          start < Date.parse(context.slot.end) && end > Date.parse(context.slot.start)) {
        return { status: 'conflict', code: 'manual_review_required', eventId };
      }
    }
    if (!foundOwn) return pending('event_not_in_list');
    return { status: 'confirmed', event: { id: eventId, ...context.slot } };
  }
  return { eventBody, availabilityDecision, reconcile };
}

module.exports = { createGoogleBooking };
