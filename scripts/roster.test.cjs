const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rules = require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const { stagePartyLayout, stageSlotCost } = require('../assets/js/stage.js');
const { normalizeOwnedRoster, packOwnedParty, recommendOwnedParty } = require('../assets/js/roster-model.js');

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
      assert.deepEqual(job.allyDice, [{ threshold: 3, hitRoll: 1 }]);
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

test('目標勝率に届くボス編成では全員生存と残HPを優先する', async () => {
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
