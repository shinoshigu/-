function normalizeOwnedRoster(items, rules) {
  if (!Array.isArray(items)) return [];
  const bounded = (value, min, max) => Math.min(max, Math.max(min, Math.round(Number(value) || min)));
  return items.flatMap(item => {
    const entry = rules.CATALOG_BY_ID[item?.catalogId];
    if (!entry) return [];
    const { id: catalogId, category } = entry;
    const mutation = Object.hasOwn(rules.MUTATIONS[category] || {}, item.mutation) ? item.mutation : 'normal';
    const gear = rules.gear.combat(item.gear);
    return [{
      ...(gear.length ? {gear} : {}), catalogId, category, mutation, level: bounded(item.level, 1, 150),
      limitBreak: rules.supportsLimitBreak(category) ? bounded(item.limitBreak, 0, 10) : 0,
    }];
  });
}

const spareGearKey='moncolle-spare-gear-v27';
function spareGearStorage(rules){
  let memory=[];
  return {
    get(){
      try {
        const value=localStorage.getItem(spareGearKey);
        return value===null?memory:rules.gear.inventoryCopies(JSON.parse(value),true);
      }
      catch { return memory; }
    },
    set(rows){
      memory=rules.gear.inventoryCopies(rows,true);
      try { localStorage.setItem(spareGearKey,JSON.stringify(memory)); } catch {}
    },
  };
}
const ownedRosterKey = 'moncolle-owned-roster-v27';

function ownedRosterStorage(rules) {
  return {
    get(fallback = []) {
      try {
        const saved = JSON.parse(localStorage.getItem(ownedRosterKey) ?? localStorage.getItem('moncolle-owned-roster-v1'));
        if (Array.isArray(saved)) return normalizeOwnedRoster(saved, rules);
        const legacy = JSON.parse(localStorage.getItem('stage-calculator-v19'));
        if (Array.isArray(legacy?.roster)) return normalizeOwnedRoster(legacy.roster, rules);
      } catch {}
      return fallback;
    },
    set(items) {
      const roster = normalizeOwnedRoster(items, rules);
      try { localStorage.setItem(ownedRosterKey, JSON.stringify(roster)); } catch {}
      return roster;
    },
  };
}

function packOwnedParty(items, size, slotCost) {
  const slots = [];
  for (const item of items) {
    const cost = slotCost(item);
    if (slots.length + cost > size) return null;
    slots.push(item);
    for (let reserved = 1; reserved < cost; reserved++) slots.push(null);
  }
  while (slots.length < size) slots.push(null);
  return slots;
}

function recommendFieldParty(items,{rules,simulation,size,slotCost,sevenMonsters,spares=[],seconds=3,halfHp=false}){
  const windowSeconds=[0,3,6].includes(seconds)?seconds:3;
  const roster=normalizeOwnedRoster(items,rules).filter(i=>!sevenMonsters || slotCost(i)===1);
  const pool=rules.gear.inventory(spares,true);
  const arms=pool.filter(g=>g.kind==='arm').flatMap(g=>Array(Math.min(g.qty,size)).fill(g.ticks)).slice(0,size);
  const side=i=>i.catalogId==='mikon'?1:i.catalogId==='ponja'?-1:0;
  const better=(a,b)=>!b || a.total>b.total || (a.total===b.total && a.first>b.first);
  const candidates=roster.sort((a,b)=>Math.abs(side(a))-Math.abs(side(b))).map(item=>{
    const sign=side(item);
    const variants=[{paired:false,unit:rules.resolveParty([item])[0]}];
    if(sign){
      const other=sign===1?'ponja':'mikon';
      const [unit]=rules.resolveParty([item,{...item,catalogId:other}]);
      variants.push({paired:true,unit});
    }
    return {item,sign,variants,cost:slotCost(item),canWear:!item.gear?.some(g=>g.kind==='arm')};
  });

  // Accuracy depends on monster count, not slots. Compare lineups separately
  // for each possible count so the first successful JK hit is scored correctly.
  const damage=(u,time,count)=>simulation.stageOpeningDamage(u,time,count,halfHp);
  let best;
  for(let count=sevenMonsters?size:1;count<=Math.min(size,roster.length);count++){
    const states=Array.from({length:count+1},()=>new Map());
    states[0].set('start',{used:0,mask:0,balance:0,extra:0,total:0,first:0,choices:[]});
    for(const {item,sign,variants,cost,canWear} of candidates){
      if(cost+count-1>size)continue;
      const scores=variants.map(({paired,unit})=>({
        paired,raw:damage(unit,windowSeconds,count),first:damage(unit,0,count)
      }));
      for(let n=count-1;n>=0;n--){
        const remaining=count-n-1;
        for(const prev of states[n].values()){
          const used=prev.used+cost;
          if(used+remaining>size)continue;
          for(const {paired,raw,first} of scores){
            // Unpaired copies of Mikon and Ponja cannot coexist.
            if(sign && !paired && prev.extra===-sign)continue;
            const extra=sign && !paired?sign:prev.extra;
            const balance=prev.balance+(paired?sign:0);
            if(Math.abs(balance)>remaining)continue;
            for(let j=-1;j<(canWear?arms.length:0);j++){
              if(j>=0 && (prev.mask & (1<<j)))continue;
              if(j>0 && arms[j]===arms[j-1] && !(prev.mask & (1<<(j-1))))continue;
              const mask=j<0?prev.mask:prev.mask|(1<<j);
              const factor=j<0?1:(100+arms[j])/100;
              const next={used,mask,balance,extra,total:prev.total+raw*factor,first:prev.first+first*factor};
              const key=used+'|'+mask+'|'+balance+'|'+extra;
              const target=states[n+1];
              if(!better(next,target.get(key)))continue;
              next.choices=[...prev.choices,{item,paired}];
              target.set(key,next);
            }
          }
        }
      }
    }
    for(const option of states[count].values()){
      if(better(option,best))best=option;
    }
  }
  if(!best)return sevenMonsters?{message:'7体で編成するには、1枠のキャラが7体必要です。'}:null;
  const team=best.choices.sort((a,b)=>Number(b.paired)-Number(a.paired)).map(c=>c.item);
  const score=u=>damage(u,windowSeconds,team.length);
  const chosen=rules.gear.allocate(team,pool,rules.resolveParty(team),score);
  const units=rules.resolveParty(chosen);
  const sum=duration=>units.reduce((s,u)=>s+damage(u,duration,team.length),0);
  const rewards=['pouch','bell'].map(k=>pool.find(g=>g.kind===k)).filter(Boolean);
  return {items:chosen,field:true,seconds:windowSeconds,first:sum(0),burst:sum(3),six:sum(6),
    hitChance:simulation.normalHitChance(team.length),contributions:units.map(score),rewards};
}

async function recommendOwnedParty(items, options) {
  if(options.goal==='field')return recommendFieldParty(items,options);
  const { rules, simulation, size, slotCost, goal, sevenMonsters, settings, yieldToBrowser, isCurrent } = options;
  const { estimate, rankStages, gemMultiplier, foodRates, stageCount, MODEL } = simulation;
  const { rebirth, skill, premiumRate } = settings;
  const resolve = party => rules.resolveParty(party.map(item => item || { category: 'normal' }));
  const damage=unit=>(unit.character==='tsukuyomi'?3:1)*unit.power/rules.stageAttackPeriod(unit);
  const combatScore = party => party.reduce((sum, unit) => sum+damage(unit), 0);
  const equip=team=>options.spares?.length?rules.gear.allocate(team,options.spares,resolve(team),damage):team;
  const compactKey = item => [item.catalogId, item.mutation, item.level, item.limitBreak, JSON.stringify(item.gear || [])].join('/');
  const counts = new Map();
  const roster = normalizeOwnedRoster(items, rules).filter(item => {
    if (sevenMonsters && slotCost(item) !== 1) return false;
    const key = compactKey(item);
    const quantity = (counts.get(key) || 0) + 1;
    counts.set(key, quantity);
    return quantity * slotCost(item) <= size;
  }).map(item => ({
    item, key: compactKey(item), score: combatScore(resolve([item])),
  })).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  const heuristics = party => {
    const gem = gemMultiplier(party, 61, 4.75);
    const { dropRate } = foodRates(party, premiumRate);
    const bonus = goal === 'feed' ? dropRate : goal === 'combined' ? Math.sqrt(gem * dropRate) : gem;
    return combatScore(party) * bonus;
  };

  // Keep several different compositions for each slot count, including weaker support units.
  // Each pass reads only smaller states from before this copy was considered.
  const width = 12;
  const frontier = Array.from({ length: size + 1 }, () => new Map());
  frontier[0].set('', { items: [], key: '', score: 0 });
  for (const { item, key } of roster) {
    const cost = slotCost(item);
    for (let used = size - cost; used >= 0; used--) {
      const expanded = new Map(frontier[used + cost]);
      for (const candidate of frontier[used].values()) {
        const nextKey = candidate.key + '|' + key;
        if (expanded.has(nextKey)) continue;
        const team = [...candidate.items, item];
        expanded.set(nextKey, { items: team, key: nextKey, score: heuristics(resolve(equip(team))) });
      }
      const kept = [...expanded.values()].sort((a, b) => b.score - a.score).slice(0, width);
      frontier[used + cost] = new Map(kept.map(candidate => [candidate.key, candidate]));
    }
  }
  if (sevenMonsters && frontier[size].size === 0) {
    return { message: '7体で編成するには、1枠のキャラが7体必要です。' };
  }
  const candidates = [...(frontier.slice(1).findLast(group => group.size)?.values() || [])];
  const score = row => goal === 'feed' ? row.foodHour
    : goal === 'combined' ? Math.sqrt(row.gemValue) * Math.sqrt(row.foodHour) : row.gemValue;
  const compare = (a, b) => score(b) - score(a) ||
    (goal === 'feed' ? b.premiumHour - a.premiumHour : 0) || b.gemValue - a.gemValue || a.stage - b.stage;
  const stages = Array.from({ length: stageCount }, (_, index) => index + 1);

  async function evaluate(team, deep) {
    const party = resolve(packOwnedParty(team, size, slotCost));
    const rows = [];
    for (const stage of stages) {
      if (!isCurrent()) return null;
      rows.push({ stage, ...estimate(stage, party, deep ? MODEL.runs : 1, deep ? MODEL.seconds : 120) });
      if (stage % 5 === 0) await yieldToBrowser();
    }
    if (!isCurrent()) return null;
    const result = rankStages(rows, gemMultiplier(party, rebirth, skill), foodRates(party, premiumRate));
    const eligible = goal === 'gem' ? result.gemRows : result.feedRows;
    const gemBonus = gemMultiplier(party, 61, 4.75);
    const best = eligible.map(row => ({ ...row, gemValue: row.gemScore * gemBonus })).sort(compare)[0];
    return { ...best, items: team };
  }

  const screened = [];
  for (const candidate of candidates) {
    const result = await evaluate(equip(candidate.items), false);
    if (!result) return null;
    screened.push(result);
  }
  const ranked = [];
  for (const result of screened.sort(compare).slice(0, 3)) {
    const full = await evaluate(result.items, true);
    if (!full) return null;
    ranked.push(full);
  }
  const best = ranked.sort(compare)[0];
  return best && { ...best, hasResult: score(best) > 0 };
}

if (typeof module === 'object' && module.exports) {
  module.exports = { normalizeOwnedRoster, packOwnedParty, recommendOwnedParty, recommendFieldParty };
}
