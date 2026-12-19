const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rules = require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const { stagePartyLayout, stageSlotCost } = require('../assets/js/stage.js');
const { includesRequiredCopies, normalizeOwnedRoster, packOwnedParty, recommendOwnedParty } = require('../assets/js/roster-model.js');

test('必須個体の照合は同キャラの別個体や人数不足を拒否し、自動装備は許可する', () => {
  const [pin, other] = normalizeOwnedRoster([
    {catalogId:'nyantaClaus',level:150,limitBreak:10,mustBoss:true},
    {catalogId:'nyantaClaus',level:150,limitBreak:7},
  ],rules);
  const equipped = {...pin,gear:[{kind:'arm',ticks:33}]};
  assert.ok(includesRequiredCopies([pin,other],[equipped],'mustBoss'));
  assert.ok(!includesRequiredCopies([pin,other],[other],'mustBoss'));
  assert.ok(!includesRequiredCopies([pin,other],[{...other,mustBoss:true}],'mustBoss'));
  assert.ok(!includesRequiredCopies([pin,pin],[equipped],'mustBoss'));
  assert.ok(includesRequiredCopies([pin,pin],[equipped,pin],'mustBoss'));
  assert.ok(includesRequiredCopies([pin,other],[other],'mustStage'));
});

test('ステージとボスの必須指定は個体別に保存し、旧データは未指定として扱う', () => {
  const rows = normalizeOwnedRoster([
    { catalogId:'n80', mustStage:true },
    { catalogId:'n80', mustBoss:true },
    { catalogId:'n80', mustStage:true, mustBoss:true },
    { catalogId:'n80' },
  ], rules);
  const saved = normalizeOwnedRoster(JSON.parse(JSON.stringify(rows)), rules);
  assert.deepEqual(saved.map(x=>[!!x.mustStage,!!x.mustBoss]),
    [[true,false],[false,true],[true,true],[false,false]]);
});

test('全ステージ目標で低レベルの指定個体を残し、余り枠と装備を割り当てる', async () => {
  const options = {
    rules, simulation:require('../assets/js/simulation.js')(rules), size:7, slotCost:stageSlotCost,
    settings:{rebirth:61,skill:4.75,premiumRate:25}, yieldToBrowser:async()=>{}, isCurrent:()=>true,
    spares:[{kind:'arm',ticks:9,qty:1}],
  };
  const strong = {catalogId:'n80',level:150,mutation:'rainbow'};
  const weak = {catalogId:'n80',level:1,mustStage:true};
  const two = {catalogId:'tsukuyomi',level:10,mustStage:true};
  const items = [...Array(8).fill(strong), two, weak];
  for (const goal of ['gem','feed','combined','field']) {
    const result = await recommendOwnedParty(items,{...options,goal});
    assert.deepEqual(result.items.filter(i=>i.mustStage).map(i=>i.level).sort((a,b)=>a-b),[1,10]);
    assert.ok(result.items.reduce((sum,i)=>sum+stageSlotCost(i),0)<=7);
    assert.equal(result.items.flatMap(i=>i.gear||[]).length,1);
    assert.match((await recommendOwnedParty(items,{...options,goal,sevenMonsters:true})).message,/最大7枠/);
    assert.match((await recommendOwnedParty(Array(4).fill(two),{...options,goal})).message,/超え/);
    const full = await recommendOwnedParty([...Array(7).fill(strong),weak],{...options,goal,sevenMonsters:true});
    assert.equal(full.items.length,7);
    assert.equal(full.items.filter(i=>i.mustStage).length,1);
  }
});

test('図鑑の各キャラに同じIDの画像がある', () => {
  const icons = fs.readdirSync(path.join(__dirname, '../icon')).sort();
  assert.deepEqual(icons, rules.CATALOG.map(entry => entry.id + '.png').sort());
});

test('同じキャラのレベル・変異・凸数を個別に保持し、ツクヨミの2枠を詰める', () => {
  const items = normalizeOwnedRoster([
    { catalogId: 'tsukuyomi', level: 150, limitBreak: 8 },
    { catalogId: 'n80', level: 32, mutation: 'shiny', limitBreak: 10 },
    { catalogId: 'tsukuyomi', level: 70, limitBreak: 1 },
    { catalogId: 'n80', level: 129, mutation: 'rainbow' },
    { catalogId: 'missing' },
  ], rules);
  assert.deepEqual(items.map(({ level, limitBreak, mutation }) => [level, limitBreak, mutation]), [
    [150, 8, 'normal'], [32, 0, 'shiny'], [70, 1, 'normal'], [129, 0, 'rainbow'],
  ]);
  const packed = packOwnedParty(items, 7, stageSlotCost);
  const blanks = packed.map(item => item || { category: 'normal' });
  assert.deepEqual([...stagePartyLayout(blanks).reserved], [1, 4]);
  assert.equal(packOwnedParty([...items, items[0]], 7, stageSlotCost), null);
});

test('同じ8体のうち7体まで選び、比較した候補を実際のステージ計算で評価する', async () => {
  const simulation = require('../assets/js/simulation.js')(rules);
  const items = Array.from({ length: 8 }, () => ({ catalogId: 'n80', level: 150, mutation: 'rainbow' }));
  const settings = { rebirth: 61, skill: 4.75, premiumRate: 25 };
  const options = {
    rules, simulation, size: 7, slotCost: stageSlotCost,
    goal: 'gem', settings, yieldToBrowser: async () => {}, isCurrent: () => true,
  };
  const result = await recommendOwnedParty(items, options);
  assert.equal(result.items.length, 7);
  assert.ok(result.hasResult && result.hour > 0);
  const party = rules.resolveParty(result.items);
  const known = simulation.estimate(result.stage, party);
  const rank = simulation.rankStages([{ stage: result.stage, ...known }],
    simulation.gemMultiplier(party, settings.rebirth, settings.skill),
    simulation.foodRates(party, settings.premiumRate));
  assert.equal(result.hour, rank.gemRows[0].hour);
  assert.equal(await recommendOwnedParty(items, { ...options, isCurrent: () => false }), null);
});

test('ツクヨミ3体は6枠になり、7体指定では1枠のキャラ7体を選ぶ', async () => {
  const simulation = require('../assets/js/simulation.js')(rules);
  const options = {
    rules, simulation, size: 7, slotCost: stageSlotCost,
    goal: 'gem', settings: { rebirth: 61, skill: 4.75, premiumRate: 25 },
    yieldToBrowser: async () => {}, isCurrent: () => true,
  };
  const tsukuyomi = Array.from({ length: 3 }, () => ({ catalogId: 'tsukuyomi', level: 150 }));
  const normal = Array.from({ length: 7 }, () => ({ catalogId: 'n80', level: 150, mutation: 'rainbow' }));
  const mixed = await recommendOwnedParty([...tsukuyomi, normal[0]], options);
  assert.equal(mixed.items.length, 4);
  assert.equal(mixed.items.reduce((sum, item) => sum + stageSlotCost(item), 0), 7);
  const exact = await recommendOwnedParty([...tsukuyomi, ...normal], { ...options, sevenMonsters: true });
  assert.equal(exact.items.length, 7);
  assert.ok(exact.items.every(item => item.catalogId === 'n80'));
  assert.ok((await recommendOwnedParty(tsukuyomi, { ...options, sevenMonsters: true })).message);
});

test('ボス戦は自分の実在する個体3体までを、味方も含めた勝率で評価する', async () => {
  const battle = require('../assets/js/boss-battle.js');
  const model = require('../assets/js/boss-model.js');
  const recommend = require('../assets/js/boss-roster.js');
  const roster = normalizeOwnedRoster([
    { catalogId: 'n01', level: 1 },
    { catalogId: 'n80', level: 150, mutation: 'rainbow' },
    { catalogId: 'n80', level: 149, mutation: 'rainbow' },
    { catalogId: 'tsukuyomi', level: 150, limitBreak: 10 },
  ], rules);
  const resolve = items => model.raidParty(items, rules, 0);
  const ally = model.raidParty([roster[1]], rules, 1)[0];
  const baseJob = {
    bosses: [{ hp: 144000, damage: 1000 }],
    units: [ally], otherDps: 0, specialFactor: 2, trials: 100, seed: 196,
    traits: { healInterval: 30 }, flags: { death: true },
    rollTargets: [3, 3], hitRolls: [1, 1],
  };
  const options = { battle, baseJob, difficulty: 0, resolve, synergyIds: new Set(),
    isCurrent: () => true, pause: async () => {},
  };
  const result = await recommend(roster, options);
  assert.deepEqual(result.items, roster.slice(1));
  const pinned = {...roster[0],mustBoss:true};
  const many = Array.from({length:12},(_,i)=>({...roster[1],level:150-i}));
  const forced = await recommend([...many, pinned], options);
  assert.equal(forced.items.length,3);
  assert.ok(forced.items.includes(pinned));
  const [nyanta] = normalizeOwnedRoster([{catalogId:'nyantaClaus',level:150,limitBreak:10,mustBoss:true}],rules);
  const withGear = {...options,
    baseJob:{...baseJob,bosses:[...baseJob.bosses,{hp:240000,damage:2000}]},
    targetRate:0.9,
    inventory:[{kind:'arm',ticks:33,qty:3}],
  };
  for(const difficulty of [1,null]){
    const pool = [...many,roster[3],roster[3],{...nyanta,mustBoss:false},nyanta];
    const result = await recommend(pool,{...withGear,difficulty});
    assert.equal(result.items.length,3);
    assert.ok(includesRequiredCopies(pool,result.items,'mustBoss'));
    assert.equal(result.items.find(item=>item.mustBoss).gear[0].ticks,33);
  }
  const fixed = [pinned, pinned, pinned];
  assert.deepEqual((await recommend([...many,...fixed], options)).items,fixed);
  assert.match((await recommend([...fixed,pinned], options)).message,/3体/);
  assert.match((await recommend([pinned], {...options,resolve:()=>[{attack:0,hp:0}]})).message,/未登録/);
  assert.equal(result.rate, 1);
  const actual = battle.simulate({ ...baseJob, units: [...resolve(result.items), ally], allyDice: [3] },
    baseJob.bosses[0], 3, battle.random(196));
  assert.equal(result.median, actual.time);
  const solo = await recommend([roster[0]], { ...options, baseJob: { ...baseJob, units: [], rollTargets: [1] } });
  assert.deepEqual(solo.items, [roster[0]]);
  assert.equal(solo.rate, 0);
  assert.equal(await recommend(roster, { ...options, isCurrent: () => false }), null);

  const allySlots = roster.slice(1);
  const resolveAlly = items => model.raidParty(items, rules, 1);
  const previousAlly = resolveAlly([roster[0]])[0];
  const own = resolve([roster[1]])[0];
  const fixedParties = { ...baseJob, units: [own, previousAlly] };
  const observedBattle = {
    ...battle,
    simulate(job, boss, dice, rng) {
      assert.equal(job.units.length, 4);
      assert.deepEqual(job.units.filter(unit => unit.team === 0), [own]);
      assert.deepEqual(job.units.filter(unit => unit.team === 1), resolveAlly(allySlots));
      assert.deepEqual(job.allyDice, typeof dice==='number' ? [dice] : [{ threshold: 3, hitRoll: 1 }]);
      return battle.simulate(job, boss, dice, rng);
    },
  };
  const allyResult = await recommend(allySlots, {
    ...options, battle: observedBattle, baseJob: fixedParties, teamIndex: 1, resolve: resolveAlly,
  });
  assert.deepEqual(allyResult.items, allySlots);
  assert.equal(allyResult.rate, 1);
});

test('ボス戦の自動難易度は最高を優先し、目標未達なら上級を表示する', async () => {
  const battle = require('../assets/js/boss-battle.js');
  const model = require('../assets/js/boss-model.js');
  const recommend = require('../assets/js/boss-roster.js');
  const roster = normalizeOwnedRoster([{ catalogId: 'n80', level: 150, mutation: 'rainbow' }], rules);
  const options = {
    battle, targetRate: 0.8, resolve: items => model.raidParty(items, rules, 0),
    synergyIds: new Set(), isCurrent: () => true, pause: async () => {},
    baseJob: {
      bosses: [36000, 72000, 108000, 144000].map(hp => ({ hp, damage: 1000 })),
      units: [], otherDps: 0, specialFactor: 2, trials: 100, seed: 196,
      traits: { healInterval: 30 }, flags: { death: true }, rollTargets: [3], hitRolls: [1],
    },
  };
  const automatic = await recommend(roster, options);
  assert.equal(automatic.difficulty, 3);
  assert.equal(automatic.rate, 1);
  assert.equal(automatic.targetRate, 0.8);
  assert.equal(automatic.intactWinRate, 1);
  assert.ok(automatic.hpP10 > 0.98 && automatic.hpP10 < 1);

  const recommendWithHp = (...values) => recommend(roster, {
    ...options,
    baseJob: { ...options.baseJob, bosses: values.map(hp => ({ hp, damage: 1000 })) },
  });
  const highFallback = await recommendWithHp(36000, 72000, 108000, 1000000000);
  assert.equal(highFallback.difficulty, 2);
  assert.equal(highFallback.rate, 1);
  assert.equal(highFallback.highestRate, 0);

  const bothUnlikely = await recommendWithHp(36000, 72000, 1000000000, 1000000000);
  assert.equal(bothUnlikely.difficulty, 2);
  assert.ok(bothUnlikely.rate < bothUnlikely.targetRate);
  assert.equal(bothUnlikely.hpP10, null);

  const manual = await recommend(roster, { ...options, difficulty: 0 });
  assert.equal(manual.difficulty, 0);
  assert.equal(manual.rate, 1);
  assert.equal(await recommend(roster, { ...options, isCurrent: () => false }), null);
});

test('低倍率と設定出目の勝率が同率なら残HPと全員生存を比較する', async () => {
  const recommend = require('../assets/js/boss-roster.js');
  const roster = ['glass', 'fast', 'sturdy', 'ally1', 'ally2'].map(catalogId => ({ catalogId }));
  const resolve = items => items.map(({ catalogId }) => ({ catalogId, team: 0, attack: 100, hp: 100 }));
  const battle = {
    random: () => () => 0.5,
    simulate(job, boss) {
      const team = job.units.map(unit => unit.catalogId);
      if (team.includes('glass')) {
        return { outcome: 'win', time: 2, damage: boss.hp, survivors: 2, remainingHp: [0, 100, 100] };
      }
      const fast = team.includes('fast');
      return { outcome: 'win', time: fast ? 4 : 8, damage: boss.hp,
        survivors: 3, remainingHp: Array(3).fill(fast ? 30 : 65) };
    },
  };
  const result = await recommend(roster, {
    battle, difficulty: 0, targetRate: 0.8, resolve,
    synergyIds: new Set(), isCurrent: () => true, pause: async () => {},
    baseJob: {
      bosses: [{ hp: 300, damage: 100 }], units: [], otherDps: 0, specialFactor: 2,
      trials: 100, seed: 196, traits: {}, flags: {}, rollTargets: [null], hitRolls: [null],
    },
  });
  assert.deepEqual(result.items.map(item => item.catalogId), ['sturdy', 'ally1', 'ally2']);
  assert.equal(result.rate, 1);
  assert.equal(result.intactWinRate, 1);
  assert.equal(result.hpP10, 0.65);
  assert.equal(result.median, 8);
});

test('ボス装備は在庫の全配分を重複なく試し、固定装備と元の手持ちを守る',()=>{
  const {bossGearPlans}=require('../assets/js/boss-roster.js');
  const team=['lovril','nyantaClaus','tsukuyomi'].map(catalogId=>({catalogId}));
  const gear=[{kind:'arm',ticks:33,qty:1},{kind:'heart',ticks:28,qty:1},{kind:'shield',ticks:26,qty:1}];
  const original=JSON.stringify([team,gear]);
  const plans=bossGearPlans(team,gear);
  assert.equal(plans.count,27);
  assert.equal(new Set([...plans.teams].map(t=>JSON.stringify(t))).size,27);
  const three=gear.flatMap(g=>[g,{...g,ticks:g.ticks-2},{...g,ticks:g.ticks-4}]);
  assert.equal(bossGearPlans(team,three).count,216);
  assert.equal(bossGearPlans(team,three.concat({kind:'arm',ticks:7,qty:1})).count,864);
  assert.equal(bossGearPlans(team,[{kind:'arm',ticks:5,qty:2}]).count,3);
  assert.equal(bossGearPlans(team,[{kind:'arm',ticks:5,qty:33}]).count,1);
  assert.deepEqual([...bossGearPlans(team,[]).teams],[team]);
  assert.equal(JSON.stringify([team,gear]),original);
  const fixed=[{...team[0],gear:[{kind:'arm',ticks:5}]},...team.slice(1)];
  const split=bossGearPlans(fixed,gear);
  assert.equal(split.count,18);
  for(const loadout of split.teams)assert.deepEqual(loadout[0].gear.filter(g=>g.kind==='arm'),fixed[0].gear);
});

test('最高ツクヨミ戦は全員生存よりも最低倍率で勝つ装備を優先する',async()=>{
  const battle=require('../assets/js/boss-battle.js');
  const model=require('../assets/js/boss-model.js');
  const recommend=require('../assets/js/boss-roster.js');
  const roster=normalizeOwnedRoster([
    {catalogId:'lovril',level:150,limitBreak:10,mutation:'awakened'},
    {catalogId:'nyantaClaus',level:150,limitBreak:10,mustBoss:true},
    {catalogId:'tsukuyomi',level:150,limitBreak:4},
  ],rules);
  const inventory=[{kind:'arm',ticks:33,qty:1},{kind:'heart',ticks:28,qty:1},{kind:'shield',ticks:26,qty:1}];
  const baseJob={
    bosses:[null,null,null,{hp:5062500,damage:3050}],units:[],otherDps:0,specialFactor:2,
    trials:1000,seed:196,rollTargets:[null],hitRolls:[null],
    flags:{evasion:true,specialDodge:true,death:true,heal:true,traits:true},
    traits:{healInterval:rules.CHARACTERS.lovril.interval,healFraction:rules.CHARACTERS.lovril.bossHeal,
      tsukuyomiLifeSteal:rules.CHARACTERS.tsukuyomi.bossLifeSteal},
  };
  const options={battle,baseJob,difficulty:3,targetRate:.8,inventory,
    resolve:items=>model.raidParty(items,rules,0),synergyIds:new Set(),isCurrent:()=>true,pause:async()=>{}};
  const result=await recommend(roster,options);
  assert.equal(result.combinations,27);
  assert.equal(result.lowTrials,10000);
  assert.equal(result.lowWins,10000);
  assert.equal(result.nextRate,1);
  assert.equal(result.rate,1);
  assert.ok(result.intactWinRate<1);
  assert.ok(result.items[1].mustBoss);
  assert.deepEqual(result.items[2].gear,inventory.map(({kind,ticks})=>({kind,ticks})));
  const spread=rules.gear.allocate(roster,inventory,options.resolve(roster),u=>u.expected);
  const old=await recommend(spread,{...options,inventory:[]});
  assert.equal(old.intactWinRate,1);
  assert.equal(old.lowRate,0.484);
});

test('×1.0が同率なら×1.4の勝率を優先し、計算中の取り消しを尊重する',async()=>{
  const recommend=require('../assets/js/boss-roster.js');
  const team=[{catalogId:'a'},{catalogId:'b'}];
  const options={difficulty:0,targetRate:.8,inventory:[{kind:'arm',ticks:5,qty:1}],
    resolve:items=>items.map(i=>({...i,attack:100,hp:100,team:0})),synergyIds:new Set(),
    isCurrent:()=>true,pause:async()=>{},
    baseJob:{bosses:[{hp:300,damage:100}],units:[],trials:100,seed:196,traits:{},flags:{},rollTargets:[null],hitRolls:[null]},
    battle:{random:()=>()=>0.5,simulate(job,boss,dice){
      const prefer=!!job.units[1].gear;
      const win=dice!==1 && (dice!==1.4 || prefer);
      return {outcome:win?'win':'loss',time:4,damage:win?300:100,survivors:prefer?1:2,remainingHp:prefer?[0,50]:[90,90]};
    }}};
  const result=await recommend(team,options);
  assert.equal(result.lowRate,0);
  assert.equal(result.nextRate,1);
  assert.equal(result.intactWinRate,0);
  let calls=0;
  assert.equal(await recommend(team,{...options,isCurrent:()=>++calls<12}),null);
});

test('餌の時給経験値は通常100・高級1000、ステージ45以下は0',()=>{
  const simulation=require('../assets/js/simulation.js')(rules);
  const stages=[45,46,47].map(stage=>({stage,kills:stage===47 ? 0.5 : 1}));
  const summary=simulation.rankStages(stages,1,simulation.foodRates([],25));
  assert.equal(summary.gemRows.find(row=>row.stage===45).foodExpHour,0);
  assert.deepEqual(summary.feedRows.map(row=>row.foodExpHour),[58500,29250]);
  assert.deepEqual(simulation.foodYield(3600,simulation.foodRates([],0)),
    {total:180,premium:0,normal:180,exp:18000});
  const party=['ayatsuritch','kabochild'].map(character=>({character,power:1}));
  const boosted=simulation.rankStages(stages,1,simulation.foodRates(party,25)).feedRows[0];
  assert.equal(boosted.foodHour,288);
  assert.ok(Math.abs(boosted.foodExpHour-106560)<1e-8);
});

test('餌効率は候補の絞り込みから餌の個数より経験値を優先する',async()=>{
  // Keep 12 slightly faster attackers in contention for one slot. With a
  // count-only shortlist, the 13th attacker cannot reach the final round.
  const items=Array.from({length:12},(_,i)=>({catalogId:'n80',level:100+i}));
  items.push({catalogId:'ayatsuritch',level:100});
  const fixture={...rules,resolveParty(chars,type){
    return rules.resolveParty(chars,type).map(unit=>({...unit,
      type:'normal',power:unit.character==='ayatsuritch'?900000:1000000}));
  }};
  const simulation=require('../assets/js/simulation.js')(rules);
  const result=await recommendOwnedParty(items,{
    rules:fixture,simulation:{...simulation,estimate:(stage,party)=>({kills:party[0].power/1000000})},
    size:1,slotCost:stageSlotCost,goal:'feed',settings:{rebirth:61,skill:4.75,premiumRate:25},
    yieldToBrowser:async()=>{},isCurrent:()=>true
  });
  assert.equal(result.items[0].catalogId,'ayatsuritch');
  assert.equal(result.foodHour,162);
  assert.equal(result.foodExpHour,59940);
});
