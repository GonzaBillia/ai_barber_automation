// Creates local drafts only. Never activates or executes workflows.
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { build } = require('./build-workflows.cjs');
const root = path.resolve(__dirname, '..');
function envFile(name) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter(line => /^[A-Z][A-Z0-9_]*=/.test(line)).map(line => {
      const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2')];
    }));
}
async function main() {
  const key = envFile('.env.n8n.local').N8N_API_KEY;
  if (!key) throw new Error('Falta N8N_API_KEY en .env.n8n.local');
  const port = envFile('.env').N8N_LOCAL_PORT || '5678';
  if (!/^\d+$/.test(port)) throw new Error('Puerto local inválido');
  const base = `http://localhost:${port}`;
  const directory = path.join(root, '.local'); fs.mkdirSync(directory, { recursive: true });
  const statePath = path.join(directory, 'n8n-workflows.json');
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
  const update = process.argv.includes('--update');
  const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
  async function request(method, resource, data) {
    const response = await fetch(base + '/api/v1/' + resource, {
      method, headers: { 'X-N8N-API-KEY': key, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`API ${method} ${resource}: HTTP ${response.status}`);
    return response.json();
  }
  const google = process.argv.includes('--google');
  const booking = process.argv.includes('--booking');
  const googleBooking = process.argv.includes('--booking-google');
  const persistentSimulation = process.argv.includes('--booking-persistent-sim');
  if ([google, booking, googleBooking, persistentSimulation].filter(Boolean).length > 1) throw new Error('Elegir un solo tipo de borrador');
  const realBooking = googleBooking || persistentSimulation;
  const drafts = realBooking ? { h03: require('./build-google-booking-workflow.cjs').buildGoogleBooking(
    JSON.parse(fs.readFileSync(path.join(root, '.local/google-calendar.json'), 'utf8').replace(/^\uFEFF/, '')),
    JSON.parse(fs.readFileSync(path.join(root, '.local/booking-google.json'), 'utf8').replace(/^\uFEFF/, '')),
    { simulated: persistentSimulation }
  ) } : booking ? { booking: require('./build-booking-workflow.cjs').buildBooking() } : google ? { google: require('./build-google-workflow.cjs').buildGoogle(
    JSON.parse(fs.readFileSync(path.join(root, '.local/google-calendar.json'), 'utf8').replace(/^\uFEFF/, ''))
  ) } : build();
  const targets = realBooking ? [[googleBooking ? 'googleBooking' : 'persistentSimulation', 'h03']] : booking ? [['booking', 'booking']] : google ? [['google', 'google']] : [['subworkflow', 'disponibilidad-simulada.json'], ['manual', 'prueba-manual.json']];
  for (const [role, file] of targets) {
    const draft = drafts[file];
    let remote;
    if (state[role]) {
      remote = await request('GET', 'workflows/' + state[role]);
      if (remote.active || remote.name !== draft.name) throw new Error('El workflow cambió de nombre o está activo; no se modifica.');
      if (update) remote = await request('PUT', 'workflows/' + state[role], draft);
    } else {
      // Refuse ambiguous duplication if local state was lost.
      let cursor, exists = false;
      do {
        const page = await request('GET', 'workflows?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
        exists ||= page.data.some(w => w.name === draft.name);
        cursor = page.nextCursor;
      } while (cursor);
      if (exists) throw new Error('Ya existe un workflow con este nombre. Recuperar el ID en .local/n8n-workflows.json antes de continuar.');
      remote = await request('POST', 'workflows', draft);
      state[role] = remote.id; save();
    }
    const verified = await request('GET', 'workflows/' + state[role]);
    if (verified.active) throw new Error('Estado inesperado: el workflow figura activo');
    if (!isDeepStrictEqual(verified.nodes, draft.nodes) || !isDeepStrictEqual(verified.connections, draft.connections)) {
      throw new Error('El borrador remoto difiere del repo. Revisar cambios antes de usar --update.');
    }
    console.log(`${role}: ${base}/workflow/${verified.id} (inactivo, contenido verificado)`);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
