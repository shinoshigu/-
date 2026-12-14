const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../assets/js/boss-battle.js');
const M = require('../assets/js/boss-model.js');
const rules = require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const unit = (hp=100,attack=1,trait='none',team=0,evade=0) => ({hp,attack,trait,team,evade});
const traits = {orochiChance:.5,kingChance:.3,kingFactor:1.5,lowThreshold:.5,lowFactor:2,jkDodge:.05,healFraction:.05,healInterval:30,tsukuyomiLifeSteal:.01};
const flags = {traits:true,evasion:true,death:true,heal:true,specialDodge:true};
const input = units => ({units,traits,flags,otherDps:0,dice:1,allyDice:[1],rollPeriod:10,specialFactor:2,trials:100,seed:196});
const fight = (units,hp,damage,extra={},rng=()=>.8,cap=3600) =>
  B.simulate({...input(units),...extra},{hp,damage},extra.dice??1,rng,{...B.config,cap});
const slot = (catalogId,level=1,mutation='normal',limitBreak=0) => ({catalogId,level,mutation,limitBreak});

test('開幕×3でも全敗した場合に敗北時のダメージを取得できる',()=>{
  const party=M.raidParty([slot('tsukuyomi',150),slot('nyantaClaus',150,'normal',10),slot('yamata',150,'normal',10)],rules,0);
  assert.equal(M.totals(party).attack,25897);
  assert.equal(M.totals(party).hp,271357);
  const hp=9_669_375;
  const job={...input(party),dice:undefined,allyDice:[],trials:1000,
    bosses:[{hp:null},{hp:null},{hp:null},{hp,damage:M.bosses.tsukuyomi.highestDamage}]};
  const report=Array.from(B.forecast(job)).find(Boolean);
  const best=report.scenarios.find(row=>row.dice===3);
  assert.equal(best.wins,0);
  assert.equal(best.loss,1000);
  assert.ok(hp-best.lossDamage>1.5e6 && hp-best.lossDamage<1.9e6);
  assert.ok(report.strategies.every(plan=>plan.wins===0));
});

test('ツクヨミの全難易度とゼロの最高に人数別のHPを使い、未実測値を推定として扱う',()=>{
  const profile=M.bosses.tsukuyomi;
  assert.deepEqual(profile.difficulties.map(d=>d.hp),[
    [210_000,420_000,630_000,840_000],
    [525_000,1_050_000,1_575_000,2_100_000],
    [1_720_000,3_448_600,5_177_200,6_905_800],
    [5_062_500,9_669_375,14_276_250,18_883_125],
  ]);
  assert.deepEqual(profile.difficulties.map(d=>d.estimated),[
    [false,true,true,false],
    [false,true,true,false],
    [false,true,true,false],
    [false,false,true,false],
  ]);
  const zero=M.bosses.typeZero.difficulties[3];
  assert.deepEqual(zero.hp,[4_020_000,7_597_800,11_175_600,14_753_400]);
  assert.deepEqual(zero.estimated,[true,false,true,false]);
  const enemiesFor = players => profile.difficulties.map(({hp},i)=>({
    hp:hp[players-1],damage:B.enemyHit(i,profile.highestDamage),
  }));
  const reportIndexes = bosses => Array.from(B.forecast({
    ...input([unit(100,1e7)]),bosses,rollTargets:[null],hitRolls:[null],
  })).filter(Boolean).map(report=>report.difficulty);
  for (const players of [1,2,3,4]) {
    assert.deepEqual(reportIndexes(enemiesFor(players)),[0,1,2,3]);
  }
  const unmeasured = enemiesFor(3);
  unmeasured[2].hp=null;
  assert.deepEqual(reportIndexes(unmeasured),[0,1,3]);
  unmeasured[2].hp=1000;
  assert.deepEqual(reportIndexes(unmeasured),[0,1,2,3]);
});

test('ツクヨミはボス戦で与ダメージの1%を自身だけ回復する',()=>{
  const unitWithTrait=unit(100,10,'tsukuyomi');
  const base=fight([unit(100,10)],1e6,20,{},()=>1,8);
  const healed=fight([unitWithTrait],1e6,20,{},()=>1,8);
  assert.equal(base.remainingHp[0],80);
  assert.ok(Math.abs(healed.remainingHp[0]-80.1)<1e-9);
  const disabled=fight([unitWithTrait],1e6,20,{flags:{...flags,heal:false}},()=>1,8);
  assert.equal(disabled.remainingHp[0],80);
});

test('全216通りの出目、平均倍率、難易度別の通常・SP',()=>{
  const counts=new Map();
  for(let a=1;a<=6;a++) for(let b=1;b<=6;b++) for(let c=1;c<=6;c++) {
    const m=B.diceValue(a,b,c); counts.set(m,(counts.get(m)||0)+1);
  }
  assert.deepEqual(B.multipliers.map(m=>counts.get(m)),[18,60,78,45,9,6]);
  assert.ok(Math.abs(B.meanDice-1.772222222222222)<1e-12);
  assert.deepEqual([0,1,2,3].map(i=>B.enemyHit(i)),[1269.1,1813,2590,3700]);
});

test('最高難易度の実測ダメージと設定倍率を戦闘に反映する',()=>{
  const damage=B.enemyHit(3);
  assert.deepEqual([0,1,2,3].map(i=>B.enemyHit(i,4000)),[1372,1960,2800,4000]);
  assert.deepEqual([0,1,2,3].map(i=>B.enemyHit(i,4000,0.5)),[500,1000,2000,4000]);
  assert.equal(fight([unit(1813)],1e6,B.enemyHit(1),{},()=>1,6).outcome,'loss');
  for (const [cap,taken] of [[6,3700],[12,7400],[18,14800]]) {
    assert.equal(fight([unit(101869)],1e6,damage,{},()=>1,cap).taken,taken);
  }
});

test('2秒初撃・6/12秒通常・18秒SPと同時撃破',()=>{
  for (const [cap,taken] of [[5,0],[6,100],[12,200],[18,400],[24,500]]) {
    const result=fight([unit(1000)],10000,100,{},()=>1,cap);
    assert.equal(result.taken,taken);
    assert.equal(result.damage,Math.floor(cap/2));
    assert.equal(result.outcome,'unknown');
  }
  const tie=fight([unit(100,10)],30,100);
  assert.deepEqual([tie.outcome,tie.time,tie.survivors],['draw',6,0]);
});

test('各キャラの独立回避・戦闘不能後の与ダメージ',()=>{
  const rolls=[.1,.9,.9];
  const result=fight([unit(100,10,'none',0,.2),unit(100,10,'none',0,.2)],1000,100,{},()=>rolls.shift());
  assert.equal(result.outcome,'loss');
  assert.deepEqual(result.life,[12,6]);
  assert.equal(result.dodges,1);
  assert.equal(result.damage,90);
});

test('回復は被弾後・生存中の同じチームだけ・非重複・死者を蘇生しない',()=>{
  const units=[unit(1000,1,'heal'),unit(500,1,'heal'),unit(90),unit(500,1,'none',1)];
  const healed=fight(units,10000,50,{},()=>1,36);
  const off=fight(units,10000,50,{flags:{...flags,heal:false}},()=>1,36);
  assert.equal(healed.life[2],12);
  assert.equal(healed.survivors,3);
  const alive=fight([unit(650,1,'heal'),unit(610),unit(610,1,'none',1)],1e6,100,{},()=>1,36);
  assert.equal(alive.survivors,0);
  const checkUnits=[unit(1000,1,'heal'),unit(1000,1,'heal'),unit(767),unit(767,1,'none',1)];
  const end=fight(checkUnits,10000,100,{},()=>1,36);
  assert.equal(end.survivors,3);
  assert.equal(end.life[3],36);
  assert.equal(off.life[2],12);
  const deadHealer=fight([unit(90,1,'heal'),unit(767)],10000,100,{},()=>1,36);
  assert.equal(deadHealer.survivors,0);
});

test('JK回避は自チームで重複なし・戦闘不能後に失効。SPのみ回避無効も切替可',()=>{
  const units=[unit(30,1,'jk'),unit(30,1,'jk'),unit(500),unit(500,1,'none',1)];
  const rolls=[.9,.9,.03];
  const r=fight(units,1e6,100,{},()=>rolls.shift()??0,12);
  assert.deepEqual([r.dodges,r.taken],[1,360]);
  assert.equal(fight([unit(100,1,'none',0,1)],1e5,60,{flags:{...flags,specialDodge:false}},()=>0).time,18);
});

test('コロチ・ニドラ各攻撃の発動境界とタイプ・ゼロ半分以下',()=>{
  for (const [id,below,at,boosted] of [['boss',.499,.5,20],['kingNidra',.299,.3,15]]) {
    assert.equal(fight([unit(100,10,id)],1000,1,{},()=>below,2).damage,boosted);
    assert.equal(fight([unit(100,10,id)],1000,1,{},()=>at,2).damage,10);
  }
  assert.equal(fight([unit(100,10,'lowHpAttack')],1000,50,{},()=>.8,8).damage,50);
  assert.equal(fight([unit(100,10,'multi')],1000,50,{},()=>.8,2).damage,10);
});

test('追加実測・凸・ペアのチーム範囲・特性無効時',()=>{
  const base=M.raidParty([slot('kabochild'),slot('lovril'),slot('lovril',1,'normal',10)],rules,0);
  assert.deepEqual([Math.round(base[0].hp),Math.round(base[0].attack)],[26101,1263]);
  assert.equal(base[2].hp,1.5*base[1].hp);assert.equal(base[2].evade,.2);assert.equal(base[2].attack,base[1].attack);
  const pair=[slot('mikon'),slot('ponja'),slot('mikon')];
  assert.deepEqual(M.raidParty(pair,rules,1).map(u=>u.paired),[true,true,false]);
  assert.equal(M.raidParty(pair,rules,1,false)[0].paired,false);
  assert.equal(M.raidParty([slot('ponja')],rules,0)[0].paired,false);
});

test('同じ編成を並べ替えてもペア対象と勝率は変わらない',()=>{
  const a=[slot('mikon',150),slot('mikon',1),slot('ponja',150)];
  const b=[a[1],a[2],a[0]];
  const partyA=M.raidParty(a,rules,0);
  const partyB=M.raidParty(b,rules,0);
  assert.equal(partyA[0].paired,true);
  assert.equal(partyA[1].paired,false);
  assert.equal(partyB[0].paired,false);
  assert.equal(partyB[2].paired,true);

  const units=[unit(5200,480,'boss',0,.2),unit(4900,590,'none'),unit(4500,350,'kingNidra',0,.1)];
  const job=roster=>({...input(roster),dice:2.2,allyDice:[],trials:500,bosses:[{hp:50000,damage:1000}]});
  const result=roster=>Array.from(B.forecast(job(roster))).filter(Boolean)[0];
  const first=result(units), swapped=result([units[2],units[0],units[1]]);
  assert.deepEqual(first.scenarios.map(s=>[s.wins,s.median]),swapped.scenarios.map(s=>[s.wins,s.median]));
  assert.deepEqual(first.strategies.map(s=>[s.wins,s.median]),swapped.strategies.map(s=>[s.wins,s.median]));
});

test('各人で共有される倍率、独立な振り直しと10秒の適用区間',()=>{
  const units=[unit(1000,10),unit(1000,10),unit(1000,10,'none',1)];
  const rolls=[0,1/216,1/216,0]; // 111=triple, 211=×1
  const result=fight(units,10000,1,{dice:'random',allyDice:['random']},()=>rolls.shift(),12);
  assert.equal(result.damage,4*(20*3+10)+2*(20+10*3));
});

test('未入力の味方の簡易DPSが残る場合・時間上限は未判定',()=>{
  assert.equal(fight([unit(100)],1e5,100,{otherDps:123}).outcome,'unknown');
  assert.equal(fight([unit()],1e5,100,{},()=>.8,4).outcome,'unknown');
});

test('終了時HPは各枠の被弾・戦闘不能・回復・回避を反映する',()=>{
  const units=[unit(1000,1,'heal'),unit(40),unit(800,1,'none',0,1)];
  const result=fight(units,1e6,50,{},()=>.5,30);
  assert.deepEqual(result.remainingHp,[750,0,800]);
  assert.deepEqual(units.map(u=>u.hp),[1000,40,800]);
  const draw=fight([unit(100,10)],30,100);
  assert.equal(draw.outcome,'draw');
  assert.deepEqual(draw.remainingHp,[0]);
});

test('残HPの平均は敗北・目標未到達を含む全試行を分母にする',()=>{
  const job={...input([unit(100,10,'none',0,.5)]),dice:'random',allyDice:[],
    bosses:[{hp:32,damage:100}],rollTargets:[2.2],trials:500};
  const report=Array.from(B.forecast(job)).filter(Boolean)[0];
  const policy=report.strategies[0];
  for (const scenario of [report.scenarios.find(s=>s.current),report.scenarios.find(s=>s.shared&&s.dice===1),policy]) {
    assert.ok(scenario.wins>0 && scenario.wins<job.trials);
    assert.deepEqual(scenario.meanRemainingHp,[100*scenario.wins/job.trials]);
  }
  assert.ok(policy.deadlines.at(-1).count<job.trials);
  assert.deepEqual(B.qualifying([policy],0)[0].meanRemainingHp,policy.meanRemainingHp);
});

test('シードによる再現・倍率の単調性・勝利0回の所要時間',()=>{
  const job={...input([unit(180,9,'boss',0,.2)]),bosses:[{hp:180,damage:85},{hp:1e8,damage:10000}]};
  const forecast=()=>Array.from(B.forecast(job)).filter(Boolean);
  const actual=forecast();
  assert.deepEqual(actual,forecast());
  assert.ok(actual[0].scenarios.filter(r=>typeof r.dice==='number').every((r,i,a)=>!i||r.rate>=a[i-1].rate));
  assert.ok(actual[1].scenarios.every(r=>r.mean===null&&r.median===null&&r.rate===0));
});

 test('目標未達の振り直しは低下も許容し、到達後は維持する',()=>{
  const rolls=[.5,1/216,0]; // first <3, second 1, third 3
  const r=B.simulate(input([unit(10000,10)]),{hp:10000,damage:1},{threshold:3},()=>rolls.shift(),{...B.config,cap:32});
  assert.equal(r.firstHit,3);
  assert.equal(rolls.length,0);
  const first=B.diceValue(108%6+1,Math.floor(108/6)%6+1,Math.floor(108/36)+1);
  assert.equal(r.damage,4*10*first+5*10+7*30);
 });
 test('初回抽選維持・条件達成前の死亡・期限内集計',()=>{
  const r=fight([unit(100,10)],10000,100,{dice:'hold'},()=>0);
  assert.equal(r.damage,90);
  const dead=B.simulate(input([unit(100,10)]),{hp:10000,damage:100},{threshold:3},()=>1/216);
  assert.equal(dead.firstHit,null);
  const job={...input([unit(100,10)]),bosses:[{hp:50,damage:100}],trials:1000};
  const f=Array.from(B.forecast(job)).filter(Boolean)[0];
  assert.equal(f.strategies.length,6);
  const always=f.strategies[0];
  assert.equal(always.deadlines[0].count,1000);
  assert.equal(always.deadlines[0].rate,always.rate);
  assert.equal(f.scenarios.find(r=>r.dice==='hold').rate,always.rate);
  for(const s of f.strategies) for(const d of s.deadlines) {assert.ok(d.wins<=d.count);assert.equal(d.rate,d.wins/d.count);}
  const qualified=B.qualifying(f.strategies,.9);
  assert.ok(qualified.every(d=>d.rate>=.9&&d.count>=30));
 });

test('各参加者が目標到達後に独立に維持し、最後に達した回を期限とする',()=>{
  const units=[unit(100,1,'none',0),unit(100,1,'none',1)];
  // 0 draws a triple, 1/216 draws ×1. Only the second party rerolls at 10s and 20s.
  function run(hp,cap) {
    const rolls=[0,1/216,1/216,0];
    return fight([units[0],{...units[1],hp}],1e6,1,{dice:{threshold:3},allyDice:[{threshold:2.2}]},()=>rolls.shift(),cap);
  }
  assert.equal(run(100,19).firstHit,null);
  assert.equal(run(100,20).firstHit,3);
  assert.equal(run(1,20).firstHit,null);
});

test('マルチの固定出目は全員同倍率、現在の設定は各人の倍率を使う',()=>{
  const job={...input([unit(10,2,'none',0),unit(10,10,'none',2)]),
    dice:3,allyDice:[1,1,1],bosses:[{hp:70,damage:100}],trials:100};
  const report=Array.from(B.forecast(job)).filter(Boolean)[0];
  assert.equal(report.scenarios.filter(r=>r.shared).length,6);
  assert.equal(report.scenarios.find(r=>r.shared && r.dice===3).rate,1);
  assert.equal(report.scenarios.find(r=>r.current).rate,0);
  assert.ok(report.strategies.every(s=>s.targets[1]===null && s.targets[3]===null));
  assert.ok(report.strategies.some(s=>s.targets[0]<s.targets[2]));
  for(const plan of B.qualifying(report.strategies,0)) {
    assert.equal(plan.rate,plan.wins/plan.count);
    assert.equal(plan.targets.length,4);
  }
});

test('指定した目標倍率を維持し、おまかせの参加者だけ候補を比較する',()=>{
  const job={...input([unit(200,12,'none',0),unit(180,3,'none',1),unit(250,8,'none',2)]),
    allyDice:['random','random','random'],dice:'random',bosses:[{hp:1000,damage:20}],trials:100};
  const run=rollTargets=>Array.from(B.forecast({...job,rollTargets})).filter(Boolean)[0];
  const automatic=run([null,null,null,null]);
  const mixed=run([1,3,null,2.2]);
  assert.deepEqual(mixed.scenarios,automatic.scenarios);
  assert.deepEqual(mixed.strategies.map(s=>s.targets),B.multipliers.map(m=>[1,3,m,null]));
  const exact=run([1,3,1.4,2.2]);
  assert.deepEqual(exact.strategies,[mixed.strategies.find(s=>s.targets[2]===1.4)]);
  assert.deepEqual(run([null,null,null,3]),automatic);
});

test('指定回の前後は条件付きの216通りから抽選し、到達後は引いた倍率を維持する',()=>{
  const faces=Array.from({length:216},(_,i)=>B.diceValue(i%6+1,Math.floor(i/6)%6+1,Math.floor(i/36)+1));
  const low=faces.filter(m=>m<2.2), high=faces.filter(m=>m>=2.2);
  for(let i=0;i<216;i++) {
    const q=(i+.5)/216, highIndex=Math.floor(q*high.length);
    const values=[q,1-q,q];
    const result=fight([unit(1e5,1)],1e6,1,{dice:{threshold:2.2,hitRoll:3},allyDice:[]},()=>values.shift(),32);
    assert.equal(values.length,0);
    assert.equal(result.firstHit,3);
    const expected=4*low[Math.floor(q*low.length)]+5*low[Math.floor((1-q)*low.length)]+7*high[highIndex];
    assert.ok(Math.abs(result.damage-expected)<1e-8);
  }
});

test('各人がちょうど指定回に初達成する確率と、達成前の討伐・戦闘不能を区別する',()=>{
  const job={...input([unit(500,1),unit(500,1,'none',1)]),allyDice:['random'],dice:'random',
    rollTargets:[2.2,3],hitRolls:[3,2],bosses:[{hp:150,damage:0},{hp:1,damage:0},{hp:50000,damage:1000}]};
  const [late,early,dead]=Array.from(B.forecast(job)).filter(Boolean).map(r=>r.timed);
  const expected=(156/216)**2*(60/216)*(210/216)*(6/216);
  assert.ok(Math.abs(Math.exp(late.logChance)-expected)<1e-15);
  assert.deepEqual([late.reached,late.wins,late.meanRemainingHp],[100,100,[500,500]]);
  assert.ok(late.median>20);
  assert.deepEqual([early.reached,early.winsWithoutHit,early.median,early.meanRemainingHp],[0,100,null,null]);
  assert.deepEqual([dead.reached,dead.winsWithoutHit],[0,0]);
  const fallen={...job,units:[unit(1,1),unit(1e5,1,'none',1)],bosses:[{hp:200,damage:1}]};
  assert.equal(Array.from(B.forecast(fallen)).filter(Boolean)[0].timed.reached,0);
});

test('1倍の初回、実現不能な指定、回数未指定と空編成',()=>{
  const job={...input([unit(100,5)]),dice:'random',allyDice:['random'],bosses:[{hp:10,damage:100}],rollTargets:[1,3]};
  const run=hitRolls=>Array.from(B.forecast({...job,hitRolls})).filter(Boolean)[0];
  const opening=run([1,2]).timed;
  assert.deepEqual([opening.logChance,opening.reached,opening.wins],[0,100,100]);
  assert.deepEqual(run([2,null]).timed,{impossible:true});
  assert.deepEqual(run([null,1]),run([]));
  assert.deepEqual(run([-1,2]),run([]));
});

test('目標出目の予測では固定6倍率を比較し、討伐中央値はその方針で勝った試行から集計する',()=>{
  const job={...input([unit(100,10,'none',0,.5)]),allyDice:[],rollTargets:[2.2],bosses:[{hp:65,damage:100}]};
  delete job.dice;
  const report=Array.from(B.forecast(job)).find(Boolean);
  assert.deepEqual(report.scenarios.map(r=>r.dice),B.multipliers);
  const times=[];
  for (let i=0;i<job.trials;i++) {
    const seed=(job.seed+Math.imul(i+1,0x9e3779b1)+Math.imul(1,0x85ebca6b))>>>0;
    const r=B.simulate(job,job.bosses[0],{threshold:2.2},B.random(seed));
    if (r.outcome==='win') times.push(r.time);
  }
  assert.ok(times.length>0 && times.length<job.trials);
  times.sort((a,b)=>a-b);
  const median=(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2;
  assert.equal(report.strategies[0].median,median);
  assert.equal(B.qualifying(report.strategies,0,1)[0].strategyMedian,median);
});
