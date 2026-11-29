// Boss-only rules. Do not reuse stage stat growth here.
(function(root){
  'use strict';
  const equivalents = Object.freeze({gomera:40,nyarowin:50,kabochild:50,doppa:50,awakenedNyarowin:60,charlotte:60,kyonshina:62,mikon:62,ponja:62,yamata:70,lovril:70,jk:71,ayatsuritch:72,kubinight:73,kingNidra:76,typeZero:80});
  const difficulties = [
    {name:'初級',en:'Beginner',hp:[147000,294000,441000,588000],estimated:[false,true,false,true]},
    {name:'中級',en:'Intermediate',hp:[390000,780000,1170000,1560000],estimated:[false,false,false,true]},
    {name:'上級',en:'Advanced',hp:[1330000,2666650,4003300,5339950],estimated:[false,false,true,false]},
    {name:'最高',en:'Highest',hp:[3979800,7521822,11063844,14753400],estimated:[false,false,false,false]},
  ];
  const bounded = (x,min,max) => Math.max(min,Math.min(max,Math.round(Number(x)||min)));
  function baseAttack(n){const x=(n-1)/79;return 250+500*x+1250*x**6;}
  function levelFactor(level){const l=bounded(level,1,150);return l<=100?1+(l-1)/99:l/50;}
  function resolveParty(chars,rules){
    const entries=chars.map(c=>rules.CATALOG_BY_ID[c.catalogId]);
    const m=entries.flatMap((e,i)=>e?.id==='mikon'?[i]:[]),p=entries.flatMap((e,i)=>e?.id==='ponja'?[i]:[]);
    const k=Math.min(m.length,p.length),paired=new Set([...m.slice(0,k),...p.slice(0,k)]);
    return chars.map((c,i)=>{
      const e=entries[i]; if(!e)return {hp:0,attack:0,expected:0,paired:false};
      let n=e.category==='normal'?e.no:paired.has(i)?72:equivalents[e.id];
      // Awakened Labril matches rainbow No.72 in measured Lv150 data.
      // Dark +1 and other illusion forms use the same provisional index offset.
      if(e.category==='illusion')n+=({normal:0,dark:1,awakened:2}[c.mutation]||0);
      if(!Number.isFinite(n))return {hp:0,attack:0,expected:0,unsupported:true};
      const m=e.category==='normal'?({normal:1,shiny:1.25,dark:1.5,rainbow:2}[c.mutation]||1):2;
      const f=levelFactor(c.level),b=rules.supportsLimitBreak(e.category)?bounded(c.limitBreak,0,10):0;
      const a=baseAttack(n),attack=a*m*f,hp=(8000+8*a)*m*(0.6+0.4*f)*(1+0.05*b);
      const damageMultiplier=e.id==='yamata'?1.5:e.id==='kingNidra'?1.15:1;
      return {hp,attack,expected:attack*damageMultiplier,paired:paired.has(i),damageMultiplier,provisional:e.category==='illusion'&&c.mutation!=='normal'&&!(e.id==='lovril'&&c.mutation==='awakened')};
    });
  }
  function totals(rows){return rows.reduce((acc,r)=>({attack:acc.attack+r.attack,expected:acc.expected+r.expected,hp:acc.hp+r.hp}),{attack:0,expected:0,hp:0});}
  function estimate(hp,ownExpected,otherDps=0){
    const damage=ownExpected+otherDps*2;
    if(!(hp>0)||!(damage>0)||!Number.isFinite(hp)||!Number.isFinite(damage))return null;
    const attacks=Math.ceil(hp/damage);return {attacks,seconds:attacks*2,dps:damage/2};
  }
  const api={equivalents,difficulties,baseAttack,levelFactor,resolveParty,totals,estimate};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.moncolleBossModel=api;
})(typeof globalThis==='object'?globalThis:this);
