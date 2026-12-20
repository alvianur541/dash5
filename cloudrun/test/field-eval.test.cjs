const { suite } = require('./helpers.cjs');
module.exports = async () => {
  const { evaluate } = await import('../tools/field-eval.mjs');
  const { t, done } = suite('Field review');
  const expected = {abstain:false,document:'TM',page:'2',value:'3',condition:'fixture',unit:'mm'};
  const x={id:'demo',model:'ZW140',category:'spec',source:'consite-export',reviewed:true,expected,actual:{...expected,model:'ZW140',ttftMs:55}};
  t(evaluate([x]).summary[0].passed===1,'matches reviewed reference');
  t(evaluate([{...x,actual:{...x.actual,unit:'cm'}}]).review[0].errors.includes('unit'),'detects wrong unit');
  t(evaluate([{...x,expected:{abstain:true}}]).review.length===1,'detects unsafe answer');
  for (const rows of [[x,x],[{...x,reviewed:false}],[]]) {
    let rejected=false;
    try {evaluate(rows)} catch {rejected=true}
    t(rejected,'reject duplicate, unreviewed or empty input');
  }
  t(evaluate([x]).remaining.spec===29 && evaluate([x]).remaining.photo===15,'show incomplete coverage');
  const categories={fault:40,symptom:40,spec:30,parts:25,diagram:20,followup:20,photo:15,abstain:10};
  const sample=Object.entries(categories).flatMap(([category,count])=>Array.from({length:count},(_,i)=>{
    const reference={...expected,abstain:category==='abstain',partNumber:'fixture',figure:'fixture',faultCode:'fixture'};
    return {...x,id:category+i,category,expected:reference,actual:{...x.actual,...reference}};
  }));
  const result=evaluate(sample);
  t(result.review.length===0 && Object.values(result.remaining).every(v=>v===0),'synthetic coverage check across eight categories');
  return done();
};
