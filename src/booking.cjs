'use strict';
const { prepareBookingInput } = require('./booking-input.cjs');

// Injected ports; no network, storage, business data or wall-clock dependency.
function createBooking({ availability, calendar, operations, now }) {
  const overlap = (a, b) => Date.parse(a.start) < Date.parse(b.end) && Date.parse(a.end) > Date.parse(b.start);
  return async function reserve(config, request) {
    const { prepared, lead, slot, key, identity, event } = prepareBookingInput(availability, config, request);
    const pending = { status: 'pending', code: 'creation_unresolved', requestId: request.requestId };
    // The port must serialize all requests for this business, including repeated IDs.
    return operations.withLock(config.id, async () => {
      const previous = operations.records.get(key);
      if (previous && previous.identity !== identity) return { status: 'rejected', code: 'request_id_conflict' };
      async function reconcile(record) {
        try {
          const found = await calendar.find(key);
          if (!found || typeof found.id !== 'string' || !found.id ||
              ['businessId', 'serviceId', 'professionalId', 'start', 'end', 'requestKey'].some(k => found[k] !== event[k])) return pending;
          record.result = { status: 'confirmed', requestId: request.requestId,
            event: { id: found.id, ...slot } };
          return record.result;
        } catch { return pending; }
      }
      if (previous) return previous.result || reconcile(previous);
      let current = Date.parse(now());
      if (!Number.isFinite(current)) throw new Error('Reloj inválido');
      const timely = s => Date.parse(s.start) > current && Date.parse(s.start) >= current + lead * 60000;
      if (!timely(slot)) return { status: 'rejected', code: 'minimum_notice' };
      const claims = [...operations.records.values()].filter(r => !r.result && r.event.businessId === config.id);
      const claimed = s => claims.some(r => r.event.professionalId === s.professionalId && overlap(r.event, s));
      if (claimed(slot)) return { status: 'pending', code: 'slot_pending' };
      let result;
      try {
        result = availability.calculate(prepared, availability.normalize(prepared, await calendar.read(prepared)));
      } catch { return { status: 'unverifiable', code: 'calendar_unavailable' }; }
      if (result.status !== 'complete') return { status: 'unverifiable', code: 'calendar_unavailable' };
      current = Date.parse(now());
      if (!Number.isFinite(current)) throw new Error('Reloj inválido');
      if (!result.slots.some(s => s.start === slot.start)) return { status: 'unavailable',
        alternatives: result.slots.filter(s => timely(s) && !claimed(s)) };
      if (!timely(slot)) return { status: 'rejected', code: 'minimum_notice' };
      const record = { identity, event };
      operations.records.set(key, record);
      try {
        await calendar.create(event);
      } catch (error) {
        // Only the adapter can certify that no write occurred.
        if (error?.definitive === true) {
          record.result = { status: 'rejected', code: error.code === 'conflict' ? 'calendar_conflict' : 'creation_failed' };
          return record.result;
        }
      }
      // Even a successful create response is not sufficient: read back the event.
      return reconcile(record);
    });
  };
}

module.exports = { createBooking };
