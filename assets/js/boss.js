(async function(){
  'use strict';
  const $=id=>document.getElementById(id), t=moncolleLocale.t, M=moncolleBossModel;
  const storage='boss-calculator-v19', en=()=>moncolleLocale.language==='en', tr=(ja,english)=>en()?english:ja;
  const fmt=n=>Math.round(n).toLocaleString(en()?'en-US':'ja-JP');
  const bounded=(x,min,max)=>Math.max(min,Math.min(max,Math.round(Number(x)||min)));
  const positive=x=>Number.isFinite(Number(x))&&Number(x)>0?Number(x):0;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const blank=()=>({category:'normal',catalogId:'',mutation:'normal',level:1,limitBreak:0});
  const B=createBossBattle(), defaults=B.config, openCards=new Set(), openStrategies=new Set();
  let rules,state,activeTeam=0,currentJob,jobKey='',reports=[],strategies=[],timer,worker,workerUrl='';
  function label(e){return rules.catalogLabel(e,moncolleLocale.language);}
  function normalize(c){
    const e=rules.CATALOG_BY_ID[c?.catalogId||c?.id], saved=rules.savedCategory(c);
    const category=Object.hasOwn(rules.CATEGORY_LABELS,saved)?saved:'normal';
    return {category,catalogId:e?.id||'',mutation:Object.hasOwn(rules.MUTATIONS[category]||{},c?.mutation)?c.mutation:'normal',level:bounded(c?.level,1,150),limitBreak:rules.supportsLimitBreak(category)?bounded(c?.limitBreak,0,10):0};
  }
  function save(){try{localStorage.setItem(storage,JSON.stringify(state));}catch{}}
  function options(obj,current){return Object.entries(obj).map(([key,name])=>`<option value="${esc(key)}" ${key===current?'selected':''}>${esc(t(name))}</option>`).join('');}
  const closeCatalog = initializeCatalogPicker($('chars'), cat => rules.catalogEntries(cat), label,
    i => teamSlots(activeTeam)[i], (i,entry) => {
      teamSlots(activeTeam)[i].catalogId = entry.id;
      update();
    });
  function renderRows(){
    closeCatalog();
    drawTabs();
    $('chars').innerHTML=teamSlots(activeTeam).map((c,i)=>{
      const e=rules.CATALOG_BY_ID[c.catalogId],mut=rules.MUTATIONS[c.category],limit=rules.supportsLimitBreak(c.category);
      return `<div class="char"><span class="name">${esc(t('キャラ{0}',i+1))}</span><select data-i="${i}" data-k="category" aria-label="${esc(t('キャラ{0}のカテゴリ',i+1))}">${options(rules.CATEGORY_LABELS,c.category)}</select><span class="catalog-picker"><input type="search" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-haspopup="listbox" value="${esc(e?label(e):'')}" placeholder="${esc(t('名前・No.で検索'))}" data-i="${i}" data-role="catalog" aria-label="${esc(t('キャラ{0}のキャラ名',i+1))}"></span>${mut?`<select data-i="${i}" data-k="mutation" aria-label="${esc(t('キャラ{0}の変異',i+1))}">${options(Object.fromEntries(Object.entries(mut).map(([k,v])=>[k,v[0]])),c.mutation)}</select>`:'<span></span>'}<div class="growth-fields ${limit?'':'single'}"><label class="char-number"><span>Lv</span><input type="number" data-i="${i}" data-k="level" min="1" max="150" step="1" value="${c.level}" aria-label="${esc(t('キャラ{0}のレベル',i+1))}"></label>${limit?`<label class="char-number"><span>${esc(t('凸'))}</span><input type="number" data-i="${i}" data-k="limitBreak" min="0" max="10" step="1" value="${c.limitBreak}" aria-label="${esc(t('キャラ{0}の凸数',i+1))}"></label>`:''}</div><div class="derived" id="derived${i}"></div></div>`;
    }).join('');
  }
  function hpKey(i){return `${state.players}:${i}`;}
  function hpValue(i){return state.overrides[hpKey(i)]||M.difficulties[i].hp[state.players-1];}
  function title(d){return en()?d.en:d.name;}
  function renderHp(){
    $('hp-fields').innerHTML=M.difficulties.map((d,i)=>`<div class="field"><label for="boss-hp-${i}">${esc(title(d))} HP</label><input id="boss-hp-${i}" data-hp="${i}" type="number" min="1" step="1" value="${hpValue(i)}"></div>`).join('');
  }
  function duration(s){const h=Math.floor(s/3600),m=Math.floor(s%3600/60),v=s%60;return en()?`${h?h+'h ':''}${m?m+'m ':''}${v}s`:`${h?h+'時間 ':''}${m?m+'分 ':''}${v}秒`;}
  function renderCharacter(slot, row, index, hasJK) {
    const el = $('derived'+index);
    const entry = rules.CATALOG_BY_ID[slot.catalogId];
    if (!entry || row.unsupported) {
      el.textContent = entry ? tr('ボス基礎値未登録','Boss stats unavailable') : tr('未選択','Not selected');
      return;
    }
    const bag = rules.attackAtLevel(entry,slot.mutation,slot.level,slot.limitBreak,row.paired);
    const lines = [
      tr('バッグ攻撃力','Bag ATK') + ' ' + rules.formatStat(bag,'bag'),
      tr('ボス攻撃力','Boss ATK') + ' ' + fmt(row.attack),
      tr('ボスHP','Boss HP') + ' ' + fmt(row.hp),
      tr('開幕回避率','Initial evasion') + ' ' + chance(state.flags.evasion ? row.evade+(hasJK?rules.CHARACTERS.jk.teamDodge:0) : 0),
    ];
    if (row.paired) lines.push(tr('真の力','True power'));
    else if (entry.character !== 'none') lines.push(t(rules.CHARACTERS[entry.character].label));
    el.replaceChildren(...lines.map(line => {
      const part = document.createElement('div');
      part.textContent = line;
      return part;
    }));
    if (row.provisional) {
      const warn = document.createElement('span');
      warn.className = 'boss-page-warning';
      warn.textContent = tr('変異補正は暫定','Variant estimate');
      el.append(warn);
    }
  }
function teamSlots(index) {return index===0 ? state.chars : state.allies[index-1];}

function teamName(index) {return index===0 ? tr('自分','You') : tr('味方','Ally')+' '+index;}

function drawTabs() {
  $('team-tabs').innerHTML=Array.from({length:state.players},(_,i)=>
    `<button type="button" data-team="${i}" aria-pressed="${i===activeTeam}">${esc(teamName(i))}</button>`).join('');
  $('dice-label').textContent=teamName(activeTeam)+tr('の出目倍率',' · dice multiplier');
  $('dice').value=activeTeam===0?state.dice:state.allyDice[activeTeam-1];
  $('team-note').textContent=state.players===1?'':tr('味方の名前を選んで3体まで入力できます。空欄の参加者はボスHPの人数に数え、火力は0として扱います。','Select an ally above to enter up to three monsters. Empty parties count toward boss HP and deal zero damage.');
}

function startingDice(value) {return typeof value==='number'?value:B.meanDice;}

function readDice(value) {return ['random','mean','hold'].includes(value)?value:B.multipliers.includes(Number(value))?Number(value):'random';}

function buildJob(parties,other) {
  const traits=rules.CHARACTERS;
  return {units:parties.flat().filter(u=>u.hp>0 && u.attack>0),
    bosses:M.difficulties.map((_,i)=>({hp:hpValue(i),damage:B.enemyHit(i,state.highestDamage,state.stepDown)})),
    traits:{healInterval:traits.lovril.interval,healFraction:traits.lovril.bossHeal,jkDodge:traits.jk.teamDodge,
      orochiChance:.5,kingChance:traits.kingNidra.chance,kingFactor:traits.kingNidra.damage,
      lowThreshold:traits.typeZero.hpThreshold,lowFactor:traits.typeZero.damage},
    otherDps:other,dice:state.dice,allyDice:state.allyDice.slice(0,state.players-1),
    flags:{...state.flags},seed:state.seed,trials:state.trials,rollPeriod:state.rollPeriod,specialFactor:state.specialFactor};
}

function chance(rate) {return (100*rate).toLocaleString(en()?'en-US':'ja-JP',{maximumFractionDigits:2})+'%';}

function multiple(value) {return '×'+value.toFixed(1);}

function fixedResult(results) {return results.filter(row=>B.multipliers.includes(row.dice));}

function meets(row) {return row.wins*100>=state.target*currentJob.trials;}

function couldMeet(row) {return (row.wins+row.unknown+row.draw)*100>=state.target*currentJob.trials;}
function renderForecast() {
  const selected=reports.map(rows=>rows?.find(row=>row.dice===state.dice));
  const partial=reports.filter(Boolean).length;
  const best=selected.reduce((found,row,index)=>row && meets(row)?index:found,-1);
  const target=state.target+'%';
  $('results').setAttribute('aria-busy',String(currentJob.units.length>0 && partial<4));
  if (!currentJob.units.length) {
    $('recommend').textContent=tr('キャラを1体選ぶと、4難易度を比較できます。','Select a monster to compare all four difficulties.');
  } else if (partial<4) {
    $('recommend').textContent=tr(`4難易度を計算中（${partial}/4）`,`Simulating difficulties (${partial}/4)`);
  } else {
    $('recommend').textContent=best<0
      ?(selected.some(couldMeet)
        ?tr(`未判定の試行があり、勝率${target}に届く難易度は特定できません。`,`Unresolved trials prevent a recommendation at ${target}.`)
        :tr(`現在の出目で勝率${target}に達した難易度はありません。`,`No difficulty reached ${target} at the selected dice setting.`))
      :tr(`現在の出目で勝率${target}を満たす最高難易度は「${title(M.difficulties[best])}」です。`,
          `Highest difficulty meeting ${target} with these dice: ${title(M.difficulties[best])}.`);
  }
  $('results').innerHTML=M.difficulties.map((d,i)=>{
    const row=selected[i], enemy=currentJob.bosses[i];
    const source=state.overrides[hpKey(i)]?tr('手動','Custom'):d.estimated[state.players-1]?tr('推定','Estimated'):tr('実測','Measured');
    const data=`<div class="small">HP ${fmt(enemy.hp)}（${source}） · ${tr('通常','Hit')} ${enemy.damage.toLocaleString()} / SP ${(enemy.damage*state.specialFactor).toLocaleString()}</div>`;
    if (!row) return `<article class="stat"><h3>${title(d)}</h3><div class="value">—</div>${data}</article>`;
    const fixed=fixedResult(reports[i]);
    const required=fixed.find(meets);
    const uncertain=fixed.some(r=>(!required||r.dice<required.dice) && couldMeet(r));
    const time=row.median==null?tr('成功試行なし','No successful trials'):duration(Math.round(row.median));
    const needed=uncertain
      ? (required?tr(`${multiple(required.dice)}で到達・下限未確定`,`Met at ${multiple(required.dice)}; minimum unresolved`):tr('未判定','Unresolved'))
      : required?multiple(required.dice):tr('目標未達','Target not reached');
    const plans=strategies[i]||[];
    const bestPlan=plans.slice().sort((a,b)=>b.rate-a.rate||a.threshold-b.threshold)[0];
    const eligible=B.qualifying(plans,state.target/100,30);
    const plan=eligible[0];
    const missing=row.unknown+row.draw;
    const rateText=missing ? tr(`勝利 ${chance(row.rate)}・未判定 ${chance(missing/currentJob.trials)}`,
      `Wins ${chance(row.rate)} · unresolved ${chance(missing/currentJob.trials)}`) : chance(row.rate);
    const detail=(label,value)=>`<div class="small">${esc(label)}　${esc(value)}</div>`;
    const curve=fixedResult(reports[i]).map(r=>`<tr><td>${multiple(r.dice)}</td><td>${chance(r.rate)}</td><td>${r.median==null?'—':duration(Math.round(r.median))}</td></tr>`).join('');
    const strategyHtml=bestPlan?`<div class="dice-strategy">
      ${plan?`<strong class="dice-condition">${tr(`${plan.rolls}回目までに${multiple(plan.threshold)}以上`,`At least ${multiple(plan.threshold)} by roll ${plan.rolls}`)}</strong>
        <div class="dice-condition-win">${tr('条件達成時の勝率','Win chance if met')} <strong>${chance(plan.rate)}</strong></div>`:
        `<strong class="dice-condition">${tr('目標勝率に届く出目条件なし','No dice condition meets the target')}</strong>`}
      <details class="dice-strategy-detail" data-strategy-detail="${i}" ${openStrategies.has(i)?'open':''}>
        <summary>${tr('詳しい勝率・計算条件','More details')}</summary>
        ${detail(tr('初回自動抽選からの勝率（最良の比較戦略）','Win chance from initial roll (best tested policy)'),chance(bestPlan.rate))}
        ${detail(tr('推奨維持倍率','Recommended hold threshold'),multiple(bestPlan.threshold)+tr('以上',' or higher'))}
        ${detail(tr('初回抽選のまま維持した勝率','Win chance without rerolls'),chance(reports[i].find(r=>r.dice==='hold').rate))}
        ${plan?`${detail(tr('条件達成率','Chance to meet condition'),chance(plan.reach))}
          ${detail(tr('この戦略の開幕からの勝率','Overall win chance for this policy'),chance(plan.strategyRate))}
          ${detail(tr('期限・サンプル数','Deadline / samples'),duration((plan.rolls-1)*currentJob.rollPeriod)+' / '+plan.count)}`:
          `<div class="small">${tr('試行範囲内で目標を満たす条件が見つかりませんでした。','No qualifying condition in sampled trials.')}</div>`}
        <div class="small">${tr('各条件は達成後に倍率を維持する戦略です。','Each policy keeps its multiplier after reaching the threshold.')}</div>
      </details>
      </div>`:'';
    const conditions=eligible.map(r=>`<tr><td>${multiple(r.threshold)}</td><td>${r.rolls}</td><td>${chance(r.rate)}</td><td>${chance(r.reach)}</td><td>${r.count}</td></tr>`).join('');
    return `<article class="stat"><h3>${title(d)}</h3><div class="small">${tr('現在の出目での勝率','Clear chance at selected dice')}</div>
      <div class="value${missing?' smaller':''}">${esc(rateText)}</div>
      ${detail(tr(`必要倍率（勝率${target}）`,`Required dice (${target})`),needed)}
      <div class="small">${tr('討伐時間の中央値','Median clear time')}　<strong id="time${i}">${time}</strong></div>
      ${missing?detail(tr('未判定（相打ち含む）','Unresolved (including ties)'),`${missing} / ${currentJob.trials}`):''}
      ${strategyHtml}${data}<details class="forecast-detail" data-detail="${i}" ${openCards.has(i)?'open':''}><summary>${tr('倍率別の勝率と戦闘内訳','Dice comparison and battle details')}</summary>
      <table><thead><tr><th>${tr('出目','Dice')}</th><th>${tr('勝率','Wins')}</th><th>${tr('討伐中央値','Median clear')}</th></tr></thead><tbody>${curve}</tbody></table>
      ${conditions?`<h4>${tr('目標勝率を満たす条件（倍率別）','Qualifying conditions by threshold')}</h4><table><thead><tr><th>${tr('倍率以上','At least')}</th><th>${tr('何回目まで','By roll')}</th><th>${tr('条件付き勝率','Cond. wins')}</th><th>${tr('達成率','Reach')}</th><th>${tr('件数','N')}</th></tr></thead><tbody>${conditions}</tbody></table>`:''}
      ${detail(tr('勝利試行','Successful runs'),`${row.wins} / ${currentJob.trials}`)}
      ${row.mean==null?'':detail(tr('成功時の平均 / 中央80%の範囲','Mean clear / middle 80%'),`${duration(Math.round(row.mean))} / ${duration(Math.round(row.p10))}–${duration(Math.round(row.p90))}`)}
      ${detail(tr('終了時の平均生存数','Mean survivors at end'),row.survivors.toFixed(1))}
      ${detail(tr('平均被ダメージ / 平均回避回数','Mean HP lost / dodges'),`${fmt(row.taken)} / ${row.dodges.toFixed(1)}`)}
      ${row.loss?detail(tr('全滅時の平均経過時間 / 平均与ダメージ','Mean time to wipe / damage dealt'),`${duration(Math.round(row.lossTime))} / ${fmt(row.lossDamage)}`):''}
      ${detail(tr('平均生存時間（戦闘終了まで）','Mean active time until battle ends'),currentJob.units.map((u,k)=>{
        const entry=rules.CATALOG_BY_ID[teamSlots(u.team)[u.slot].catalogId];
        return `${teamName(u.team)} ${label(entry)} ${duration(Math.round(row.life[k]))}`;
      }).join(' / '))}</details></article>`;
  }).join('');
}

function cancelWork() {
  clearTimeout(timer);
  if (worker) {worker.terminate();worker=null;}
  if (workerUrl) {URL.revokeObjectURL(workerUrl);workerUrl='';}
}

function startForecast(job,key) {
  const accept=part=>{
    if (key!==jobKey || !part) return;
    reports[part.difficulty]=part.scenarios;strategies[part.difficulty]=part.strategies;
    renderForecast();
    if (reports.every(Boolean)) cancelWork();
  };
  const fallback=()=>{
    if (key!==jobKey) return;
    cancelWork();
    const iterator=B.forecast(job);
    function step() {
      if (key!==jobKey) return;
      const until=performance.now()+12;
      do {
        const part=iterator.next();
        if (part.done) return;
        if (part.value) accept(part.value);
      } while (performance.now()<until);
      timer=setTimeout(step,0);
    }
    step();
  };
  try {
    let url='../assets/js/boss-battle.js?v=19.6.9';
    if (location.protocol==='file:') {
      workerUrl=URL.createObjectURL(new Blob([createBossBattle.toString(),'\n',runBossWorker.toString(),'\nself.onmessage=runBossWorker;'],{type:'text/javascript'}));
      url=workerUrl;
    }
    worker=new Worker(url);
    worker.onmessage=event=>accept(event.data);
    worker.onerror=event=>{event.preventDefault();fallback();};
    worker.postMessage(job);
  } catch {fallback();}
}

function update() {
  const parties=Array.from({length:state.players},(_,i)=>M.raidParty(teamSlots(i),rules,i,state.flags.traits));
  const own=M.totals(parties[0]), all=M.totals(parties.flat());
  const knownEmpty=parties.slice(1).some(rows=>rows.every(row=>!row.attack));
  $('other').disabled=!knownEmpty;
  const other=knownEmpty?state.other:0;
  const active=parties[activeTeam], hasJK=active.some(row=>row.trait==='jk')&&state.flags.traits;
  active.forEach((row,i)=>renderCharacter(teamSlots(activeTeam)[i],row,i,hasJK));
  const ticketBonus = $('ticket-bonus');
  const ticketTrait = rules.CHARACTERS.nyantaClaus;
  ticketBonus.hidden = !(state.flags.traits && active.some(row => row.trait === ticketTrait.trait));
  ticketBonus.textContent = ticketBonus.hidden ? '' :
    t('ボス戦勝利時のチケット入手率　金×{0}・虹×{1}（重複不可）',ticketTrait.goldTicketRate,ticketTrait.rainbowTicketRate);
  $('attack').textContent=fmt(own.attack);
  const expected=parties.map(rows=>rows.reduce((sum,u)=>sum+(state.flags.traits?u.expected:u.attack),0)/M.attackInterval);
  $('dps').textContent=(expected[0]*startingDice(state.dice)).toLocaleString(en()?'en-US':'ja-JP',{maximumFractionDigits:1});
  $('hp').textContent=fmt(all.hp);
  const base=parties.flat().reduce((sum,u)=>sum+u.attack,0)/M.attackInterval;
  const raidDps=expected.reduce((sum,n,i)=>sum+n*startingDice(i?state.allyDice[i-1]:state.dice),0)+other;
  $('raid-stats').textContent=tr(`入力編成の基礎DPS ${fmt(base)} ／ 特性込み ${fmt(expected.reduce((a,b)=>a+b,0))} ／ 出目・追加火力込み ${fmt(raidDps)}`,
    `Base raid DPS ${fmt(base)} / with traits ${fmt(expected.reduce((a,b)=>a+b,0))} / including dice and extra DPS ${fmt(raidDps)}`);
  $('vote-guide').hidden=state.players!==3||!own.attack;
  const vote=M.difficulties.filter(d=>own.attack>=d.voteThreshold).at(-1);
  $('vote-guide').textContent=vote?tr(`3人時の投票画面で満たす推奨DPSは「${vote.name}」（${fmt(vote.voteThreshold)}）までです。`,`Three-player voting reference: up to ${vote.en} (${fmt(vote.voteThreshold)}).`):tr('3人時の初級推奨DPSは2,874です。','Beginner voting reference with three players: 2,874.');
  const job=buildJob(parties,other);
  const key=JSON.stringify(job);
  if (jobKey!==key) {
    cancelWork();jobKey=key;currentJob=job;reports=Array(4).fill(null);strategies=Array(4).fill(null);
    if (job.units.length) timer=setTimeout(()=>startForecast(job,key),100);
  }
  renderForecast();save();
}
  function localize(){for(const el of document.querySelectorAll('[data-en]')){el.dataset.ja??=el.textContent;el.textContent=en()?el.dataset.en:el.dataset.ja;}renderRows();renderHp();update();}
  function match(c,query){const q=query.trim().toLowerCase();if(!q)return null;return rules.catalogEntries(c.category).find(e=>[label(e),e.name,e.nameEn,e.id,e.no==null?'':String(e.no),e.no==null?'':`no.${e.no}`].some(v=>v&&String(v).toLowerCase()===q));}
  function catalogInput(el,commit){const c=teamSlots(activeTeam)[+el.dataset.i],e=match(c,el.value);c.catalogId=e?.id||'';if(commit&&e)el.value=label(e);update();}
  try{
    let data;if(location.protocol==='file:'){await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='../assets/data/characters.local.js';s.onload=resolve;s.onerror=()=>reject(Error('characters.local.js'));document.head.append(s);});data=window.moncolleLocalCatalog;}else{const r=await fetch('../assets/data/characters.json',{cache:'no-cache'});if(!r.ok)throw Error('characters.json HTTP '+r.status);data=await r.json();}
    rules=createMoncolleCharacters(data);state={settingsVersion:3,chars:Array.from({length:3},blank),players:1,other:0,dice:'random',overrides:{},
      allies:Array.from({length:3},()=>Array.from({length:3},blank)),allyDice:Array(3).fill('random'),
      target:defaults.target,trials:defaults.trials,seed:defaults.seed,highestDamage:defaults.highestDamage,
      stepDown:defaults.stepDown,specialFactor:defaults.specialFactor,rollPeriod:defaults.rollPeriod,
      flags:{evasion:true,specialDodge:true,death:true,heal:true,traits:true}};
    try {
      const old = JSON.parse(localStorage.getItem(storage)||'null');
      if (old) {
        if (Array.isArray(old.chars) && old.chars.length===3) state.chars=old.chars.map(normalize);
        state.players=bounded(old.players,1,4);
        state.other=positive(old.other);
        const legacy=old.settingsVersion == null;
        state.dice=legacy && old.dice==='hold' ? 'random' : readDice(old.dice);
        for (let i=0;i<3;i++) {
          if (Array.isArray(old.allies?.[i]) && old.allies[i].length===3) state.allies[i]=old.allies[i].map(normalize);
          const savedDice=readDice(old.allyDice?.[i]);
          state.allyDice[i]=legacy && savedDice===1 ? 'random' : savedDice;
        }
        if (Number.isInteger(old.target)&&old.target>=1&&old.target<=100) state.target=old.target;
        if ([100,500,1000,3000].includes(old.trials)) state.trials=old.trials;
        if (Number.isInteger(old.seed)) state.seed=bounded(old.seed,0,4294967295);
        if (positive(old.specialFactor)) state.specialFactor=positive(old.specialFactor);
        if (legacy) {
          const base=positive(old.baseDamage)||1500, growth=positive(old.growth)||1.3;
          if (base!==1500 || growth!==1.3) {
            state.highestDamage=base*growth**3;
            state.stepDown=1/growth;
          }
        } else {
          state.highestDamage=positive(old.highestDamage)||defaults.highestDamage;
          if (old.settingsVersion===2 && positive(old.growth)) state.stepDown=1/Number(old.growth);
          else state.stepDown=positive(old.stepDown)||defaults.stepDown;
        }
        // v19.6.1 stored an obsolete 6-second reroll period; use the verified 10 seconds.
        state.rollPeriod=defaults.rollPeriod;
        for (const k of Object.keys(state.flags)) if (typeof old.flags?.[k]==='boolean') state.flags[k]=old.flags[k];
        for (const [k,v] of Object.entries(old.overrides||{})) {
          if (/^[1-4]:[0-3]$/.test(k) && positive(v)) state.overrides[k]=positive(v);
        }
      }
    } catch {}
    $('players').value=state.players;$('other').value=state.other;$('dice').value=state.dice;
    $('dice').addEventListener('change',()=>{
      const value=readDice($('dice').value);
      if (activeTeam) state.allyDice[activeTeam-1]=value; else state.dice=value;
      update();
    });
    $('team-tabs').addEventListener('click',ev=>{
      const button=ev.target.closest('[data-team]'); if (!button) return;
      activeTeam=Number(button.dataset.team); renderRows(); update();
    });
    $('results').addEventListener('click',ev=>{
      const detail=ev.target.closest('summary')?.parentElement; if (!detail) return;
      const isStrategy=detail.dataset.strategyDetail!==undefined;
      const raw=isStrategy?detail.dataset.strategyDetail:detail.dataset.detail;
      if (raw===undefined) return;
      const index=Number(raw), opened=isStrategy?openStrategies:openCards;
      if (detail.open) opened.delete(index); else opened.add(index);
    });
    for (const k of ['target','trials','seed','highestDamage','stepDown','specialFactor']) {
      const input=$(k); input.value=state[k];
      input.addEventListener('change',()=>{
        const value=input.valueAsNumber;
        if (k==='stepDown' && input.value==='' && !input.validity.badInput) state.stepDown=defaults.stepDown;
        else if (input.checkValidity() && Number.isFinite(value) && (k!=='stepDown'||value>0)) state[k]=value;
        input.value=state[k]; update();
      });
    }
    for (const k of Object.keys(state.flags)) {
      $(k).checked=state.flags[k];
      $(k).addEventListener('change',()=>{state.flags[k]=$(k).checked;update();});
    }
    $('chars').addEventListener('input',ev=>{const el=ev.target;if(el.dataset.role==='catalog'){catalogInput(el,false);return;}if(el.dataset.k==='level'||el.dataset.k==='limitBreak'){if(el.value==='')return;teamSlots(activeTeam)[+el.dataset.i][el.dataset.k]=bounded(el.value,el.dataset.k==='level'?1:0,el.dataset.k==='level'?150:10);update();}});
    $('chars').addEventListener('change',ev=>{const el=ev.target,i=+el.dataset.i,c=teamSlots(activeTeam)[i];if(!c)return;if(el.dataset.role==='catalog'){catalogInput(el,true);return;}switch(el.dataset.k){case 'category':teamSlots(activeTeam)[i]=normalize({...blank(),category:el.value,level:c.level});renderRows();break;case 'mutation':c.mutation=el.value;break;case 'level':case 'limitBreak':c[el.dataset.k]=bounded(el.value,el.dataset.k==='level'?1:0,el.dataset.k==='level'?150:10);el.value=c[el.dataset.k];break;}update();});
    $('chars').addEventListener('wheel',ev=>{
      const el=ev.target;
      if (document.activeElement!==el || el.dataset.k!=='mutation' || !ev.deltaY || ev.ctrlKey) return;
      ev.preventDefault();
      el.selectedIndex=Math.max(0,Math.min(el.options.length-1,el.selectedIndex+Math.sign(ev.deltaY)));
      teamSlots(activeTeam)[+el.dataset.i].mutation=el.value;
      update();
    },{passive:false});
    $('players').addEventListener('change',()=>{state.players=bounded($('players').value,1,4);activeTeam=Math.min(activeTeam,state.players-1);renderRows();renderHp();update();});
    $('other').addEventListener('input',()=>{state.other=positive($('other').value);update();});
    $('hp-fields').addEventListener('input',ev=>{if(ev.target.dataset.hp==null)return;const v=positive(ev.target.value);if(v){state.overrides[hpKey(+ev.target.dataset.hp)]=v;update();}});
    $('hp-fields').addEventListener('change',ev=>{if(ev.target.dataset.hp!=null)ev.target.value=hpValue(+ev.target.dataset.hp);});
    $('reset-hp').addEventListener('click',()=>{for(let i=0;i<4;i++)delete state.overrides[hpKey(i)];renderHp();update();});
    window.addEventListener('moncolle-language',localize);localize();$('startup-status').hidden=true;
  }catch(error){console.error(error);$('startup-status').textContent=t('計算機を起動できませんでした。{0}',error.message);}
})();
