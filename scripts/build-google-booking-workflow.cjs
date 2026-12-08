const fs = require('node:fs');
const path = require('node:path');
const { createAvailability } = require('../src/availability.cjs');
const { prepareBookingInput } = require('../src/booking-input.cjs');
const { adaptGoogleFreeBusy } = require('../src/google-freebusy.cjs');
const { createGoogleBooking } = require('../src/google-booking.cjs');
const config = require('../config/negocio-demo.json');
const example = require('../config/booking-google.example.json');
const googleExample = require('../config/google-calendar.example.json');

function buildGoogleBooking(google, local, { simulated = false } = {}) {
  if (!google?.credential?.id || !google?.credential?.name || !local?.postgresCredential?.id || !local?.postgresCredential?.name) throw new Error('Faltan referencias de credenciales');
  const business = structuredClone(config);
  business.booking = { minimumNoticeMinutes: local.minimumNoticeMinutes };
  for (const p of business.professionals) {
    if (!google.calendars?.[p.id]) throw new Error('Falta calendario');
    p.calendarRef = google.calendars[p.id];
  }
  const request = structuredClone(local.request);
  if (simulated) { business.id += '-h03-sim'; request.businessId = business.id; }
  prepareBookingInput(createAvailability(), business, request);
  const lib = `const availability = (${createAvailability.toString()})();\nconst prepareBookingInput = ${prepareBookingInput.toString()};\nconst adapt = ${adaptGoogleFreeBusy.toString()};\nconst google = (${createGoogleBooking.toString()})();\n`;
  const nodes = [], connections = {};
  const add = (name, type, parameters, extra = {}) => {
    const n = { id: name, name, type: 'n8n-nodes-base.' + type,
      typeVersion: ({ code: 2, set: 3.4, manualTrigger: 1, if: 2.2, postgres: 2.6, httpRequest: 4.4 })[type],
      position: [(nodes.length % 6) * 280, Math.floor(nodes.length / 6) * 280], parameters, ...extra };
    nodes.push(n); return name;
  };
  const code = (name, body) => add(name, 'code', { mode: 'runOnceForAllItems', jsCode: body });
  const pg = (name, query, args) => add(name, 'postgres', { operation: 'executeQuery', query,
    options: { queryReplacement: `={{ ${args} }}` } }, { credentials: { postgres: local.postgresCredential } });
  const condition = (name, expression) => add(name, 'if', { conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
    conditions: [{ id: name + '-condition', leftValue: `={{ ${expression} }}`, rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, options: {} });
  const connect = (from, to, branch = 0) => {
    connections[from] ||= { main: [] };
    while (connections[from].main.length <= branch) connections[from].main.push([]);
    connections[from].main[branch].push({ node: to, type: 'main', index: 0 });
  };
  const ctx = "$('Preparar reserva').first().json";
  const claim = "$('Reclamar solicitud').first().json.claim";
  const googleHttp = (name, method, url, body, mock) => {
    if (simulated) return code(name, lib + `const context = ${ctx}; const claim = ${claim};\n` + mock);
    const parameters = { method, url, authentication: 'predefinedCredentialType', nodeCredentialType: 'googleCalendarOAuth2Api',
      options: { timeout: 15000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } } };
    if (body) Object.assign(parameters, { sendBody: true, specifyBody: 'json', jsonBody: body });
    return add(name, 'httpRequest', parameters, { credentials: { googleCalendarOAuth2Api: google.credential }, onError: 'continueRegularOutput', retryOnFail: false });
  };
  add('Ejecutar reserva de prueba', 'manualTrigger', {});
  add('Elegir reserva', 'set', { mode: 'raw', jsonOutput: JSON.stringify({ request,
    allowTestWrite: local.allowTestWrite === true, exclusiveTestWindow: local.exclusiveTestWindow === true }, null, 2), options: {} });
  code('Preparar reserva', lib + `const config = ${JSON.stringify(business)};\n` +
    "if ($input.all().length !== 1) throw new Error('Una solicitud por ejecución');\nconst input = $input.first().json;\n" +
    (simulated ? '' : "if (input.allowTestWrite !== true || input.exclusiveTestWindow !== true) throw new Error('Falta autorización de prueba y ventana exclusiva sin ediciones manuales');\n") +
    "const context = prepareBookingInput(availability, config, input.request);\n" +
    "context.calendarRef = context.prepared.professionals[0].calendarRef;\ncontext.owner = String($execution.id);\ncontext.requestId = input.request.requestId;\nreturn [{json: context}];");
  pg('Reclamar solicitud', 'SELECT barberia_booking.claim($1::jsonb,$2::text) AS claim', '[JSON.stringify($json), $json.owner]');
  condition('Solicitud nueva', "$json.claim.decision === 'new'");
  condition('Recuperar solicitud', "$json.claim.decision === 'recover'");
  code('Devolver rechazo operativo', 'return [{json: {result: $input.first().json.claim.result}}];');
  googleHttp('Revalidar Google', 'POST', 'https://www.googleapis.com/calendar/v3/freeBusy',
    `={{ {timeMin: ${ctx}.prepared.timeMin, timeMax: ${ctx}.prepared.timeMax, timeZone: ${ctx}.prepared.timezone, items: [{id: ${ctx}.calendarRef}]} }}`,
    "return [{json: {statusCode:200, body:{kind:'calendar#freeBusy',timeMin:context.prepared.timeMin,timeMax:context.prepared.timeMax,calendars:{[context.calendarRef]:{busy:[]}}}}}];");
  code('Evaluar disponibilidad', lib + `const context = ${ctx};\nreturn [{json: google.availabilityDecision(availability, adapt, context, $input.first().json, new Date().toISOString())}];`);
  condition('Puede crear', '$json.canCreate === true');
  pg('Liberar intento sin escritura', 'SELECT barberia_booking.abort($1::text,$2::text,$3::jsonb) AS result', `[${ctx}.key, ${ctx}.owner, JSON.stringify($json.result)]`);
  pg('Registrar intento de escritura', 'SELECT barberia_booking.arm($1::text,$2::text,$3::int) AS arm', `[${ctx}.key, ${ctx}.owner, ${ctx}.lead]`);
  condition('Escritura habilitada', '$json.arm.granted === true');
  code('Devolver intento pendiente', 'return [{json: {result: $input.first().json.arm.result}}];');
  code('Preparar evento', lib + `return [{json: {body:google.eventBody(${ctx},${claim}.eventId)}}];`);
  const base = `'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(${ctx}.calendarRef) + '/events'`;
  googleHttp('Crear evento de prueba', 'POST', `={{ ${base} + '?sendUpdates=none' }}`, '={{ $json.body }}',
    "return [{json:{statusCode:200,body:{kind:'calendar#event',...google.eventBody(context,claim.eventId)}}}];");
  googleHttp('Recuperar evento', 'GET', `={{ ${base} + '/' + encodeURIComponent(${claim}.eventId) }}`, null,
    "return [{json:{statusCode:200,body:{kind:'calendar#event',...google.eventBody(context,claim.eventId)}}}];");
  googleHttp('Comprobar superposiciones', 'GET', `={{ ${base} + '?singleEvents=true&showDeleted=false&maxResults=2500&timeMin=' + encodeURIComponent(${ctx}.slot.start) + '&timeMax=' + encodeURIComponent(${ctx}.slot.end) }}`, null,
    "return [{json:{statusCode:200,body:{kind:'calendar#events',items:[{kind:'calendar#event',...google.eventBody(context,claim.eventId)}]}}}];");
  code('Evaluar confirmacion', lib + `return [{json:{result:google.reconcile(${ctx},${claim}.eventId,$('Recuperar evento').first().json,$input.first().json)}}];`);
  pg('Guardar reconciliacion', 'SELECT barberia_booking.finish($1::text,$2::text,$3::jsonb) AS result', `[${ctx}.key, ${claim}.eventId, JSON.stringify($json.result)]`);
  code('Resultado de reserva', `return [{json:{requestId:${ctx}.requestId, result:$input.first().json.result}}];`);
  for (const [a,b,branch] of [
    ['Ejecutar reserva de prueba','Elegir reserva'],['Elegir reserva','Preparar reserva'],['Preparar reserva','Reclamar solicitud'],['Reclamar solicitud','Solicitud nueva'],
    ['Solicitud nueva','Revalidar Google',0],['Solicitud nueva','Recuperar solicitud',1],['Recuperar solicitud','Recuperar evento',0],['Recuperar solicitud','Devolver rechazo operativo',1],
    ['Devolver rechazo operativo','Resultado de reserva'],['Revalidar Google','Evaluar disponibilidad'],['Evaluar disponibilidad','Puede crear'],
    ['Puede crear','Registrar intento de escritura',0],['Puede crear','Liberar intento sin escritura',1],['Liberar intento sin escritura','Resultado de reserva'],
    ['Registrar intento de escritura','Escritura habilitada'],['Escritura habilitada','Preparar evento',0],['Escritura habilitada','Devolver intento pendiente',1],['Devolver intento pendiente','Resultado de reserva'],
    ['Preparar evento','Crear evento de prueba'],['Crear evento de prueba','Recuperar evento'],['Recuperar evento','Comprobar superposiciones'],['Comprobar superposiciones','Evaluar confirmacion'],
    ['Evaluar confirmacion','Guardar reconciliacion'],['Guardar reconciliacion','Resultado de reserva']]) connect(a,b,branch);
  return { name: simulated ? 'H03 - Prueba persistente con Google simulado' : 'H03 - Reserva Google Calendar de prueba', nodes, connections,
    settings: { executionOrder: 'v1', timezone: business.timezone, saveManualExecutions: true, saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all' } };
}
if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, '../workflows/reserva-google-calendar.example.json'), JSON.stringify(buildGoogleBooking(googleExample, example), null, 2) + '\n');
  console.log('Generada plantilla H03: escritura bloqueada por defecto.');
}
module.exports = { buildGoogleBooking };
