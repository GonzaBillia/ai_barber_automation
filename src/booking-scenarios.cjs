'use strict';

async function runBookingScenario({ createAvailability, createBooking, createBookingSimulator }, config, fixtures, emptyResponse, scenario) {
  const business = JSON.parse(JSON.stringify(config));
  business.booking = { minimumNoticeMinutes: fixtures.minimumNoticeMinutes };
  const response = JSON.parse(JSON.stringify(emptyResponse));
  const request = { ...fixtures.request };
  const ref = business.professionals.find(p => p.id === request.professionalId).calendarRef;
  if (scenario.busy) response.calendars[ref].busy.push({ start: request.start,
    end: new Date(Date.parse(request.start) + business.services.find(s => s.id === request.serviceId).durationMinutes * 60000).toISOString() });
  const faults = { ...scenario.faults };
  if (scenario.race) faults.beforeCreate = (target, event) => target.busy.push({ start: event.start, end: event.end });
  const sim = createBookingSimulator(response, faults);
  const reserve = createBooking({ availability: createAvailability(), ...sim, now: () => fixtures.now });
  const other = { ...request, requestId: request.requestId + '-otra' };
  let results;
  if (['duplicate', 'concurrent', 'professionals'].includes(scenario.mode)) {
    if (scenario.mode === 'professionals') other.professionalId = business.professionals.find(p => p.id !== request.professionalId).id;
    results = await Promise.all([reserve(business, request), reserve(business, scenario.mode === 'duplicate' ? request : other)]);
  } else {
    results = [await reserve(business, request)];
    if (scenario.mode === 'recover') faults.findError = false;
    if (['repeat', 'recover', 'pending'].includes(scenario.mode)) results.push(await reserve(business, request));
    if (scenario.mode === 'pending') results.push(await reserve(business, other));
  }
  const statuses = results.map(r => r.status);
  if (JSON.stringify(statuses) !== JSON.stringify(scenario.expected) || sim.eventCount !== scenario.events || sim.createCalls !== scenario.writes) {
    throw new Error('No coincide el escenario de reserva: ' + scenario.id);
  }
  if (['repeat', 'duplicate', 'recover'].includes(scenario.mode) && results[1].status === 'confirmed' && results[0].status === 'confirmed' && results[0].event.id !== results[1].event.id) throw new Error('Reserva duplicada');
  return { scenarioId: scenario.id, results, verification: { passed: true, statuses, events: sim.eventCount, writes: sim.createCalls } };
}

module.exports = { runBookingScenario };
