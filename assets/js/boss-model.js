// Boss HP and attack use their own stat scale.
(function(root) {
  'use strict';
  const gear = typeof module==='object' && module.exports ? require('./equipment.js') : root.moncolleGear || moncolleGear;
  const equivalents = Object.freeze({
    gomera:40, nyarowin:50, kabochild:50, doppa:50, awakenedNyarowin:60,
    charlotte:60, kyonshina:62, mikon:62, ponja:62, nyantaClaus:64, winter:68, santaW25:69,
    yamata:70, lovril:70, jk:71, ayatsuritch:72, kubinight:73, kingNidra:76, typeZero:80,
    tsukuyomi:81,
  });
  function hpByPlayers(soloHp, addedPlayerPercent) {
    const addedPlayerHp = soloHp * addedPlayerPercent / 100;
    return [0,1,2,3].map(addedPlayers => soloHp + addedPlayers * addedPlayerHp);
  }
  const difficulties = [
    {name:'初級', en:'Beginner', hp:[147000,294000,441000,588000], estimated:[false,true,false,true], voteThreshold:2874},
    {name:'中級', en:'Intermediate', hp:[390000,780000,1170000,1560000], estimated:[false,false,false,true], voteThreshold:6045},
    {name:'上級', en:'Advanced', hp:[1330000,2666650,4003300,5339950], estimated:[false,false,false,false], voteThreshold:14901},
    {name:'最高', en:'Highest', hp:hpByPlayers(4_020_000,89), estimated:[true,false,true,false], voteThreshold:36000},
  ];
  const tsukuyomiThresholds = [3210,6618,16389,36626];
  const tsukuyomiHp = [
    hpByPlayers(210_000,100),
    hpByPlayers(525_000,100),
    hpByPlayers(1_720_000,100.5),
    hpByPlayers(5_062_500,91),
  ];
  const bosses = {
    typeZero: {name:'タイプ・ゼロ', en:'Type-ZERO', difficulties, highestDamage:3700, votePlayers:3},
    tsukuyomi: {
      name:'ツクヨミ', en:'Tsukuyomi', highestDamage:3050, damageEstimated:true, votePlayers:2,
      difficulties: difficulties.map(({name,en}, index) => ({
        name, en, voteThreshold:tsukuyomiThresholds[index],
        hp: tsukuyomiHp[index],
        estimated: [false,index !== 3,true,false],
      })),
    },
  };
  const attackInterval = 2;
  const pairedRainbowNo = 72;
  const trioEquivalents = Object.freeze({nyantaClaus:78, winter:79, santaW25:80});
  function hasTrueTrio(slots) {
    return Object.keys(trioEquivalents).every(id => slots.some(slot => slot.catalogId === id));
  }
  const diceMultipliers = [1, 1.4, 1.8, 2.2, 2.6, 3];
  const bounded = (value,min,max) => Math.max(min,Math.min(max,Math.round(Number(value)||min)));
  function baseAttack(number) {
    const x = (number - 1) / 79;
    return 250 + 500*x + 1250*x**6;
  }
  function levelFactor(level) {
    const lv = bounded(level,1,150);
    return lv <= 100 ? 1 + (lv-1)/99 : lv/50;
  }
  function characterStats(entry, slot, paired, limitBreak, trioActive = false) {
    if (!entry) return {hp:0, attack:0, expected:0, paired:false};
    let number = entry.category === 'normal' ? entry.no : paired ? pairedRainbowNo : equivalents[entry.id];
    if (trioActive && Object.hasOwn(trioEquivalents, entry.id)) number = trioEquivalents[entry.id];
    if (entry.category === 'illusion') number += ({dark:1, awakened:2}[slot.mutation] || 0);
    if (!Number.isFinite(number)) return {hp:0, attack:0, expected:0, paired:false, unsupported:true};

    const form = entry.category === 'normal'
      ? ({shiny:1.25, dark:1.5, rainbow:2}[slot.mutation] || 1) : 2;
    const attackBase = baseAttack(number);
    const growth = levelFactor(slot.level);
    const mods = gear.effects(slot.gear);
    const attack = attackBase * form * growth * mods.attack;
    const hp = (8000 + 8*attackBase) * form * (0.6 + 0.4*growth) * (1 + 0.05*limitBreak) * mods.hp;
    const damageMultiplier = {yamata:1.5, kingNidra:1.15}[entry.id] || 1;
    const provisional = entry.category === 'illusion' && ['dark','awakened'].includes(slot.mutation)
      && !(entry.id === 'lovril' && slot.mutation === 'awakened');
    return {hp, attack, reduction:mods.reduction, expected:attack*damageMultiplier, paired, damageMultiplier, provisional};
  }
  function resolveParty(chars, rules) {
    const paired = rules.pairedSlots(chars);
    const trioActive = hasTrueTrio(chars.slice(0, rules.BOSS_MODEL.charactersPerPlayer));
    return chars.map((slot, i) => {
      const entry = rules.CATALOG_BY_ID[slot.catalogId];
      const breaks = rules.supportsLimitBreak(entry?.category) ? bounded(slot.limitBreak,0,10) : 0;
      return characterStats(entry,slot,paired.has(i),breaks,trioActive);
    });
  }
  function raidParty(slots, rules, team, traitsEnabled=true) {
    const trioActive = traitsEnabled && hasTrueTrio(slots);
    const pairCandidates = id => slots.flatMap((slot,i)=>slot.catalogId===id?[i]:[])
      .sort((a,b)=>{
        const score=i=>{
          const slot=slots[i], entry=rules.CATALOG_BY_ID[slot.catalogId];
          const breaks=rules.supportsLimitBreak(entry?.category) ? bounded(slot.limitBreak,0,10) : 0;
          const stats=characterStats(entry,slot,false,breaks);
          return [stats.attack,stats.hp];
        };
        const x=score(a), y=score(b);
        return y[0]-x[0] || y[1]-x[1];
      });
    const mikon=pairCandidates('mikon'), ponja=pairCandidates('ponja');
    const count=Math.min(mikon.length,ponja.length);
    const paired=new Set([...mikon.slice(0,count),...ponja.slice(0,count)]);
    return slots.map((slot,i) => {
      const entry = rules.CATALOG_BY_ID[slot.catalogId];
      const breaks = rules.supportsLimitBreak(entry?.category) ? bounded(slot.limitBreak,0,10) : 0;
      const row = characterStats(entry,slot,traitsEnabled && paired.has(i),breaks,trioActive);
      const trait = rules.CHARACTERS[entry?.character]?.trait || 'none';
      return {...row, team, slot:i, trait, trueTrio:trioActive && Object.hasOwn(trioEquivalents, entry?.id), evade:breaks*rules.BOSS_MODEL.dodgePerLimitBreak};
    });
  }
  function totals(rows) {
    // The vote screen adds the individually rounded attacks. Keep full precision for damage.
    return rows.reduce((sum,row) => ({
      attack:sum.attack + Math.round(row.attack),
      expected:sum.expected + row.expected,
      hp:sum.hp + Math.round(row.hp),
    }), {attack:0, expected:0, hp:0});
  }
  function estimate(hp, ownExpected, otherDps=0, dice=1) {
    // Other players' input is already damage per second, including their own dice.
    const damage = ownExpected*dice + otherDps*attackInterval;
    if (!(hp>0) || !(damage>0) || !Number.isFinite(hp) || !Number.isFinite(damage)) return null;
    const attacks = Math.ceil(hp/damage);
    return {attacks, seconds:attacks*attackInterval, dps:damage/attackInterval};
  }
  const raidHours=[0,5,7,16,18,20];
  function nextRaid(now=Date.now()){
    const hour=3600000, day=24*hour;
    const midnight=Math.floor((now+9*hour)/day)*day-9*hour;
    const start=midnight+(raidHours.find(h=>midnight+h*hour>now)??24)*hour;
    const boss=new Date(start+9*hour).getUTCDay()===1?'tsukuyomi':'typeZero';
    return {start,boss};
  }
  const api = {nextRaid,raidHours,equivalents, pairedRainbowNo, trioEquivalents, hasTrueTrio, difficulties, bosses, diceMultipliers, attackInterval, baseAttack, levelFactor, characterStats, resolveParty, raidParty, totals, estimate};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.moncolleBossModel=api;
})(typeof globalThis==='object' ? globalThis : this);
