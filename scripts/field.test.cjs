const test=require('node:test');
const assert=require('node:assert/strict');
const rules=require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const {stageSlotCost:slotCost}=require('../assets/js/stage.js');
const {recommendFieldParty}=require('../assets/js/roster-model.js');
const pick=(items,options={})=>recommendFieldParty(items,{rules,size:7,slotCost,...options});
const copies=(catalogId,n,extra={})=>Array.from({length:n},()=>({catalogId,level:150,...extra}));
const both=[...copies('tsukuyomi',3),...copies('typeZero',3)];
const count=(r,id)=>r.items.filter(i=>i.catalogId===id).length;
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=expected*1e-12);

test('中ボスでは初撃と3秒でツクヨミとゼロの最適な組み合わせが変わる',()=>{
  const initial=pick(both,{seconds:0}), short=pick(both), long=pick(both,{seconds:6});
  assert.equal(count(initial,'tsukuyomi'),2);
  assert.equal(count(initial,'typeZero'),3);
  assert.equal(count(short,'tsukuyomi'),3);
  assert.equal(count(short,'typeZero'),1);
  assert.ok(initial.first>short.first && initial.burst<short.burst);
  near(short.six,short.burst*2);
  near(long.six,long.contributions.reduce((sum,d)=>sum+d,0));
  near(pick(copies('typeZero',1)).burst,pick(copies('typeZero',1)).first);
});

test('中ボスでは変異と攻撃間隔を反映し、7体指定で2枠キャラを除く',()=>{
  const roster=[...both,...copies('n80',7,{mutation:'rainbow'})];
  const best=pick(roster);
  assert.equal(count(best,'n80'),7);
  near(best.burst,3*best.first);
  assert.ok(pick(both,{sevenMonsters:true}).message);
  const seven=pick([...both,...copies('n01',4)],{sevenMonsters:true});
  assert.equal(seven.items.length,7);
  assert.equal(count(seven,'tsukuyomi'),0);
});

test('中ボスの腕輪は固定分と手持ちを区別し、ポーチと鈴は種類ごとの最大値を別表示する',()=>{
  const team=[...copies('tsukuyomi',1,{gear:[{kind:'arm',ticks:5}]}),...copies('typeZero',2)];
  const spares=[{kind:'arm',ticks:47,qty:1},{kind:'pouch',ticks:10,qty:2},
    {kind:'bell',ticks:105,qty:1},{kind:'bell',ticks:111,qty:2}];
  const result=pick(team,{spares});
  assert.deepEqual(result.rewards.map(g=>g.ticks),[10,111]);
  assert.deepEqual(result.items.flatMap(i=>i.gear||[]).map(g=>g.ticks),[5,47]);
  near(result.burst,pick(team).burst+.47*pick(copies('typeZero',1)).burst);
  assert.equal(team[1].gear,undefined);
  assert.equal(pick(team,{spares:spares.slice(1)}).burst,pick(team).burst);
});

test('腕輪の在庫に応じて選ぶキャラを変え、固定装備を上書きしない',()=>{
  const team=[...copies('typeZero',1,{gear:[{kind:'arm',ticks:5}]}),...copies('typeZero',1,{level:140})];
  assert.equal(pick(team,{size:1}).items[0].level,150);
  const withGear=pick(team,{size:1,spares:[{kind:'arm',ticks:47,qty:1}]});
  assert.equal(withGear.items[0].level,140);
  assert.equal(withGear.items[0].gear[0].ticks,47);
});

test('ミコンとポンジャの真の力はペアの数だけ反映する',()=>{
  const result=pick([...copies('mikon',1,{level:1}),...copies('mikon',1),...copies('ponja',1)]);
  const units=rules.resolveParty(result.items);
  assert.equal(units.filter(u=>u.truePair).length,2);
  assert.equal(result.items.find(i=>i.catalogId==='mikon').level,150);
  near(result.burst,units.reduce((sum,u)=>sum+u.power*2,0));
});
