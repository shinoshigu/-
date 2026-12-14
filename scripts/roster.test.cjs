const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rules = require('../assets/js/characters.js')(require('../assets/data/characters.json'));
const { stagePartyLayout, stageSlotCost } = require('../assets/js/stage.js');
const { normalizeOwnedRoster, packOwnedParty, recommendOwnedParty } = require('../assets/js/roster-model.js');

test('図鑑の各キャラに同じIDの画像がある', () => {
  const icons = fs.readdirSync(path.join(__dirname, '../assets/icons')).sort();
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
