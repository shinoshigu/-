const test = require('node:test');
const assert = require('node:assert/strict');
const food = require('../assets/js/food-model.js');

test('level requirement is fixed and current progress reduces remaining EXP', () => {
  const toNext = food.xpToNext(100);
  const base = food.levelCost(100, 0, 102);
  const partlyLeveled = food.levelCost(100, 250, 102);
  assert.equal(partlyLeveled.exp, base.exp - 250);
  assert.equal(partlyLeveled.steps[0].cost, toNext - 250);
  assert.equal(partlyLeveled.steps.at(-1).runningExp, partlyLeveled.exp);
  assert.equal(partlyLeveled.steps.at(-1).runningCandies, food.candiesNeeded(partlyLeveled.exp).candies);
  assert.equal(food.levelCost(100, 0, 100).exp, 0);
});

test('Lv150 recovery matches the supplied game confirmation', () => {
  assert.deepEqual(food.recovery(150), {
    total: 3583000,
    returned: 1791500,
    candies: 1791,
    fish: 5,
    discarded: 0
  });
});

test('recovery includes current progress and discards less than 100 EXP', () => {
  assert.deepEqual(food.recovery(1, 2), {
    total: 2, returned: 1, candies: 0, fish: 0, discarded: 1
  });
  assert.deepEqual(food.candiesNeeded(1001), { candies: 2, excess: 999 });
});
