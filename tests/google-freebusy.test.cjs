const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createAvailability } = require('../src/availability.cjs');
const { adaptGoogleFreeBusy } = require('../src/google-freebusy.cjs');
const { buildGoogle, example } = require('../scripts/build-google-workflow.cjs');
const config = require('../config/negocio-demo.json');
const fixtures = require('../fixtures/escenarios.json');
const api = createAvailability();
const prepared = api.prepare(config, fixtures.query);
function response() {
  const body = structuredClone(fixtures.scenarios[0].response);
  body.kind = 'calendar#freeBusy';
  Object.values(body.calendars).forEach(c => delete c.status);
  return { statusCode: 200, body };
}
function result(http) { return api.calculate(prepared, api.normalize(prepared, adaptGoogleFreeBusy(http, prepared))); }
test('Google FreeBusy sin status por calendario produce las 11 opciones esperadas', () => {
  assert.deepEqual(result(response()), api.run(config, fixtures.query, fixtures.scenarios[0].response));
});
test('Error por calendario mantiene las opciones verificadas del otro', () => {
  const r = response(); r.body.calendars['cal-demo-01'] = { errors: [{ domain: 'global', reason: 'notFound' }] };
  const actual = result(r); assert.equal(actual.status, 'partial'); assert.equal(actual.slots.length, 6);
  assert.ok(actual.slots.every(s => s.professionalId === 'prof-02'));
});
for (const statusCode of [401, 403, 429, 500]) test('HTTP ' + statusCode + ' no devuelve opciones libres', () => {
  const r = response(); r.statusCode = statusCode;
  assert.equal(result(r).status, 'unverifiable'); assert.equal(result(r).slots.length, 0);
});
test('Falla de red o respuesta malformada no se convierte en agenda vacía', () => {
  for (const r of [null, { error: 'timeout' }, { statusCode: 200, body: 'not json' }, { statusCode: 200, body: {} }]) {
    assert.equal(result(r).status, 'unverifiable'); assert.equal(result(r).slots.length, 0);
  }
});
test('Conserva cobertura devuelta, no la reemplaza por la solicitada', () => {
  const r = response(); r.body.timeMax = r.body.timeMin;
  assert.equal(result(r).status, 'unverifiable'); assert.equal(result(r).slots.length, 0);
});
test('Error desconocido, busy faltante y calendario ausente excluyen al afectado', () => {
  for (const entry of [{ errors: [{ reason: 'futureError' }], busy: [] }, {}, undefined]) {
    const r = response(); r.body.calendars['cal-demo-01'] = entry;
    assert.equal(result(r).status, 'partial'); assert.equal(result(r).slots.length, 6);
  }
});
test('El generador exige los dos calendarios diferentes', () => {
  assert.throws(() => buildGoogle({ ...example, calendars: {} }), /Falta referencia/);
  assert.throws(() => buildGoogle({ ...example, calendars: { 'prof-01': 'same', 'prof-02': 'same' } }), /repetidos/);
});
test('Plantilla reproducible: única operación externa FreeBusy, sin tokens', () => {
  const workflow = buildGoogle(example);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '../workflows/prueba-google-calendar.example.json'), 'utf8')), workflow);
  const requests = workflow.nodes.filter(n => n.type === 'n8n-nodes-base.httpRequest');
  assert.equal(requests.length, 1); assert.equal(requests[0].parameters.url, 'https://www.googleapis.com/calendar/v3/freeBusy');
  assert.equal(requests[0].parameters.method, 'POST');
  assert.equal(requests[0].credentials.googleCalendarOAuth2Api.id, 'SELECT_GOOGLE_CREDENTIAL');
  assert.ok(!JSON.stringify(workflow).includes('access_token'));
});
test('Cadena real preserva consulta y prepara ambos IDs en un solo request', () => {
  const workflow = buildGoogle(example);
  function execute(node, items, source) {
    return vm.runInNewContext(`(function(){ ${node.parameters.jsCode}\n})()`, {
      $input: { first: () => items[0], all: () => items }, $: () => ({ first: () => source })
    }, { timeout: 3000 });
  }
  const source = execute(workflow.nodes[2], [{ json: { query: fixtures.query } }])[0];
  assert.deepEqual(Array.from(source.json.freeBusyRequest.items, i => i.id), ['cal-demo-01', 'cal-demo-02']);
  const adapted = execute(workflow.nodes[4], [{ json: response() }], source);
  const output = execute(workflow.nodes[5], adapted)[0].json;
  assert.equal(output.result.slots.length, 11);
  assert.equal(output.transport.responseAccepted, true);
});
