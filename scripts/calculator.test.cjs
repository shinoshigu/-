const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../assets/data/characters.json');
const createCharacters = require('../assets/js/characters.js');
const createSimulation = require('../assets/js/simulation.js');
const rules = createCharacters(data);
const simulation = createSimulation(rules);

test('ブラウザの言語の優先順と日本語へのフォールバック', () => {
  const { preferredLanguage } = require('../assets/js/locale.js');
  assert.equal(preferredLanguage(['fr-FR', 'en-GB', 'ja-JP']), 'en');
  assert.equal(preferredLanguage(['JA-jp', 'en-US']), 'ja');
  assert.equal(preferredLanguage(['de', 'ko-KR']), 'ja');
  assert.equal(preferredLanguage([]), 'ja');
});

test('英語表示の全キャラを元と同じIDで選べる', () => {
  assert.ok(rules.CATALOG.every(entry => typeof entry.nameEn === 'string' && entry.nameEn.trim()));
  const labels = rules.CATALOG.map(entry => rules.catalogLabel(entry, 'en'));
  assert.equal(new Set(labels).size, rules.CATALOG.length);
  assert.equal(rules.catalogLabel(rules.CATALOG_BY_ID.typeZero, 'en'), 'Type-ZERO');
  assert.equal(rules.catalogLabel(rules.CATALOG_BY_ID.typeZero), 'タイプ・ゼロ');
  assert.equal(rules.catalogLabel(rules.CATALOG_BY_ID.n80, 'en'), 'No.80 Umbryx');
});

// The seven slots in the photographed formation, in their original order.
const slots = [
  ['kubinight', 140, 0, 'awakened', '138M'],
  ['mikon', 94, 2, 'normal', '74.9M'],
  ['ponja', 100, 0, 'normal', '71.7M'],
  ['lovril', 100, 0, 'awakened', '59.7M'],
  ['lovril', 100, 0, 'awakened', '59.7M'],
  ['jk', 100, 0, 'normal', '49.8M'],
  ['kyonshina', 100, 1, 'normal', '10.1M'],
];
const chars = slots.map(([catalogId, level, limitBreak, mutation]) => ({
  category: rules.CATALOG_BY_ID[catalogId].category, catalogId, level, limitBreak, mutation,
}));
const party = rules.resolveParty(chars);

test('12月の上方修正を反映した7枠の攻撃力とペア編成', () => {
  assert.deepEqual(party.map(c => rules.formatStat(c.power, 'bag')), slots.map(row => row[4]));
  const twoMikon = rules.resolveParty([chars[1], chars[1]]);
  assert.ok(twoMikon.every(c => !c.truePair));
});

test('図鑑を並べ替えても保存済みIDと通常キャラの基礎値が一致する', () => {
  const reversed = createCharacters({ ...data, characters: [...data.characters].reverse() });
  assert.deepEqual(reversed.catalogEntries('normal'), rules.catalogEntries('normal'));
  assert.deepEqual(reversed.resolveParty(chars), party);
});

test('伝説と幻の攻撃間隔を反映したステージ63の戦闘結果', () => {
  // Keep the original combat timing fixture independent of the December pair buff.
  const original = party.map(c=>c.truePair ? {...c,power:c.power/1.2,hp:c.hp/1.2} : c);
  // Keep the pre-12/25 three-target fixture. The live five-target catalog is tested separately.
  const old = structuredClone(data);
  old.traits.kubinight.targets = 3;
  const legacy = createSimulation(createCharacters(old));
  const result = legacy.estimate(63, original, 3, 120, 4);
  assert.equal(Math.round(result.kills * 360), 88);
  assert.equal(Math.round(result.deaths * 360), 16);
  assert.equal(Math.round(result.jkBoostsPerSecond * 360), 44);
  assert.equal(result.kingProcRate, null);
  assert.equal(result.allyHitRate, 0.5865451997196917);
  assert.equal(result.enemyHitRate, 0.644878706199461);
  assert.deepEqual(result, legacy.estimate(63, original, 3, 120, 4));
  assert.equal(Math.round(simulation.estimate(63, original, 3, 120, 4).kills * 360), 126);
});

const tank = { power: 1, hp: 1e30, type: 'normal', character: 'none' };

test('通常戦は攻撃する側の生存数で双方の命中率を決め、空き枠を除く', () => {
  for (let count = 0; count <= 7; count++) {
    const members = Array.from({ length: 7 }, (_, i) => i < count ? tank : {power:0});
    const result = simulation.estimate(63, members, 30, 600);
    if (!count) {
      assert.equal(result.allyHitRate, null);
      assert.equal(result.enemyHitRate, null);
      continue;
    }
    const chance = 1 - (count - 1) / 15;
    assert.ok(Math.abs(simulation.normalHitChance(count) - chance) < 1e-10);
    assert.ok(Math.abs(result.allyHitRate - chance) < .01);
    assert.ok(Math.abs(result.enemyHitRate - .60) < .01);
    if (count === 1) assert.equal(result.allyHitRate, 1);
  }
  const moon = { ...tank, type: 'boss', character: 'tsukuyomi' };
  const packed = [moon, {}, moon, {}, moon, {}, tank];
  const four = simulation.estimate(63, packed, 30, 600);
  assert.ok(Math.abs(four.allyHitRate - .80) < .01);
  assert.ok(Math.abs(four.enemyHitRate - .60) < .01);
});

test('味方が倒れると味方の射線が通り、復活後は命中率が下がる', () => {
  const duo = [tank, { ...tank, hp: 1 }];
  const early = simulation.estimate(63, duo, 1000, 5);
  const later = simulation.estimate(63, duo, 1000, 100);
  assert.ok(early.deaths * 5 > .9);
  assert.ok(early.allyHitRate > .97);
  assert.ok(Math.abs(later.allyHitRate - simulation.normalHitChance(2)) < .01);
  assert.ok(Math.abs(later.enemyHitRate - .60) < .01);
});

test('敵を倒すと敵の命中率が上がり、再出現で再び下がる', () => {
  const moon = { ...tank, power: 30, character: 'tsukuyomi' };
  // Stop before the first retargeted attack.
  const early = simulation.estimate(1, [moon], 1000, 1.5);
  const later = simulation.estimate(1, [moon], 50, 600);
  assert.equal(early.kills * 1.5, 3);
  assert.ok(early.enemyHitRate > .65 && early.enemyHitRate < .75);
  assert.ok(later.kills * 600 > 7);
  assert.ok(later.enemyHitRate > .80 && later.enemyHitRate < .95);
  assert.equal(later.allyHitRate, 1);
});

test('命中設定は通常戦の両陣営と時給補正に反映され、ボス戦には影響しない', () => {
  const team = Array(7).fill(tank);
  for (const rate of [35, 50, 55, 60, 100]) {
    const sim = createSimulation(rules, rate);
    assert.equal(sim.normalHitChance(1), 1);
    assert.equal(sim.normalHitChance(7), rate / 100);
    const result = sim.estimate(63, team, 30, 600);
    for (const r of [result.allyHitRate, result.enemyHitRate]) assert.ok(Math.abs(r - rate / 100) < .01);
    const calibration = sim.getCalibration();
    assert.ok(calibration.baseScore > 0 && Number.isFinite(calibration.stageRewardFactor(75)));
    assert.deepEqual(sim.estimate(63, party, 10, 120, 0, 'boss'),
      simulation.estimate(63, party, 10, 120, 0, 'boss'));
  }
  for (const invalid of [0, 5, 57, 105]) assert.equal(createSimulation(rules, invalid).normalHitChance(7), .60);
});

test('タイプ・ゼロの図鑑値・凸と残HPによる攻撃補正', () => {
  const slot = { catalogId:'typeZero', category:'boss', mutation:'normal', level:1, limitBreak:0 };
  const [base] = rules.resolveParty([slot]);
  const [rainbow80] = rules.resolveParty([{catalogId:'n80',category:'normal',mutation:'rainbow',level:1}]);
  assert.equal(base.hp, rainbow80.hp);
  assert.equal(base.power, rainbow80.power);
  assert.equal(rules.formatStat(base.power, 'bag'), '43.2M');
  assert.equal(base.type, 'boss');
  const [ten] = rules.resolveParty([{...slot, limitBreak:10}]);
  const [raid] = rules.resolveParty([{...slot, limitBreak:10}], 'boss');
  assert.equal(ten.hp, 1.5 * base.hp);
  assert.equal(ten.power, 1.5 * base.power);
  assert.equal(raid.hp, 72000);
  assert.equal(raid.power, 4000);
  assert.equal(raid.bossDodge, 0.2);
  for (const unit of [base, ten, raid]) {
    const ally = {...unit, trait:rules.CHARACTERS[unit.character].trait, max:unit.hp};
    const half = ally.max / 2;
    for (const [hp, factor] of [[ally.max, 1], [half, 2], [half-1, 2], [half+1, 1], [ally.max, 1]]) {
      ally.hp = hp;
      assert.equal(simulation.attackPower(ally), unit.power * factor);
    }
  }
});

test('特殊キャラと真のペアのステージHP・攻撃力が対応する虹キャラに連動する', () => {
  const groups = {
    40:['gomera'], 50:['kabochild','nyarowin','doppa'], 60:['awakenedNyarowin','charlotte'],
    62:['kyonshina','mikon','ponja'], 64:['nyantaClaus'], 68:['winter'], 69:['santaW25'],
    70:['lovril'], 71:['jk'], 72:['yamata'],
    73:['ayatsuritch','kubinight'], 76:['kingNidra'], 80:['typeZero'],
  };
  const catalog = structuredClone(data);
  Object.assign(catalog.characters.find(e => e.no === 73), {hp:123456, attack:789});
  const linked = createCharacters(catalog);
  const slot = (catalogId, mutation='normal', limitBreak=0) => ({
    catalogId, category:linked.CATALOG_BY_ID[catalogId].category, level:94, mutation, limitBreak,
  });
  for (const [no,ids] of Object.entries(groups)) {
    const [reference] = linked.resolveParty([slot('n'+no,'rainbow')]);
    for (const id of ids) {
      const [special] = linked.resolveParty([slot(id)]);
      assert.equal(special.hp,reference.hp,id);
      assert.equal(special.power,reference.power,id);
    }
  }
  const [reference] = linked.resolveParty([slot('n73','rainbow')]);
  const [single] = linked.resolveParty([slot('mikon')]);
  const pair = linked.resolveParty([slot('mikon','normal',2),slot('ponja'),slot('mikon')]);
  assert.equal(pair[0].power,reference.power*1.1);
  assert.equal(pair[0].hp,reference.hp*1.1);
  assert.equal(pair[1].power,reference.power);
  assert.equal(pair[1].hp,reference.hp);
  assert.deepEqual(pair[2],single);
});

function soloStageOnePhase() {
  // One ally and seven enemies draw positions before the first attack phase.
  let seed = 2654435761;
  for (let i = 0; i < 9; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; }
  return (seed >>> 0) / 4294967296;
}

test('通常戦でワンパンしたら1.5秒で次の攻撃が出る。3体同時撃破でも1回だけ', () => {
  const phase = soloStageOnePhase();
  for (const [id, period, count] of [['n80', 1, 1], ['typeZero', 3, 1], ['tsukuyomi', 1.5, 3]]) {
    const [unit] = rules.resolveParty([{catalogId:id, category:rules.CATALOG_BY_ID[id].category,
      mutation:id === 'n80' ? 'rainbow' : 'normal', level:1}]);
    assert.equal(rules.stageAttackPeriod(unit), period);
    const team = [{...unit, power:30, hp:1e6}];
    const next = phase * period + 1.5;
    const kills = t => Math.round(simulation.estimate(1, team, 1, t).kills * t);
    assert.equal(kills(next - .0001), count, id);
    assert.equal(kills(next + .0001), 2 * count, id);
    assert.equal(kills(next + 1.49), 2 * count, id);
  }
});

test('2撃で倒すとその瞬間に次の敵へ初撃が入り、2体目は基本間隔1回分で倒せる', () => {
  for (const [character, period] of [['none', 1], ['typeZero', 3]]) {
    const team = [{ ...tank, character, power:15 }];
    const secondKill = soloStageOnePhase() * period + 2 * period;
    const kills = t => Math.round(simulation.estimate(1, team, 1, t).kills * t);
    assert.equal(kills(secondKill - .0001), 1);
    assert.equal(kills(secondKill + .0001), 2);
  }
});

test('味方が同じ敵を倒したらゼロ2体とも索敵し直し、古い攻撃予約は無効になる', () => {
  const sim = createSimulation(rules, 100);
  const zero = { ...tank, power:30, character:'typeZero', type:'boss' };
  // Salt 89 gives both units target 3, with pending attacks at 0.291s and 2.991s.
  const kills = t => Math.round(sim.estimate(1, [zero, zero], 1, t, 89).kills * t);
  assert.equal(kills(1.79), 1);
  assert.equal(kills(1.80), 3);
  assert.equal(kills(3.00), 3);
});

test('敵が全滅したら索敵済みの味方は再出現まで待機する', () => {
  const sim = createSimulation(rules);
  const moon = { ...tank, power:30, character:'tsukuyomi' };
  const kills = t => Math.round(sim.estimate(1, [moon], 1, t).kills * t);
  // Clear all seven on the third attack (+3s). The search finishes at +4.5s.
  for (const respawn of [4, 5]) {
    sim.MODEL.replacementMin = sim.MODEL.replacementMax = respawn;
    const next = soloStageOnePhase() * 1.5 + Math.max(4.5, respawn);
    assert.equal(kills(next - .0001), 7);
    assert.equal(kills(next + .0001), 10);
  }
});

test('ステージ1で各カテゴリが所定の間隔で2撃目を出す', () => {
  // The enemy has 30 HP. With 15 damage and ample HP, the second hit is the first kill.
  const phase = soloStageOnePhase();
  for (const [id, period] of [['n01', 1], ['mikon', 2.5], ['lovril', 2.5], ['nyantaClaus',2.5], ['typeZero', 3]]) {
    const entry = rules.CATALOG_BY_ID[id];
    const [unit] = rules.resolveParty([{catalogId:id, category:entry.category, level:1}]);
    const party = [{...unit, power:15, hp:1e6}];
    const secondHit = phase * period + period;
    assert.equal(simulation.estimate(1, party, 1, secondHit - 0.0001).kills, 0, id);
    assert.equal(simulation.estimate(1, party, 1, secondHit + 0.0001).kills, 1 / (secondHit + 0.0001), id);
  }
});

test('通常戦のツクヨミは攻撃を続けると30秒で20回、タイプ・ゼロは3秒、ボス戦は2秒間隔', () => {
  const [moon, zero] = rules.resolveParty(['tsukuyomi', 'typeZero'].map(catalogId =>
    ({ catalogId, category: 'boss', level: 1 })));
  assert.equal(rules.stageAttackPeriod(moon), 1.5);
  assert.equal(rules.stageAttackPeriod(zero), 3);
  const [manual] = rules.resolveParty([{ category:'manual', manualCharacter:'typeZero', manualType:'normal', manualAttack: 3, level: 1 }]);
  assert.equal(rules.stageAttackPeriod(manual), 3);
  assert.equal(rules.stageAttackPeriod({type:'boss', character:'none'}), 2);
  // A 30 HP target needs ten uninterrupted attacks at 3 damage each.
  const zeroSolo = [{ ...zero, power: 3, hp: 1e6 }];
  for (let salt = 0; salt < 20; salt++) {
    assert.equal(simulation.estimate(1, zeroSolo, 1, 26.99, salt).kills, 0);
    assert.equal(simulation.estimate(1, zeroSolo, 1, 30, salt).kills, 1 / 30);
  }
  assert.equal(require('../assets/js/boss-model.js').attackInterval, 2);
  // At 30 HP, each of three targets takes 15 single hits and 5 triple hits to fall.
  const solo = [{ ...moon, power: 1, hp: 1e6 }];
  for (let salt = 0; salt < 20; salt++) {
    assert.equal(simulation.estimate(1, solo, 1, 28.49, salt).kills, 0);
    assert.equal(simulation.estimate(1, solo, 1, 30, salt).kills, 3 / 30);
  }
});

test('ニャンタクロースのLv1・0凸図鑑表示とボス戦の報酬特性', () => {
  const e = rules.CATALOG_BY_ID.nyantaClaus;
  const legends = rules.catalogEntries('legend').map(entry => entry.id);
  assert.ok(legends.includes(e.id));
  assert.equal(rules.savedCategory({category:'christmas',catalogId:e.id}), 'legend');
  assert.equal(rules.savedCategory({category:'christmas',catalogId:''}), 'legend');
  const [unit] = rules.resolveParty([{catalogId:e.id, category:e.category, level:1, limitBreak:0}]);
  assert.equal(e.drawDenominator,150000);
  assert.equal(rules.formatStat(unit.hp,'bag'),'46.7M');
  assert.equal(rules.formatStat(unit.power,'bag'),'2.3M');
  const trait = rules.CHARACTERS[e.character];
  assert.equal(trait.goldTicketRate,1.2);
  assert.equal(trait.rainbowTicketRate,1.5);
  const boss = require('../assets/js/boss-model.js');
  const slots = [{catalogId:e.id, level:1, limitBreak:0}];
  const [row] = boss.raidParty(slots,rules,0);
  assert.equal(row.attack,2*boss.baseAttack(64));
  assert.equal(row.attack,row.expected);
  assert.equal(row.trait,trait.trait);
});

test('新キャラ3体のLv1表示値、No.対応、共闘条件とツクヨミの通常戦特性', () => {
  const expected = [
    ['winter', 'legend', 68, '96.9M', '4.8M'],
    ['santaW25', 'legend', 69, '116.2M', '5.8M'],
    ['tsukuyomi', 'boss', 81, '1B', '51.8M'],
  ];
  const boss = require('../assets/js/boss-model.js');
  for (const [id, category, no, hp, attack] of expected) {
    const entry = rules.CATALOG_BY_ID[id];
    assert.equal(entry.category, category);
    assert.equal(boss.equivalents[id], no);
    const [unit] = rules.resolveParty([{catalogId:id, category, level:1, mutation:'normal', limitBreak:0}]);
    assert.equal(rules.formatStat(unit.hp,'bag'), hp);
    assert.equal(rules.formatStat(unit.power,'bag'), attack);
    assert.ok(boss.resolveParty([{catalogId:id,level:1,mutation:'normal'}],rules)[0].attack>0);
  }
  const trio=['nyantaClaus','winter','santaW25'].map(id=>({catalogId:id,category:'legend',level:1}));
  assert.deepEqual(rules.resolveParty(trio).map(row=>row.trueTrio),[false,false,false]);
  assert.deepEqual(rules.resolveParty(trio,'boss').map(row=>row.trueTrio),[true,true,true]);
  assert.deepEqual(rules.resolveParty(trio.slice(0,2),'boss').map(row=>row.trueTrio),[false,false]);
  assert.deepEqual(boss.raidParty(trio,rules,0).map(row=>row.trueTrio),[true,true,true]);
  const tsukuyomi={power:10,trait:'tsukuyomi'};
  assert.equal(simulation.targetAttackPower(tsukuyomi,50,100),30);
  assert.equal(simulation.targetAttackPower(tsukuyomi,50.01,100),10);
  assert.equal(simulation.targetAttackPower(tsukuyomi,50,100,'boss'),10);
  const party=[{power:30,hp:1e6,type:'boss',character:'tsukuyomi'}];
  assert.equal(simulation.estimate(1,party,1,1).kills,3);
  assert.equal(simulation.estimate(1,party,1,1,0,'boss').kills,1);
});

test('3体共闘のボスHPと攻撃力は画像の推定Lv・凸で一致する', () => {
  const boss = require('../assets/js/boss-model.js');
  const trio = [
    {catalogId:'nyantaClaus', level:150, limitBreak:10},
    {catalogId:'santaW25', level:95, limitBreak:0},
    {catalogId:'winter', level:91, limitBreak:0},
  ].map(slot => ({...slot, category:'legend'}));
  const expected = [[10855,121353], [7798,66230], [7261,63310]];
  const stats = rows => rows.map(row => [Math.round(row.attack ?? row.power), Math.round(row.hp)]);
  assert.deepEqual(stats(boss.raidParty(trio, rules, 0)), expected);
  assert.deepEqual(stats(rules.resolveParty(trio, 'boss')), expected);
  const inactive = stats(boss.raidParty(trio, rules, 0, false));
  assert.notDeepEqual(inactive, expected);
  assert.deepEqual(stats(boss.raidParty(trio.slice(0, 2), rules, 0)), inactive.slice(0, 2));
  assert.deepEqual(stats(rules.resolveParty(trio)).slice(0,2), stats(rules.resolveParty(trio.slice(0,2))));
});

test('ステージ編成でツクヨミの直下を確保し、7枠目からは2枠確保できない', () => {
  const {stagePartyLayout} = require('../assets/js/stage.js');
  const chars = ['tsukuyomi','tsukuyomi','tsukuyomi','n80','tsukuyomi','n80','tsukuyomi']
    .map(catalogId => ({catalogId}));
  const {reserved, overflow} = stagePartyLayout(chars);
  assert.deepEqual([...reserved], [1,3,5]);
  assert.deepEqual([...overflow], [6]);
  chars[0] = {catalogId:'n80'};
  chars[1] = {category:'manual', manualCharacter:'tsukuyomi'};
  assert.deepEqual([...stagePartyLayout(chars).reserved], [2,5]);
});

test('餌は46から計上し、討伐数ゼロでも順位計算が完了する', () => {
  const rates = simulation.foodRates(party, 25);
  const stages = [{ stage: 45, kills: 1 }, { stage: 46, kills: 1 }];
  const ranked = simulation.rankStages(stages, 1, rates);
  assert.equal(ranked.gemRows[0].stage, 46);
  assert.deepEqual(ranked.feedRows.map(row => row.stage), [46]);
  assert.equal(ranked.combinedRows[0].combined, 1);
  assert.equal(ranked.combinedRows[1].foodHour, 0);
  assert.deepEqual(simulation.rankStages([{ stage: 46, kills: 0 }], 1, rates).combinedRows, []);
});

test('現在の編成はツクヨミ2体と虹アンブリクス3体で5体・7枠。予約枠の攻撃は加算しない', () => {
  const {activeStageSlots, stagePartyPreview} = require('../assets/js/stage.js');
  const moon = ticks => ({category:'boss', catalogId:'tsukuyomi', level:150, gear:[{kind:'arm', ticks}]});
  const dragon = {category:'normal', catalogId:'n80', mutation:'rainbow', level:140};
  const armed = {...dragon, gear:[{kind:'arm', ticks:17}]};
  const chars = [moon(33), armed, moon(27), armed, dragon, armed, armed];
  const resolved = rules.resolveParty(activeStageSlots(chars));
  const result = stagePartyPreview(chars, resolved);
  assert.equal(result.slots, 7);
  assert.deepEqual(result.members.map(m => [m.index, m.width, rules.formatStat(m.power, 'bag')]),
    [[0,2,'582.6M'], [2,2,'556.3M'], [4,1,'343.4M'], [5,1,'401.8M'], [6,1,'401.8M']]);
  assert.equal(result.power, resolved[0].power + resolved[2].power + resolved[4].power + resolved[5].power + resolved[6].power);
});

test('編成表示は手動のツクヨミも2枠。空欄と7枠目のツクヨミを除く', () => {
  const {activeStageSlots, stagePartyPreview} = require('../assets/js/stage.js');
  const chars = Array.from({length:7}, () => ({category:'normal', catalogId:''}));
  const preview = () => stagePartyPreview(chars, rules.resolveParty(activeStageSlots(chars)));
  assert.deepEqual(preview(), {members:[], slots:0, power:0});
  chars[1] = {category:'manual', manualCharacter:'tsukuyomi', manualAttack:20};
  chars[6] = {category:'boss', catalogId:'tsukuyomi'};
  assert.deepEqual(preview(), {members:[{character:chars[1], index:1, width:2, power:20}], slots:2, power:20});
});
