const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAvailability } = require('../src/availability.cjs');
const { verifyScenario } = require('../src/verify-scenario.cjs');
const config = require('../config/negocio-demo.json');
const fixtures = require('../fixtures/escenarios.json');
const api = createAvailability();
const copy = x => structuredClone(x);
function sample() { return { c: copy(config), q: copy(fixtures.query), r: copy(fixtures.scenarios[0].response) }; }
const run = x => api.run(x.c, x.q, x.r);
const times = (r, p = 'prof-01') => r.slots.filter(s => s.professionalId === p).map(s => s.start.slice(11, 16));

for (const scenario of fixtures.scenarios) test('Escenario: ' + scenario.id, () => {
  const result = api.run(config, fixtures.query, scenario.response);
  assert.equal(verifyScenario(result, scenario.expected, fixtures.query, 30).passed, true);
});
test('Solapamiento parcial y límites exactos [inicio, fin)', () => {
  const x = sample();
  x.r.calendars['cal-demo-01'].busy = [{ start: '2026-12-07T16:15:00-03:00', end: '2026-12-07T16:45:00-03:00' }];
  assert.deepEqual(times(run(x)), ['15:00', '15:30', '17:00', '17:30']);
  assert.deepEqual(times(api.run(config, fixtures.query, fixtures.scenarios[0].response)), ['15:00', '15:30', '16:30', '17:00', '17:30']);
});
test('Duración independiente del paso y sin exceder cierre', () => {
  const x = sample(); x.c.services[0].durationMinutes = 45;
  assert.deepEqual(times(run(x), 'prof-02'), ['15:00', '15:30', '16:00', '16:30', '17:00']);
  assert.deepEqual(times(run(x)), ['15:00', '16:30', '17:00']);
});
test('Intersección de jornadas, descansos y franja pedida', () => {
  const x = sample();
  x.c.professionals[0].workingHours.monday = [{ start: '14:00', end: '16:00' }, { start: '17:00', end: '19:00' }];
  x.q.timeWindow = { start: '15:15', end: '17:45' };
  assert.deepEqual(times(run(x)), ['15:30', '17:00']);
});
test('Consulta de un profesional y servicio habilitado', () => {
  const x = sample(); x.q.professionalId = 'prof-02';
  assert.equal(run(x).slots.length, 6);
  assert.ok(run(x).slots.every(s => s.professionalId === 'prof-02'));
  x.c.professionals[1].serviceIds = [];
  assert.throws(() => run(x), /no habilitado/);
});
test('Todos los calendarios fallan: unverifiable, no agenda vacía verificada', () => {
  const x = sample(); x.r.calendars = {};
  assert.equal(run(x).status, 'unverifiable'); assert.equal(run(x).slots.length, 0);
  x.r = copy(fixtures.scenarios[1].response);
  for (const c of Object.values(x.r.calendars)) c.busy = [{ start: x.r.timeMin, end: x.r.timeMax }];
  assert.equal(run(x).status, 'complete'); assert.equal(run(x).slots.length, 0);
});
test('Día sin jornada queda cerrado', () => {
  const x = sample(); x.c.openingHours = {};
  assert.equal(run(x).slots.length, 0); assert.equal(run(x).status, 'complete');
});
test('No exige franja opcional y no muta datos recibidos', () => {
  const x = sample(); delete x.q.timeWindow;
  const before = copy(x); assert.equal(run(x).slots.length, 11); assert.deepEqual(x, before);
});
for (const [label, mutate] of [
  ['calendario faltante', x => delete x.r.calendars['cal-demo-01']],
  ['busy faltante', x => delete x.r.calendars['cal-demo-01'].busy],
  ['busy invertido', x => x.r.calendars['cal-demo-01'].busy[0].end = '2026-12-07T15:00:00-03:00'],
  ['busy sin zona', x => x.r.calendars['cal-demo-01'].busy[0].start = '2026-12-07T16:00:00'],
  ['busy fecha imposible', x => x.r.calendars['cal-demo-01'].busy[0].start = '2026-02-30T16:00:00-03:00'],
  ['error aunque diga ok', x => x.r.calendars['cal-demo-01'].errors = [{ reason: 'forbidden' }]]
]) test('Excluye solo profesional afectado: ' + label, () => {
  const x = sample(); mutate(x); const result = run(x);
  assert.equal(result.status, 'partial'); assert.equal(result.slots.length, 6);
  assert.ok(result.slots.every(s => s.professionalId === 'prof-02'));
});
test('Cobertura insuficiente, de otro día o respuesta ausente no se interpreta libre', () => {
  for (const timeMax of ['2026-12-07T17:00:00-03:00', '2026-12-06T00:00:00-03:00', 'bad']) {
    const x = sample(); x.r.timeMax = timeMax;
    assert.equal(run(x).status, 'unverifiable'); assert.equal(run(x).slots.length, 0);
  }
  assert.equal(api.run(config, fixtures.query, null).status, 'unverifiable');
});
for (const [label, mutate] of [
  ['fecha imposible', x => x.q.date = '2026-02-30'],
  ['negocio desconocido', x => x.q.businessId = 'otro'],
  ['servicio desconocido', x => x.q.serviceId = 'otro'],
  ['profesional desconocido', x => x.q.professionalId = 'otro'],
  ['duración cero', x => x.c.services[0].durationMinutes = 0],
  ['paso cero', x => x.c.slotStepMinutes = 0],
  ['zona desconocida', x => x.c.timezone = 'No/Existe'],
  ['zona faltante', x => delete x.c.timezone],
  ['jornada faltante', x => delete x.c.professionals[0].workingHours],
  ['franja invertida', x => x.q.timeWindow = { start: '18:00', end: '15:00' }],
  ['ID repetido', x => x.c.professionals[1].id = x.c.professionals[0].id],
  ['calendario compartido', x => x.c.professionals[1].calendarRef = x.c.professionals[0].calendarRef],
  ['jornadas superpuestas', x => x.c.openingHours.monday.push({ start: '16:00', end: '19:00' })]
]) test('Rechaza configuración o consulta: ' + label, () => { const x = sample(); mutate(x); assert.throws(() => run(x)); });
test('Equivalencia de timestamps UTC y zona del negocio', () => {
  const x = sample(); x.r.calendars['cal-demo-01'].busy = [{ start: '2026-12-07T19:00:00Z', end: '2026-12-07T19:30:00Z' }];
  assert.deepEqual(run(x), api.run(config, fixtures.query, fixtures.scenarios[0].response));
});
test('Bloqueos repetidos no duplican opciones', () => {
  const x = sample(); x.r.calendars['cal-demo-01'].busy.push(copy(x.r.calendars['cal-demo-01'].busy[0]));
  assert.equal(run(x).slots.length, 11);
});
test('Zona IANA: rechaza horas ambiguas e inexistentes', () => {
  for (const [date, start, end] of [['2026-03-08', '02:00', '04:00'], ['2026-11-01', '01:00', '03:00']]) {
    const x = sample(); x.c.timezone = 'America/New_York'; x.q.date = date; delete x.q.timeWindow;
    x.c.openingHours = { sunday: [{ start, end }] };
    x.c.professionals.forEach(p => p.workingHours = copy(x.c.openingHours));
    const prepared = api.prepare(x.c, x.q);
    x.r.timeMin = prepared.timeMin; x.r.timeMax = prepared.timeMax;
    assert.throws(() => api.run(x.c, x.q, x.r), /ambigua o inexistente/);
  }
});
