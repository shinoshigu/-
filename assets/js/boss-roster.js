// Fill every available slot of each kind. Identical copies are interchangeable.
// Generate one kind at a time so the Cartesian product never needs to be stored.
function bossGearPlans(items, inventory) {
  const groups = [];
  for (const kind of ['arm','heart','shield']) {
    const slots = items.flatMap((item,i) => item.gear?.some(g=>g.kind===kind) ? [] : [i]);
    const stock = inventory.filter(g=>g.kind===kind).map(g=>({...g}));
    const count = Math.min(slots.length,stock.reduce((sum,g)=>sum+g.qty,0));
    if (!count) continue;
    const choices = [];
    function assign(start, chosen) {
      if (chosen.length===count) {
        choices.push(chosen);
        return;
      }
      const last = slots.length-(count-chosen.length);
      for (let i=start;i<=last;i++) for (const gear of stock) {
        if (!gear.qty) continue;
        gear.qty--;
        assign(i+1,[...chosen,{index:slots[i],kind,ticks:gear.ticks}]);
        gear.qty++;
      }
    }
    assign(0,[]);
    groups.push(choices);
  }
  function* distribute(depth, team) {
    if (depth===groups.length) {
      yield team;
      return;
    }
    for (const choice of groups[depth]) {
      const next = team.slice();
      for (const {index,kind,ticks} of choice) {
        const item = team[index];
        next[index] = {...item,gear:[...(item.gear || []),{kind,ticks}]};
      }
      yield* distribute(depth+1,next);
    }
  }
  return {count:groups.reduce((n,choices)=>n*choices.length,1),teams:distribute(0,items)};
}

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

async function recommendBossRosterAtDifficulty(items, { battle, baseJob, difficulty, targetRate, teamIndex = 0, resolve, inventory = [], progress, synergyIds, isCurrent, pause }) {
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
      if ((synergyIds.has(id) || ['jk', 'heal', 'tsukuyomi', 'hera', 'zeus'].includes(role)) && !bestSupport.has(role)) {
        bestSupport.set(role, copy);
      }
    }
    for (const copy of bestSupport.values()) pool.set(copy.index, copy);
  }
  const copies = [...pool.values()].sort((a, b) => a.index - b.index);
  const selection = required.length + Math.min(openSlots, copies.length);
  const shortlists = Array.from({ length: 4 }, () => []);
  const smallPool = new Map();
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
      if (seen.size<=40) smallPool.set(key,{original});
      const units = resolve(original);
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
        list.push({ key, original, score });
        list.sort((a, b) => b.score - a.score);
        if (list.length > 10) list.pop();
      });
    }
    if (++visited % 250 === 0) await pause();
  }

  // Do not discard small rosters on the basis of unequipped stats.
  const unique = seen.size <= 40 ? smallPool : new Map(shortlists.flat().map(team => [team.key, team]));
  const otherParties = baseJob.units.filter(unit => unit.team !== teamIndex);
  const plans = [...unique.values()].map(team => bossGearPlans(team.original,inventory));
  const combinations = plans.reduce((sum,p)=>sum+p.count,0);
  const byWins = (a,b) => b.lowRate-a.lowRate || b.nextRate-a.nextRate || b.rate-a.rate;
  const compare = (a,b) => byWins(a,b) ||
    b.intactWinRate-a.intactWinRate || b.lowMargin-a.lowMargin || (b.hpP10??0)-(a.hpP10??0) ||
    (a.median??Infinity)-(b.median??Infinity) || b.damage-a.damage;
  // With few trials many teams tie. Keep a buffer against low-roll losses.
  const screen = (a,b) => byWins(a,b) || b.lowMargin-a.lowMargin || compare(a,b);
  const fixedDice = [1,1.4].map(value=>dice.map(()=>value));
  let lastPause = Date.now();
  let checked = 0;
  async function evaluate(team, trials, offset, extendLow=false) {
    const units = [...team.units,...otherParties];
    const maxHp = units.reduce((sum,u)=>sum+u.hp,0);
    const wins = [0,0,0], times = [], hpRates = [];
    let damage = 0, intact = 0, lowMargin = 0;
    if (extendLow) {
      wins[0]=team.lowWins;
      lowMargin=team.lowMargin*team.lowTrials;
    }
    // Use identical seeds across all loadouts, as in the fixed-roll forecast.
    const scenarios = extendLow ? [fixedDice[0]] : [...fixedDice,dice];
    for (const [i,settings] of scenarios.entries()) {
      const job = {...baseJob,units,allyDice:settings.slice(1)};
      for (let k=0;k<trials;k++) {
        if (k%32===0 && Date.now()-lastPause>=35) {
          progress?.(checked,combinations);
          await pause();
          lastPause=Date.now();
        }
        if (!isCurrent()) return null;
        const seed=baseJob.seed+Math.imul(offset+k+1,0x9e3779b1)+Math.imul(difficulty+1,0x85ebca6b);
        const result=battle.simulate(job,boss,settings[0],battle.random(seed>>>0));
        if (i===2) damage+=result.damage;
        if (result.outcome!=='win') continue;
        wins[i]++;
        if (i===1) continue;
        const hp=result.remainingHp.reduce((sum,h)=>sum+h,0)/maxHp;
        if (i===0) lowMargin+=hp;
        else {
          hpRates.push(hp);
          times.push(result.time);
          if (result.survivors===units.length) intact++;
        }
      }
    }
    const lowTrials=extendLow ? team.lowTrials+trials : trials;
    const low={lowRate:wins[0]/lowTrials,lowWins:wins[0],lowTrials,lowMargin:lowMargin/lowTrials};
    if (extendLow) return {...team,...low};
    times.sort((a,b)=>a-b);
    hpRates.sort((a,b)=>a-b);
    const mid=Math.floor(times.length/2);
    const median=!times.length ? null : times.length%2 ? times[mid] : (times[mid-1]+times[mid])/2;
    return {...team,difficulty,combinations,...low,nextRate:wins[1]/trials,
      wins:wins[2],rate:wins[2]/trials,median,damage:damage/trials,intactWinRate:intact/trials,
      hpP10:hpRates[Math.ceil(hpRates.length*0.1)-1]??null};
  }

  // Every allocation gets the same three tests. Retain a bounded shortlist.
  const screeningTrials = combinations<=100 ? 32 : combinations<=1200 ? 8 : combinations<=10000 ? 3 : 1;
  const screened = [];
  for (const plan of plans) for (const items of plan.teams) {
    const score = await evaluate({items,units:resolve(items)},screeningTrials,10100);
    if (!score) return null;
    checked++;
    if (screened.length<48 || screen(score,screened.at(-1))<0) {
      screened.push(score);
      screened.sort(screen);
      if (screened.length>48) screened.pop();
    }
  }
  progress?.(checked,combinations);
  const refined=[];
  for (const team of screened) {
    const score=await evaluate(team,64,10000);
    if (!score) return null;
    refined.push(score);
  }
  const finalists=[];
  for (const team of refined.sort(screen).slice(0,8)) {
    const score=await evaluate(team,baseJob.trials,0);
    if (!score) return null;
    finalists.push(score);
  }

  // A short clean run can hide rare losses. Extend tied perfect runs only
  // for the minimum multiplier, retaining the user's other trial counts.
  const perfect=finalists.filter(team=>team.lowRate===1);
  if (perfect.length>1 && baseJob.trials<10000) {
    for (let i=0;i<finalists.length;i++) {
      const score=await evaluate(finalists[i],10000-baseJob.trials,baseJob.trials,true);
      if (!score) return null;
      finalists[i]=score;
    }
  }
  return finalists.sort(compare)[0];
}

if (typeof module === 'object' && module.exports) module.exports = Object.assign(recommendBossRoster,{bossGearPlans});
