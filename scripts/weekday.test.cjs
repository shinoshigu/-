const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../assets/js/boss-model.js');
const battle = require('../assets/js/boss-battle.js');
const data = require('../assets/data/characters.json');
const rules = require('../assets/js/characters.js')(data);
const sim = require('../assets/js/simulation.js')(rules);
const {stageSlotCost, stagePartyLayout} = require('../assets/js/stage.js');
const {recommendFieldParty} = require('../assets/js/roster-model.js');
const slot = id => ({catalogId:id, category:rules.CATALOG_BY_ID[id].category, level:150, mutation:'normal'});
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+' vs '+b);

test('12/25のソロHP、推奨DPS、チケット確率、上級・最高の推定被ダメージ',()=>{
  for (const [id,hp,votes,advanced] of [
    ['hera',[260000,750000,3100000,10908000],[3549,8334,30000,null],2850],
    ['zeus',[320000,1000000,7500000,12877500],[4110,10605,42840,null],5000],
  ]) {
    const p=model.bosses[id];
    assert.equal(p.votePlayers,1);
    assert.deepEqual(p.difficulties.map(d=>d.hp[0]),hp);
    assert.deepEqual(p.difficulties.map(d=>d.voteThreshold),votes);
    for(const d of p.difficulties){
      assert.deepEqual(d.estimated,[false,true,true,true]);
      near(d.tickets.reduce((a,b)=>a+b),100);
      assert.ok(d.hp.every((v,i)=>Number.isInteger(v)&&(!i||v>d.hp[i-1])));
    }
    near(battle.enemyHit(2,p.highestDamage,p.stepDown),advanced);
    near(p.highestDamage,8500);
  }
});
test('曜日ボスは共通の基礎値。手動指定でもステージ2枠、レイドは3体まで',()=>{
  const slots=['hera','zeus','tsukuyomi'].map(slot);
  const team=rules.resolveParty(slots);
  assert.ok(team.every(u=>u.power===team[2].power && u.hp===team[2].hp));
  assert.equal(model.raidParty(slots,rules,0).filter(u=>u.attack>0).length,3);
  for (const s of slots) {
    assert.equal(stageSlotCost({category:'manual',manualCharacter:s.catalogId}),2);
    assert.equal(stageSlotCost(s),2);
  }
  const layout=stagePartyLayout([...Array(7)].map((_,i)=>slots[i%3]));
  assert.deepEqual([...layout.reserved],[1,3,5]);
  assert.deepEqual([...layout.overflow],[6]);
});
test('ゼウスは初撃4体、クビナイト全形態は初撃5体。ゼウスの累積は20撃破で上限',()=>{
  for(const [id,mutation,count] of [['zeus','normal',4],...['normal','dark','awakened'].map(m=>['kubinight',m,5])]){
    const [unit]=rules.resolveParty([{...slot(id),mutation}]);
    const t=rules.stageAttackPeriod(unit);
    const sample=sim.estimate(1,[unit],1,t);
    assert.equal(Math.round(sample.kills*t),count);
  }
  near(sim.zeusFactor(0),1);
  near(sim.zeusFactor(4),1.4);
  near(sim.zeusFactor(19),2.9);
  near(sim.zeusFactor(24),3);
});
test('中ボスでは生存中の他のヘラ1体分のみ強化し、単体への攻撃で比較する',()=>{
  const pick=ids=>recommendFieldParty(ids.map(slot),{rules,simulation:sim,size:7,slotCost:stageSlotCost});
  const solo=pick(['zeus']).overall;
  near(pick(['hera']).overall,solo);
  near(pick(['hera','zeus']).overall,solo*2.1);
  near(pick(['hera','hera','zeus']).overall,solo*3.3);
});
test('投票値と開幕期待値を分離。マルチで別チームにヘラの強化を渡さない',()=>{
  const slots=['hera','zeus','n80'].map(slot);
  const party=model.raidParty(slots,rules,0);
  const off=model.raidParty(slots,rules,0,false);
  assert.equal(model.totals(party).attack,model.totals(off).attack);
  near(party[0].expected,party[0].attack);
  near(party[1].expected,party[1].attack*1.26);
  near(party[2].expected,party[2].attack*1.05);
  off.forEach(u=>near(u.expected,u.attack));
  const trio=['nyantaClaus','winter','santaW25'].map(id=>({...slot(id),limitBreak:10}));
  const sample=model.raidParty(trio,rules,0);
  assert.equal(model.totals(sample).attack,34265);
  near(sample[2].hp,129600);
});
test('ヘラのダウン後は強化が切れ、ゼウスの3倍判定は10%未満で発動',()=>{
  const units=['hera','zeus','none'].map((trait,i)=>({trait,hp:i?100:1,attack:100,team:i===2?1:0,evade:0}));
  const traits={heraBonus:data.traits.hera.bossBonus,zeusChance:data.traits.zeus.bossChance,
    zeusDamage:data.traits.zeus.bossDamage,healInterval:30};
  const run=(roll,cap,enabled=true)=>battle.simulate({units,traits,flags:{traits:enabled,death:true},
    allyDice:[1],otherDps:0,specialFactor:2},{hp:10000,damage:2},1,()=>roll,{...battle.config,cap}).damage;
  near(run(.099,2),515);
  near(run(.1,2),305);
  near(run(.1,8),305*3+200);
  near(run(.01,8,false),300*3+200);
});
