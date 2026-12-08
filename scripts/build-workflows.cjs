const fs = require('node:fs');
const path = require('node:path');
const { createAvailability } = require('../src/availability.cjs');
const { verifyScenario } = require('../src/verify-scenario.cjs');
const config = require('../config/negocio-demo.json');
const fixtures = require('../fixtures/escenarios.json');
const root = path.resolve(__dirname, '..');
const lib = `const availability = (${createAvailability.toString()})();\n`;
function node(name, type, parameters, x, typeVersion = 2) {
  return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, type: 'n8n-nodes-base.' + type, typeVersion, position: [x, 300], parameters };
}
function code(name, jsCode, x) { return node(name, 'code', { mode: 'runOnceForAllItems', jsCode }, x); }
function map(body) {
  return `return $input.all().map((item, index) => {\nconst data = item.json;\n${body}\n});`;
}
function workflow(name, nodes) {
  const connections = {};
  nodes.slice(0, -1).forEach((n, i) => connections[n.name] = { main: [[{ node: nodes[i + 1].name, type: 'main', index: 0 }]] });
  return { name, nodes, connections, settings: { executionOrder: 'v1', timezone: config.timezone, saveManualExecutions: true, saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all', callerPolicy: 'workflowsFromSameOwner' } };
}
function build() {
  const sub = workflow('H01 - Disponibilidad simulada', [
    node('Recibir consulta', 'executeWorkflowTrigger', { inputSource: 'passthrough' }, 0, 1.3),
    code('Cargar negocio ficticio', `const config = ${JSON.stringify(config, null, 2)};\n` + map('return { json: { ...data, config }, pairedItem: { item: index } };'), 240),
    code('Validar consulta y jornadas', lib + map('const prepared = availability.prepare(data.config, data.query);\nreturn { json: { ...data, prepared }, pairedItem: { item: index } };'), 480),
    code('Consultar calendario simulado', `const scenarios = ${JSON.stringify(fixtures.scenarios, null, 2)};\n` + map("const scenario = scenarios.find(s => s.id === data.scenarioId);\nif (!scenario) throw new Error('Escenario simulado desconocido');\nreturn { json: { ...data, calendarResponse: scenario.response }, pairedItem: { item: index } };"), 720),
    code('Normalizar calendarios', lib + map('const calendars = availability.normalize(data.prepared, data.calendarResponse);\nreturn { json: { ...data, calendars }, pairedItem: { item: index } };'), 960),
    code('Calcular y devolver opciones', lib + map('const result = availability.calculate(data.prepared, data.calendars);\nreturn { json: { scenarioId: data.scenarioId, query: data.query, verifyExpected: data.verifyExpected === true, result }, pairedItem: { item: index } };'), 1200)
  ]);
  const manual = workflow('H01 - Prueba manual de disponibilidad', [
    node('Ejecutar prueba manual', 'manualTrigger', {}, 0, 1),
    node('Elegir prueba', 'set', {
      mode: 'raw', jsonOutput: JSON.stringify({ scenarioId: 'todos', verifyExpected: true, query: fixtures.query }, null, 2), options: {}
    }, 240, 3.4),
    code('Preparar escenarios', `const ids = ${JSON.stringify(fixtures.scenarios.map(s => s.id))};\nconst input = $input.first().json;\nif (typeof input.verifyExpected !== 'boolean') throw new Error('verifyExpected debe ser booleano');\nconst selected = input.scenarioId === 'todos' ? ids : [input.scenarioId];\nif (selected.some(id => !ids.includes(id))) throw new Error('Escenario desconocido');\nreturn selected.map(scenarioId => ({ json: { scenarioId, query: input.query, verifyExpected: input.verifyExpected }, pairedItem: { item: 0 } }));`, 480),
    node('Consultar disponibilidad', 'executeWorkflow', {
      source: 'parameter', workflowJson: JSON.stringify(sub),
      mode: 'once', options: { waitForSubWorkflow: true }
    }, 720, 1.4),
    code('Verificar resultados', `const verifyScenario = ${verifyScenario.toString()};\nconst fixtures = ${JSON.stringify(fixtures, null, 2)};\n` + map("let verification = { passed: null, reason: 'Exploración manual: comparación deshabilitada' };\nif (data.verifyExpected) {\n  if (JSON.stringify(data.query) !== JSON.stringify(fixtures.query)) throw new Error('Para modificar la consulta, desactivá verifyExpected o agregá expectativas nuevas en el repo');\n  const expected = fixtures.scenarios.find(s => s.id === data.scenarioId).expected;\n  verification = verifyScenario(data.result, expected, data.query, 30);\n}\nreturn { json: { ...data, verification }, pairedItem: { item: index } };"), 960)
  ]);
  return { 'disponibilidad-simulada.json': sub, 'prueba-manual.json': manual };
}
if (require.main === module) {
  fs.mkdirSync(path.join(root, 'workflows'), { recursive: true });
  for (const [name, data] of Object.entries(build())) fs.writeFileSync(path.join(root, 'workflows', name), JSON.stringify(data, null, 2) + '\n');
  console.log('Generados dos workflows sin credenciales ni activación.');
}
module.exports = { build };
