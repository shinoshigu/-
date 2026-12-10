(() => {
  'use strict';
  const MAX_LEVEL = 150;
  const CANDY_XP = 1000;
  const FISH_XP = 100;
  const cumulative = [0];
  for (let level = 1; level < MAX_LEVEL; level++) {
    cumulative[level] = cumulative[level - 1] + Math.ceil(3 * 1.08 ** (level - 1));
  }
  // Lv150 is observed in the game's recovery confirmation screen.
  cumulative[MAX_LEVEL - 1] = 3583000;

  function xpToNext(level) {
    return level < MAX_LEVEL ? cumulative[level] - cumulative[level - 1] : 0;
  }
  function levelCost(from, progress, to) {
    if (to === from) return { exp: 0, steps: [] };
    const steps = [{ level: from, cost: xpToNext(from) - progress }];
    for (let level = from + 1; level < to; level++) steps.push({ level, cost: xpToNext(level) });
    let runningExp = 0;
    for (const step of steps) {
      runningExp += step.cost;
      step.runningExp = runningExp;
      step.runningCandies = Math.ceil(runningExp / CANDY_XP);
    }
    return { exp: runningExp, steps };
  }
  function candiesNeeded(exp) {
    const candies = Math.ceil(exp / CANDY_XP);
    return { candies, excess: candies * CANDY_XP - exp };
  }
  function recovery(level, progress = 0) {
    const total = cumulative[level - 1] + progress;
    const returned = Math.floor(total / 2);
    const candies = Math.floor(returned / CANDY_XP);
    const fish = Math.floor((returned % CANDY_XP) / FISH_XP);
    return { total, returned, candies, fish, discarded: returned % FISH_XP };
  }
  const model = { MAX_LEVEL, CANDY_XP, FISH_XP, xpToNext, levelCost, candiesNeeded, recovery };
  if (typeof window !== 'undefined') window.moncolleFoodModel = model;
  if (typeof module === 'object' && module.exports) module.exports = model;
})();
