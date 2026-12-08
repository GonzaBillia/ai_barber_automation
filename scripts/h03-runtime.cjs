const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
function envFile(name) {
  return Object.fromEntries(fs.readFileSync(path.join(root,name),'utf8').replace(/^\uFEFF/,'').split(/\r?\n/)
    .filter(l=>/^[A-Z][A-Z0-9_]*=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).trim().replace(/^(['"])(.*)\1$/,'$2')];}));
}
function psql(sql) {
  const result = spawnSync('docker', ['compose','exec','-T','postgres','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','n8n','-d','n8n'],
    { cwd:root, input:sql, encoding:'utf8', windowsHide:true, timeout:30000, maxBuffer:2*1024*1024 });
  if (result.error || result.status !== 0) throw new Error('Falló PostgreSQL: comprobar Docker y permisos; no se muestra SQL ni secretos.');
  return result.stdout.trim();
}
async function api(method, resource, data) {
  const key=envFile('.env.n8n.local').N8N_API_KEY, port=envFile('.env').N8N_LOCAL_PORT || '5678';
  if (!key || !/^\d+$/.test(port)) throw new Error('Configuración local n8n inválida');
  const response=await fetch(`http://localhost:${port}/api/v1/${resource}`,{method,
    headers:{'X-N8N-API-KEY':key,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw new Error(`API n8n ${method}: HTTP ${response.status}`);
  return response.json();
}
module.exports={root,psql,api};
