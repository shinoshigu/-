const test=require('node:test');const assert=require('node:assert/strict');const {validate,recognize,inferMutation}=require('../assets/js/gemini-import.js');
const api={catalog:[{id:'lovril',category:'illusion'}],mutations:{illusion:[{id:'awakened'}]},supportsLimitBreak:()=>true};
const row={catalogId:'lovril',mutation:'awakened',level:101,limitBreak:2,attack:'66.3M'};const good={chars:Array.from({length:7},()=>({...row}))};
test('accept valid seven slots',()=>assert.equal(validate(good,api).length,7));
test('preserve valid slots and blank invalid fields',()=>{for(const [patch,key] of [[{level:151},'level'],[{limitBreak:-1},'limitBreak'],[{catalogId:'fake'},'catalogId'],[{mutation:'rainbow'},'mutation'],[{level:null},'level']]){const rows=validate({chars:[{...row,...patch},...good.chars.slice(1)]},api);assert.equal(rows[0][key],'');assert.deepEqual(rows[1],row);}assert.throws(()=>validate({chars:[]},api));});
test('success, invalid JSON, 429 cooldown',async()=>{const call=fetcher=>recognize('https://example.test','abc','full',api,fetcher);assert.equal((await call(async()=>Response.json(good))).length,7);await assert.rejects(call(async()=>new Response('bad')));await assert.rejects(call(async()=>new Response('',{status:429,headers:{'Retry-After':'60'}})));let called=false;await assert.rejects(call(async()=>{called=true;return Response.json(good)}));assert.equal(called,false);});

const rules=require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const actual={catalog:rules.CATALOG,mutations:Object.fromEntries(Object.entries(rules.MUTATIONS).map(([k,v])=>[k,Object.keys(v).map(id=>({id}))])),attackAtLevel:rules.attackAtLevel,supportsLimitBreak:rules.supportsLimitBreak};
const consensus=require('../assets/js/party-consensus.js');
test('画像認識後に直接反映し、要確認のキャラは編成を上書きしない', () => {
  const {applyStageImageRecognition} = require('../assets/js/image-import.js');
  let imported;
  const outcome = {applied: 2, skipped: 0, review: 2};
  const result = applyStageImageRecognition({...actual, applyImportedParty(items) {
    imported = items;
    return outcome;
  }}, [
    {catalogId:'n80', level:150, mutation:'rainbow'},
    {catalogId:'kabochild', level:1, limitBreak:0},
    {catalogId:'lovril', level:120, limitBreak:10, attackLabel:'127.3M'},
    {catalogId:'n80', level:150, mutation:'rainbow', needsReview:true},
  ]);
  assert.equal(result, outcome);
  assert.deepEqual(imported.slice(0,2), [
    {catalogId:'n80', level:150, limitBreak:0, mutation:'rainbow'},
    {catalogId:'kabochild', level:1, limitBreak:0, mutation:'normal'},
  ]);
  assert.equal(imported[2].catalogId, undefined);
  assert.deepEqual(imported[2].review.missing, ['変異']);
  assert.equal(imported[2].review.attackLabel, '127.3M');
  assert.equal(imported[3].catalogId, undefined);
  assert.equal(imported[3].review.needsReview, true);
});
test('five screenshot normals infer rainbow',()=>{for(const [id,attack,mutation] of [['n79','250.2M','dark'],['n76','144.8M','shiny'],['n76','144.8M','shiny'],['n75','120.6M','normal'],['n75','120.6M','normal']]){const result=inferMutation(actual,rules.CATALOG_BY_ID[id],{level:120,limitBreak:0,mutation},consensus.attackObservation(attack,''),false);assert.equal(result.mutation,'rainbow');assert.equal(result.inferred,true);}});
test('special characters and no-match review',()=>{for(const [id,attack,mutation,level,limitBreak] of [['kubinight','101.8M','normal',150,0],['kabochild','1.5M','normal',98,10]]){const result=inferMutation(actual,rules.CATALOG_BY_ID[id],{level,limitBreak,mutation},consensus.attackObservation(attack,''),false);assert.equal(result.mutation,mutation);assert.ok(!result.warning);}const result=inferMutation(actual,rules.CATALOG_BY_ID.n79,{level:120,limitBreak:0,mutation:'dark'},consensus.attackObservation('1M',''),false);assert.equal(result.mutation,'');assert.equal(result.warning,true);});
