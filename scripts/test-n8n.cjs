const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
try {
  const state = JSON.parse(fs.readFileSync(path.join(root, '.local/n8n-workflows.json'), 'utf8'));
  const google = process.argv.includes('--google');
  const booking = process.argv.includes('--booking');
  const googleBooking = process.argv.includes('--booking-google');
  const persistentSimulation = process.argv.includes('--booking-persistent-sim');
  if ([google,booking,googleBooking,persistentSimulation].filter(Boolean).length > 1) throw new Error('Elegir un solo tipo de prueba');
  if (googleBooking && (!process.argv.includes('--allow-test-write') || !process.argv.includes('--exclusive-test-window'))) {
    throw new Error('Prueba Google requiere --allow-test-write --exclusive-test-window y autorización explícita para la reserva configurada.');
  }
  const workflowId = googleBooking ? state.googleBooking : persistentSimulation ? state.persistentSimulation : booking ? state.booking : google ? state.google : state.manual;
  const logName = googleBooking ? 'google-booking' : persistentSimulation ? 'persistent-booking' : booking ? 'booking' : google ? 'google' : 'n8n';
  if (typeof workflowId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(workflowId)) throw new Error('ID del workflow inválido');
  // Separate broker port for the CLI runner; does not change the running service.
  const execution = spawnSync('docker', ['compose', 'exec', '-T', '-e', 'N8N_RUNNERS_BROKER_PORT=5681',
    'n8n', 'n8n', 'execute', '--id=' + workflowId, '--rawOutput'], {
    cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 10 * 1024 * 1024, windowsHide: true
  });
  const output = execution.stdout || '';
  fs.writeFileSync(path.join(root, `.local/${logName}-test.log`), output + '\n' + (execution.stderr || ''));
  if (execution.error || execution.status !== 0) throw new Error(`Falló la ejecución CLI; revisar .local/${logName}-test.log`);
  const start = output.search(/^\{/m), end = output.lastIndexOf('}');
  if (start < 0) throw new Error('La CLI no devolvió un resultado JSON');
  const result = JSON.parse(output.slice(start, end + 1));
  const data = result.data?.resultData;
  if (result.status !== 'success' || data?.error) throw new Error('n8n informó una ejecución fallida');
  if (googleBooking || persistentSimulation) {
    const item = data.runData['Resultado de reserva']?.at(-1)?.data?.main?.[0]?.[0]?.json;
    if (!item?.result) throw new Error('Falta resultado de reserva persistente');
    const summary = { status: result.status, startedAt: result.startedAt,
      mode: persistentSimulation ? 'postgres-real-google-simulated' : 'google-test-calendar',
      insertAttempted: !!data.runData['Crear evento de prueba'], ...item };
    fs.writeFileSync(path.join(root, `.local/${logName}-test-summary.json`), JSON.stringify(summary,null,2)+'\n');
    fs.appendFileSync(path.join(root, `.local/${logName}-test-history.jsonl`), JSON.stringify(summary)+'\n');
    console.log(JSON.stringify(summary,null,2));
    if (item.result.status !== 'confirmed') throw new Error('Reserva no confirmada: conservar el ID y revisar diagnóstico; no repetir creación a ciegas');
    process.exit(0);
  }
  if (booking) {
    const items = data.runData['Simular y verificar reservas']?.at(-1)?.data?.main?.[0];
    const expected = require('../fixtures/reservas.json').scenarios;
    if (!items || items.length !== expected.length || new Set(items.map(i => i.json.scenarioId)).size !== expected.length ||
        items.some(i => {
          const e = expected.find(s => s.id === i.json.scenarioId), v = i.json.verification;
          return !e || v?.passed !== true || v.events !== e.events || v.writes !== e.writes || JSON.stringify(v.statuses) !== JSON.stringify(e.expected);
        })) throw new Error('La ejecución no verificó todos los escenarios de reserva');
    const summary = { status: result.status, startedAt: result.startedAt, scenarios: items.map(i => ({ scenarioId: i.json.scenarioId, ...i.json.verification })) };
    fs.writeFileSync(path.join(root, '.local/booking-test-summary.json'), JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify(summary, null, 2));
    process.exit(0);
  }
  if (google) {
    const item = data.runData['Devolver disponibilidad real']?.at(-1)?.data?.main?.[0]?.[0]?.json;
    if (!item?.result) throw new Error('Falta resultado de disponibilidad real');
    const summary = { status: result.status, startedAt: result.startedAt, transport: item.transport,
      availabilityStatus: item.result.status, date: item.result.date, errors: item.result.errors,
      slots: item.result.slots, totalSlots: item.result.slots.length };
    fs.writeFileSync(path.join(root, '.local/google-test-summary.json'), JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify(summary, null, 2));
    if (item.transport?.statusCode !== 200 || item.result.status !== 'complete') throw new Error('La consulta no pudo verificar todos los calendarios');
    process.exit(0);
  }
  const items = data.runData['Verificar resultados']?.at(-1)?.data?.main?.[0];
  const expected = { 'nico-ocupado-1600': 11, 'ambos-libres': 12, 'error-nico': 6 };
  if (!items || items.length !== 3 || new Set(items.map(i => i.json.scenarioId)).size !== 3 ||
      items.some(i => i.json.verification?.passed !== true || i.json.verification.slots !== expected[i.json.scenarioId])) {
    throw new Error('La ejecución no verificó los tres escenarios esperados; restaurar Elegir prueba a todos y verifyExpected=true');
  }
  const summary = { status: result.status, mode: result.mode, startedAt: result.startedAt,
    scenarios: items.map(i => ({ scenarioId: i.json.scenarioId, ...i.json.verification })) };
  fs.writeFileSync(path.join(root, '.local/n8n-test-summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
