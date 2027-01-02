const b = require('../helpers.cjs');
module.exports = async () => {
  const { t, done } = b.suite('Diagnostic reliability: offline controls (synthetic, not AI accuracy)');
  const ok = value => ({ status: 'fulfilled', value });
  const hit = code => ({ code, content: 'Section: test', found: true });
  const history = [{role:'user',content:'tekanan terbaca 6 MPa'}, {role:'assistant',content:'new case'}];
  const fresh = {role:'user',content:'kasus baru, travel kiri lemah'};
  t(b.currentCase(history,'lanjut').length === 2, 'assistant cannot reset history');
  t(!b.currentCase(history,'ganti unit, cek kode').length, 'explicit reset');
  t(b.currentCase([...history,fresh],'lanjut')[0] === fresh, 'reset persists');
  t(b.adalahLaporan('dua-duanya, cuma saat panas') && !b.adalahLaporan('apa saat panas?'), 'condition vs question');
  t(b.adalahLaporan('dua2nya') && b.adalahLaporan('klo dah panas'), 'short workshop replies');
  t(b.mentionsCode('ENG 00436-04: open','ENG:00436-04'), 'allow explicit prefix spacing and punctuation');
  t(!b.mentionsCode('W:00436-04','ENG:00436-04'), 'reject conflicting prefix');
  t(b.mentionsCode('Fault Code | Cause\n00436-04 | P0340','ENG:00436-04') && b.mentionsCode('ENG: 00436-04','00436-04'), 'prefix optional on one side (manual ZX48U writes plain code)');
  t(b.mentionsCode('13006-2 | Monitor CAN','13006-02') && b.mentionsCode('code 13006-02','13006-2'), 'monitor suffix 02 equals manual suffix 2');
  t(!b.mentionsCode('13006-3 | Monitor','13006-02') && !b.mentionsCode('113006-2','13006-2'), 'different suffix or longer number rejected');
  const batch = b.classifyFaults(['A','B','C','D'],[ok(hit('A')), {status:'rejected',reason:'private'},ok({...hit('C'),found:false}),ok({...hit('D'),uncertain:true})]);
  const msg = b.faultNotice(batch,'id');
  t(batch.found.length===1 && batch.failed[0]==='B' && batch.missing[0]==='C' && batch.uncertain[0]==='D','mixed batch');
  t(!msg.includes('private') && msg.includes('gagal') && b.faultNotice(batch,'en').includes('retry'),'safe localized notice');
  const docs=[{model:'ZX200-5G',section:'Pump',content:'Pump 2 Neutral: 3.4-4.0\nMPa'}];
  const g=b.guardMeasurements(docs,'ZX200-5G','Pump 2 Neutral','id');
  t(!g('Pump 2 Neutral: 3.4–4.0 MPa').withheld && g('Pump 1 Neutral: 3.4–4.0 MPa').withheld===1,'wrapped PDF range stays scoped');
  for(let i=0;i<40;i++){
    const code='ENG:00'+(400+i)+'-04';
    const fig={title:'Wiring '+code,docName:'TM',pageNum:2,kind:'sheet'};
    t(b.mentionsCode('Code '+code.replace(':',': '),code),'layout '+code);
    t(!b.mentionsCode(code+'0',code),'suffix '+code);
    t(!b.mentionsCode(code.replace('ENG:','W:'),code),'prefix '+code);
    t(b.relatedDiagram([fig],code).length===1,'exact diagram '+code);
    t(!b.relatedDiagram([fig,{...fig,pageNum:3}],code).length,'ambiguous diagram '+code);
  }
  return done();
};
