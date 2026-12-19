// Rank numbers are positions in the target list, before filtering each wave.
function fieldFarmOrder(rows, targets, priorities={}){
  const byTime=(a,b)=>(a.seconds??Infinity)-(b.seconds??Infinity);
  const ranked=[],auto=[],order=[];
  for(const boss of rows){
    if(!targets.includes(boss.kind))continue;
    const rank=priorities?.[boss.kind];
    if(Number.isInteger(rank)&&rank>=1&&rank<=5)ranked.push({boss,rank});
    else auto.push(boss);
  }
  auto.sort(byTime);
  ranked.sort((a,b)=>a.rank-b.rank || byTime(a.boss,b.boss));
  for(const {boss,rank} of ranked){
    while(auto.length && order.length<rank-1)order.push(auto.shift());
    order.push(boss);
  }
  return order.concat(auto);
}

// Each wave is an independent, equally likely draw of three distinct bosses.
// Use integer hundredths of a second to match fieldClearTimes.
function fieldFarm(rows, targets, seconds, reentry=null, travel=0, priorities={}) {
  const counts=Object.fromEntries(rows.map(b=>[b.kind,0]));
  if(rows.length!==5 || !targets.length || !(seconds>0))return counts;
  const order=fieldFarmOrder(rows,targets,priorities);
  const waves=[], delays=new Map();
  for(let a=0;a<3;a++)for(let b=a+1;b<4;b++)for(let c=b+1;c<5;c++){
    const selected=order.filter(boss=>boss===rows[a]||boss===rows[b]||boss===rows[c]);
    let elapsed=0;
    const kills=[];
    for(const boss of selected){
      if(boss.seconds==null)break;
      const end=elapsed+Math.round((travel+boss.seconds)*100);
      if(end>=30000)break;
      kills.push({kind:boss.kind,end});
      elapsed=end;
    }
    // If a target is still alive, wait for natural despawn. An empty draw
    // can be rerolled immediately, paying the same loading time.
    const delay=reentry!=null && kills.length===selected.length
      ? elapsed+Math.max(100,Math.round(reentry*100)) : 30000;
    delays.set(delay,(delays.get(delay)||0)+1);
    waves.push(kills);
  }
  const limit=Math.round(seconds*100);
  // Probability of a wave starting at each reachable time. Compress the
  // timeline by the common divisor of all possible start intervals.
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  const step=[...delays.keys()].reduce(gcd);
  const starts=new Float64Array(Math.ceil(limit/step));
  starts[0]=1;
  const transitions=Array.from(delays,([delay,n])=>({ticks:delay/step,prob:n/waves.length}));
  for(let i=0;i<starts.length;i++){
    const mass=starts[i];
    if(mass)for(const {ticks,prob} of transitions){
      if(i+ticks<starts.length)starts[i+ticks]+=mass*prob;
    }
    if(i)starts[i]+=starts[i-1];
  }
  // Prefix sums include the partial final wave, up to each kill's deadline.
  for(const kills of waves)for(const {kind,end} of kills)if(end<=limit){
    const last=Math.min(starts.length-1,Math.floor((limit-end)/step));
    counts[kind]+=starts[last]/waves.length;
  }
  return counts;
}

if(typeof module==='object' && module.exports)module.exports={fieldFarm,fieldFarmOrder};
