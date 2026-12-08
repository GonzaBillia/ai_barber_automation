const fs = require('node:fs');
const path = require('node:path');
const { createAvailability } = require('../src/availability.cjs');
const { adaptGoogleFreeBusy } = require('../src/google-freebusy.cjs');
const config = require('../config/negocio-demo.json');
const { query } = require('../fixtures/escenarios.json');

function buildGoogle(local) {
  const business = structuredClone(config);
  if (!local || !local.credential?.id || !local.credential?.name) throw new Error('Falta referencia a la credencial Google de n8n');
  business.professionals.forEach(p => {
    const ref = local.calendars?.[p.id];
    if (typeof ref !== 'string' || !ref.trim()) throw new Error('Falta referencia local al calendario de ' + p.id);
    p.calendarRef = ref;
  });
  createAvailability().prepare(business, query);
  const lib = `const availability = (${createAvailability.toString()})();\n`;
  const nodes = [
    { id: 'manual', name: 'Ejecutar consulta real', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 300], parameters: {} },
    { id: 'query', name: 'Elegir consulta', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [240, 300], parameters: {
      mode: 'raw', jsonOutput: JSON.stringify({ query }, null, 2), options: {}
    } },
    { id: 'prepare', name: 'Preparar consulta real', type: 'n8n-nodes-base.code', typeVersion: 2, position: [480, 300], parameters: {
      mode: 'runOnceForAllItems', jsCode: lib + `const config = ${JSON.stringify(business, null, 2)};\n` +
        "if ($input.all().length !== 1) throw new Error('Esta prueba acepta una consulta por ejecución');\n" +
        'const query = $input.first().json.query;\nconst prepared = availability.prepare(config, query);\n' +
        "if (!prepared.professionals.length) throw new Error('No hay profesionales habilitados para esta consulta');\n" +
        'const freeBusyRequest = { timeMin: prepared.timeMin, timeMax: prepared.timeMax, timeZone: prepared.timezone, items: prepared.professionals.map(p => ({ id: p.calendarRef })) };\n' +
        'return [{ json: { query, prepared, freeBusyRequest } }];'
    } },
    { id: 'freebusy', name: 'Consultar Google FreeBusy', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.4, position: [720, 300],
      onError: 'continueRegularOutput',
      credentials: { googleCalendarOAuth2Api: { ...local.credential } },
      parameters: {
        method: 'POST', url: 'https://www.googleapis.com/calendar/v3/freeBusy',
        authentication: 'predefinedCredentialType', nodeCredentialType: 'googleCalendarOAuth2Api',
        sendBody: true, specifyBody: 'json', jsonBody: '={{ $json.freeBusyRequest }}',
        options: { timeout: 15000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } }
      }
    },
    { id: 'adapt', name: 'Adaptar respuesta de Google', type: 'n8n-nodes-base.code', typeVersion: 2, position: [960, 300], parameters: {
      mode: 'runOnceForAllItems', jsCode: `const adapt = ${adaptGoogleFreeBusy.toString()};\n` +
        "const source = $('Preparar consulta real').first().json;\n" +
        'const httpResponse = $input.first().json;\nconst calendarResponse = adapt(httpResponse, source.prepared);\n' +
        "const transport = { statusCode: Number.isInteger(httpResponse.statusCode) ? httpResponse.statusCode : null, responseAccepted: calendarResponse !== null };\n" +
        'return [{ json: { query: source.query, prepared: source.prepared, calendarResponse, transport } }];'
    } },
    { id: 'calculate', name: 'Devolver disponibilidad real', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1200, 300], parameters: {
      mode: 'runOnceForAllItems', jsCode: lib +
        'const data = $input.first().json;\nconst calendars = availability.normalize(data.prepared, data.calendarResponse);\nconst result = availability.calculate(data.prepared, calendars);\n' +
        "return [{ json: { source: 'google-freebusy', query: data.query, transport: data.transport, result } }];"
    } }
  ];
  const connections = {};
  nodes.slice(0, -1).forEach((n, i) => connections[n.name] = { main: [[{ node: nodes[i + 1].name, type: 'main', index: 0 }]] });
  return { name: 'H01 - Prueba Google Calendar (solo lectura)', nodes, connections,
    settings: { executionOrder: 'v1', timezone: business.timezone, saveManualExecutions: true, saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all' } };
}

// Tracked template has fictional refs only. Real calendar IDs stay in .local and n8n.
const example = require('../config/google-calendar.example.json');
if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, '../workflows/prueba-google-calendar.example.json'), JSON.stringify(buildGoogle(example), null, 2) + '\n');
  console.log('Generada plantilla Google con referencias ficticias.');
}
module.exports = { buildGoogle, example };
