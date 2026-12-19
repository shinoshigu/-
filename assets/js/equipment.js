// Equipment values use integer ticks. Bell ticks are hundredths of a multiplier.
const moncolleGear = (() => {
  'use strict';
  const types = {
    arm:   { ja:'力の腕輪', en:'Power bracelet', base:5, step:2, scale:1, book:'力の書' },
    heart: { ja:'生命のお守り', en:'Life charm', base:4, step:2, scale:1, book:'生命の書' },
    shield:{ ja:'守護の盾', en:'Guardian shield', base:2, step:2, scale:1, book:'守護の書' },
    pouch: { ja:'狩人のポーチ', en:'Hunter pouch', base:10, step:4, scale:10, book:'狩猟の書' },
    bell:  { ja:'宝探しの鈴', en:'Treasure bell', base:105, step:2, scale:100, book:'宝探しの書' },
  };
  const fieldBosses = [
    // Approximate unshielded hits, inferred from the HP bars of Lv1 Gochamera.
    {kind:'heart', id:'n20', name:'ウィズロ', en:'Wizlo', hp:1800000, hit:250},
    {kind:'pouch', id:'n42', name:'オウリス', en:'Owlice', hp:2500000, hit:320},
    {kind:'arm', id:'n50', name:'マグロン', en:'Magron', hp:3200000, hit:400},
    {kind:'shield', id:'n73', name:'イーゴルン', en:'Aegorn', hp:8400000, hit:800},
    {kind:'bell', id:'n80', name:'アンブリクス', en:'Umbryx', hp:16800000, hit:1200},
  ];
  function remaining(kind, ticks) {
    const {base, step} = types[kind];
    const points = (ticks - base) / step;
    const choices = [];
    for (let n=0; n<=7; n++) if (Number.isInteger(points) && points>=0 && points<=3*n) choices.push(7-n);
    return choices;
  }
  function normalize(list) {
    const result = [];
    if (!Array.isArray(list)) return result;
    for (const raw of list) {
      const kind = raw?.kind;
      if (typeof kind !== 'string' || !Object.hasOwn(types, kind) || result.some(g=>g.kind===kind)) continue;
      const {base, step} = types[kind];
      const ticks = raw.ticks ?? base;
      if (!Number.isInteger(ticks) || (ticks-base)%step) continue;
      const options = remaining(kind,ticks);
      if (!options.length) continue;
      const left = options.includes(raw.left) ? raw.left : options.length===1 ? options[0] : null;
      result.push({kind,ticks,left});
      if (result.length===3) break;
    }
    return result;
  }
  function effects(list) {
    const stats = {attack:1, hp:1, reduction:0, food:0, drop:1};
    for (const {kind,ticks} of normalize(list)) {
      if (kind==='arm') stats.attack=(100+ticks)/100;
      if (kind==='heart') stats.hp=(100+ticks)/100;
      if (kind==='shield') stats.reduction=ticks/100;
      if (kind==='pouch') stats.food=ticks/10;
      if (kind==='bell') stats.drop=ticks/100;
    }
    return stats;
  }
  // Independent kills with at most one drop of a given kind per kill.
  // Start at the binomial mode to avoid underflow for long runs.
  function atLeast(n,goal,p){
    if(goal<=0)return 1;
    if(goal>n || p<=0)return 0;
    if(p>=1)return 1;
    if(goal===1)return -Math.expm1(n*Math.log1p(-p));
    const mode=Math.floor((n+1)*p);
    let total=1, tail=mode>=goal?1:0, weight=1;
    for(let k=mode;k>0;k--){
      weight*=k*(1-p)/((n-k+1)*p);
      if(!weight)break;
      total+=weight;
      if(k-1>=goal)tail+=weight;
    }
    weight=1;
    for(let k=mode;k<n;k++){
      weight*=(n-k)*p/((k+1)*(1-p));
      if(!weight)break;
      total+=weight;
      if(k+1>=goal)tail+=weight;
    }
    return tail/total;
  }
  function killsForGoal(goal, rate, confidence=.9, cap=9999) {
    if(atLeast(cap,goal,rate)<confidence)return null;
    let lo=goal, hi=cap;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(atLeast(mid,goal,rate)>=confidence)hi=mid;
      else lo=mid+1;
    }
    return lo;
  }
  // Book grades are mutually exclusive. Gear is rolled separately.
  function lootAverages(kills, goal, rate) {
    return {amount:kills*rate, required:goal/rate};
  }
  function field(party, kills, goal=1) {
    const buffs=party.map(c=>effects(c.gear));
    const food=Math.max(0,...buffs.map(b=>b.food));
    const drop=Math.max(1,...buffs.map(b=>b.drop));
    const rates=[.125,.30,.20,.05].map(base=>Math.min(1,base*drop));
    const bookRate=Math.min(1,.55*drop);
    return {food,drop,rates,chances:rates.map(rate=>atLeast(kills,goal,rate)),extra:food*kills,
      bookRate,bookChance:atLeast(kills,goal,bookRate)};
  }
  const combatKinds=['arm','heart','shield'];
  function combat(list){
    if(!Array.isArray(list))return [];
    return normalize(list.filter(g=>combatKinds.includes(g?.kind))).map(({kind,ticks})=>({kind,ticks}));
  }
  // Every attempt costs a slot. Success adds 1, 2 or 3 steps respectively.
  function plan(item, counts, target){
    const g=normalize([item])[0];
    if(g?.left==null || !Array.isArray(counts) || counts.length!==3 ||
       !counts.every(n=>Number.isInteger(n)&&n>=0))return null;
    const total=counts.reduce((sum,n)=>sum+n,0);
    if(total>g.left)return null;
    const step=types[g.kind].step;
    let mass=new Map([[g.ticks,1]]);
    counts.forEach((count,i)=>{
      const p=[1,.6,.2][i];
      for(let j=0;j<count;j++){
        const next=new Map();
        for(const [v,prob] of mass){
          const hit=v+step*(i+1);
          if(p<1)next.set(v,(next.get(v)||0)+prob*(1-p));
          next.set(hit,(next.get(hit)||0)+prob*p);
        }
        mass=next;
      }
    });
    const outcomes=[...mass].sort((a,b)=>a[0]-b[0]);
    let expected=0, reach=0;
    for(const [v,p] of outcomes){expected+=v*p;if(target==null || v>=target)reach+=p;}
    return {counts,remaining:g.left-total,expected,reach:Math.min(1,reach),
      maximum:outcomes.at(-1)[0],minimum:outcomes[0][0],outcomes};
  }
  function best(item,target=null,stock=[7,7,7]){
    const g=normalize([item])[0];
    if(g?.left==null)return null;
    if(!Array.isArray(stock) || stock.length!==3 || !stock.every(n=>Number.isInteger(n)&&n>=0))return null;
    const total=Math.min(g.left,stock[0]+stock[1]+stock[2]);
    let winner=null;
    for(let a=0;a<=Math.min(total,stock[0]);a++)for(let b=0;b<=Math.min(total-a,stock[1]);b++){
      const c=total-a-b;
      if(c>stock[2])continue;
      const option=plan(g,[a,b,c],target);
      if(!winner || option.reach>winner.reach+1e-12 ||
        (Math.abs(option.reach-winner.reach)<1e-12 && option.expected>winner.expected+1e-10))winner=option;
    }
    return winner;
  }
  // Only unattached copies are in the shared pool. Fixed gear stays on the monster.
  // Expand legacy stacks but keep individual copies in their original order.
  // Sorting and grouping by strength belongs only to recommendation scoring.
  function inventoryCopies(rows,includeLoot=false){
    const copies=[];
    if(!Array.isArray(rows))return copies;
    const totals=new Map();
    for(const row of rows){
      if(!Number.isInteger(row?.qty) || row.qty<1)continue;
      const [item]=includeLoot?normalize([row]):combat([row]);
      if(!item)continue;
      const {kind,ticks}=item;
      // Older inventories allowed 999 copies of each of 22 distinct values.
      const used=totals.get(kind)||0;
      const count=Math.min(row.qty,999,22*999-used);
      for(let i=0;i<count;i++)copies.push({kind,ticks,qty:1});
      totals.set(kind,used+count);
    }
    return copies;
  }
  function inventory(rows,includeLoot=false){
    const grouped=new Map();
    if(!Array.isArray(rows))return [];
    for(const row of rows){
      const [g]=includeLoot?normalize([row]):combat([row]);
      if(!g || !Number.isInteger(row.qty) || row.qty<1)continue;
      const key=g.kind+'-'+g.ticks;
      grouped.set(key,{kind:g.kind,ticks:g.ticks,qty:Math.min(999,(grouped.get(key)?.qty||0)+row.qty)});
    }
    const order=includeLoot?Object.keys(types):combatKinds;
    return Array.from(grouped.values()).sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||b.ticks-a.ticks);
  }
  function allocate(items,spares,units,damage){
    if(!spares?.length)return items;
    const sets=items.map(item=>combat(item.gear));
    const available=inventory(spares);
    const eligible=units.map((u,i)=>i).filter(i=>units[i].hp>0 && damage(units[i])>0);
    const effectiveHp=i=>{
      const current=effects(sets[i]);
      return units[i].hp/effects(items[i].gear).hp*current.hp/(1-current.reduction);
    };
    for(const kind of combatKinds){
      const copies=available.filter(g=>g.kind===kind).flatMap(g=>Array(Math.min(items.length,g.qty)).fill(g.ticks));
      const slots=eligible.filter(i=>!sets[i].some(g=>g.kind===kind));
      slots.sort((a,b)=>kind==='arm'?damage(units[b])-damage(units[a]):effectiveHp(a)-effectiveHp(b));
      slots.slice(0,copies.length).forEach((i,j)=>sets[i].push({kind,ticks:copies[j]}));
    }
    return items.map((item,i)=>sets[i].length?{...item,gear:sets[i]}:item);
  }
  return {types,remaining,normalize,effects,field,lootAverages,fieldBosses,killsForGoal,atLeast,plan,best,combat,combatKinds,inventoryCopies,inventory,allocate};
})();
if (typeof module==='object' && module.exports) module.exports=moncolleGear;
