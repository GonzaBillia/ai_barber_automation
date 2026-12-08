const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createAvailability } = require('../src/availability.cjs');
const { createBooking } = require('../src/booking.cjs');
const { createBookingSimulator } = require('../src/booking-simulator.cjs');
const { runBookingScenario } = require('../src/booking-scenarios.cjs');
const { buildBooking } = require('../scripts/build-booking-workflow.cjs');
const config = require('../config/negocio-demo.json');
const fixtures = require('../fixtures/reservas.json');
const empty = require('../fixtures/escenarios.json').scenarios.find(s => s.id === 'ambos-libres').response;
function setup(faults = {}, now = () => fixtures.now) {
  const sim = createBookingSimulator(empty, faults);
  const business = structuredClone(config);
  business.booking = { minimumNoticeMinutes: fixtures.minimumNoticeMinutes };
  const reserve = createBooking({ availability: createAvailability(), ...sim, now });
  return { sim, business, reserve, request: { ...fixtures.request } };
}
for (const scenario of fixtures.scenarios) test('Reserva: ' + scenario.id, async () => {
  const result = await runBookingScenario({ createAvailability, createBooking, createBookingSimulator }, config, fixtures, empty, scenario);
  assert.equal(result.verification.passed, true);
});
test('ID reutilizado con otra elección es rechazado, también entre profesionales', async () => {
  const { reserve, business, request, sim } = setup();
  await reserve(business, request);
  for (const change of [{ start: '2026-12-07T16:30:00-03:00' }, { professionalId: 'prof-02' }]) {
    assert.equal((await reserve(business, { ...request, ...change })).code, 'request_id_conflict');
  }
  assert.equal(sim.eventCount, 1);
});
test('Representación UTC equivalente recupera la misma reserva', async () => {
  const { reserve, business, request, sim } = setup();
  const first = await reserve(business, request);
  assert.deepEqual(await reserve(business, { ...request, start: '2026-12-07T19:00:00Z' }), first);
  assert.equal(sim.createCalls, 1);
});
test('Entrada incompleta o configuración inválida no llegan a creación', async () => {
  const { reserve, business, request, sim } = setup();
  for (const change of [{ requestId: '' }, { professionalId: null }, { serviceId: 'unknown' }, { date: '2026-02-30' }]) {
    await assert.rejects(reserve(business, { ...request, ...change }));
  }
  for (const minimumNoticeMinutes of [-1, null, 1.5]) {
    await assert.rejects(reserve({ ...business, booking: { minimumNoticeMinutes } }, request), /Anticipación/);
  }
  assert.equal(sim.createCalls, 0);
});
test('Lectura fallida puede reintentarse y revalida antes de crear', async () => {
  const { reserve, business, request, sim } = setup({ readError: true });
  assert.equal((await reserve(business, request)).status, 'unverifiable');
  sim.faults.readError = false;
  assert.equal((await reserve(business, request)).status, 'confirmed');
  assert.equal(sim.createCalls, 1);
});
test('Duración viene del negocio, se rechazan opciones fuera de jornada o grilla', async () => {
  const { reserve, business, request } = setup();
  for (const start of ['2026-12-07T18:00:00-03:00', '2026-12-07T16:15:00-03:00', '2026-12-08T16:00:00-03:00', '2026-12-07T16:00:00']) {
    await assert.rejects(reserve(business, { ...request, start }));
  }
  const result = await reserve(business, { ...request, durationMinutes: 1, end: '2026-12-07T16:01:00-03:00' });
  assert.equal(result.event.end, '2026-12-07T16:30:00-03:00');
});
test('Pasado, instante actual y anticipación insuficiente no crean eventos', async () => {
  for (const now of ['2026-12-07T16:01:00-03:00', fixtures.request.start, '2026-12-07T15:31:00-03:00']) {
    const { reserve, business, request, sim } = setup({}, () => now);
    assert.equal((await reserve(business, request)).code, 'minimum_notice');
    assert.equal(sim.createCalls, 0);
  }
  const { reserve, business, request } = setup({}, () => '2026-12-07T15:30:00-03:00');
  assert.equal((await reserve(business, request)).status, 'confirmed');
});
test('Se vuelve a comprobar el reloj después de consultar disponibilidad', async () => {
  let count = 0;
  const { reserve, business, request, sim } = setup({}, () => ++count === 1 ? fixtures.now : request.start);
  assert.equal((await reserve(business, request)).code, 'minimum_notice');
  assert.equal(sim.createCalls, 0);
});
test('Reserva confirmada se recupera aunque haya pasado su hora', async () => {
  let now = fixtures.now;
  const { reserve, business, request, sim } = setup({}, () => now);
  const first = await reserve(business, request);
  now = '2026-12-08T20:00:00-03:00';
  assert.deepEqual(await reserve(business, request), first);
  assert.equal(sim.createCalls, 1);
});
test('Sin cobertura o calendario verificado no se escribe', async () => {
  for (const response of [{}, { ...empty, calendars: {} }, { ...empty, timeMax: empty.timeMin }]) {
    const { sim, business, request } = setup();
    sim.calendar.read = async () => response;
    const reserve = createBooking({ availability: createAvailability(), ...sim, now: () => fixtures.now });
    assert.equal((await reserve(business, request)).status, 'unverifiable');
    assert.equal(sim.createCalls, 0);
  }
});
test('Crear no confirma si lectura posterior falta, falla o devuelve otro evento', async () => {
  for (const find of [async () => null, async () => { throw new Error('Offline'); }, async () => ({ id: 'wrong' })]) {
    const { sim, business, request } = setup();
    sim.calendar.find = find;
    const reserve = createBooking({ availability: createAvailability(), ...sim, now: () => fixtures.now });
    assert.equal((await reserve(business, request)).status, 'pending');
    assert.equal((await reserve(business, request)).status, 'pending');
    assert.equal(sim.createCalls, 1);
  }
});
test('Recrear el servicio con el mismo almacén recupera un evento pendiente sin duplicarlo', async () => {
  const { sim, business, reserve, request } = setup({ findError: true });
  assert.equal((await reserve(business, request)).status, 'pending');
  sim.faults.findError = false;
  const restarted = createBooking({ availability: createAvailability(), ...sim, now: () => fixtures.now });
  assert.equal((await restarted(business, request)).status, 'confirmed');
  assert.equal(sim.createCalls, 1);
});
test('Intervalos parcialmente solapados compiten; los adyacentes se permiten', async () => {
  const { business, reserve, request, sim } = setup();
  business.slotStepMinutes = 15;
  const result = await Promise.all(['16:00', '16:15', '16:30'].map((time, i) => reserve(business,
    { ...request, requestId: 'overlap-' + i, start: `2026-12-07T${time}:00-03:00` })));
  assert.deepEqual(result.map(r => r.status), ['confirmed', 'unavailable', 'confirmed']);
  assert.equal(sim.eventCount, 2);
});
test('Pendiente excluye intervalos solapados de las alternativas verificadas', async () => {
  const { sim, business, reserve, request } = setup({ create: 'timeout-before' });
  await reserve(business, request);
  sim.faults.create = undefined;
  await reserve(business, { ...request, requestId: 'other', start: '2026-12-07T17:00:00-03:00' });
  const result = await reserve(business, { ...request, requestId: 'third', start: '2026-12-07T17:00:00-03:00' });
  assert.equal(result.status, 'unavailable');
  assert.ok(result.alternatives.length);
  assert.ok(result.alternatives.every(s => s.start !== request.start && s.start !== '2026-12-07T17:00:00-03:00'));
});
test('Alternativas respetan el reloj actualizado después de consultar', async () => {
  const { sim, business, request } = setup();
  const initial = createBooking({ availability: createAvailability(), ...sim, now: () => fixtures.now });
  await initial(business, request);
  let calls = 0;
  const reserve = createBooking({ availability: createAvailability(), ...sim,
    now: () => ++calls === 1 ? fixtures.now : '2026-12-07T16:45:00-03:00' });
  const result = await reserve(business, { ...request, requestId: 'late' });
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(result.alternatives.map(s => s.start), ['2026-12-07T17:30:00-03:00']);
});
test('Workflow de reservas reproducible, manual y sin credenciales ni nodos externos', () => {
  const workflow = buildBooking();
  assert.deepEqual(JSON.parse(fs.readFileSync(require('node:path').join(__dirname, '../workflows/prueba-reservas.json'), 'utf8')), workflow);
  assert.ok(workflow.nodes.every(n => ['manualTrigger', 'set', 'code'].includes(n.type.split('.')[1]) && !n.credentials));
  assert.notEqual(workflow.active, true);
});
test('Código generado ejecuta todos los escenarios y rechaza selección desconocida', async () => {
  const node = buildBooking().nodes[2];
  const run = selection => vm.runInNewContext(`(async () => { ${node.parameters.jsCode}\n })()`, {
    $input: { first: () => ({ json: { scenarioId: selection } }) }
  }, { timeout: 5000 });
  const items = await run('todos');
  assert.equal(items.length, fixtures.scenarios.length);
  assert.ok(items.every(i => i.json.verification.passed));
  assert.equal((await run('reserva')).length, 1);
  await assert.rejects(run('unknown'), /Escenario desconocido/);
});
