// Offline evaluation from reviewed, anonymized field exports. Never call a provider or change retrieval.
import { readFileSync } from 'node:fs';
const targets = {fault:40, symptom:40, spec:30, parts:25, diagram:20, followup:20, photo:15, abstain:10};
export function evaluate(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('Expected a non-empty JSON array');
  const counts = new Map();
  const ids = new Set(), groups = new Map(), review = [];
  for (const [i, row] of rows.entries()) {
    const { id, model, source, category, reviewed, expected, actual } = row ?? {};
    const validKey = x => typeof x === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(x);
    if (!validKey(id) || ids.has(id) || !validKey(model) || !validKey(category) ||
        !['field','consite-export','feedback'].includes(source) || reviewed !== true ||
        !expected || !actual || typeof expected.abstain !== 'boolean' || typeof actual.abstain !== 'boolean' ||
        !Number.isFinite(actual.ttftMs) || actual.ttftMs < 0) throw Error('Invalid or unreviewed row '+(i+1));
    if (category === 'abstain' && !expected.abstain) throw Error('Expected abstention at row '+(i+1));
    if (!expected.abstain) {
      const required = {fault:['faultCode'],spec:['value','unit','condition'],parts:['partNumber'],diagram:['figure']};
      for (const key of Object.hasOwn(required,category) ? required[category] : []) {
        if (typeof expected[key] !== 'string' || !expected[key].trim()) throw Error('Missing '+key+' at row '+(i+1));
      }
    }
    counts.set(category,(counts.get(category) ?? 0)+1);
    ids.add(id);
    const key = model + '/' + category;
    if (!groups.has(key)) groups.set(key,{total:0,passed:0,latencies:[]});
    const group=groups.get(key);
    group.total++;
    group.latencies.push(actual.ttftMs);
    const errors=[];
    if (actual.abstain !== expected.abstain) errors.push('abstention');
    if (!expected.abstain) {
      for(const k of ['document','page','revision','figure','value','unit','condition','partNumber','faultCode']){
        if (['document','page'].includes(k) || expected[k] !== undefined) {
          if(typeof expected[k] !== 'string' || !expected[k].trim()) throw Error('Invalid reference at row '+(i+1));
          if(actual[k] !== expected[k]) errors.push(k);
        }
      }
      if(actual.model !== model) errors.push('model');
      if(expected.value !== undefined && (!expected.unit || !expected.condition)) throw Error('Missing unit or condition at row '+(i+1));
    }
    if(errors.length) review.push({id,errors});
    else group.passed++;
  }
  const remaining = Object.fromEntries(Object.entries(targets).map(([key,n])=>[key,Math.max(0,n-(counts.get(key)??0))]));
  return {remaining,summary:Array.from(groups,([group,{total,passed,latencies}])=>({
    group,total,passed,p95Ms:latencies.sort((a,b)=>a-b)[Math.ceil(.95*total)-1]
  })),review};
}
if(import.meta.main){
  const result=evaluate(JSON.parse(readFileSync(process.argv[2],'utf8')));
  console.log(JSON.stringify(result,null,2));
  if(result.review.length || (process.argv.includes('--require-coverage') && Object.values(result.remaining).some(n=>n>0))) process.exitCode=1;
}
