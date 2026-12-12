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
  ['mikon', 94, 2, 'normal', '62.4M'],
  ['ponja', 100, 0, 'normal', '59.7M'],
  ['lovril', 100, 0, 'awakened', '59.7M'],
  ['lovril', 100, 0, 'awakened', '59.7M'],
  ['jk', 100, 0, 'normal', '49.8M'],
  ['kyonshina', 100, 1, 'normal', '10.1M'],
];
const chars = slots.map(([catalogId, level, limitBreak, mutation]) => ({
  category: rules.CATALOG_BY_ID[catalogId].category, catalogId, level, limitBreak, mutation,
}));
const party = rules.resolveParty(chars);

test('実測7枠の攻撃力とペア編成', () => {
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
  const result = simulation.estimate(63, party, 3, 120, 4);
  assert.equal(Math.round(result.kills * 360), 110);
  assert.equal(Math.round(result.deaths * 360), 5);
  assert.equal(Math.round(result.jkBoostsPerSecond * 360), 47);
  assert.equal(result.kingProcRate, null);
  assert.equal(result.enemyHitRate, 0.3430397727272727);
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
    70:['yamata','lovril'], 71:['jk'], 72:['ayatsuritch'],
    73:['kubinight'], 76:['kingNidra'], 80:['typeZero'],
  };
  const catalog = structuredClone(data);
  Object.assign(catalog.characters.find(e => e.no === 72), {hp:123456, attack:789});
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
  const [reference] = linked.resolveParty([slot('n72','rainbow')]);
  const [single] = linked.resolveParty([slot('mikon')]);
  const pair = linked.resolveParty([slot('mikon','normal',2),slot('ponja'),slot('mikon')]);
  assert.equal(pair[0].power,reference.power*1.1);
  assert.equal(pair[0].hp,reference.hp*1.1);
  assert.equal(pair[1].power,reference.power);
  assert.equal(pair[1].hp,reference.hp);
  assert.deepEqual(pair[2],single);
});

test('ステージ1で各カテゴリが所定の間隔で2撃目を出す', () => {
  // The enemy has 30 HP. With 15 damage and ample HP, the second hit is the first kill.
  // With salt=0, the initial attack phase of one ally on stage 1 is the ninth RNG draw.
  let seed = 2654435761;
  for (let i = 0; i < 9; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; }
  const phase = (seed >>> 0) / 4294967296;
  for (const [id, period] of [['n01', 1], ['mikon', 2.5], ['lovril', 2.5], ['nyantaClaus',2.5], ['typeZero', 2]]) {
    const entry = rules.CATALOG_BY_ID[id];
    const [unit] = rules.resolveParty([{catalogId:id, category:entry.category, level:1}]);
    const party = [{...unit, power:15, hp:1e6}];
    const secondHit = phase * period + period;
    assert.equal(simulation.estimate(1, party, 1, secondHit - 0.0001).kills, 0, id);
    assert.equal(simulation.estimate(1, party, 1, secondHit + 0.0001).kills, 1 / (secondHit + 0.0001), id);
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
