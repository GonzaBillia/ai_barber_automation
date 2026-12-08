const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { root, psql, api } = require('./h03-runtime.cjs');
async function main() {
  if (!process.argv.includes('--apply')) throw new Error('Usar --apply para crear el esquema operativo local y la credencial limitada de n8n.');
  psql(fs.readFileSync(path.join(root,'sql/booking-operations.sql'),'utf8'));
  const localPath=path.join(root,'.local/booking-postgres.json');
  let credential;
  if(fs.existsSync(localPath)) credential=JSON.parse(fs.readFileSync(localPath,'utf8')).credential;
  else {
    const password=randomBytes(32).toString('hex');
    // Password generated locally, passed via stdin and sent only to local n8n.
    psql(`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='barberia_booking_runner') THEN CREATE ROLE barberia_booking_runner LOGIN; END IF; END $$;
ALTER ROLE barberia_booking_runner PASSWORD '${password}';`);
    const created=await api('POST','credentials',{name:'H03 - Operaciones de reservas',type:'postgres',data:{
      host:'postgres',database:'n8n',user:'barberia_booking_runner',password,port:5432,ssl:'disable',sshTunnel:false}});
    credential={id:created.id,name:created.name};
    fs.mkdirSync(path.dirname(localPath),{recursive:true});
    fs.writeFileSync(localPath,JSON.stringify({credential},null,2)+'\n');
  }
  psql('GRANT USAGE ON SCHEMA barberia_booking TO barberia_booking_runner; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA barberia_booking TO barberia_booking_runner;');
  const bookingPath=path.join(root,'.local/booking-google.json');
  if(!fs.existsSync(bookingPath)) fs.writeFileSync(bookingPath,JSON.stringify({
    ...require('../config/booking-google.example.json'),postgresCredential:credential},null,2)+'\n');
  console.log('Esquema operativo y credencial limitada preparados. Configuración local: .local/booking-google.json; escritura Google bloqueada por defecto.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
