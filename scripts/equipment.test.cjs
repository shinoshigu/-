const test=require('node:test');
const assert=require('node:assert/strict');
const gear=require('../assets/js/equipment.js');
test('書の合計は1討伐につき最大1冊。90%到達は最小の討伐数',()=>{
  assert.equal(gear.field([],1).bookChance,.55);
  assert.equal(gear.field([],1,2).bookChance,0);
  assert.ok(Math.abs(gear.field([],2,2).bookChance-.55**2)<1e-12);
  assert.equal(gear.killsForGoal(1,.125),18);
  assert.equal(gear.killsForGoal(1,.55),3);
  assert.equal(gear.killsForGoal(9999,.05),null);
  const loot=gear.field([{gear:[{kind:'bell',ticks:147}]}],30,3);
  assert.equal(loot.bookRate,.55*1.47);
  for(const p of [...loot.rates,loot.bookRate]){
    const n=gear.killsForGoal(3,p);
    assert.ok(gear.atLeast(n,3,p)>=.9 && gear.atLeast(n-1,3,p)<.9);
  }
});
const rules=require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const simulation=require('../assets/js/simulation.js')(rules);
const model=require('../assets/js/boss-model.js');
const battle=require('../assets/js/boss-battle.js');
const {normalizeOwnedRoster}=require('../assets/js/roster-model.js');
test('以前の装備スタックは個別に展開し、同じ効果でも独立して編集できる',()=>{
  const old=[{kind:'arm',ticks:9,qty:3},{kind:'heart',ticks:4,qty:1},{kind:'bell',ticks:111,qty:2}];
  const copies=gear.inventoryCopies(old,true);
  assert.deepEqual(copies.map(g=>g.ticks),[9,9,9,4,111,111]);
  assert.ok(copies.every(g=>g.qty===1));
  copies[1].ticks=5;
  assert.equal(old[0].ticks,9);
  const reloaded=gear.inventoryCopies(JSON.parse(JSON.stringify(copies)),true);
  assert.deepEqual(reloaded.map(g=>g.ticks),[9,5,9,4,111,111]);
  assert.deepEqual(gear.inventoryCopies(reloaded).map(g=>g.ticks),[9,5,9,4]);
  assert.deepEqual(gear.inventory(reloaded),[
    {kind:'arm',ticks:9,qty:2},{kind:'arm',ticks:5,qty:1},{kind:'heart',ticks:4,qty:1}
  ]);
});

test('個別装備は未強化値と強化刻みを守り、個数が不正なデータを除外する',()=>{
  const rows=[null,{kind:'arm',ticks:6,qty:1},{kind:'shield',qty:2},{kind:'pouch',ticks:14,qty:1},
    {kind:'arm',ticks:9,qty:-1},{kind:'bell',ticks:111,qty:1.5}];
  assert.deepEqual(gear.inventoryCopies(rows,true).map(g=>g.ticks),[2,2,14]);
});

const slot=(gear=[])=>({catalogId:'n01',category:rules.CATALOG_BY_ID.n01.category,mutation:'normal',level:1,limitBreak:0,gear});
const full=[{kind:'arm',ticks:47},{kind:'heart',ticks:46},{kind:'shield',ticks:44}];
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,actual+' vs '+expected);

test('戦闘用は同種1個で、強化回数と報酬装備を除外',()=>{
  assert.deepEqual(gear.combat([{kind:'bell'},{kind:'pouch'},{kind:'arm',ticks:47,left:0},...full]),full);
  assert.deepEqual(gear.combat([{kind:'arm',ticks:6},{kind:'heart',ticks:48},{kind:'abc'}]),[]);
  assert.deepEqual(gear.combat(),[]);
});
test('強化失敗後は軽減2%のまま残り6回。全失敗も有効',()=>{
  const shield={kind:'shield',ticks:2,left:6};
  assert.deepEqual(gear.remaining('shield',2),[7,6,5,4,3,2,1,0]);
  assert.deepEqual(gear.remaining('arm',9),[6,5,4,3,2,1,0]);
  assert.deepEqual(gear.remaining('arm',47),[0]);
  assert.equal(gear.plan(shield,[0,0,7],44),null);
  const r=gear.plan(shield,[0,0,6],38);
  near(r.expected,9.2);near(r.reach,.000064);
  assert.equal(r.maximum,38);
  assert.equal(r.remaining,0);
  near(r.outcomes[0][1],.8**6);
  assert.equal(gear.plan({...shield,left:0},[0,0,0],2).reach,1);
});
test('異なる書の成功分を加算し、固定配分を全探索する',()=>{
  const item={kind:'arm',ticks:5,left:7};
  const r=gear.plan(item,[1,1,1],13);
  near(r.reach,.2);near(r.expected,10.6);
  assert.equal(r.remaining,4);
  near(gear.best(item,47).reach,.2**7);
  assert.equal(gear.best(item,19).reach,1);
  const option=gear.best({kind:'shield',ticks:2,left:6},16);
  near(option.reach,.68256);
  assert.deepEqual(option.counts,[1,5,0]);
});
test('在庫と残り回数の両方で制限し、通常は期待値を優先する',()=>{
  const g={kind:'shield',ticks:2,left:6};
  assert.deepEqual(gear.best(g,null,[3,2,8]).counts,[3,2,1]);
  near(gear.best(g,null,[3,2,8]).expected,14);
  assert.deepEqual(gear.best(g,null,[4,4,5]).counts,[2,4,0]);
  assert.equal(gear.best(g,null,[0,1,2]).remaining,3);
  assert.deepEqual(gear.best(g,null,[0,0,0]).outcomes,[[2,1]]);
  assert.equal(gear.best(g,38,[0,0,5]).reach,0);
  assert.deepEqual(gear.best(g,16,[4,5,6]).counts,[1,5,0]);
  assert.deepEqual(gear.best({...g,left:0},null,[2,3,1]).counts,[0,0,0]);
});
test('登録装備をまとめ、固定装備と在庫を変えずに空き枠に配る',()=>{
  const arm={kind:'arm',ticks:9,qty:1};
  const shield={kind:'shield',ticks:4,qty:1};
  const extras=[arm,shield,shield,{kind:'bell',ticks:105,qty:3}];
  assert.deepEqual(gear.inventory(extras),[arm,{...shield,qty:2}]);
  const team=[slot([full[0]]),slot(),slot()];
  const units=[{hp:10,attack:90},{hp:100,attack:45},{hp:30,attack:10}];
  const picked=gear.allocate(team,extras,units,u=>u.attack);
  assert.deepEqual(picked.map(x=>x.gear.map(g=>g.ticks)),[[47,4],[9],[4]]);
  assert.deepEqual(team.map(x=>x.gear.length),[1,0,0]);
  assert.equal(shield.qty,1);
});
test('5種の全初期値で確率の合計は1。効果の上限は7回成功に対応',()=>{
  for(const [kind,{base,step}] of Object.entries(gear.types)){
    const item={kind,ticks:base,left:7};
    const r=gear.plan(item,[0,0,7],base+21*step);
    assert.equal(r.maximum,base+21*step);
    near(r.outcomes.reduce((s,[,p])=>s+p,0),1);
  }
});
test('個体別装備を保存し、通常戦とレイドの基礎値に各1回だけ適用',()=>{
  const rows=normalizeOwnedRoster(JSON.parse(JSON.stringify([slot(full),slot()])),rules);
  assert.deepEqual(rows[0].gear,full);
  assert.equal(rows[1].gear,undefined);
  const [stage]=rules.resolveParty(rows);
  near(stage.power,4.41);near(stage.hp,87.6);near(stage.reduction,.44);
  const [raid]=model.raidParty(rows,rules,0);
  near(raid.attack,367.5);near(raid.hp,14600);near(raid.reduction,.44);
  const job={units:[raid],traits:{healInterval:30},flags:{death:true},otherDps:0,allyDice:[],rollPeriod:10,specialFactor:2};
  const result=battle.simulate(job,{hp:1e10,damage:100},1,()=>.8,{...battle.config,cap:18});
  near(result.taken,224);near(result.remainingHp[0],14376);
});
test('同じ乱数で盾を付けた通常戦の死亡頻度が下がる',()=>{
  const run=reduction=>simulation.estimate(1,[{power:1,hp:30,type:'normal',character:'none',reduction}],3,120,4);
  assert.ok(run(.44).deaths<run(0).deaths);
});
test('中ボス15体の目標1個と2個の確率は各報酬を個別に計算',()=>{
  const one=gear.field([],15), two=gear.field([],15,2);
  [.125,.3,.2,.05].forEach((p,i)=>{
    near(one.chances[i],1-(1-p)**15);
    near(two.chances[i],1-(1-p)**15-15*p*(1-p)**14);
    near(gear.field([],15,15).chances[i],p**15);
  });
  assert.deepEqual(gear.field([],0).chances,[0,0,0,0]);
  assert.deepEqual(gear.field([],15,16).chances,[0,0,0,0]);
});
test('大量討伐でも二項分布の中央と両端の確率を維持',()=>{
  near(gear.atLeast(9999,5000,.5),.5);
  near(gear.atLeast(9999,3000,.3)+gear.atLeast(9999,7000,.7),1);
  near(gear.atLeast(9999,2,.05),1);
  near(gear.atLeast(9999,9999,.05),0);
  assert.equal(gear.atLeast(1,1,0),0);
  assert.equal(gear.atLeast(1,1,1),1);
});
test('編成で最大のポーチ・鈴だけを中ボスの報酬に使用',()=>{
  const r=gear.field([{gear:[{kind:'pouch'},{kind:'bell'}]},{gear:[{kind:'pouch',ticks:14},{kind:'bell',ticks:111}]}],10);
  near(r.extra,14);near(r.rates[0],.125*1.11);near(r.chances[3],1-(1-.0555)**10);
});
