// Shared by each stage slot, raid seat and individual copy in the collection.
const gearUI = (() => {
  'use strict';
  const {types,combat,combatKinds,field}=moncolleGear;
  const en=()=>moncolleLocale.language==='en';
  const tr=(ja,english)=>en()?english:ja;
  const name=k=>types[k][en()?'en':'ja'];
  const fmt=n=>Number(n.toFixed(3)).toString();
  const desc={
    arm:['攻撃力','ATK'],heart:['最大HP','Max HP'],shield:['被ダメージ軽減','Damage reduction'],
    pouch:['中ボスの追加エサ','Extra field boss food'],bell:['中ボスの装備・書の入手率','Field boss loot rate']
  };
  const iconBase=new URL('../gear/',document.currentScript.src);
  function picture(k){
    const img=document.createElement('img');
    img.src=new URL(k+'.png?v=2.8.1',iconBase).href;
    img.className='gear-picture';img.width=img.height=68;img.alt='';
    return img;
  }
  const paths={
    arm:'M3 8v8c0 5 18 5 18 0V8M3 8c0-5 18-5 18 0 0 2-4 3-6 3M3 8q0 2 6 3m3-2 4 5-4 5-4-5z',
    heart:'M12 21 4 13C-2 6 7 0 12 7c5-7 14-1 8 6Z',
    shield:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM12 7v9m-4-5h8',
    pouch:'M5 6h14l2 13-3 2H6l-3-2ZM9 6V3h6v3M4 9l8 4 8-4m-8 4v3',
    bell:'M4 17c5-4 0-12 8-12s3 8 8 12H4Zm6 3q2 3 4 0M12 5V2'
  };
  function mark(k) {
    return '<svg class="symbol '+k+'" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[k]+'"/></svg>';
  }
  function value(k,ticks) {
    if(k==='bell')return '×'+fmt(ticks/100);
    if(k==='pouch')return '+'+fmt(ticks/10)+tr('個','');
    return (k==='shield'?'−':'+')+fmt(ticks)+'%';
  }
  const summary=g=>name(g.kind)+' '+value(g.kind,g.ticks);
  function choices(select,k,optional=true){
    const {base,step}=types[k];
    select.replaceChildren();
    if(optional)select.add(new Option(tr('なし','None'),''));
    for(let i=0;i<=21;i++){
      const v=base+i*step;
      select.add(new Option(k==='shield'?v+'%':value(k,v),v));
    }
  }
  function strip(host,slot,label,save,compact=false) {
    let line=host.querySelector('.gear-strip');
    if(!line){
      line=document.createElement('div');
      line.className='gear-strip'+(compact?' compact':'');
      line.oninput=e=>e.stopPropagation();
      host.append(line);
    }
    const gear=combat(slot.gear);
    const signature=JSON.stringify([label,en()]);
    if(line.dataset.signature!==signature){
      line.dataset.signature=signature;
      line.replaceChildren();
      combatKinds.forEach((k,i)=>{
        const field=document.createElement('label');
        const title=compact?tr(['腕輪','お守り','盾'][i],['ATK','HP','DR'][i]):name(k);
        field.innerHTML='<span>'+mark(k)+title+'</span>';
        const select=document.createElement('select');
        select.dataset.gear=k;
        field.title=name(k)+' · '+tr(...desc[k]);
        select.setAttribute('aria-label',label+' · '+field.title);
        choices(select,k);
        field.append(select);
        line.append(field);
      });
    }
    const selects=[...line.querySelectorAll('select')];
    for(const el of selects){
      el.value=gear.find(g=>g.kind===el.dataset.gear)?.ticks??'';
      el.classList.toggle('equipped',!!el.value);
    }
    line.onchange=e=>{
      e.stopPropagation();
      save(selects.filter(el=>el.value).map(el=>({kind:el.dataset.gear,ticks:+el.value})));
    };
  }
  function lootLabels(kind){
    const book=tr(types[kind].book,name(kind)+' book');
    return [name(kind),...[100,60,20].map(x=>book+' '+x+'%'),book+tr('（全種類）',' (any)')];
  }
  function fieldPanel(host,party,saved,save,kind,index) {
    let panel=host.querySelector('.field-loot');
    if(!panel){
      panel=document.createElement('details');
      panel.className='field-loot gear-plan';
      host.append(panel);
    }
    const boss=moncolleGear.fieldBosses.find(b=>b.kind===kind);
    const key=JSON.stringify([en(),kind,index,party.map(c=>c.gear)]);
    if(panel.dataset.key===key)return;
    panel.dataset.key=key;
    const previousKills=panel.querySelector('#loot-kills')?.value??saved.kills;
    const previousGoal=panel.querySelector('#loot-goal')?.value??saved.lootGoal;
    panel.innerHTML=`<summary>${tr('中ボス報酬の試算','Field boss loot')}<span></span></summary>
      <div class="field-identity"></div>
      <div class="loot-controls">
        <label>${tr('討伐数','Kills')}<input id="loot-kills" type="number" inputmode="numeric" min="0" max="9999" step="1" required></label>
        <label>${tr('目標個数','Target quantity')}<input id="loot-goal" type="number" inputmode="numeric" min="1" max="9999" step="1" required></label>
      </div>
      <div class="loot-results" aria-live="polite">
        <b class="loot-selected"></b>
        <div class="loot-averages"></div>
        <h3></h3>
        <div class="loot-grid"></div>
        <p class="loot-extra"></p>
      </div>
      <p class="gear-hint">${tr('ステージ2～25に5分ごとに3体が出現し、5分で撤退します。討伐時に同じステージにいれば、攻撃していなくても報酬を受け取れます。','Three bosses appear every five minutes on stages 2–25 and leave after five minutes. Everyone on the stage when a boss falls gets rewards.')}</p>
      <p class="gear-hint">${tr('選択した中ボスの討伐数を入力してください。エサは毎回確定。書は3種類から最大1冊で、装備品は別抽選です。討伐ごとの抽選は独立と仮定します。','Count kills of the selected boss. Food is guaranteed. Up to one book drops per kill, separately from equipment. Kills are assumed independent.')}</p>
      <p class="gear-hint">${tr('編成で最も強いポーチと鈴を選んでください。鈴の倍率を入手率に掛け、追加エサは端数処理前の合計を表示します。','Select the strongest pouch and bell in your party. Bell multipliers scale drop rates. Extra food is shown before rounding.')}</p>`;
    const kills=panel.querySelector('#loot-kills'), goal=panel.querySelector('#loot-goal');
    const portrait=document.createElement('img'), details=document.createElement('span');
    portrait.alt='';
    portrait.src='../icon/'+boss.id+'.png?v=2.8.1';
    details.append(tr(boss.name,boss.en)+' · HP '+boss.hp.toLocaleString('en-US'),
      tr(' · 推定攻撃力 約',' · Est. ATK ~')+boss.hit.toLocaleString('en-US'),
      document.createElement('br'),name(kind)+' / '+tr(types[kind].book,'Upgrade book'));
    panel.querySelector('.field-identity').append(portrait,details);
    const bounded=(el,v)=>Math.max(+el.min,Math.min(+el.max,Math.floor(Number(v)||0)));
    kills.value=bounded(kills,previousKills??1);
    goal.value=bounded(goal,previousGoal??1);
    const labels=lootLabels(kind);
    panel.querySelector('.loot-selected').textContent=labels[index];
    const averages=panel.querySelector('.loot-averages');
    const grid=panel.querySelector('.loot-grid');
    const heading=panel.querySelector('h3');
    const bonus=panel.querySelector('.loot-extra');
    function renderLoot(){
      if(!kills.validity.valid || !goal.validity.valid){
        heading.textContent=tr('討伐数は0～9999、目標個数は1～9999の整数で入力してください。','Enter whole numbers. Kills 0–9999, target 1–9999.');
        grid.replaceChildren();
        averages.replaceChildren();
        bonus.textContent='';
        return;
      }
      const n=+kills.value, target=+goal.value;
      const {rates,chances,extra,food,drop,bookRate,bookChance}=field(party,n,target);
      rates.push(bookRate);
      const {amount,required}=moncolleGear.lootAverages(n,target,rates[index]);
      const unit=tr(index?'冊':'個','');
      const metric=(label,value)=>{
        const card=document.createElement('div'),number=document.createElement('strong');
        number.textContent=value;
        card.append(label,number);
        return card;
      };
      averages.replaceChildren(
        metric(tr(n+'体討伐での平均入手数','Average drops in '+n+' kills'),fmt(amount)+unit),
        metric(tr(target+unit+'集めるのに必要な平均討伐数','Average kills for '+target),fmt(required)+tr('体',' kills'))
      );
      chances.push(bookChance);
      panel.querySelector('summary span').textContent=tr('追加エサ +','Food +')+fmt(food)+'　'+tr('入手率','Loot')+' ×'+fmt(drop);
      heading.textContent=tr(n+'体討伐で各報酬を'+target+'個以上入手する確率','Chance of getting at least '+target+' of each reward in '+n+' kills');
      grid.replaceChildren(...labels.map((title,i)=>{
        const card=document.createElement('div'),prob=document.createElement('strong');
        if(i===index)card.className='selected';
        const percent=100*chances[i];
        prob.textContent=target>n?'0%':percent<.01?'<0.01%':percent>99.99?'>99.99%':Number(percent.toFixed(2))+'%';
        card.append(title,prob,tr('1体あたり ','Per kill ')+fmt(100*rates[i])+'%');
        const threshold=moncolleGear.killsForGoal(target,rates[i]);
        const hint=document.createElement('small');
        hint.textContent=tr('90%到達 · '+(threshold??'9,999超')+'体','90% · '+(threshold??'>9,999')+' kills');
        card.append(hint);
        return card;
      }));
      bonus.textContent=tr('ポーチの追加エサ　合計 +'+fmt(extra)+'個','Extra food from pouch　+'+fmt(extra)+' total');
    }
    for(const input of [kills,goal]){
      input.oninput=()=>{
        renderLoot();
        if(kills.validity.valid && goal.validity.valid)save();
      };
      input.onchange=()=>{input.value=bounded(input,input.value);input.oninput();};
    }
    renderLoot();
  }
  return {picture,strip,summary,fieldPanel,lootLabels,choices,mark,value,name,tr,desc};
})();
