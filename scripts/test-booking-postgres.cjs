// Integration against a fresh isolated schema, never real calendar or pilot claims.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { root, psql } = require('./h03-runtime.cjs');
const schema='booking_test_'+randomBytes(8).toString('hex');
const quote=value=>"'"+String(value).replace(/'/g,"''")+"'";
const json=value=>quote(JSON.stringify(value))+'::jsonb';
function call(fn,args){return JSON.parse(psql(`SELECT ${schema}.${fn}(${args.join(',')});`));}
function concurrent(sql){return new Promise((resolve,reject)=>{
  const proc=spawn('docker',['compose','exec','-T','postgres','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','n8n','-d','n8n'],{cwd:root,windowsHide:true,timeout:30000});
  let out='',err='';proc.stdout.on('data',b=>out+=b);proc.stderr.on('data',b=>err+=b);
  proc.on('error',reject);proc.on('close',code=>code?reject(new Error(err)):resolve(JSON.parse(out.trim())));proc.stdin.end(sql);
});}
function context(key,professionalId='p1',start='2099-12-07T15:00:00Z',end='2099-12-07T15:30:00Z') {
  return {key,identity:JSON.stringify([professionalId,start,end]),calendarRef:'fictional',lead:30,event:{businessId:'test-business'},slot:{professionalId,start,end}};
}
async function main(){
  let installed=false;
  try {
    psql(fs.readFileSync(path.join(root,'sql/booking-operations.sql'),'utf8').replaceAll('barberia_booking',schema));installed=true;
    const first=context('same');
    const duplicate=await Promise.all(['owner-a','owner-b'].map(owner=>concurrent(`SELECT ${schema}.claim(${json(first)},${quote(owner)});`)));
    assert.deepEqual(duplicate.map(r=>r.decision).sort(),['new','recover']);
    assert.equal(duplicate[0].eventId,duplicate[1].eventId);
    console.log('PASS: duplicate concurrent requests have one persistent event identity');
    const winner=duplicate.findIndex(r=>r.decision==='new')===0?'owner-a':'owner-b';
    assert.equal(call('arm',[quote('same'),quote('wrong-owner'),'30']).granted,false);
    assert.equal(call('arm',[quote('same'),quote(winner),'30']).granted,true);
    assert.equal(call('arm',[quote('same'),quote(winner),'30']).granted,false);
    assert.equal(call('abort',[quote('same'),quote(winner),json({status:'rejected'})]).status,'pending');
    console.log('PASS: one-shot durable write intent; cannot release after arming');
    assert.equal(call('claim',[json({...first,calendarRef:'changed'}),quote('restart')]).result.code,'request_id_conflict');
    assert.equal(call('claim',[json(context('overlap')),quote('other')]).result.code,'slot_claimed');
    assert.equal(call('finish',[quote('same'),quote(duplicate[0].eventId),json({status:'pending',code:'event_unverified'})]).status,'pending');
    const recovered=call('claim',[json(first),quote('new-process')]);assert.equal(recovered.decision,'recover');assert.equal(recovered.eventId,duplicate[0].eventId);
    assert.equal(call('arm',[quote('same'),quote('new-process'),'30']).granted,false);
    assert.equal(call('finish',[quote('same'),quote(recovered.eventId),json({status:'confirmed',event:{id:recovered.eventId}})]).status,'confirmed');
    console.log('PASS: uncertain attempt survives independent connections and is reconciled without re-arming');
    const races=await Promise.all(['race-a','race-b'].map(k=>concurrent(`SELECT ${schema}.claim(${json(context(k,'p2'))},${quote(k)});`)));
    assert.deepEqual(races.map(r=>r.decision).sort(),['new','stop']);
    console.log('PASS: distinct concurrent requests for same professional/interval cannot both acquire');
    assert.equal(call('claim',[json(context('adjacent','p1','2099-12-07T15:30:00Z','2099-12-07T16:00:00Z')),quote('a')]).decision,'new');
    assert.equal(call('claim',[json(context('partial','p1','2099-12-07T15:15:00Z','2099-12-07T15:45:00Z')),quote('a')]).decision,'stop');
    assert.equal(call('claim',[json(context('independent','p3')),quote('a')]).decision,'new');
    assert.equal(call('abort',[quote('independent'),quote('a'),json({status:'unverifiable'})]).status,'unverifiable');
    assert.equal(call('claim',[json(context('after-abort','p3')),quote('b')]).decision,'new');
    console.log('PASS: adjacent slots/professionals allowed; safe pre-write release');
    assert.equal(call('claim',[json(context('past','p4','2000-01-01T15:00:00Z','2000-01-01T15:30:00Z')),quote('a')]).result.code,'minimum_notice');
    assert.equal(call('finish',[quote('same'),quote('wrong'),json({status:'pending'})]).code,'attempt_not_finalized');
    console.log('PASS: past dates and wrong event references rejected');
    console.log('PostgreSQL integration passed (isolated schema, independent processes).');
  } finally {
    if(installed && /^booking_test_[a-f0-9]{16}$/.test(schema)) psql(`DROP SCHEMA ${schema} CASCADE;`);
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
