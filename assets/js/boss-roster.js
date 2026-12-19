async function recommendBossRoster(items, options) {
  const { baseJob, difficulty, targetRate, isCurrent } = options;
  if (difficulty != null) return recommendBossRosterAtDifficulty(items, options);

  let highest;
  for (const index of [baseJob.bosses.length - 1, baseJob.bosses.length - 2]) {
    if (!isCurrent()) return null;
    if (!(baseJob.bosses[index]?.hp > 0)) continue;
    const candidate = await recommendBossRosterAtDifficulty(items, { ...options, difficulty: index });
    if (!candidate?.items) return candidate;
    if (candidate.rate >= targetRate || index === baseJob.bosses.length - 2) {
      return { ...candidate, targetRate, highestRate: highest?.rate };
    }
    highest = candidate;
  }
  return highest ? { ...highest, targetRate } : { message: 'ボスHPと出目の設定を確認してください。' };
}

async function recommendBossRosterAtDifficulty(items, { battle, baseJob, difficulty, targetRate, teamIndex = 0, resolve, equip, synergyIds, isCurrent, pause }) {
  if (!isCurrent()) return null;
  const boss = baseJob.bosses[difficulty];
  const dice = baseJob.rollTargets.map((threshold, team) => {
    if (threshold == null) return 'random';
    const hitRoll = baseJob.hitRolls[team];
    return hitRoll ? { threshold, hitRoll } : { threshold };
  });
  if (!(boss?.hp > 0) || dice.some(setting => setting.threshold === 1 && setting.hitRoll > 1)) {
    return { message: 'ボスHPと出目の設定を確認してください。' };
  }

  const quantity = new Map();
  const required = [];
  const requiredCount = items.filter(item => item.mustBoss).length;
  if (requiredCount > 3) {
    return { message: 'ボス戦で「必ず入れる」を指定できるのは3体までです。' };
  }
  // Reserve required copies before limiting duplicates or ranking candidates.
  const openSlots = 3 - requiredCount;
  const roster = items.flatMap((item, index) => {
    const [unit] = resolve([item]);
    if (!(unit.attack > 0 && unit.hp > 0)) return [];
    const key = [item.catalogId, item.level, item.mutation, item.limitBreak, JSON.stringify(item.gear || [])].join('/');
    if (item.mustBoss) {
      required.push({ item, unit, index, key });
      return [];
    }
    const count = (quantity.get(key) || 0) + 1;
    quantity.set(key, count);
    return count <= openSlots ? [{ item, unit, index, key }] : [];
  });
  if (required.length !== requiredCount) {
    return { message: '「必ず入れる」にボス戦のステータスが未登録のキャラがいます。指定を外してください。' };
  }
  if (!roster.length && !required.length) return { message: 'ボス戦のステータスが登録済みのキャラを追加してください。' };

  function survivability(unit, dodgeBonus = 0, healRate = 0) {
    if (!baseJob.flags.death) return 120;
    const evade = baseJob.flags.evasion ? unit.evade + dodgeBonus : 0;
    const damageRate = boss.damage * (2 + baseJob.specialFactor) / 18;
    const incoming = damageRate * (1 - evade) * (1 - (unit.reduction || 0)) - unit.hp * healRate;
    return Math.min(120, Math.max(6, unit.hp / Math.max(1, incoming)));
  }

  // Keep strong attackers, durable units, and the components of registered synergies.
  const pool = new Map();
  const attack = unit => baseJob.flags.traits ? unit.expected : unit.attack;
  const criteria = [
    attack,
    unit => attack(unit) * survivability(unit),
    unit => survivability(unit),
  ];
  for (const score of criteria) {
    const ranked = [...roster].sort((a, b) => score(b.unit) - score(a.unit));
    for (const copy of ranked.slice(0, 8)) pool.set(copy.index, copy);
    const bestSupport = new Map();
    for (const copy of ranked) {
      const id = copy.item.catalogId;
      const role = synergyIds.has(id) ? id : copy.unit.trait;
      if ((synergyIds.has(id) || ['jk', 'heal', 'tsukuyomi'].includes(role)) && !bestSupport.has(role)) {
        bestSupport.set(role, copy);
      }
    }
    for (const copy of bestSupport.values()) pool.set(copy.index, copy);
  }
  const copies = [...pool.values()].sort((a, b) => a.index - b.index);
  const selection = required.length + Math.min(openSlots, copies.length);
  const shortlists = Array.from({ length: 4 }, () => []);
  const seen = new Set();
  let visited = 0;
  function* teams(start, team) {
    if (team.length === selection) {
      yield [...team].sort((a, b) => a.index - b.index);
      return;
    }
    const remaining = selection - team.length;
    for (let i = start; i <= copies.length - remaining; i++) {
      yield* teams(i + 1, [...team, copies[i]]);
    }
  }
  for (const team of teams(0, required)) {
    if (!isCurrent()) return null;
    const key = team.map(copy => copy.key).sort().join('|');
    if (!seen.has(key)) {
      seen.add(key);
      const original = team.map(copy => copy.item);
      const items = equip ? equip(original,resolve(original),attack) : original;
      const units = resolve(items);
      const dodge = baseJob.flags.traits && units.some(unit => unit.trait === 'jk') ? baseJob.traits.jkDodge : 0;
      const heals = baseJob.flags.traits && baseJob.flags.heal;
      const healer = units.some(unit => unit.trait === 'heal');
      const healing = heals && healer ? baseJob.traits.healFraction / baseJob.traits.healInterval : 0;
      const lifetime = unit => survivability(unit, dodge, healing +
        (heals && unit.trait === 'tsukuyomi' ? unit.attack / unit.hp * baseJob.traits.tsukuyomiLifeSteal / 2 : 0));
      const teamScore = [
        units.reduce((sum, unit) => sum + attack(unit), 0),
        units.reduce((sum, unit) => sum + attack(unit) * lifetime(unit), 0),
        units.reduce((sum, unit) => sum + attack(unit) * Math.sqrt(lifetime(unit)), 0),
        units.reduce((sum, unit) => sum + lifetime(unit), 0),
      ];
      shortlists.forEach((list, index) => {
        const score = teamScore[index];
        if (list.length === 10 && score <= list.at(-1).score) return;
        list.push({ key, items, units, score });
        list.sort((a, b) => b.score - a.score);
        if (list.length > 10) list.pop();
      });
    }
    if (++visited % 250 === 0) await pause();
  }

  const unique = new Map(shortlists.flat().map(team => [team.key, team]));
  const otherParties = baseJob.units.filter(unit => unit.team !== teamIndex);
  const stability = (a, b) => b.intactWinRate - a.intactWinRate || (b.hpP10 ?? 0) - (a.hpP10 ?? 0);
  const otherScores = (a, b) => (a.median ?? Infinity) - (b.median ?? Infinity) ||
    b.damage - a.damage || a.key.localeCompare(b.key);
  const byWins = (a, b) => b.wins - a.wins || stability(a, b) || otherScores(a, b);
  const compare = (a, b) => a.rate >= targetRate && b.rate >= targetRate
    ? stability(a, b) || byWins(a, b)
    : byWins(a, b);

  async function evaluate(team, trials, startTrial = 0) {
    const job = { ...baseJob, units: [...team.units, ...otherParties], allyDice: dice.slice(1) };
    const maxHp = job.units.reduce((sum, unit) => sum + unit.hp, 0);
    const times = [];
    const hpRates = [];
    let damage = 0;
    let intactWins = 0;
    for (let trial = 0; trial < trials; trial++) {
      if (!isCurrent()) return null;
      const seed = baseJob.seed + Math.imul(startTrial + trial + 1, 0x9e3779b1) + Math.imul(difficulty + 1, 0x85ebca6b);
      const result = battle.simulate(job, boss, dice[0], battle.random(seed >>> 0));
      if (result.outcome === 'win') {
        times.push(result.time);
        if (result.survivors === job.units.length) intactWins++;
        const hpLeft = result.remainingHp.reduce((sum, hp) => sum + hp, 0);
        hpRates.push(hpLeft / maxHp);
      }
      damage += result.damage;
      if ((trial + 1) % 64 === 0) await pause();
    }
    times.sort((a, b) => a - b);
    const mid = Math.floor(times.length / 2);
    const median = !times.length ? null : times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
    hpRates.sort((a, b) => a - b);
    const hpP10 = hpRates[Math.ceil(hpRates.length * 0.1) - 1] ?? null;
    return {
      ...team, difficulty, wins: times.length, median, damage: damage / trials,
      rate: times.length / trials, intactWinRate: intactWins / trials, hpP10,
    };
  }

  const screeningTrials = 48;
  const screened = [];
  for (const team of unique.values()) {
    const score = await evaluate(team, screeningTrials);
    if (!score) return null;
    screened.push(score);
  }
  // Retest both the most durable candidates and the highest-win candidates on fresh runs.
  const promising = [...screened].sort(compare).slice(0, 4);
  const strongest = screened.sort(byWins).slice(0, 2);
  const finalists = [];
  for (const team of new Set([...promising, ...strongest])) {
    const score = await evaluate(team, baseJob.trials, screeningTrials);
    if (!score) return null;
    finalists.push(score);
  }
  return finalists.sort(compare)[0];
}

if (typeof module === 'object' && module.exports) module.exports = recommendBossRoster;
