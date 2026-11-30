// Self-contained for both a normal Worker and local file:// playback.
function createBossBattle() {
  'use strict';
  const config = Object.freeze({
    firstAlly:2, allyInterval:2, firstBoss:6, bossInterval:6, specialEvery:3,
    baseDamage:1500, difficultyFactor:1.3, specialFactor:2, rollPeriod:6,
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
  function random(seed) {
    let state = (seed>>>0) || 0x91e10da5;
    return () => {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      return (state>>>0)/4294967296;
    };
  }
  function enemyHit(index, base=config.baseDamage, growth=config.difficultyFactor) {
    return base * growth**index;
  }
  function roll(value,rng) {
    if (value==='random') return distribution[Math.floor(216*rng())];
    return value==='mean' ? meanDice : value;
  }
  function simulate(job,boss,ownDice,rng,limits=config) {
    const {units,traits,flags} = job;
    const hp = units.map(u=>u.hp), down = units.map(()=>null);
    const settings = [ownDice,...job.allyDice];
    const factors = settings.map(value=>roll(value,rng));
    let bossHp=boss.hp, nextAlly=limits.firstAlly, nextBoss=limits.firstBoss;
    let nextHeal=traits.healInterval, lastRoll=0, bossHits=0, taken=0, dodges=0;
    let remaining=units.length, time=0, outcome='unknown';
    while (remaining && bossHp>0) {
      time=Math.min(nextAlly,nextBoss,nextHeal);
      if (time>limits.cap) { time=limits.cap; break; }
      // Auras and attacks use the living roster just before the simultaneous hit.
      const jk=[false,false,false,false];
      if (flags.traits) for (let i=0;i<units.length;i++) {
        if (hp[i]>0 && units[i].trait==='jk') jk[units[i].team]=true;
      }
      if (time===nextAlly) {
        const period=Math.floor((time-limits.firstAlly)/job.rollPeriod);
        if (period!==lastRoll) {
          for (let j=0;j<factors.length;j++) factors[j]=roll(settings[j],rng);
          lastRoll=period;
        }
        let damage=job.otherDps*limits.allyInterval;
        for (let i=0;i<units.length;i++) {
          if (hp[i]<=0) continue;
          const u=units[i];
          let power=u.attack;
          if (flags.traits) {
            if (u.trait==='boss' && rng()<traits.orochiChance) power*=2;
            if (u.trait==='kingNidra' && rng()<traits.kingChance) power*=traits.kingFactor;
            if (u.trait==='lowHpAttack' && hp[i]<=u.hp*traits.lowThreshold) power*=traits.lowFactor;
          }
          damage+=power*factors[u.team];
        }
        bossHp-=damage;
        nextAlly+=limits.allyInterval;
      }
      if (time===nextBoss) {
        const special=++bossHits%limits.specialEvery===0;
        const damage=boss.damage*(special?job.specialFactor:1);
        for (let i=0;i<units.length;i++) {
          if (hp[i]<=0) continue;
          const u=units[i];
          const evade=Math.min(1,Math.max(0,u.evade+(jk[u.team]?traits.jkDodge:0)));
          if (flags.evasion && (!special||flags.specialDodge) && evade>0 && rng()<evade) {
            dodges++; continue;
          }
          taken+=Math.min(hp[i],damage);
          hp[i]=Math.max(0,hp[i]-damage);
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
    return {outcome,time,survivors:remaining,damage:boss.hp-Math.max(0,bossHp),
      taken,dodges,life:down.map(t=>t??time)};
  }
  function* forecast(job) {
    const diceOptions=[...multipliers];
    if (!diceOptions.includes(job.dice)) diceOptions.push(job.dice);
    for (let d=0;d<job.bosses.length;d++) {
      const boss=job.bosses[d], scenarios=[];
      for (const dice of diceOptions) {
        const times=[],life=job.units.map(()=>0);
        let unknown=0,draw=0,loss=0,lossDamage=0,lossTime=0,survivors=0,taken=0,dodges=0;
        for (let trial=0;trial<job.trials;trial++) {
          // Reuse the same stream across fixed multipliers to compare the same fights.
          const seed=(job.seed+Math.imul(trial+1,0x9e3779b1)+Math.imul(d+1,0x85ebca6b))>>>0;
          const r=simulate(job,boss,dice,random(seed));
          if (r.outcome==='win') times.push(r.time);
          else if (r.outcome==='loss') { loss++; lossTime+=r.time; lossDamage+=r.damage; }
          else if (r.outcome==='draw') draw++;
          else unknown++;
          survivors+=r.survivors; taken+=r.taken; dodges+=r.dodges;
          for (let i=0;i<life.length;i++) life[i]+=r.life[i];
          if ((trial+1)%32===0) yield null;
        }
        times.sort((a,b)=>a-b);
        const quantile=p=>{
          if (!times.length) return null;
          const at=(times.length-1)*p,lo=Math.floor(at);
          return times[lo]+(times[Math.ceil(at)]-times[lo])*(at-lo);
        };
        scenarios.push({dice,wins:times.length,rate:times.length/job.trials,unknown,draw,loss,
          mean:times.length?times.reduce((a,b)=>a+b,0)/times.length:null,median:quantile(.5),
          p10:quantile(.1),p90:quantile(.9),lossDamage:loss?lossDamage/loss:null,lossTime:loss?lossTime/loss:null,
          survivors:survivors/job.trials,taken:taken/job.trials,dodges:dodges/job.trials,life:life.map(s=>s/job.trials)});
      }
      yield {difficulty:d,scenarios};
    }
  }
  return {config,multipliers,meanDice,diceValue,enemyHit,random,simulate,forecast};
}
function runBossWorker(event) {
  for (const result of createBossBattle().forecast(event.data)) {
    if (result) self.postMessage(result);
  }
}
if (typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) self.onmessage=runBossWorker;
if (typeof module==='object' && module.exports) module.exports=createBossBattle();
