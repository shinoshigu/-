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
      ...(item.mustStage === true ? { mustStage: true } : {}),
      ...(item.mustBoss === true ? { mustBoss: true } : {}),
      ...(gear.length ? {gear} : {}), catalogId, category, mutation, level: bounded(item.level, 1, 150),
      limitBreak: rules.supportsLimitBreak(category) ? bounded(item.limitBreak, 0, 10) : 0,
    }];
  });
}

// Gear is reassigned during optimization. Match each required copy only once.
function includesRequiredCopies(roster, chosen, key) {
  const pending = roster.filter(item => item[key]);
  for (const item of chosen) {
    if (!item[key]) continue;
    const index = pending.findIndex(copy => copy.catalogId === item.catalogId &&
      copy.level === item.level && copy.limitBreak === item.limitBreak && copy.mutation === item.mutation);
    if (index < 0) return false;
    pending.splice(index, 1);
  }
  return pending.length === 0;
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

// Legacy collections kept equipped copies outside the shared inventory.
function collectionInventory(items, spares, rules) {
  const roster=normalizeOwnedRoster(items,rules);
  const released=[];
  for(const item of roster){
    for(const gear of item.gear||[])released.push({...gear,qty:1});
    delete item.gear;
  }
  return {roster,spares:[...(spares||[]),...released],migrated:released.length>0};
}

function ownedRosterStorage(rules, inventory) {
  function persist(roster){
    try { localStorage.setItem(ownedRosterKey, JSON.stringify(roster)); } catch {}
    return roster;
  }
  return {
    get(fallback = []) {
      let items=fallback;
      try {
        const saved = JSON.parse(localStorage.getItem(ownedRosterKey) ?? localStorage.getItem('moncolle-owned-roster-v1'));
        if (Array.isArray(saved)) items=saved;
        else {
          const legacy = JSON.parse(localStorage.getItem('stage-calculator-v19'));
          if (Array.isArray(legacy?.roster)) items=legacy.roster;
        }
      } catch {}
      const next=collectionInventory(items,inventory.get(),rules);
      if(next.migrated){
        inventory.set(next.spares);
        persist(next.roster);
      }
      return next.roster;
    },
    set(items, importedGear) {
      const rows=Array.isArray(importedGear)?importedGear:inventory.get();
      const next=collectionInventory(items,rows,rules);
      if(Array.isArray(importedGear)||next.migrated)inventory.set(next.spares);
      return persist(next.roster);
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

// The opening hit is the first one-second window. Average rates, not
// cumulative damage, so longer windows do not get extra weight.
function fieldRates(unit,simulation){
  const rate=low=>(simulation.fieldOpeningDamage(unit,0,low)
    + simulation.fieldOpeningDamage(unit,3,low)/3
    + simulation.fieldOpeningDamage(unit,6,low)/6)/3;
  return {early:rate(false),late:rate(true)};
}

// Each phase accounts for half of the target's HP.
function fieldScore({early,late}){
  return early>0 && late>0 ? 2*early*late/(early+late) : 0;
}

// Keeping only the best partial harmonic mean can discard the optimum.
// For the same slots, equipment and pairing state, keep all phase tradeoffs.
function retainRates(states,key,option){
  const list=states.get(key)||[];
  if(list.some(s=>s.early>=option.early && s.late>=option.late))return;
  const kept=list.filter(s=>s.early>option.early || s.late>option.late);
  kept.push(option);
  states.set(key,kept);
}

function requiredStageSlots(items, size, slotCost, sevenMonsters) {
  const required = items.filter(item => item.mustStage);
  const used = required.reduce((sum, item) => sum + slotCost(item), 0);
  const message = used > size ? '「必ず入れる」の合計が7枠を超えています。指定を減らしてください。'
    : sevenMonsters && used > required.length ? '2枠のキャラを必ず入れるには、編成の条件を「最大7枠」に変更してください。' : '';
  return { required, used, message };
}

// Field battles use raid stats with stage slots, traits and attack periods.
function resolveFieldParty(items,rules){
  return rules.resolveParty(items,'field');
}

function fieldClearTimes(units,rules,simulation){
  const active=units.filter(u=>u && Number.isFinite(u.power) && u.power>0);
  if(!active.length)return [];
  const {enemyPeriod,revival}=simulation.MODEL;
  const heal=rules.CHARACTERS.lovril;
  return rules.gear.fieldBosses.map(boss=>{
    const team=active.map(u=>({...u,trait:rules.CHARACTERS[u.character]?.trait,max:u.hp,
      period:rules.stageAttackPeriod(u),next:0,reviveAt:Infinity,targeted:false,firstStrike:true}));
    let left=boss.hp,enemyTurn=1,nextHeal=heal.interval;
    // Each event advances at least one clock. Simultaneous attacks use
    // the same HP phase. Resolve allied attacks first in a tie.
    for(let time=0;time<300;){
      for(const u of team)if(u.reviveAt<=time){
        u.hp=u.max;
        u.reviveAt=Infinity;
        u.next=time+u.period;
      }
      const living=team.filter(u=>u.hp>0);
      let damage=0;
      for(const u of living)if(u.next<=time){
        u.next+=u.period;
        // Field attacks always land. Only attackers join the boss's target list.
        u.targeted=true;
        let hit=simulation.targetAttackPower(u,left,boss.hp)*simulation.heraFactor(u,living);
        if(u.character==='jk' && u.firstStrike){
          hit*=rules.CHARACTERS.jk.firstStrike;
          u.firstStrike=false;
        }
        if(u.character==='kingNidra'){
          const proc=rules.CHARACTERS.kingNidra;
          hit*=1+proc.chance*(proc.damage-1);
        }
        damage+=hit;
      }
      left-=damage;
      if(left<=0)return {...boss,left:0,seconds:Math.round(time*100)/100};
      if(enemyTurn*enemyPeriod<=time){
        enemyTurn++;
        for(const u of living){
          if(!u.targeted)continue;
          u.hp-=boss.hit*(1-(u.reduction||0));
          if(u.hp<=0){
            u.hp=0;
            u.next=Infinity;
            u.targeted=false;
            u.reviveAt=time+revival;
          }
        }
      }
      if(nextHeal<=time){
        nextHeal+=heal.interval;
        if(living.some(u=>u.hp>0&&u.character==='lovril')){
          for(const u of living)if(u.hp>0)u.hp=Math.min(u.max,u.hp+u.max*heal.stageHeal);
        }
      }
      time=Math.min(enemyTurn*enemyPeriod,nextHeal,...team.map(u=>Math.min(u.next,u.reviveAt)));
    }
    return {...boss,left,seconds:null};
  });
}

function recommendFieldParty(items,{rules,simulation,size,slotCost,sevenMonsters,spares=[]}){
  const resolve=party=>resolveFieldParty(party,rules);
  const inventory=collectionInventory(items,spares,rules);
  const {required,used:fixedSlots,message}=requiredStageSlots(inventory.roster,size,slotCost,sevenMonsters);
  if(message)return {message};
  const roster=inventory.roster.filter(i=>!sevenMonsters || slotCost(i)===1);
  const pool=rules.gear.inventory(inventory.spares,true);
  const arms=pool.filter(g=>g.kind==='arm').flatMap(g=>Array(Math.min(g.qty,size)).fill(g.ticks)).slice(0,size);
  const side=i=>i.catalogId==='mikon'?1:i.catalogId==='ponja'?-1:0;
  // Process Hera first so a second copy can boost the first without
  // reweighting any unrelated contributions. Further copies never stack.
  const order=i=>i.catalogId==='hera' ? -1 : Math.abs(side(i));
  const candidates=roster.sort((a,b)=>order(a)-order(b)).map(item=>{
    const sign=side(item);
    const variants=[{paired:false,unit:resolve([item])[0]}];
    if(sign){
      const other=sign===1?'ponja':'mikon';
      const [unit]=resolve([item,{...item,catalogId:other}]);
      variants.push({paired:true,unit});
    }
    return {item,sign,variants,cost:slotCost(item)};
  });

  let best;
  const maxCount=Math.min(size-fixedSlots+required.length,roster.length);
  for(let count=sevenMonsters?size:Math.max(1,required.length);count<=maxCount;count++){
    const states=Array.from({length:count+1},()=>new Map());
    states[0].set('start',[{used:0,mask:0,balance:0,extra:0,worn:0,heras:0,early:0,late:0,choices:[]}]);
    // All copies can wear one bracelet. Only the strongest count are useful.
    const limit=Math.min(count,arms.length);
    for(const {item,sign,variants,cost} of candidates){
      if(cost+count-1>size)continue;
      // A required copy cannot be skipped. Discard old states only after
      // extending them, preserving every legal pairing and bracelet choice.
      if(item.mustStage)states[count].clear();
      const scores=variants.map(({paired,unit})=>({paired,...fieldRates(unit,simulation)}));
      for(let n=count-1;n>=0;n--){
        const remaining=count-n-1;
        for(const list of states[n].values())for(const prev of list){
          const used=prev.used+cost;
          if(used+remaining>size)continue;
          for(const {paired,early,late} of scores){
            if(sign && !paired && prev.extra===-sign)continue;
            const extra=sign && !paired?sign:prev.extra;
            const balance=prev.balance+(paired?sign:0);
            if(Math.abs(balance)>remaining)continue;
            for(let j=-1;j<limit;j++){
              if(j<0 && prev.worn+remaining<limit)continue;
              if(j>=0 && (prev.mask & (1<<j)))continue;
              if(j>0 && arms[j]===arms[j-1] && !(prev.mask & (1<<(j-1))))continue;
              const mask=j<0?prev.mask:prev.mask|(1<<j);
              const factor=j<0?1:(100+arms[j])/100;
              const heras=prev.heras+Number(item.catalogId==='hera');
              const aura=1+rules.CHARACTERS.hera.stageBonus;
              const adjust=heras===2 && prev.heras===1 ? aura : 1;
              const boost=prev.heras ? aura : 1;
              const key=used+'|'+mask+'|'+balance+'|'+extra+'|'+heras;
              retainRates(states[n+1],key,{
                used,mask,balance,extra,worn:prev.worn+(j>=0?1:0),
                heras,early:prev.early*adjust+early*factor*boost,late:prev.late*adjust+late*factor*boost,
                choices:[...prev.choices,{item,paired,arm:arms[j]}]
              });
            }
          }
        }
        if(item.mustStage)states[n].clear();
      }
    }
    for(const list of states[count].values())for(const option of list){
      if(!best || fieldScore(option)>fieldScore(best))best=option;
    }
  }
  if(!best)return sevenMonsters?{message:'7体で編成するには、1枠のキャラが7体必要です。'}:null;
  const team=best.choices.sort((a,b)=>Number(b.paired)-Number(a.paired))
    .map(({item,arm})=>arm?{...item,gear:[{kind:'arm',ticks:arm}]}:item);
  const defense=pool.filter(g=>g.kind==='heart'||g.kind==='shield');
  const chosen=rules.gear.allocate(team,defense,resolve(team),u=>u.power);
  const units=resolve(chosen);
  const rates=units.map(u=>{
    const {early,late}=fieldRates(u,simulation), factor=simulation.heraFactor(u,units);
    return {early:early*factor,late:late*factor};
  });
  const early=rates.reduce((sum,r)=>sum+r.early,0);
  const late=rates.reduce((sum,r)=>sum+r.late,0);
  const overall=fieldScore({early,late});
  // Weight individual contributions by the time the team spends in each phase.
  const contributions=rates.map(r=>overall ? overall*(r.early/early+r.late/late)/2 : 0);
  const rewards=['pouch','bell'].map(k=>pool.find(g=>g.kind===k)).filter(Boolean);
  return {items:chosen,field:true,overall,hitChance:1,contributions,rewards,
    clearTimes:fieldClearTimes(units,rules,simulation)};
}

async function recommendOwnedParty(items, options) {
  if(options.goal==='field')return recommendFieldParty(items,options);
  const { rules, simulation, size, slotCost, goal, sevenMonsters, settings, yieldToBrowser, isCurrent } = options;
  const { estimate, rankStages, gemMultiplier, foodRates, stageCount, MODEL } = simulation;
  const { rebirth, skill, premiumRate } = settings;
  const resolve = party => rules.resolveParty(party.map(item => item || { category: 'normal' }));
  const damage=unit=>(rules.CHARACTERS[unit.character]?.targets || 1)*unit.power/rules.stageAttackPeriod(unit);
  const combatScore = party => party.reduce((sum, unit) => sum+damage(unit)*simulation.heraFactor(unit,party), 0);
  const inventory=collectionInventory(items,options.spares,rules);
  const {required,used:fixedSlots,message}=requiredStageSlots(inventory.roster,size,slotCost,sevenMonsters);
  if(message)return {message};
  const equip=team=>inventory.spares.length?rules.gear.allocate(team,inventory.spares,resolve(team),damage):team;
  const compactKey = item => [item.catalogId, item.mutation, item.level, item.limitBreak, JSON.stringify(item.gear || [])].join('/');
  const counts = new Map();
  const roster = inventory.roster.filter(item => {
    if (item.mustStage) return false;
    if (sevenMonsters && slotCost(item) !== 1) return false;
    const key = compactKey(item);
    const quantity = (counts.get(key) || 0) + 1;
    counts.set(key, quantity);
    return quantity * slotCost(item) <= size - fixedSlots;
  }).map(item => ({
    item, key: compactKey(item), score: combatScore(resolve([item])),
  })).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  const heuristics = party => {
    const gem = gemMultiplier(party, 61, 4.75);
    const rates = foodRates(party, premiumRate);
    const bonus = goal === 'feed' ? simulation.foodYield(1, rates).exp
      : goal === 'combined' ? Math.sqrt(gem * rates.dropRate) : gem;
    return combatScore(party) * bonus;
  };

  // Keep several different compositions for each slot count, including weaker support units.
  // Each pass reads only smaller states from before this copy was considered.
  const width = 12;
  const frontier = Array.from({ length: size + 1 }, () => new Map());
  frontier[fixedSlots].set('', { items: required, key: '', score: 0 });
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
  const score = row => goal === 'feed' ? row.foodExpHour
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
  return best && { ...best, hasResult: score(best) > 0,
    clearTimes:fieldClearTimes(resolveFieldParty(best.items,rules),rules,simulation) };
}

function formatFieldTime(seconds,language='ja'){
  const en=language==='en';
  if(seconds===null)return en?'Not cleared in 5 min':'5分で未討伐';
  if(seconds===0)return en?'First hit (0s)':'初撃（0秒）';
  const m=Math.floor(seconds/60),s=Math.round(seconds%60*100)/100;
  return [m?m+(en?'m':'分'):'',s?s+(en?'s':'秒'):''].filter(Boolean).join(en?' ':'');
}

if (typeof module === 'object' && module.exports) {
  module.exports = { includesRequiredCopies, collectionInventory, normalizeOwnedRoster, packOwnedParty, recommendOwnedParty, recommendFieldParty, resolveFieldParty, fieldClearTimes, formatFieldTime };
}
