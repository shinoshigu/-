(() => {
  'use strict';
  const {types,remaining,plan,best,normalize}=moncolleGear;
  const {tr,name,choices,desc,fieldPanel}=gearUI;
  const $=id=>document.getElementById(id);
  const set=(id,ja,en)=>$(id).textContent=tr(ja,en);
  const key='moncolle-gear-planner-v27';
  const rates=[100,60,20];
  const fmt=n=>String(Number(n.toFixed(5)));
  const pct=n=>fmt(100*n)+'%';
  let saved={};
  try {saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
  let item=normalize([saved.item])[0]||{kind:'arm',ticks:5,left:7};
  const linked=new URLSearchParams(location.search).get('field');
  let lootKind=[linked,saved.lootKind,item.kind].find(k=>Object.hasOwn(types,k));
  let lootIndex=[0,1,2,3,4].includes(saved.lootIndex)?saved.lootIndex:0;
  const farm=createFieldFarm($('field-farm'),true);
  if(item.left==null)item.left=remaining(item.kind,item.ticks)[0];
  const stocks={};
  for(const kind of Object.keys(types)){
    stocks[kind]=rates.map((_,i)=>Math.min(9999,Math.max(0,Math.trunc(+saved.stocks?.[kind]?.[i]||0))));
  }
  $('aim').checked=saved.aim===true;
  $('unlimited').checked=saved.unlimited===true;
  const limits=()=>$('unlimited').checked?[7,7,7]:stocks[item.kind];
  let counts=plan(item,saved.counts,0)?saved.counts:null;
  let automatic=!saved.stocks || saved.automatic!==false || !counts;
  let target=Number.isInteger(saved.target)?saved.target:0;
  const value=ticks=>item.kind==='shield'?fmt(ticks)+'%':gearUI.value(item.kind,ticks);
  const save=()=>{
    try {localStorage.setItem(key,JSON.stringify({item,counts,target,stocks,automatic,aim:$('aim').checked,unlimited:$('unlimited').checked,pouch:$('pouch').value,bell:$('bell').value,kills:$('loot-kills').value,lootGoal:$('loot-goal').value,lootKind,lootIndex}));}catch{}
  };
  function loot(){
    const gear=['pouch','bell'].filter(k=>$(k).value).map(kind=>({kind,ticks:+$(kind).value}));
    $('loot-item').value=lootKind+'-'+lootIndex;
    $('loot-boss').value=lootKind;
    fieldPanel($('loot'),[{gear}],saved,save,lootKind,lootIndex);
    const {rates,bookRate}=moncolleGear.field([{gear}],1);
    farm.setReward({kind:lootKind,label:gearUI.lootLabels(lootKind)[lootIndex],
      rate:[...rates,bookRate][lootIndex],unit:tr(lootIndex?'冊':'個','')});
    $('loot').querySelector('details').open=true;
  }
  function render(){
    set('intro','強化は装備1個につき7回まで。失敗しても残り回数が1回減り、書を1冊消費します。','Each item has seven attempts. Even failure uses one attempt and one book.');
    set('tries','残り強化回数','Attempts left');
    set('goal','目標値以上になる確率を優先','Prioritize reaching a target');
    set('unlimited-label','所持数の制限なし','Unlimited books');
    set('stat','現在の'+desc[item.kind][0],'Current '+desc[item.kind][1]);
    set('mean-label','強化後の期待値','Expected result');
    set('max-label','すべて成功した場合','All successful');
    set('use-best','おすすめに戻す','Use suggestion');
    set('clear','使用回数をクリア','Clear attempts');
    set('outcome-title','強化後の効果と確率','Outcome probabilities');
    set('loot-title','中ボス報酬','Field boss rewards');
    const select=$('loot-boss');
    set('loot-boss-label','狙う中ボスと装備','Field boss and gear');
    select.replaceChildren(...moncolleGear.fieldBosses.map(b=>new Option(tr(b.name,b.en)+' · '+name(b.kind),b.kind)));
    select.value=lootKind;
    select.onchange=()=>{lootKind=select.value;loot();save();};
    set('loot-item-label','目的アイテム','Target item');
    const items=$('loot-item');
    items.replaceChildren(...moncolleGear.fieldBosses.map(b=>{
      const group=document.createElement('optgroup');
      group.label=tr(b.name,b.en);
      group.append(...gearUI.lootLabels(b.kind).map((label,i)=>new Option(label,b.kind+'-'+i)));
      return group;
    }));
    items.onchange=()=>{
      const [kind,index]=items.value.split('-');
      lootKind=kind;lootIndex=Number(index);loot();save();
    };
    $('kinds').replaceChildren();
    for(const k of Object.keys(types)){
      const b=document.createElement('button');
      b.type='button';b.dataset.kind=k;
      b.append(gearUI.picture(k),name(k));
      b.setAttribute('aria-pressed',String(item.kind===k));
      b.onclick=()=>{
        if(item.kind===k){lootKind=k;select.value=k;loot();save();return;}
        item={kind:k,ticks:types[k].base,left:7};
        lootKind=k;
        automatic=true;target=0;render();
      };
      $('kinds').append(b);
    }
    for(const kind of ['pouch','bell']){
      $(kind+'-label').textContent=name(kind);
      const v=$(kind).options.length?$(kind).value:saved[kind];
      choices($(kind),kind);
      $(kind).value=v||'';
      $(kind).onchange=()=>{loot();save();};
    }
    loot();
    const {kind,ticks,left}=item, def=types[kind];
    choices($('current'),kind,false);
    $('current').value=ticks;
    $('left').replaceChildren();
    for(const n of remaining(kind,ticks))$('left').add(new Option(n+' / 7',n));
    $('left').value=left;
    $('target').replaceChildren();
    for(let i=left?1:0;i<=left*3;i++){
      const v=ticks+i*def.step;
      $('target').add(new Option(value(v),v));
    }
    if(![...$('target').options].some(o=>+o.value===target))target=ticks+Math.ceil(left*1.5)*def.step;
    $('target').value=target;
    $('target').disabled=!left;
    $('target').hidden=!$('aim').checked;
    const scope=kind==='bell'?tr('鈴は未強化で1.05倍、最大で1.47倍です。','The bell ranges from ×1.05 to ×1.47.'):
      kind==='pouch'?tr('追加エサは端数処理前の値です。','Extra food before rounding.'):
      tr('表示値には初期効果を含みます。','Includes the base effect.');
    $('scope').textContent=scope+tr(' 失敗回数は効果から判別できないため、残り回数はゲーム画面に合わせてください。',' Check attempts left in game because the effect does not reveal past failures.');
    set('books',def.book+'の所持数','Book inventory');
    if($('unlimited').checked)set('mix-guide','書の所持数を問わずに試算します。','This preview ignores inventory limits.');
    else set('mix-guide','所持数を入れると、おすすめの使用回数を自動で表示します。使用回数は手動でも変更できます。','Enter your stock for a suggested allocation. You can also adjust the attempt counts.');
    $('book-grid').replaceChildren();
    rates.forEach((rate,i)=>{
      const label=document.createElement('div');
      const delta=def.step*(i+1);
      const gain=kind==='bell'?'+'+fmt(delta/100):kind==='pouch'?value(delta):'+'+delta+'%';
      label.innerHTML='<strong>'+rate+'%</strong><span>'+tr('成功時 ','Gain ')+gain+'</span>';
      const stock=document.createElement('input');
      stock.type='number';stock.inputMode='numeric';stock.min=0;stock.max=9999;stock.step=1;
      stock.id='stock-'+rate;stock.placeholder='0';
      stock.value=stocks[kind][i]||'';
      stock.disabled=$('unlimited').checked;
      stock.setAttribute('aria-label',rate+tr('%の書の所持数','% books owned'));
      stock.oninput=()=>{
        stocks[kind][i]=Math.min(9999,Math.max(0,Math.trunc(+stock.value||0)));
        automatic=true;update();
      };
      stock.onchange=()=>{stock.value=stocks[kind][i];};
      const owned=document.createElement('label');
      owned.append(tr('所持数（冊）','Owned'),stock);
      const select=document.createElement('select');
      select.id='book-'+rate;
      select.setAttribute('aria-label',rate+tr('%の書を使う回数','% book attempts'));
      select.onchange=()=>{automatic=false;counts[i]=+select.value;update();};
      const used=document.createElement('label');
      used.append(tr('使用回数','Attempts'),select);
      label.append(owned,used);
      $('book-grid').append(label);
    });
    update();
  }
  function update(){
    const aim=$('aim').checked, stock=limits();
    const winner=best(item,aim?target:null,stock);
    if(automatic || !counts || counts.some((n,i)=>n>stock[i]))counts=winner.counts.slice();
    const r=plan(item,counts,target);
    rates.forEach((rate,i)=>{
      const input=$('book-'+rate);
      input.replaceChildren();
      for(let n=0;n<=Math.min(stock[i],counts[i]+r.remaining);n++)input.add(new Option(n+tr('回',''),n));
      input.value=counts[i];
      input.disabled=input.options.length===1;
    });
    const used=item.left-r.remaining;
    set('budget',item.left?'試行 '+used+' / '+item.left+'回　強化後の残り '+r.remaining+'回':'残り0回のため強化できません。',item.left?used+' / '+item.left+' attempts · '+r.remaining+' left':'No attempts left.');
    $('clear').disabled=!used;
    if(aim)set('chance-label',value(target)+'以上の確率','Chance of '+value(target)+' or better');
    else set('chance-label','最低保証','Minimum result');
    $('chance').textContent=aim?pct(r.reach):value(r.minimum);
    $('mean').textContent=value(r.expected);
    $('max').textContent=value(r.maximum);
    const empty=winner.remaining===item.left;
    set('best-title',aim?'おすすめ · 目標達成率優先':'おすすめ · 期待値優先',aim?'Suggested · Target chance':'Suggested · Expected value');
    const mix=winner.counts.map((n,i)=>n?rates[i]+'% × '+n+tr('回',''):'').filter(Boolean).join(' ＋ ');
    $('best-result').textContent=empty?tr('手持ちの書の冊数を入力してください。','Enter the number of books you own.'):
      mix+' → '+(aim?pct(winner.reach):value(winner.expected));
    if(aim && !empty && !winner.reach)$('best-result').textContent+=tr('（この条件では目標に届きません）',' (Target out of reach)');
    $('best-result').closest('.recommend').hidden=!item.left;
    $('use-best').hidden=automatic || empty;
    $('use-best').onclick=()=>{automatic=true;update();};
    const method=aim?tr('目標に届く確率が同じなら、期待値が高い配分を選びます。','Ties favor higher expected values. '):
      tr('平均上昇量が大きい順に、60% → 100% → 20%の書を使います。','Average gains are highest for 60% books, then 100%, then 20%. ');
    $('assume').textContent=method+tr('各試行は独立と仮定します。','Assumes independent attempts.');
    $('outcomes').replaceChildren();
    for(const [v,p] of r.outcomes){
      const line=document.createElement('div');
      line.className='odds'+((!aim || v>=target)?' hit':'');
      line.innerHTML='<span>'+value(v)+'</span><div><i style="width:'+pct(p)+'"></i></div><strong>'+pct(p)+'</strong>';
      $('outcomes').append(line);
    }
    save();
  }
  $('clear').onclick=()=>{automatic=false;counts=[0,0,0];update();};
  $('unlimited').onchange=$('aim').onchange=()=>{automatic=true;render();};
  $('target').onchange=()=>{target=+$('target').value;automatic=true;update();};
  $('current').onchange=()=>{
    item.ticks=+$('current').value;
    item.left=Math.min(item.left,remaining(item.kind,item.ticks)[0]);
    automatic=true;render();
  };
  $('left').onchange=()=>{item.left=+$('left').value;automatic=true;render();};
  window.addEventListener('moncolle-language',render);
  render();
})();
