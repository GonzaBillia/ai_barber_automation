'use strict';

// Isolated, ephemeral test adapter. Atomic check+insert is a simulation guarantee,
// NOT a guarantee of Google Calendar. Share this instance to simulate concurrency.
function createBookingSimulator(initialResponse, faults = {}) {
  const response = JSON.parse(JSON.stringify(initialResponse));
  const events = new Map(), records = new Map(), locks = new Map();
  let createCalls = 0;
  const overlap = (a, b) => Date.parse(a.start) < Date.parse(b.end) && Date.parse(a.end) > Date.parse(b.start);
  const refs = new Map();
  const operations = { records, async withLock(key, fn) {
    const prior = locks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    locks.set(key, gate);
    await prior;
    try { return await fn(); } finally { release(); if (locks.get(key) === gate) locks.delete(key); }
  } };
  const calendar = {
    async read(prepared) {
      if (faults.readError) throw new Error('Simulated read failure');
      for (const p of prepared.professionals) refs.set(p.id, p.calendarRef);
      const out = JSON.parse(JSON.stringify(response));
      for (const event of events.values()) {
        const target = out.calendars[refs.get(event.professionalId)];
        if (target?.status === 'ok') target.busy.push({ start: event.start, end: event.end });
      }
      return out;
    },
    async create(event) {
      createCalls++;
      if (faults.create === 'reject') throw Object.assign(new Error('Rejected'), { definitive: true });
      if (faults.create === 'timeout-before') throw new Error('Timeout before write');
      const target = response.calendars[refs.get(event.professionalId)];
      if (faults.beforeCreate) { const hook = faults.beforeCreate; faults.beforeCreate = null; hook(target, event); }
      if (target?.status !== 'ok') throw Object.assign(new Error('Unverified'), { definitive: true });
      if (target.busy.some(b => overlap(b, event)) || [...events.values()].some(e => e.professionalId === event.professionalId && overlap(e, event))) {
        throw Object.assign(new Error('Conflict'), { definitive: true, code: 'conflict' });
      }
      if (!events.has(event.requestKey)) events.set(event.requestKey, { id: 'sim-' + (events.size + 1), ...event });
      if (faults.create === 'timeout-after') throw new Error('Timeout after write');
      return { ...events.get(event.requestKey) };
    },
    async find(key) {
      if (faults.findError) throw new Error('Lookup unavailable');
      return events.has(key) ? { ...events.get(key) } : null;
    }
  };
  return { calendar, operations, faults, get createCalls() { return createCalls; }, get eventCount() { return events.size; } };
}

module.exports = { createBookingSimulator };
