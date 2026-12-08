const fs = require('node:fs');
const path = require('node:path');
const { createAvailability } = require('../src/availability.cjs');
const { prepareBookingInput } = require('../src/booking-input.cjs');
const { createBooking } = require('../src/booking.cjs');
const { createBookingSimulator } = require('../src/booking-simulator.cjs');
const { runBookingScenario } = require('../src/booking-scenarios.cjs');
const config = require('../config/negocio-demo.json');
const fixtures = require('../fixtures/reservas.json');
const empty = require('../fixtures/escenarios.json').scenarios.find(s => s.id === 'ambos-libres').response;
function buildBooking() {
  const nodes = [
    { id: 'manual', name: 'Ejecutar prueba de reservas', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 300], parameters: {} },
    { id: 'choose', name: 'Elegir escenario de reserva', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [240, 300], parameters: {
      mode: 'raw', jsonOutput: JSON.stringify({ scenarioId: 'todos' }), options: {} } },
    { id: 'simulate', name: 'Simular y verificar reservas', type: 'n8n-nodes-base.code', typeVersion: 2, position: [480, 300], parameters: {
      mode: 'runOnceForAllItems', jsCode: [
        `const createAvailability = ${createAvailability.toString()};`,
        `const prepareBookingInput = ${prepareBookingInput.toString()};`,
        `const createBooking = ${createBooking.toString()};`,
        `const createBookingSimulator = ${createBookingSimulator.toString()};`,
        `const runBookingScenario = ${runBookingScenario.toString()};`,
        `const config = ${JSON.stringify(config)};`, `const fixtures = ${JSON.stringify(fixtures)};`, `const empty = ${JSON.stringify(empty)};`,
        "const selection = $input.first().json.scenarioId;",
        "const scenarios = selection === 'todos' ? fixtures.scenarios : fixtures.scenarios.filter(s => s.id === selection);",
        "if (!scenarios.length) throw new Error('Escenario desconocido');",
        'const items = [];',
        'for (const scenario of scenarios) items.push({ json: await runBookingScenario({ createAvailability, createBooking, createBookingSimulator }, config, fixtures, empty, scenario), pairedItem: { item: 0 } });',
        'return items;'
      ].join('\n') } }
  ];
  const connections = {};
  nodes.slice(0, -1).forEach((n, i) => connections[n.name] = { main: [[{ node: nodes[i + 1].name, type: 'main', index: 0 }]] });
  return { name: 'H02 - Prueba manual de reservas simuladas', nodes, connections,
    settings: { executionOrder: 'v1', timezone: config.timezone, saveManualExecutions: true, saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all', callerPolicy: 'workflowsFromSameOwner' } };
}
if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, '../workflows/prueba-reservas.json'), JSON.stringify(buildBooking(), null, 2) + '\n');
  console.log('Generado workflow de reservas simuladas, sin conexiones externas.');
}
module.exports = { buildBooking };
