(async function(){
  'use strict';
  const $=id=>document.getElementById(id), t=moncolleLocale.t, M=moncolleBossModel;
  const storage='boss-calculator-v27', en=()=>moncolleLocale.language==='en', tr=(ja,english)=>en()?english:ja;
  const fmt=n=>Math.round(n).toLocaleString(en()?'en-US':'ja-JP');
  const bounded=(x,min,max)=>Math.max(min,Math.min(max,Math.round(Number(x)||min)));
  const positive=x=>Number.isFinite(Number(x))&&Number(x)>0?Number(x):0;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const blank=()=>({category:'normal',catalogId:'',mutation:'normal',level:1,limitBreak:0});
  const B=createBossBattle(), defaults=B.config, openCards=new Set();
  const bossProfile=()=>M.bosses[state.boss];
  const bossSettings=()=>state.bossSettings[state.boss];
  const defaultBossSettings=profile=>({
    highestDamage:profile.highestDamage, stepDown:profile.stepDown ?? defaults.stepDown, specialFactor:defaults.specialFactor, overrides:{},
  });
  let rules,state,activeTeam=0,activeDifficulty=M.difficulties.length-1,currentJob,jobKey='',reports=[],strategies=[],timedReports=[],timer,worker,workerUrl='';
  let invalidateRoster, partyView;
  const refreshRoster = () => window.dispatchEvent(new Event('moncolle-roster-state'));
  function label(e){return rules.catalogLabel(e,moncolleLocale.language);}
  function normalize(c){
    const e=rules.CATALOG_BY_ID[c?.catalogId||c?.id], saved=rules.savedCategory(c);
    const category=Object.hasOwn(rules.CATEGORY_LABELS,saved)?saved:'normal';
    return {category,gear:rules.gear.combat(c?.gear),catalogId:e?.id||'',mutation:Object.hasOwn(rules.MUTATIONS[category]||{},c?.mutation)?c.mutation:'normal',level:bounded(c?.level,1,150),limitBreak:rules.supportsLimitBreak(category)?bounded(c?.limitBreak,0,10):0};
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
    addGrowthShortcuts($('chars'));
  }
  function hpKey(i){return `${state.players}:${i}`;}
  function hpValue(i){return bossSettings().overrides[hpKey(i)] ?? bossProfile().difficulties[i].hp[state.players-1];}
  function title(d){return en()?d.en:d.name;}
  function renderHp(){
    $('hp-fields').innerHTML=bossProfile().difficulties.map((d,i)=>`<div class="field"><label for="boss-hp-${i}">${esc(title(d))} HP</label><input id="boss-hp-${i}" data-hp="${i}" type="number" min="1" step="1" value="${hpValue(i) ?? ''}"></div>`).join('');
  }
  const bossDamageFields=['highestDamage','stepDown','specialFactor'];
  function renderBossControls() {
    $('raid-boss').replaceChildren(...Object.entries(M.bosses).map(([id, profile])=>new Option(title(profile),id)));
    $('raid-boss').value=state.boss;
    const rows=bossProfile().difficulties;
    $('raid-reference').hidden=!rows[0].tickets;
    if (rows[0].tickets) {
      const labels=en()?['Difficulty','DPS','Blue','Green','Red','Gold','Rainbow']:['難易度','推奨DPS','青','緑','赤','金','虹'];
      $('raid-rates').innerHTML='<thead><tr>'+labels.map(s=>'<th scope="col">'+s+'</th>').join('')+'</tr></thead><tbody>'+
        rows.map(d=>'<tr><th scope="row">'+title(d)+'</th><td>'+(d.voteThreshold===null?'???':fmt(d.voteThreshold))+'</td>'+
          d.tickets.map(rate=>'<td>'+rate+'%</td>').join('')+'</tr>').join('')+'</tbody>';
    }
    for (const key of bossDamageFields) $(key).value=bossSettings()[key];
  }
  function duration(s){const h=Math.floor(s/3600),m=Math.floor(s%3600/60),v=s%60;return en()?`${h?h+'h ':''}${m?m+'m ':''}${v}s`:`${h?h+'時間 ':''}${m?m+'分 ':''}${v}秒`;}
  function renderCharacter(slot, row, index, hasJK) {
    const el = $('derived'+index);
    const entry = rules.CATALOG_BY_ID[slot.catalogId];
    const host=el.closest('.char');
    if (entry) gearUI.strip(host,slot,teamName(activeTeam)+' · '+label(entry),gear=>{
      teamSlots(activeTeam)[index].gear=gear;
      update();
    });
    else host.querySelector('.gear-strip')?.remove();
    if (!entry || row.unsupported) {
      el.textContent = entry ? tr('ボス基礎値未登録','Boss stats unavailable') : tr('未選択','Not selected');
      return;
    }
    const bag = rules.attackAtLevel(entry,slot.mutation,slot.level,slot.limitBreak,row.paired)*rules.gear.effects(slot.gear).attack;
    const lines = [
      tr('バッグ攻撃力','Bag ATK') + ' ' + rules.formatStat(bag,'bag'),
      tr('ボス攻撃力','Boss ATK') + ' ' + fmt(row.attack),
      tr('ボスHP','Boss HP') + ' ' + fmt(row.hp),
      tr('開幕回避率','Initial evasion') + ' ' + chance(state.flags.evasion ? row.evade+(hasJK?rules.CHARACTERS.jk.teamDodge:0) : 0),
    ];
    if (row.paired) lines.push(tr('真の力','True power'));
    else if (entry.character === 'lovril') {
      const {interval,bossHeal}=rules.CHARACTERS.lovril;
      lines.push(tr(`ラブリル（ボス戦では${interval}秒ごとに自チームの生存者を最大HPの${chance(bossHeal)}回復）`,
        `Labril (heals surviving party members for ${chance(bossHeal)} of max HP every ${interval}s in raids)`));
    } else if (entry.character !== 'none') lines.push(t(rules.CHARACTERS[entry.character].label));
    if (row.paired || ['yamata','ayatsuritch'].includes(entry.id)) lines.push(tr('ボス基礎値は更新前のモデルを使用','Raid base stats use the earlier model'));
    if (row.trueTrio) lines.push(t('3体の真の力：虹No.{0}相当', M.trioEquivalents[entry.id]));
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

    // In raids every monster, including Tsukuyomi, occupies one of three slots.
    const {partyCard, element} = partyView;
    const card = partyCard({character:slot, index, power:bag});
    const stats = element('dl', 'raid-member-stats');
    for (const [name, value] of [[tr('ボス攻撃力','Boss ATK'), row.attack], [tr('ボスHP','Boss HP'), row.hp]]) {
      const stat = element('div');
      stat.append(element('dt', '', name), element('dd', '', fmt(value)));
      stats.append(stat);
    }
    card.append(stats);
    return card;
  }
  function renderRaidParty(rows, hasJK) {
    const slots = teamSlots(activeTeam);
    const cards = rows.map((row,i) => renderCharacter(slots[i],row,i,hasJK)).filter(Boolean);
    $('raid-party-preview').hidden = !cards.length;
    $('raid-preview-title').textContent = state.players === 1 ? t('現在の編成')
      : tr(teamName(activeTeam)+'の編成', activeTeam === 0 ? 'Your party' : teamName(activeTeam)+'’s party');
    $('raid-preview-count').textContent = cards.length + '/' + slots.length + tr('枠',' slots');
    $('raid-preview-power').textContent = fmt(M.totals(rows).attack);
    $('raid-preview-cards').replaceChildren(...cards);
  }
function teamSlots(index) {return index===0 ? state.chars : state.allies[index-1];}

function teamName(index) {return index===0 ? tr('自分','You') : tr('味方','Ally')+' '+index;}

function renderRollTargets() {
  const fields=Array.from({length:state.players},(_,i)=>{
    const id='roll-target-'+i;
    const label=tr(teamName(i)+'の目標出目',teamName(i)+' · target roll');
    const options=B.multipliers.map(m=>`<option value="${m}" ${m===state.rollTargets[i]?'selected':''}>${multiple(m)}${tr('以上',' or higher')}</option>`).join('');
    const roundLabel=tr(teamName(i)+'の初めて出る回',teamName(i)+' · first qualifying roll');
    return `<div class="roll-fields"><div class="field"><label for="${id}">${label}</label><select id="${id}" data-target-team="${i}"><option value="">${tr('おまかせ','Auto')}</option>${options}</select></div>
      <div class="field"><label for="hit-roll-${i}">${roundLabel}</label><input id="hit-roll-${i}" data-hit-team="${i}" type="number" min="0" max="${B.maxHitRoll}" step="1" inputmode="numeric" placeholder="${tr('指定なし','Any')}" value="${state.hitRolls[i]??''}" ${state.rollTargets[i]===null?'disabled':''}></div></div>`;
  });
  $('roll-targets').innerHTML=fields.join('');
}

function drawTabs() {
  $('team-tabs').innerHTML=Array.from({length:state.players},(_,i)=>
    `<button type="button" data-team="${i}" aria-pressed="${i===activeTeam}">${esc(teamName(i))}</button>`).join('');
  $('team-note').textContent=state.players===1?'':tr('参加者ごとに3体まで編成できます。空欄の参加者はボスHPの人数に数え、火力は0として扱います。','Each player can field up to three monsters. Empty parties count toward boss HP and deal zero damage.');
  const name=teamName(activeTeam);
  $('owned-heading').textContent=tr(name+'の手持ち',activeTeam===0?'Your collection':name+'’s collection');
  $('roster-apply').textContent=tr(name+'の編成に反映',activeTeam===0?'Apply to your party':'Apply to '+name+'’s party');
  $('roster-import-controls').hidden=activeTeam!==0 || location.protocol!=='file:';
}

function syncPartyMode() {
  const useRoster=$('party-input-mode').value==='roster';
  closeCatalog();
  $('chars').hidden=useRoster;
  
  $('boss-roster-box').hidden=!useRoster;
  invalidateRoster?.();
}

function selectTeam(index) {
  if (index===activeTeam) return;
  activeTeam=index;
  renderRows();
  refreshRoster();
  $('team-tabs').querySelector('[data-team="'+index+'"]').focus();
  update();
}

function buildJob(parties,other) {
  const traits=rules.CHARACTERS;
  const {highestDamage,stepDown,specialFactor}=bossSettings();
  return {boss:state.boss,units:parties.flat().filter(u=>u.hp>0 && u.attack>0),
    bosses:bossProfile().difficulties.map((_,i)=>({hp:hpValue(i),damage:B.enemyHit(i,highestDamage,stepDown)})),
    traits:{healInterval:traits.lovril.interval,healFraction:traits.lovril.bossHeal,jkDodge:traits.jk.teamDodge,
      orochiChance:.5,kingChance:traits.kingNidra.chance,kingFactor:traits.kingNidra.damage,
      lowThreshold:traits.typeZero.hpThreshold,lowFactor:traits.typeZero.damage,
      heraBonus:traits.hera.bossBonus,zeusChance:traits.zeus.bossChance,zeusDamage:traits.zeus.bossDamage,
      tsukuyomiLifeSteal:traits.tsukuyomi.bossLifeSteal},
    otherDps:other,allyDice:Array(state.players-1).fill('random'),
    rollTargets:parties.map((rows,i)=>rows.some(row=>row.attack>0 && row.hp>0)?state.rollTargets[i]:null),
    hitRolls:state.hitRolls.slice(0,parties.length),
    flags:{...state.flags},seed:state.seed,trials:state.trials,rollPeriod:defaults.rollPeriod,specialFactor};
}

function chance(rate) {return (100*rate).toLocaleString(en()?'en-US':'ja-JP',{maximumFractionDigits:2})+'%';}

function multiple(value) {return '×'+value.toFixed(1);}


function renderDifficultyTabs() {
  $('difficulty-tabs').innerHTML=bossProfile().difficulties.map((d,i)=>
    `<button type="button" id="difficulty-${i}" role="tab" data-difficulty="${i}" aria-controls="results">${title(d)}</button>`
  ).join('');
  renderRosterGoal();
  syncDifficultyTabs();
}

function renderRosterGoal() {
  const select=$('roster-goal');
  const selected=select.value || 'auto';
  const target=chance(state.target/100);
  const auto=new Option(tr('自動（目標勝率 '+target+'）','Auto ('+target+' target win rate)'), 'auto');
  const choices=bossProfile().difficulties.map((d,i)=>new Option(title(d),i));
  select.replaceChildren(auto,...choices);
  select.value=selected;
}

function showDifficulty(index) {
  activeDifficulty=index;
  syncDifficultyTabs();
  renderForecast();
}

function syncDifficultyTabs() {
  for (const button of $('difficulty-tabs').children) {
    const selected=Number(button.dataset.difficulty)===activeDifficulty;
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
  }
  $('results').setAttribute('aria-labelledby','difficulty-'+activeDifficulty);
}

function renderRecommendation() {
  const completed=reports.filter(Boolean).length;
  const available=currentJob.bosses.filter(enemy=>enemy.hp>0).length;
  let message='';
  if (!available) {
    $('recommend').textContent='';
    return;
  }
  if (currentJob.units.length && completed<available) {
    message=tr(`難易度を計算中（${completed}/${available}）`,`Simulating difficulties (${completed}/${available})`);
  } else if (timedReports.some(Boolean)) {
    const best=timedReports.findLastIndex(r=>r?.reached>=30 && 100*r.wins/r.reached>=state.target);
    message=best<0?tr('指定回の条件で目標勝率に届いた難易度は確認できませんでした（達成30試行以上が対象）。','No difficulty met your target with at least 30 runs reaching the specified rolls.')
      :tr(`指定回に達成した場合、勝率${state.target}%に届く最高難易度は「${title(M.difficulties[best])}」です。`,`Highest difficulty meeting ${state.target}% when the specified rolls occur: ${title(M.difficulties[best])}.`);
  } else if (currentJob.units.length) {
    const best=strategies.findLastIndex(plans=>plans && B.qualifying(plans,state.target/100).length>0);
    message=best<0
      ? tr(`目標出目の達成時に勝率${state.target}%に届く期限は確認できませんでした。`,`No supported deadline reached ${state.target}% with the roll targets.`)
      : tr(`目標出目の達成時に勝率${state.target}%に届く最高難易度は「${title(M.difficulties[best])}」です。`,`Highest difficulty reaching ${state.target}% when the roll conditions are met: ${title(M.difficulties[best])}.`);
  }
  if (message && completed === available && available < currentJob.bosses.length) {
    message+=tr('（HPが分かっている難易度での結果）',' (only difficulties with known HP)');
  }
  $('recommend').textContent=message;
}

function recommendedPlan(plans) {
  const eligible=B.qualifying(plans,state.target/100);
  if (eligible.length) return eligible[0];
  // Show an observed alternative even when the target is out of reach.
  let best=null;
  for (const policy of plans) {
    for (const d of policy.deadlines) {
      if (d.count<30 || !d.wins) continue;
      if (!best || d.rate>best.rate || (d.rate===best.rate && d.reach>best.reach)) {
        best={...d,targets:policy.targets,strategyRate:policy.rate,strategyMedian:policy.median,meanRemainingHp:policy.meanRemainingHp};
      }
    }
  }
  const winningPlans=plans.filter(policy=>policy.wins>0);
  if (!best && currentJob.rollTargets.some(m=>m!==null) && winningPlans.length) {
    // Still report the unconditional result for a rare target, without claiming a deadline.
    const policy=winningPlans.reduce((a,b)=>(b.deadlines.at(-1)?.count??0)>(a.deadlines.at(-1)?.count??0)?b:a);
    return {targets:policy.targets,strategyRate:policy.rate,strategyMedian:policy.median,meanRemainingHp:policy.meanRemainingHp,rolls:null,count:policy.deadlines.at(-1)?.count??0};
  }
  return best;
}

function noWinningPlanHtml(fixed, enemy) {
  const count=fmt(currentJob.trials);
  const rate=tr(`開幕から${multiple(fixed.dice)}固定では${fmt(fixed.wins)}勝／${count}試行`,`Starting at a fixed ${multiple(fixed.dice)}: ${fmt(fixed.wins)} wins in ${count} trials`);
  const hp=fixed.lossDamage===null?'':tr(
    `。敗北時のボス残HPは平均${fmt(enemy.hp-fixed.lossDamage)}（${chance((enemy.hp-fixed.lossDamage)/enemy.hp)}）でした。`,
    `. On defeats, the boss had an average of ${fmt(enemy.hp-fixed.lossDamage)} HP left (${chance((enemy.hp-fixed.lossDamage)/enemy.hp)}).`
  );
  return `<div class="roll-plan"><div><h3>${tr('目標出目を狙う試行では勝利なし','No wins while pursuing roll targets')}</h3>
    <p class="small">${rate}${hp}</p></div></div>`;
}

function conditionHtml(plan) {
  if (!plan) return `<p>${tr('条件を満たした試行が30件に届きません。','Fewer than 30 trials met a condition.')}</p>`;
  const hasDeadline=plan.rolls!==null;
  const timing=hasDeadline?`<small>（${duration((plan.rolls-1)*currentJob.rollPeriod)}）</small>`:'';
  const deadline=hasDeadline?tr(`${plan.rolls}回目までに`,`By roll ${plan.rolls}`):tr('期限は未判定','Deadline undetermined');
  const rows=plan.targets.map((target,i)=>{
    const value=target===null?tr('編成未入力・条件なし','No lineup · no requirement'):multiple(target)+tr(' 以上',' or higher');
    return `<li><span>${teamName(i)}</span><strong>${value}</strong></li>`;
  }).join('');
  const below=hasDeadline && plan.rate*100<state.target ? `<p class="small">${tr(`目標${state.target}%未達。試した条件で最も高い推定勝率です。`,`Below the ${state.target}% target. Highest estimated rate among tested conditions.`)}</p>`:'';
  const clear=plan.strategyMedian==null?'—':duration(Math.round(plan.strategyMedian));
  const opening=`<p class="target-policy-rate">${tr('この出目を狙った場合の開幕からの勝率','Overall win chance pursuing these targets')} <strong>${chance(plan.strategyRate)}</strong> · ${tr('勝利時の討伐中央値','Median clear time among wins')} <strong>${clear}</strong></p>`;
  const samples=hasDeadline?'':`<p class="small">${tr(`条件達成は${plan.count}件です。期限と条件付き勝率の表示には30件必要です。`,`The conditions were met in ${plan.count} trials. A deadline and conditional win chance require 30.`)}</p>`;
  return `<div class="roll-plan"><div><h3>${deadline} ${timing}</h3><ul class="team-targets">${rows}</ul></div>
    <div class="plan-rate"><span>${tr('条件達成時の勝率','Win chance if met')}</span><strong>${hasDeadline?chance(plan.rate):'—'}</strong></div></div>
    ${samples}${below}${opening}<p class="small">${tr('初回は開幕。各自10秒ごとに振り直し、目標以上が出たらその倍率を維持します。','Roll at the start and every 10 seconds. Each player holds their first roll at or above their target.')}</p>`;
}

function timedHtml(result) {
  const trials=currentJob.trials;
  const targets=currentJob.rollTargets.map((m,i)=>{
    const n=currentJob.hitRolls[i];
    if (m===null || !n) return '';
    return `<li><span>${teamName(i)}</span><strong>${tr(`${n}回目に${multiple(m)}以上`,`Roll ${n}: ${multiple(m)} or higher`)}</strong> <small>（${duration((n-1)*currentJob.rollPeriod)}）</small></li>`;
  }).join('');
  const heading=tr('指定した回に初めて引く場合','First hit on the specified roll');
  if (result.impossible) return `<div class="roll-plan"><div><h3>${heading}</h3><ul class="team-targets">${targets}</ul>
    <p>${tr('出目の確率は0%です。×1.0以上は必ず1回目に出ます。','Dice probability is 0%. Every opening roll is at least ×1.0.')}</p></div></div>`;
  const percentFromLog=l=>l===-Infinity?'0%':l<Math.log(.0001)?tr('0.01%未満','&lt;0.01%'):chance(Math.exp(l));
  const diceChance=percentFromLog(result.logChance);
  const reachChance=percentFromLog(result.logChance+Math.log(result.reached/trials));
  const rate=result.reached?chance(result.wins/result.reached):'—';
  return `<div class="roll-plan"><div><h3>${heading}</h3><ul class="team-targets">${targets}</ul></div>
    <div class="plan-rate"><span>${tr('戦闘中に達成した場合の勝率','Win chance if reached in battle')}</span><strong>${rate}</strong></div></div>
    <p class="current-outcome">${tr('出目だけの確率','Dice sequence probability')} <strong>${diceChance}</strong> · ${tr('戦闘中の達成確率（推定）','Estimated chance to reach in battle')} <strong>${reachChance}</strong></p>
    <p class="small">${tr(`この出目順を仮定した${fmt(trials)}戦のうち、指定回に達成 ${fmt(result.reached)}戦、うち勝利 ${fmt(result.wins)}戦。未達のまま勝利 ${fmt(result.winsWithoutHit)}戦。`,`Of ${fmt(trials)} fights simulated with this roll sequence, ${fmt(result.reached)} reached the specified rolls and ${fmt(result.wins)} of those won. Another ${fmt(result.winsWithoutHit)} won without reaching them.`)}
    ${result.median===null?'':tr('達成して勝った戦闘の討伐中央値 ','Median clear time among wins after reaching the rolls: ')+duration(Math.round(result.median))}</p>
    <p class="small">${tr('指定回までは目標未満の出目で攻撃し、達成後は引いた倍率を維持します。回数が空欄なら自然に抽選し、倍率もおまかせの人は10秒ごとに振り直します。','Before the specified roll, attacks use rolls below the target. The first qualifying multiplier is held. Parties without a roll number draw normally; Auto parties reroll every 10 seconds.')}</p>`;
}

function remainingHpTable(plan,timed,fixed=null) {
  const meanHp=(timed??plan??fixed)?.meanRemainingHp;
  const rows=currentJob.units.map((unit,i)=>{
    const slot=teamSlots(unit.team)[unit.slot];
    const name=label(rules.CATALOG_BY_ID[slot.catalogId]);
    const position=tr(`${teamName(unit.team)}・${unit.slot+1}枠目`,`${teamName(unit.team)} · Slot ${unit.slot+1}`);
    return `<tr><th scope="row"><small>${esc(position)}</small>${esc(name)}</th>
      <td>${meanHp?chance(meanHp[i]/unit.hp):'—'}</td></tr>`;
  }).join('');
  const context=fixed?tr(`開幕から${multiple(fixed.dice)}固定`,`Fixed ${multiple(fixed.dice)} from start`):
    timed?tr('指定回に達成','Reached on specified rolls'):tr('目標出目を狙う','Pursue targets');
  return `<table class="remaining-hp"><caption>${tr('戦闘終了時の平均残HP','Average HP at battle end')}</caption>
    <thead><tr><th scope="col">${tr('キャラ','Monster')}</th><th scope="col">${context}</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="small">${tr('各キャラの最大HPを100%、戦闘不能を0%として平均します。','Average as a percentage of each monster’s maximum HP, with knockouts at 0%.')}${timed?tr('指定回の列は条件を達成した戦闘が対象です。',' The specified-roll column averages only fights that reached the condition.'):''}</p>`;
}

function renderForecast() {
  const i=activeDifficulty, rows=reports[i], enemy=currentJob.bosses[i];
  if (!(enemy.hp>0)) {
    $('results').setAttribute('aria-busy','false');
    const message=tr('この人数・難易度のボスHPは未測定です。詳細設定でHPを入力すると計算できます。','Boss HP is unknown for this player count and difficulty. Enter HP in Battle settings to run the forecast.');
    $('results').innerHTML=`<p class="result-empty">${message}</p>`;
    return;
  }
  const source=bossSettings().overrides[hpKey(i)]?tr('手動','Custom'):bossProfile().difficulties[i].estimated[state.players-1]?tr('推定','Estimated'):tr('実測','Measured');
  const damageNote=bossProfile().damageEstimated || i<M.difficulties.length-1 ? tr('（被ダメージは推定）',' (damage estimated)') : '';
  const data=`<p class="boss-hit-line">HP ${fmt(enemy.hp)}（${source}） · ${tr('通常','Hit')} ${enemy.damage.toLocaleString()} / SP ${(enemy.damage*currentJob.specialFactor).toLocaleString()}${damageNote}</p>`;
  $('results').setAttribute('aria-busy',String(currentJob.units.length>0 && !rows));
  if (!rows) {
    const message=currentJob.units.length?tr('勝率を計算中…','Calculating win chance…'):tr('編成にキャラを選ぶと勝率を表示します。','Select a monster to see the win forecast.');
    $('results').innerHTML=`<p class="result-empty">${message}</p>${data}`;
    return;
  }
  const timed=timedReports[i],plan=timed?null:recommendedPlan(strategies[i]);
  const fixedRows=rows.filter(r=>r.shared);
  const noWinningPlan=!timed && strategies[i].length>0 && strategies[i].every(policy=>policy.wins===0);
  const bestFixed=noWinningPlan
    ? [...fixedRows].sort((a,b)=>b.wins-a.wins || (b.lossDamage??0)-(a.lossDamage??0) || b.dice-a.dice)[0]
    : null;
  const median=r=>r.median==null?'—':duration(Math.round(r.median));
  const curve=fixedRows.map(r=>
    `<tr><th scope="row">${multiple(r.dice)}</th><td>${chance(r.rate)}</td><td>${median(r)}</td></tr>`
  ).join('');
  const group=state.players>1;
  const caption=group?tr('全員が同じ倍率を開幕から維持した場合','All players hold the same multiplier from the start'):tr('自分がその倍率を開幕から維持した場合','You hold this multiplier from the start');
  const notes=plan && plan.rolls!==null?tr(`条件達成 ${plan.count}/${currentJob.trials}回（${chance(plan.reach)}）・達成したうち${plan.wins}勝`,`Condition met in ${plan.count}/${currentJob.trials} runs (${chance(plan.reach)}), with ${plan.wins} wins.`):'';
  const summary=timed ? timedHtml(timed) : bestFixed ? noWinningPlanHtml(bestFixed,enemy) : conditionHtml(plan);
  $('results').innerHTML=`${summary}
    <details class="forecast-detail" data-detail="${i}" ${openCards.has(i)?'open':''}><summary>${tr('詳細 · 平均残HPと出目別の勝率','Details · remaining HP and win chance by roll')}</summary>
      ${remainingHpTable(plan,timed,bestFixed)}
      ${notes?`<p class="small">${notes}</p>`:''}
      <table><caption>${caption}</caption><thead><tr><th scope="col">${tr('出目倍率','Multiplier')}</th><th scope="col">${tr('勝率','Wins')}</th><th scope="col">${tr('討伐中央値','Median clear')}</th></tr></thead><tbody>${curve}</tbody></table>
      ${data}</details>`;
}

function cancelWork() {
  clearTimeout(timer);
  if (worker) {worker.terminate();worker=null;}
  if (workerUrl) {URL.revokeObjectURL(workerUrl);workerUrl='';}
}

function startForecast(job,key) {
  const accept=part=>{
    if (key!==jobKey || !part) return;
    reports[part.difficulty]=part.scenarios;strategies[part.difficulty]=part.strategies;timedReports[part.difficulty]=part.timed;
    renderRecommendation();
    if (part.difficulty===activeDifficulty) renderForecast();
    if (job.bosses.every((enemy,i)=>!(enemy.hp>0) || reports[i])) cancelWork();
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
    let url='../assets/js/boss-battle.js?v=2.9.1';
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

function initializeBossRoster() {
  const personal=spareGearStorage(rules);
  const storage = ownedRosterStorage(rules,personal);
  const spares={
    get:()=>activeTeam===0?personal.get():state.allyGear[activeTeam-1],
    set(rows){
      if(activeTeam===0)personal.set(rows);
      else { state.allyGear[activeTeam-1]=rules.gear.inventoryCopies(rows);save(); }
    }
  };
  let ownRoster = storage.get();
  const get = () => activeTeam===0 ? ownRoster : state.allyRosters[activeTeam-1];
  function set(items) {
    if (activeTeam===0) ownRoster = storage.set(items);
    else {
      state.allyRosters[activeTeam-1] = normalizeOwnedRoster(items, rules);
      save();
    }
  }
  window.addEventListener('storage', event => {
    if(event.key===spareGearKey && activeTeam===0)refreshRoster();
    if (event.key !== ownedRosterKey) return;
    ownRoster = storage.get();
    if (activeTeam===0) refreshRoster();
  });
  $('roster-import').addEventListener('click', () => $('roster-import-file').click());
  $('roster-import-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const { roster: imported, spareGear } = JSON.parse(await file.text());
      if (!Array.isArray(imported)) throw Error('Invalid roster');
      
      ownRoster = storage.set(imported,spareGear);
      if (activeTeam===0) refreshRoster();
      $('roster-import-status').textContent = tr('手持ちを読み込みました。', 'Collection imported.');
    } catch {
      $('roster-import-status').textContent = tr('手持ちが保存された設定JSONを選んでください。', 'Select a settings JSON file with a saved collection.');
    }
    event.target.value = '';
  });

  invalidateRoster = initializeMoncolleRoster(rules, {
    iconBase: '../icon/', spares,
    get,
    set,
    recommend(items, goal, isCurrent, progress) {
      const teamIndex = activeTeam;
      const traitsEnabled = state.flags.traits;
      const resolve = slots => M.raidParty(slots, rules, teamIndex, traitsEnabled);
      // The suggested party fills this seat, even when it was empty in the manual setup.
      const otherAllyIsEmpty = state.allies.slice(0,state.players-1).some((_,index) => {
        const team = index+1;
        return team!==teamIndex && !currentJob.units.some(unit=>unit.team===team);
      });
      const baseJob = {
        ...currentJob,
        otherDps: otherAllyIsEmpty ? state.other : 0,
        rollTargets: currentJob.rollTargets.map((value,team) => team===teamIndex ? state.rollTargets[team] : value),
      };
      const synergyIds = new Set(['mikon', 'ponja', ...Object.keys(M.trioEquivalents)]);
      return recommendBossRoster(items, {
        inventory:rules.gear.inventory(spares.get()), progress,
        battle: B, baseJob, difficulty: goal==='auto' ? null : Number(goal), targetRate: state.target/100,
        teamIndex, resolve, synergyIds, isCurrent,
        pause: () => new Promise(resolve => setTimeout(resolve, 0)),
      });
    },
    summary({ items, difficulty, rate, median, damage, targetRate, highestRate, intactWinRate, hpP10, lowRate, lowWins, lowTrials, nextRate, combinations }) {
      const difficultyName = title(bossProfile().difficulties[difficulty]);
      const basic = difficultyName + ' · ' + tr(items.length + '体 · 編成と装備 ' + combinations.toLocaleString() + '通り',
        items.length + ' monsters · ' + combinations.toLocaleString() + ' lineups and loadouts');
      const low = tr('全員固定の推定勝率　', 'Estimated wins at fixed rolls · ') +
        '×1.0 ' + chance(lowRate) + ' (' + lowWins.toLocaleString() + '/' + lowTrials.toLocaleString() + ') · ×1.4 ' + chance(nextRate);
      const configured = tr('設定した出目での推定勝率 ', 'Estimated wins with selected dice ') + chance(rate);
      const battleResult = median === null
        ? tr('平均与ダメージ ' + fmt(damage), 'Mean damage ' + fmt(damage))
        : tr('討伐時間の中央値 ' + duration(median), 'Median clear time ' + duration(median));
      const belowTarget = rate < targetRate
        ? tr('（目標 ' + chance(targetRate) + ' 未達）', ' (below ' + chance(targetRate) + ' target)')
        : '';
      const stability = hpP10 === null ? '' : tr(
        ' · 全員生存で勝利 ' + chance(intactWinRate) + ' · 勝利時の残HP（下位10%） ' + chance(hpP10),
        ' · All survive and win ' + chance(intactWinRate) + ' · Remaining HP on wins (10th percentile) ' + chance(hpP10));
      const highest = highestRate == null ? '' : tr(' · 最高の推定勝率 ' + chance(highestRate),
        ' · Est. win rate on Highest ' + chance(highestRate));
      return [basic, low, configured + belowTarget + stability + ' · ' + battleResult + highest].join('\n');
    },
    apply(items) {
      const slots = teamSlots(activeTeam);
      for (let index=0; index<slots.length; index++) {
        slots[index] = items[index] ? normalize(items[index]) : blank();
      }
      renderRows();
      update();
      return true;
    },
  }, ({ difficulty }) => {
    showDifficulty(difficulty);
    $('party-input-mode').value = 'manual';
    syncPartyMode();
    $('raid-party-heading').focus();
  });
}

function update() {
  const parties=Array.from({length:state.players},(_,i)=>M.raidParty(teamSlots(i),rules,i,state.flags.traits));
  const own=M.totals(parties[0]), all=M.totals(parties.flat());
  const knownEmpty=parties.slice(1).some(rows=>rows.every(row=>!row.attack));
  $('other').disabled=!knownEmpty;
  const other=knownEmpty?state.other:0;
  const active=parties[activeTeam], hasJK=active.some(row=>row.trait==='jk')&&state.flags.traits;
  renderRaidParty(active, hasJK);
  const ticketBonus = $('ticket-bonus');
  const ticketTrait = rules.CHARACTERS.nyantaClaus;
  ticketBonus.hidden = !(state.flags.traits && active.some(row => row.trait === ticketTrait.trait));
  ticketBonus.textContent = ticketBonus.hidden ? '' :
    t('ボス戦勝利時のチケット入手率　金×{0}・虹×{1}（重複不可）',ticketTrait.goldTicketRate,ticketTrait.rainbowTicketRate);
  $('attack').textContent=fmt(own.attack);
  const expected=parties.map(rows=>rows.reduce((sum,u)=>sum+(state.flags.traits?u.expected:u.attack),0)/M.attackInterval);
  $('dps').textContent=(expected[0]*B.meanDice).toLocaleString(en()?'en-US':'ja-JP',{maximumFractionDigits:1});
  $('hp').textContent=fmt(all.hp);
  const base=parties.flat().reduce((sum,u)=>sum+u.attack,0)/M.attackInterval;
  const traitDps=expected.reduce((sum,n)=>sum+n,0);
  const raidDps=traitDps*B.meanDice+other;
  $('raid-stats').textContent=tr(`入力編成の基礎DPS ${fmt(base)} ／ 特性込み ${fmt(traitDps)} ／ 出目・追加火力込み ${fmt(raidDps)}`,
    `Base raid DPS ${fmt(base)} / with traits ${fmt(traitDps)} / including dice and extra DPS ${fmt(raidDps)}`);
  const profile=bossProfile();
  const bossName = $('raid-boss').selectedOptions[0]?.textContent || '';
  $('roster-raid-scope').textContent = tr(bossName + ' · ' + state.players + '人 · 最大3体',
    bossName + ' · ' + state.players + ' player(s) · Up to 3 monsters');
  $('vote-guide').hidden=state.players!==profile.votePlayers||!own.attack;
  const vote=profile.difficulties.filter(d=>Number.isFinite(d.voteThreshold) && own.attack>=d.voteThreshold).at(-1);
  const beginner=fmt(profile.difficulties[0].voteThreshold);
  const playersLabel=profile.votePlayers===1?'solo':profile.votePlayers+'-player';
  $('vote-guide').textContent=vote?tr(`${profile.votePlayers}人時の投票画面で満たす推奨DPSは「${vote.name}」（${fmt(vote.voteThreshold)}）までです。`,`Your party meets the ${playersLabel} voting recommendation for ${vote.en} (${fmt(vote.voteThreshold)}).`):tr(`${profile.votePlayers}人時の初級推奨DPSは${beginner}です。`,`The ${playersLabel} Beginner recommendation is ${beginner}.`);
  if (profile.difficulties.at(-1).voteThreshold===null)
    $('vote-guide').textContent+=tr(' 最高の推奨DPSは未公開です。',' The Highest requirement is hidden.');
  const job=buildJob(parties,other);
  const key=JSON.stringify(job);
  if (jobKey!==key) {
    invalidateRoster?.();
    cancelWork();jobKey=key;currentJob=job;reports=Array(4).fill(null);strategies=Array(4).fill(null);timedReports=Array(4).fill(null);
    if (job.units.length && job.bosses.some(enemy=>enemy.hp>0)) timer=setTimeout(()=>startForecast(job,key),100);
  }
  renderRecommendation();renderForecast();save();
}
  function localize(){for(const el of document.querySelectorAll('[data-en]')){el.dataset.ja??=el.textContent;el.textContent=en()?el.dataset.en:el.dataset.ja;}renderBossControls();renderDifficultyTabs();renderRollTargets();renderRows();renderHp();update();}
  function match(c,query){const q=query.trim().toLowerCase();if(!q)return null;return rules.catalogEntries(c.category).find(e=>[label(e),e.name,e.nameEn,e.id,e.no==null?'':String(e.no),e.no==null?'':`no.${e.no}`].some(v=>v&&String(v).toLowerCase()===q));}
  function catalogInput(el,commit){const c=teamSlots(activeTeam)[+el.dataset.i],e=match(c,el.value);c.catalogId=e?.id||'';if(commit&&e)el.value=label(e);update();}
  try{
    let data;if(location.protocol==='file:'){await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='../assets/data/characters.local.js';s.onload=resolve;s.onerror=()=>reject(Error('characters.local.js'));document.head.append(s);});data=window.moncolleLocalCatalog;}else{const r=await fetch('../assets/data/characters.json',{cache:'no-cache'});if(!r.ok)throw Error('characters.json HTTP '+r.status);data=await r.json();}
    rules=createMoncolleCharacters(data);
    partyView=createRosterView(rules,{iconBase:'../icon/'});
    state={settingsVersion:4,chars:Array.from({length:3},blank),players:1,other:0,boss:'typeZero',
      bossSettings:Object.fromEntries(Object.entries(M.bosses).map(([id,profile])=>[id,defaultBossSettings(profile)])),
      allies:Array.from({length:3},()=>Array.from({length:3},blank)),
      allyRosters:[[],[],[]],allyGear:[[],[],[]],
      target:defaults.target,rollTargets:Array(4).fill(null),hitRolls:Array(4).fill(null),trials:defaults.trials,seed:defaults.seed,
      flags:{evasion:true,specialDodge:true,death:true,heal:true,traits:true}};
    try {
      const old = JSON.parse(localStorage.getItem(storage)??localStorage.getItem('boss-calculator-v19')??'null');
      if (old) {
        if (Object.hasOwn(M.bosses,old.boss)) state.boss=old.boss;
        if (Array.isArray(old.chars) && old.chars.length===3) state.chars=old.chars.map(normalize);
        state.players=bounded(old.players,1,4);
        state.other=positive(old.other);
        if (Array.isArray(old.rollTargets)) {
          state.rollTargets=state.rollTargets.map((_,i)=>B.multipliers.includes(old.rollTargets[i])?old.rollTargets[i]:null);
          state.hitRolls=state.rollTargets.map((m,i)=>m!==null && B.validHitRoll(old.hitRolls?.[i])?old.hitRolls[i]:null);
        }
        const legacy=old.settingsVersion == null;
        for (let i=0;i<3;i++) {
          if (Array.isArray(old.allies?.[i]) && old.allies[i].length===3) state.allies[i]=old.allies[i].map(normalize);
          const available=rules.gear.inventoryCopies(old.allyGear?.[i]);
          const team=collectionInventory(old.allyRosters?.[i],available,rules);
          state.allyGear[i]=team.spares;
          state.allyRosters[i]=team.roster;
        }
        if (Number.isInteger(old.target)&&old.target>=1&&old.target<=100) state.target=old.target;
        if ([100,500,1000,3000].includes(old.trials)) state.trials=old.trials;
        if (Number.isInteger(old.seed)) state.seed=bounded(old.seed,0,4294967295);
        for (const [id,settings] of Object.entries(state.bossSettings)) {
          const stored=old.bossSettings?.[id] ?? (id==='typeZero' && old.settingsVersion!==4 ? old : null);
          if (!stored) continue;
          for (const field of bossDamageFields) {
            settings[field]=positive(stored[field])||settings[field];
          }
          if (stored===old && legacy) {
            const base=positive(old.baseDamage)||1500, growth=positive(old.growth)||1.3;
            if (base!==1500 || growth!==1.3) {
              settings.highestDamage=base*growth**3;
              settings.stepDown=1/growth;
            }
          } else if (stored===old && old.settingsVersion===2 && positive(old.growth)) {
            settings.stepDown=1/Number(old.growth);
          }
          for (const [key,value] of Object.entries(stored.overrides||{})) {
            if (/^[1-4]:[0-3]$/.test(key) && positive(value)) settings.overrides[key]=positive(value);
          }
        }
        for (const k of Object.keys(state.flags)) if (typeof old.flags?.[k]==='boolean') state.flags[k]=old.flags[k];
      }
    } catch {}
    $('players').value=state.players;$('other').value=state.other;
    $('party-input-mode').addEventListener('change',syncPartyMode);
    $('team-tabs').addEventListener('click',ev=>{
      const button=ev.target.closest('[data-team]');
      if (button) selectTeam(Number(button.dataset.team));
    });
    const tabs=$('difficulty-tabs');
    $('raid-boss').addEventListener('change',ev=>{
      const id=ev.target.value;
      if (!Object.hasOwn(M.bosses,id)) return;
      state.boss=id;
      renderBossControls();
      renderDifficultyTabs();
      renderHp();
      update();
    });
    tabs.addEventListener('click',ev=>{
      const button=ev.target.closest('[role=tab]');
      if (button) showDifficulty(Number(button.dataset.difficulty));
    });
    tabs.addEventListener('keydown',ev=>{
      const count=M.difficulties.length;
      const positions={Home:0,End:count-1,ArrowRight:(activeDifficulty+1)%count,ArrowLeft:(activeDifficulty+count-1)%count};
      if (!Object.hasOwn(positions,ev.key)) return;
      ev.preventDefault();showDifficulty(positions[ev.key]);tabs.children[activeDifficulty].focus();
    });
    $('results').addEventListener('toggle',ev=>{
      const detail=ev.target;
      if (!detail.isConnected || detail.dataset.detail===undefined) return;
      const index=Number(detail.dataset.detail);
      if (detail.open) openCards.add(index); else openCards.delete(index);
    },true);
    for (const k of ['target','trials','seed',...bossDamageFields]) {
      const input=$(k); input.value=(bossDamageFields.includes(k) ? bossSettings() : state)[k];
      input.addEventListener('change',()=>{
        const settings=bossDamageFields.includes(k) ? bossSettings() : state;
        const value=k==='trials'?Number(input.value):input.valueAsNumber, previous=settings[k];
        if (k==='stepDown' && input.value==='' && !input.validity.badInput) settings.stepDown=bossProfile().stepDown ?? defaults.stepDown;
        else if (input.checkValidity() && Number.isFinite(value) && (k!=='stepDown'||value>0)) settings[k]=value;
        input.value=settings[k];
        if (k==='target' && settings[k]!==previous) {
          renderRosterGoal();
          invalidateRoster?.();
        }
        update();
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
    $('roll-targets').addEventListener('change',ev=>{
      const input=ev.target.closest('[data-hit-team]');
      if (input) {
        const i=Number(input.dataset.hitTeam);
        if (!input.validity.valid) {
          input.reportValidity();input.value=state.hitRolls[i]??'';return;
        }
        state.hitRolls[i]=B.validHitRoll(input.valueAsNumber)?input.valueAsNumber:null;
        input.value=state.hitRolls[i]??'';
        update();return;
      }
      const select=ev.target.closest('[data-target-team]');
      if (!select) return;
      const value=Number(select.value);
      const i=Number(select.dataset.targetTeam);
      state.rollTargets[i]=B.multipliers.includes(value)?value:null;
      invalidateRoster?.();
      const round=$('hit-roll-'+i);
      round.disabled=state.rollTargets[i]===null;
      if (round.disabled) {state.hitRolls[i]=null;round.value='';}
      update();
    });
    $('players').addEventListener('change',()=>{
      state.players=bounded($('players').value,1,4);
      const nextTeam=Math.min(activeTeam,state.players-1);
      const changedTeam=nextTeam!==activeTeam;
      activeTeam=nextTeam;
      renderRollTargets();renderRows();renderHp();
      if (changedTeam) refreshRoster();
      update();
    });
    $('other').addEventListener('input',()=>{state.other=positive($('other').value);update();});
    $('hp-fields').addEventListener('input',ev=>{if(ev.target.dataset.hp==null)return;const v=positive(ev.target.value);if(v){bossSettings().overrides[hpKey(+ev.target.dataset.hp)]=v;update();}});
    $('hp-fields').addEventListener('change',ev=>{
      if(ev.target.dataset.hp==null) return;
      const index=+ev.target.dataset.hp;
      if(ev.target.value==='' && !ev.target.validity.badInput) {
        delete bossSettings().overrides[hpKey(index)];
        update();
      }
      ev.target.value=hpValue(index) ?? '';
    });
    $('reset-hp').addEventListener('click',()=>{for(let i=0;i<M.difficulties.length;i++)delete bossSettings().overrides[hpKey(i)];renderHp();update();});
    localize();
    initializeBossRoster();
    syncPartyMode();
    window.addEventListener('moncolle-language',localize);
    $('startup-status').hidden=true;
  }catch(error){console.error(error);$('startup-status').textContent=t('計算機を起動できませんでした。{0}',error.message);}
})();
