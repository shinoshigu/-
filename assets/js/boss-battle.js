// Self-contained for both a normal Worker and local file:// playback.
function createBossBattle() {
  'use strict';
  const config = Object.freeze({
    firstAlly:2, allyInterval:2, firstBoss:6, bossInterval:6, specialEvery:3,
    highestDamage:3700, stepDown:0.7, specialFactor:2, rollPeriod:10,
    cap:3600, trials:1000, seed:196, target:80,
  });
  const multipliers = [1,1.4,1.8,2.2,2.6,3];
  function diceValue(a,b,c) {
    if (a===b && b===c) return 3;
    const sum = a+b+c;
    return sum<=6 ? 1 : sum<=9 ? 1.4 : sum<=12 ? 1.8 : sum<=15 ? 2.2 : 2.6;
  }
  const distribution = Array.from({length:216}, (_,i) =>
    diceValue(i%6+1,Math.floor(i/6)%6+1,Math.floor(i/36)+1));
  const meanDice = distribution.reduce((sum,m)=>sum+m,0)/distribution.length;
  const rollPools = new Map(multipliers.map(m=>[m,{
    miss:distribution.filter(value=>value<m), hit:distribution.filter(value=>value>=m)
  }]));
  const maxHitRoll = 1+Math.floor(config.cap/config.rollPeriod);
  function validHitRoll(n) { return Number.isInteger(n) && n>=1 && n<=maxHitRoll; }
  function random(seed) {
    let state = (seed>>>0) || 0x91e10da5;
    return () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state>>>0)/4294967296;
    };
  }
  function enemyHit(index, highest=config.highestDamage, stepDown=config.stepDown) {
    const stepsBelowHighest = 3 - index;
    // Eliminate floating-point residue at exact HP thresholds (e.g. 1,813).
    return Number((highest * stepDown ** stepsBelowHighest).toPrecision(15));
  }
  function roll(value,rng,number=1) {
    if (value?.hitRoll) {
      const pools=rollPools.get(value.threshold);
      const pool=number<value.hitRoll?pools.miss:pools.hit;
      return pool[Math.floor(rng()*pool.length)];
    }
    if (value==='random' || value==='hold' || typeof value==='object') return distribution[Math.floor(216*rng())];
    return value==='mean' ? meanDice : value;
  }
  function simulate(job,boss,ownDice,rng,limits=config) {
    const {units,traits,flags} = job;
    const hp = units.map(u=>u.hp), down = units.map(()=>null);
    // Assign random draws in a composition-based order, while keeping results in UI slot order.
    const drawOrder = units.map((_,i)=>i).sort((a,b)=>{
      const x=units[a], y=units[b];
      return x.team-y.team || String(x.trait).localeCompare(String(y.trait)) ||
        y.attack-x.attack || y.hp-x.hp || y.evade-x.evade;
    });
    const settings = [ownDice,...job.allyDice];
    const factors = settings.map(value=>roll(value,rng));
    let bossHp=boss.hp, nextAlly=limits.firstAlly, nextBoss=limits.firstBoss;
    let nextHeal=traits.healInterval, bossHits=0, taken=0, dodges=0;
    let remaining=units.length, time=0, outcome='unknown';
    const firstHits=settings.map((setting,i)=>typeof setting==='object' && factors[i]>=setting.threshold ? 1 : null);
    const periodSeconds=job.rollPeriod||limits.rollPeriod;
    let nextRoll=periodSeconds;
    while (remaining && bossHp>0) {
      time=Math.min(nextAlly,nextBoss,nextHeal,nextRoll);
      if (time>limits.cap) { time=limits.cap; break; }
      // Auras and attacks use the living roster just before the simultaneous hit.
      const jk=[false,false,false,false], hera=[0,0,0,0];
      if (flags.traits) for (let i=0;i<units.length;i++) {
        if (hp[i]>0 && units[i].trait==='jk') jk[units[i].team]=true;
        if (hp[i]>0 && units[i].trait==='hera') hera[units[i].team]++;
      }
      // Dice are drawn at t=0. At each eligible time, reroll before simultaneous attacks.
      if (time===nextRoll) {
        for (let j=0;j<factors.length;j++) {
          const seeking=typeof settings[j]==='object' && firstHits[j]===null && hp.some((h,i)=>h>0&&units[i].team===j);
          if (settings[j]==='random' || seeking) {
            factors[j]=roll(settings[j],rng,1+time/periodSeconds);
            if (seeking && factors[j]>=settings[j].threshold) firstHits[j]=1+time/periodSeconds;
          }
        }
        nextRoll+=periodSeconds;
      }
      if (time===nextAlly) {
        let damage=job.otherDps*limits.allyInterval;
        for (const i of drawOrder) {
          if (hp[i]<=0) continue;
          const u=units[i];
          let power=u.attack;
          if (flags.traits) {
            if (hera[u.team]>Number(u.trait==='hera')) power*=1+traits.heraBonus;
            if (u.trait==='zeus' && rng()<traits.zeusChance) power*=traits.zeusDamage;
            if (u.trait==='boss' && rng()<traits.orochiChance) power*=2;
            if (u.trait==='kingNidra' && rng()<traits.kingChance) power*=traits.kingFactor;
            if (u.trait==='lowHpAttack' && hp[i]<=u.hp*traits.lowThreshold) power*=traits.lowFactor;
          }
          const dealt=power*factors[u.team];
          if (flags.traits && flags.heal && u.trait==='tsukuyomi')
            hp[i]=Math.min(u.hp,hp[i]+dealt*traits.tsukuyomiLifeSteal);
          damage+=dealt;
        }
        bossHp-=damage;
        nextAlly+=limits.allyInterval;
      }
      if (time===nextBoss) {
        const special=++bossHits%limits.specialEvery===0;
        const damage=boss.damage*(special?job.specialFactor:1);
        for (const i of drawOrder) {
          if (hp[i]<=0) continue;
          const u=units[i];
          const evade=Math.min(1,Math.max(0,u.evade+(jk[u.team]?traits.jkDodge:0)));
          if (flags.evasion && (!special||flags.specialDodge) && evade>0 && rng()<evade) {
            dodges++; continue;
          }
          const received=damage*(1-(u.reduction||0));
          taken+=Math.min(hp[i],received);
          hp[i]=Math.max(0,hp[i]-received);
          if (hp[i]===0) {
            if (flags.death) { down[i]=time; remaining--; }
            else hp[i]=Math.min(1,u.hp);
          }
        }
        nextBoss+=limits.bossInterval;
      }
      if (time===nextHeal) {
        if (flags.traits && flags.heal) {
          const healer=[false,false,false,false];
          for (let i=0;i<units.length;i++) {
            if (hp[i]>0 && units[i].trait==='heal') healer[units[i].team]=true;
          }
          for (let i=0;i<units.length;i++) {
            const u=units[i];
            if (hp[i]>0 && healer[u.team]) hp[i]=Math.min(u.hp,hp[i]+u.hp*traits.healFraction);
          }
        }
        nextHeal+=traits.healInterval;
      }
      if (bossHp<=0) outcome=remaining ? 'win' : 'draw';
      else if (!remaining) outcome=job.otherDps>0 ? 'unknown' : 'loss';
    }
    const requiredHits=firstHits.filter((_,i)=>typeof settings[i]==='object');
    const firstHit=requiredHits.length && requiredHits.every(n=>n!==null) ? Math.max(...requiredHits) : null;
    return {outcome,time,survivors:remaining,damage:boss.hp-Math.max(0,bossHp),
      taken,dodges,firstHit,firstHits,remainingHp:hp,life:down.map(t=>t??time)};
  }
  function medianWinTime(times) {
    if (!times.length) return null;
    times.sort((a,b)=>a-b);
    const mid=Math.floor(times.length/2);
    return times.length%2?times[mid]:(times[mid-1]+times[mid])/2;
  }
  function* timedForecast(job,boss,trialRng) {
    const settings=[job.dice,...job.allyDice].map((_,i)=>{
      const threshold=job.rollTargets?.[i];
      if (!rollPools.has(threshold) || !job.units.some(u=>u.team===i)) return 'random';
      const hitRoll=job.hitRolls?.[i];
      return validHitRoll(hitRoll)?{threshold,hitRoll}:{threshold};
    });
    const timedTeams=settings.map((_,i)=>i).filter(i=>settings[i].hitRoll);
    if (!timedTeams.length) return null;
    let logChance=0;
    for (const i of timedTeams) {
      const {threshold,hitRoll}=settings[i], p=rollPools.get(threshold).hit.length/distribution.length;
      if (p===1 && hitRoll>1) return {impossible:true};
      logChance+=Math.log(p);
      if (hitRoll>1) logChance+=(hitRoll-1)*Math.log1p(-p);
    }
    const battle={...job,allyDice:settings.slice(1)}, times=[], hpTotals=job.units.map(()=>0);
    let reached=0,winsWithoutHit=0;
    for (let trial=0;trial<job.trials;trial++) {
      const r=simulate(battle,boss,settings[0],trialRng(trial));
      if (timedTeams.every(i=>r.firstHits[i]===settings[i].hitRoll)) {
        reached++;
        if (r.outcome==='win') times.push(r.time);
        for (let i=0;i<hpTotals.length;i++) hpTotals[i]+=r.remainingHp[i];
      } else if (r.outcome==='win') winsWithoutHit++;
      if ((trial+1)%32===0) yield null;
    }
    return {logChance,reached,wins:times.length,winsWithoutHit,median:medianWinTime(times),
      meanRemainingHp:reached?hpTotals.map(v=>v/reached):null};
  }
  function targetPlans(job) {
    const power=Array(job.allyDice.length+1).fill(0);
    for (const unit of job.units) power[unit.team]+=job.flags.traits ? (unit.expected ?? unit.attack) : unit.attack;
    const teams=power.map((_,i)=>i).filter(i=>power[i]>0).sort((a,b)=>power[b]-power[a]);
    if (!teams.length) return [];
    const specified=power.map((p,i)=>p>0 && multipliers.includes(job.rollTargets?.[i]) ? job.rollTargets[i] : null);
    const automatic=teams.filter(i=>specified[i]===null);
    if (!automatic.length) return [specified];
    const plans=new Map();
    // Compare shared targets and policies that ask the higher-attack parties to roll higher.
    for (let m=0;m<multipliers.length;m++) {
      for (let count=1;count<=automatic.length;count++) {
        for (const lower of [1,multipliers[Math.max(0,m-1)]]) {
          const targets=specified.slice();
          automatic.forEach((team,rank)=>{targets[team]=rank<count?multipliers[m]:lower;});
          plans.set(targets.join(','),targets);
        }
      }
    }
    return [...plans.values()];
  }
  function* forecast(job) {
    const options=multipliers.map(dice=>({
      dice,shared:true,current:job.dice===dice && job.allyDice.every(x=>x===dice),
      battle:{...job,allyDice:job.allyDice.map(()=>dice)}
    }));
    if (job.dice!==undefined) {
      options.push({dice:'hold',current:job.dice==='hold',battle:job});
      if (!options.some(o=>o.current)) options.push({dice:job.dice,current:true,battle:job});
    }
    const plans=targetPlans(job);
    for (let d=0;d<job.bosses.length;d++) {
      const boss=job.bosses[d], scenarios=[];
      if (!(boss.hp > 0)) continue;
      const trialRng=trial=>random((job.seed+Math.imul(trial+1,0x9e3779b1)+Math.imul(d+1,0x85ebca6b))>>>0);
      for (const {dice,shared=false,current,battle} of options) {
        const times=[],life=job.units.map(()=>0),hpTotals=job.units.map(()=>0);
        let unknown=0,draw=0,loss=0,lossDamage=0,lossTime=0,survivors=0,taken=0,dodges=0;
        for (let trial=0;trial<job.trials;trial++) {
          // Reuse the same stream across fixed multipliers to compare the same fights.
          const r=simulate(battle,boss,dice,trialRng(trial));
          if (r.outcome==='win') times.push(r.time);
          else if (r.outcome==='loss') { loss++; lossTime+=r.time; lossDamage+=r.damage; }
          else if (r.outcome==='draw') draw++;
          else unknown++;
          survivors+=r.survivors; taken+=r.taken; dodges+=r.dodges;
          for (let i=0;i<life.length;i++) {
            life[i]+=r.life[i];
            hpTotals[i]+=r.remainingHp[i];
          }
          if ((trial+1)%32===0) yield null;
        }
        times.sort((a,b)=>a-b);
        const quantile=p=>{
          if (!times.length) return null;
          const at=(times.length-1)*p,lo=Math.floor(at);
          return times[lo]+(times[Math.ceil(at)]-times[lo])*(at-lo);
        };
        scenarios.push({dice,shared,current,wins:times.length,rate:times.length/job.trials,unknown,draw,loss,
          mean:times.length?times.reduce((a,b)=>a+b,0)/times.length:null,median:quantile(.5),
          p10:quantile(.1),p90:quantile(.9),lossDamage:loss?lossDamage/loss:null,lossTime:loss?lossTime/loss:null,
          survivors:survivors/job.trials,taken:taken/job.trials,dodges:dodges/job.trials,life:life.map(s=>s/job.trials),
          meanRemainingHp:hpTotals.map(h=>h/job.trials)});
      }
      const strategies=[];
      const timed=yield* timedForecast(job,boss,trialRng);
      for (const targets of timed?[]:plans) {
        const dice=targets.map(threshold=>threshold===null?1:{threshold});
        const battle={...job,allyDice:dice.slice(1)};
        const reached=[],won=[],unresolved=[],hpTotals=job.units.map(()=>0);
        const winTimes=[];
        let unknown=0;
        for (let trial=0;trial<job.trials;trial++) {
          const r=simulate(battle,boss,dice[0],trialRng(trial));
          for (let i=0;i<hpTotals.length;i++) hpTotals[i]+=r.remainingHp[i];
          const win=r.outcome==='win', uncertain=r.outcome==='unknown'||r.outcome==='draw';
          if (win) winTimes.push(r.time);
          if (uncertain) unknown++;
          if (r.firstHit!==null) {
            const n=r.firstHit;
            reached[n]=(reached[n]||0)+1;
            won[n]=(won[n]||0)+Number(win);
            unresolved[n]=(unresolved[n]||0)+Number(uncertain);
          }
          if ((trial+1)%32===0) yield null;
        }
        let count=0,success=0,pending=0;
        const deadlines=[];
        for (let n=1;n<reached.length;n++) {
          if (!reached[n]) continue;
          count+=reached[n];success+=won[n]||0;pending+=unresolved[n]||0;
          deadlines.push({rolls:n,count,wins:success,unknown:pending,rate:success/count,reach:count/job.trials});
        }
        strategies.push({targets,wins:winTimes.length,unknown,rate:winTimes.length/job.trials,median:medianWinTime(winTimes),deadlines,meanRemainingHp:hpTotals.map(h=>h/job.trials)});
      }
      yield {difficulty:d,scenarios,strategies,timed};
    }
  }
  // Select the most attainable qualifying deadline for each threshold. Ignore tiny samples.
  function qualifying(strategies,target,minSamples=30) {
    return strategies.map(s=>{
      const deadline=s.deadlines.filter(x=>x.count>=minSamples&&x.rate>=target).at(-1);
      return deadline?{...deadline,targets:s.targets,strategyRate:s.rate,strategyMedian:s.median,meanRemainingHp:s.meanRemainingHp}:null;
    }).filter(Boolean).sort((a,b)=>b.reach-a.reach||b.rate-a.rate||a.rolls-b.rolls);
  }
  return {config,multipliers,meanDice,diceValue,enemyHit,random,simulate,forecast,qualifying,maxHitRoll,validHitRoll};
}
function runBossWorker(event) {
  for (const result of createBossBattle().forecast(event.data)) {
    if (result) self.postMessage(result);
  }
}
if (typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) self.onmessage=runBossWorker;
if (typeof module==='object' && module.exports) module.exports=createBossBattle();
