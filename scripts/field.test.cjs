const test=require('node:test');
const assert=require('node:assert/strict');
const rules=require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const {stageSlotCost:slotCost}=require('../assets/js/stage.js');
const {recommendFieldParty,resolveFieldParty,fieldClearTimes,formatFieldTime}=require('../assets/js/roster-model.js');
const createSimulation=require('../assets/js/simulation.js');
const simulation=createSimulation(rules);
const pick=(items,options={})=>recommendFieldParty(items,{rules,simulation,size:7,slotCost,...options});
const copies=(catalogId,n,extra={})=>Array.from({length:n},()=>({catalogId,category:rules.CATALOG_BY_ID[catalogId].category,level:150,...extra}));
const both=[...copies('tsukuyomi',3),...copies('typeZero',3)];
const count=(r,id)=>r.items.filter(i=>i.catalogId===id).length;
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=expected*1e-12);
test('中ボス5体の画像・HPとレイド戦基準での虹No.80の討伐時間',()=>{
  const team=copies('n80',1,{level:150,mutation:'rainbow'});
  const rows=pick(team).clearTimes;
  for(const row of rows)assert.equal(rules.CATALOG_BY_ID[row.id].name,row.name);
  assert.deepEqual(rows.map(b=>b.hp),[1800000,2500000,3200000,8400000,16800000]);
  // 12,000 damage per hit, first attack at zero seconds.
  assert.deepEqual(rows.map(b=>b.seconds),[149,208,266,null,null]);
  const boosted=pick(team,{spares:[{kind:'arm',ticks:33,qty:1}]});
  assert.deepEqual(boosted.clearTimes.map(b=>b.seconds),[112,156,200,null,null]);
  assert.deepEqual(pick(team,{fieldSettings:{base:'stage',percent:50}}).clearTimes,rows);
  assert.ok(pick([{catalogId:'n01',level:1}]).clearTimes.every(b=>b.seconds===null));
});

test('写真の無装備Lv1の一撃分と動画中のHP減少率を照合する',()=>{
  const slots=[...copies('gomera',1,{level:1}),...copies('n80',1,{mutation:'rainbow',level:1}),...copies('n69',1,{level:1})];
  const [go,dragon,tank]=resolveFieldParty(slots,rules);
  const widths=[[6,587],[8,635],[9.5,567],[17.5,538],[27,541]];
  rules.gear.fieldBosses.forEach(({hit},i)=>{
    const [loss,width]=widths[i];
    assert.ok(Math.abs(hit/go.hp*width-loss)<1);
  });
  const dragonHit=rules.gear.fieldBosses.at(-1).hit;
  near(dragonHit/dragon.hp,0.025);
  assert.ok(Math.abs(dragonHit/tank.hp-0.068)<0.002);
  near(dragon.power,4000);
  near(resolveFieldParty(slots,rules,{base:'stage',percent:50})[1].power,4000);
});

test('7体の手動編成と手持ちの推奨編成で同じ時間が出る。空き枠は命中率に影響しない',()=>{
  const slots=[...copies('gomera',4,{level:1}),...copies('n80',3,{mutation:'rainbow',level:1})];
  const units=resolveFieldParty(slots,rules);
  const times=fieldClearTimes(units,rules,simulation);
  assert.deepEqual(times.map(b=>b.seconds),[131,183,240.43,null,null]);
  assert.deepEqual(recommendFieldParty(slots,{rules,simulation,size:7,slotCost,sevenMonsters:true}).clearTimes,times);
  assert.deepEqual(fieldClearTimes([{power:0},...units],rules,simulation),times);
  assert.deepEqual(fieldClearTimes([{power:0}],rules,simulation),[]);
});

test('中ボスの共通攻撃・復活・盾の軽減と5分の打ち切り',()=>{
  const time=(hp,reduction,power=10000)=>fieldClearTimes([{hp,reduction,power,type:'normal',character:'none'}],rules,simulation)[0].seconds;
  assert.equal(time(1e6,0),179);
  assert.ok(time(8000,0)>time(8000,0.4));
  assert.equal(time(1e6,0,6000),299);
  assert.equal(time(1e6,0,5999),null);
  assert.equal(time(1e6,0,1.8e6),0);
});

test('復活後は再攻撃してから被弾し、JKの初撃ボーナスは復活しない',()=>{
  // One hit kills. The boss attacks at 10/7 s. After revival at 45/7 s,
  // a slow ally must survive the waiting period to land the second attack.
  const slow={hp:250,power:900000,type:'boss',character:'typeZero'};
  assert.equal(fieldClearTimes([slow],rules,simulation)[0].seconds,9.43);
  const jk={hp:250,power:450000,type:'legend',character:'jk'};
  assert.equal(fieldClearTimes([jk],rules,simulation)[0].seconds,17.5);
});

test('ツクヨミ2体と虹アンブリクス3体の攻撃間隔を個別に保ち、命中率100%で計算する',()=>{
  const team=[...copies('tsukuyomi',2),...copies('n80',3,{level:140,mutation:'rainbow'})];
  const boosts=[[33,28,26],[25,26,18],[23,0,0],[17,24,18],[17,16,16]];
  team.forEach((item,i)=>{
    item.gear=['arm','heart','shield'].map((kind,k)=>({kind,ticks:boosts[i][k]})).filter(g=>g.ticks);
  });
  const units=resolveFieldParty(team,rules);
  assert.deepEqual(units.map(rules.stageAttackPeriod),[1.5,1.5,1,1,1]);
  assert.equal(fieldClearTimes(units,rules,simulation).at(-1).seconds,222.29);
});

test('討伐時間を分・秒で表示する',()=>{
  assert.deepEqual([0,50,62.5,240,null].map(t=>formatFieldTime(t)),['初撃（0秒）','50秒','1分2.5秒','4分','5分で未討伐']);
  assert.equal(formatFieldTime(62.5,'en'),'1m 2.5s');
});

test('中ボスの編成・火力・討伐時間は通常戦の命中率から独立する',()=>{
  const result=pick(both);
  assert.equal(result.hitChance,1);
  const accurate=pick(both,{simulation:createSimulation(rules,100)});
  assert.deepEqual(result,accurate);
  assert.deepEqual(result,pick(both,{simulation:createSimulation(rules,35)}));
  const units=resolveFieldParty(both,rules);
  assert.deepEqual(fieldClearTimes(units,rules,createSimulation(rules,35)),
    fieldClearTimes(units,rules,createSimulation(rules,100)));
  near(result.contributions.reduce((s,v)=>s+v,0),result.overall);
});

test('初撃・3秒・6秒のレートを平均し、前後半で同じHPを削る',()=>{
  const tsuku=copies('tsukuyomi',1);
  const power=rules.resolveParty(tsuku,'field')[0].power;
  const early=power*(1+2/3+4/6)/3;
  near(pick(tsuku).overall,2/(1/early+1/(3*early)));
  const zero=copies('typeZero',1);
  near(pick(zero).overall,rules.resolveParty(zero,'field')[0].power*(1+1/3+2/6)/3);
});

test('JKは最初の命中時だけ2倍になり、ミスでは消費しない',()=>{
  const jk=rules.resolveParty(copies('jk',1))[0];
  const p=simulation.normalHitChance(7);
  near(simulation.fieldOpeningDamage(jk,0),jk.power*2);
  near(simulation.fieldOpeningDamage(jk,3),jk.power*3);
  near(simulation.stageOpeningDamage(jk,0,7),jk.power*2*p);
  near(simulation.stageOpeningDamage(jk,3,7),jk.power*(2*p+1-(1-p)**2));
});

test('中ボスの総合火力でツクヨミ2体とゼロ3体を選ぶ',()=>{
  const best=pick(both);
  assert.equal(count(best,'tsukuyomi'),2);
  assert.equal(count(best,'typeZero'),3);
  assert.ok(best.overall>pick(both.slice(0,-1)).overall);
  assert.deepEqual(pick(both,{seconds:0,halfHp:true}),best);
});

test('変異と2枠制限を考慮し、7体指定では1枠のキャラだけを選ぶ',()=>{
  const roster=[...both,...copies('n80',7,{mutation:'rainbow'})];
  assert.equal(count(pick(roster),'n80'),7);
  const best=pick([...both,...copies('n80',7,{mutation:'rainbow',level:100})]);
  assert.equal(count(best,'tsukuyomi'),1);
  assert.equal(count(best,'n80'),5);
  assert.ok(pick(both,{sevenMonsters:true}).message);
  const seven=pick(roster,{sevenMonsters:true});
  assert.equal(seven.items.length,7);
  assert.equal(count(seven,'tsukuyomi'),0);
});

test('旧固定装備は共有の手持ちへ戻し、未選出キャラからも再配分する',()=>{
  const team=[...copies('n01',1,{gear:[{kind:'arm',ticks:47}]}),...copies('typeZero',1)];
  const spares=[{kind:'arm',ticks:5,qty:1},{kind:'bell',ticks:111,qty:1}];
  const result=pick(team,{spares,size:1});
  assert.equal(result.items[0].catalogId,'typeZero');
  assert.deepEqual(result.items[0].gear,[{kind:'arm',ticks:47}]);
  assert.equal(result.rewards[0].ticks,111);
  assert.equal(team[1].gear,undefined);
  assert.equal(spares.length,2);
  const {collectionInventory}=require('../assets/js/roster-model.js');
  const migrated=collectionInventory(team,spares,rules);
  assert.equal(migrated.spares.length,3);
  assert.ok(migrated.roster.every(item=>!item.gear));
  assert.deepEqual(collectionInventory(migrated.roster,migrated.spares,rules).spares,migrated.spares);
});

test('手持ち装備を使い切る範囲で総合火力を最大にする',()=>{
  const team=[...both,...copies('n80',2,{mutation:'rainbow'})];
  const spares=[{kind:'arm',ticks:47,qty:1},{kind:'arm',ticks:13,qty:1},{kind:'shield',ticks:2,qty:2}];
  const best=pick(team,{spares});
  let max=0;
  // Independent exhaustive check over all subsets and both bracelet assignments.
  for(let mask=1;mask<(1<<team.length);mask++){
    const selected=team.filter((item,i)=>mask&(1<<i));
    if(selected.reduce((s,c)=>s+slotCost(c),0)>7)continue;
    const units=rules.resolveParty(selected,'field');
    for(let a=0;a<units.length;a++)for(let b=-1;b<units.length;b++){
      if(a===b)continue;
      const rates=[false,true].map(low=>units.reduce((s,u,i)=>{
        const hit=t=>simulation.stageOpeningDamage(u,t,1,low);
        return s+(hit(0)+hit(3)/3+hit(6)/6)/3*(i===a?1.47:i===b?1.13:1);
      },0));
      max=Math.max(max,2/(1/rates[0]+1/rates[1]));
    }
  }
  near(best.overall,max);
  const gear=best.items.flatMap(i=>i.gear||[]);
  assert.deepEqual(gear.filter(g=>g.kind==='arm').map(g=>g.ticks).sort(),[13,47]);
  assert.equal(gear.filter(g=>g.kind==='shield').length,2);
});

test('ミコンとポンジャはペアだけ強化し、ポーチと鈴を火力から除外する',()=>{
  const team=[...copies('mikon',1),...copies('ponja',1)];
  const result=pick(team,{spares:[{kind:'bell',ticks:105,qty:1},{kind:'bell',ticks:109,qty:1},{kind:'pouch',ticks:10,qty:2}]});
  assert.equal(rules.resolveParty(result.items).filter(u=>u.truePair).length,2);
  assert.deepEqual(result.rewards.map(g=>g.ticks),[10,109]);
  near(result.overall,pick(team).overall);
});
