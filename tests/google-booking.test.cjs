const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createAvailability } = require('../src/availability.cjs');
const { prepareBookingInput } = require('../src/booking-input.cjs');
const { adaptGoogleFreeBusy } = require('../src/google-freebusy.cjs');
const { createGoogleBooking } = require('../src/google-booking.cjs');
const { buildGoogleBooking } = require('../scripts/build-google-booking-workflow.cjs');
const example = require('../config/booking-google.example.json');
const googleConfig = require('../config/google-calendar.example.json');
const config = { ...require('../config/negocio-demo.json'), booking: { minimumNoticeMinutes: 30 } };
const availability = createAvailability(), google = createGoogleBooking();
const context = prepareBookingInput(availability, config, example.request);
const id = 'b12345678901234567890123456789012';
const event = { kind: 'calendar#event', ...google.eventBody(context, id) };
const get = () => ({ statusCode: 200, body: structuredClone(event) });
const list = () => ({ statusCode: 200, body: { kind: 'calendar#events', items: [structuredClone(event)] } });
test('H03: confirma únicamente evento propio recuperado y sin conflictos', () => {
  assert.equal(google.reconcile(context,id,get(),list()).status,'confirmed');
  const body=google.eventBody(context,id);
  assert.equal(body.attendees,undefined);
  assert.deepEqual(body.reminders,{useDefault:false});
  assert.equal(body.start.dateTime,example.request.start);
});
for(const statusCode of [401,403,404,409,410,429,500]) test(`H03: GET ${statusCode} conserva pendiente`,()=>{
  assert.equal(google.reconcile(context,id,{statusCode},list()).status,'pending');
});
for(const field of ['id','status','start','end','extendedProperties']) test('H03: evento alterado '+field,()=>{
  const response=get(); delete response.body[field];
  assert.equal(google.reconcile(context,id,response,list()).status,'pending');
});
test('H03: evento cancelado o transparente no confirma',()=>{
  for(const change of [{status:'cancelled'},{transparency:'transparent'}]) {
    assert.equal(google.reconcile(context,id,{statusCode:200,body:{...event,...change}},list()).status,'pending');
  }
});
test('H03: ventana de lista incompleta, paginada o inválida no confirma',()=>{
  for(const response of [{}, {statusCode:500}, {statusCode:200,body:{}}, {statusCode:200,body:{kind:'calendar#events',items:[],nextPageToken:'next'}},
    {statusCode:200,body:{kind:'calendar#events',items:[]}}]) assert.equal(google.reconcile(context,id,get(),response).status,'pending');
});
test('H03: evento manual, día completo y datos malformados causan conflicto',()=>{
  for(const other of [{...event,id:'manual'}, {id:'all-day',start:{date:'2026-12-14'},end:{date:'2026-12-15'}}, {id:'malformed'}]) {
    const response=list(); response.body.items.push(other);
    assert.equal(google.reconcile(context,id,get(),response).status,'conflict');
  }
});
test('H03: eventos transparentes, cancelados y adyacentes no bloquean',()=>{
  const response=list();
  response.body.items.push({...event,id:'transparent',transparency:'transparent'}, {...event,id:'cancelled',status:'cancelled'},
    {...event,id:'adjacent',start:{dateTime:context.slot.end},end:{dateTime:'2026-12-14T16:00:00-03:00'}});
  assert.equal(google.reconcile(context,id,get(),response).status,'confirmed');
});
test('H03: cambio de evento entre GET y LIST queda pendiente',()=>{
  const response=list();response.body.items[0].status='cancelled';
  assert.equal(google.reconcile(context,id,get(),response).status,'pending');
});
test('H03: revalidación reutiliza cobertura y reglas de disponibilidad',()=>{
  const http={statusCode:200,body:{kind:'calendar#freeBusy',timeMin:context.prepared.timeMin,timeMax:context.prepared.timeMax,
    calendars:{'cal-demo-01':{busy:[]}}}};
  const evaluate=(response,now='2026-12-14T14:00:00-03:00')=>google.availabilityDecision(availability,adaptGoogleFreeBusy,context,response,now);
  assert.equal(evaluate(http).canCreate,true);
  assert.equal(evaluate(http,'2026-12-14T14:31:00-03:00').result.code,'minimum_notice');
  assert.equal(evaluate({statusCode:500}).result.status,'unverifiable');
  const busy=structuredClone(http); busy.body.calendars['cal-demo-01'].busy.push({start:context.slot.start,end:context.slot.end});
  assert.equal(evaluate(busy).result.status,'unavailable');
  const short=structuredClone(http);short.body.timeMax=short.body.timeMin;
  assert.equal(evaluate(short).result.status,'unverifiable');
});
test('H03: plantilla reproducible, autorización deshabilitada y SQL parametrizado',()=>{
  const workflow=buildGoogleBooking(googleConfig,example);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname,'../workflows/reserva-google-calendar.example.json'),'utf8')),workflow);
  const input=JSON.parse(workflow.nodes.find(n=>n.type.endsWith('.set')).parameters.jsonOutput);
  assert.equal(input.allowTestWrite,false);assert.equal(input.exclusiveTestWindow,false);
  const http=workflow.nodes.filter(n=>n.type.endsWith('.httpRequest'));
  assert.equal(http.length,4);
  assert.equal(http.filter(n=>n.parameters.method==='POST').length,2);
  assert.ok(http.every(n=>n.retryOnFail===false));
  assert.ok(workflow.nodes.filter(n=>n.type.endsWith('.postgres')).every(n=>n.parameters.query.includes('$1') && n.parameters.options.queryReplacement));
  const simulated=buildGoogleBooking(googleConfig,example,{simulated:true});
  assert.ok(!simulated.nodes.some(n=>n.type.endsWith('.httpRequest')));
});
test('H03: preparación bloquea escritura no autorizada y usa reloj real en evaluación',()=>{
  const workflow=buildGoogleBooking(googleConfig,example);
  const prepare=workflow.nodes.find(n=>n.name==='Preparar reserva');
  const input={request:example.request,allowTestWrite:false,exclusiveTestWindow:true};
  const run=()=>vm.runInNewContext(`(()=>{${prepare.parameters.jsCode}\n})()`,{$input:{all:()=>[{json:input}],first:()=>({json:input})},$execution:{id:'test'}});
  assert.throws(run,/autorización/);
  input.allowTestWrite=true;input.exclusiveTestWindow=false;assert.throws(run,/autorización/);
  input.exclusiveTestWindow=true;assert.equal(run()[0].json.owner,'test');
});
