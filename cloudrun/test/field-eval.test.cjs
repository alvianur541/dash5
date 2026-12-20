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
  return done();
};
