function createFieldFarm(host){
  const {tr}=gearUI;
  const key='moncolle-field-farm-v28';
  let state={}, source={}, sourceLanguage;
  function read(){
    try{state=JSON.parse(localStorage.getItem(key))||{};}catch{state={};}
  }
  read();
  const fmt=n=>Number(n.toFixed(3)).toLocaleString('en-US');
  const element=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  function build(){
    sourceLanguage=moncolleLocale.language;
    const {rows=[],party='',settings={}}=source;
    host.replaceChildren(element('h2',tr('中ボス周回','Field boss farming')));
    if(!rows.length){
      host.append(element('p',tr('ステージ計算機で攻撃できるキャラを編成してください。おすすめの場合は先に編成に反映してください。','Add an attacker in the stage calculator. Apply a suggested party first to use it here.'),'muted'));
      return;
    }
    const basis=settings.base==='stage'?tr('通常戦','Stage'):tr('レイド戦','Raid');
    const label=tr('現在の編成','Current party');
    host.append(element('p',label+' · '+party+'　'+basis+' '+(settings.percent??100)+'%','ranking-summary'));
    const controls=element('div',null,'farm-controls');
    function number(id,caption,min,max,initial){
      const label=element('label',caption);
      const input=element('input');
      input.type='number'; input.inputMode='numeric'; input.required=true;
      input.id='farm-'+id; input.min=min;input.max=max;input.step=1;
      input.value=state[id]??initial;
      if(!input.validity.valid)input.value=initial;
      label.append(input);controls.append(label);
      return input;
    }
    const minutes=number('minutes',tr('周回時間（分）','Duration (min)'),1,1440,60);
    const travel=number('travel',tr('1体ごとの移動（秒）','Travel per boss (s)'),0,300,0);
    const delay=number('delay',tr('入り直し（秒）','Re-entry (s)'),1,300,30);
    const toggle=element('label',null,'farm-check');
    const rejoin=element('input');
    rejoin.type='checkbox';rejoin.id='farm-rejoin';rejoin.checked=state.rejoin===true;
    toggle.append(rejoin,tr('狙った中ボスがいなくなったら入り直す','Re-enter when no targets remain'));
    host.append(controls,toggle);
    host.append(element('p',tr(
      '開始時と5分ごとに5種類から重複なしで3体が等確率で出現。出現した対象を優先順に1体ずつ狙います。入り直すと再抽選し、対象がいない場合も入り直します。',
      'Three distinct bosses appear at the start and every five minutes. All ten draws are equally likely. Fight the selected bosses in priority order. Re-entry rerolls even an empty draw.'),'muted'));
    const list=element('div',null,'farm-list');
    const targets=rows.map(b=>{
      const row=element('div',null,'farm-row');
      const name=tr(b.name,b.en);
      const target=element('label',null,'farm-target');
      const box=element('input');box.type='checkbox';box.value=b.kind;
      box.checked=!Array.isArray(state.targets)||state.targets.includes(b.kind);
      const count=element('strong');
      count.dataset.kind=b.kind;
      target.append(box,element('b',name));
      const priority=element('select',null,'farm-priority');
      priority.id='farm-priority-'+b.kind;
      priority.setAttribute('aria-label',tr(name+'の優先度',name+' priority'));
      priority.add(new Option(tr('自動','Auto'),'0'));
      for(let i=1;i<=5;i++)priority.add(new Option(tr('優先 '+i,'Rank '+i),String(i)));
      const saved=state.priorities?.[b.kind];
      if(Number.isInteger(saved)&&saved>=1&&saved<=5)priority.value=String(saved);
      row.append(target,element('span',formatFieldTime(b.seconds,moncolleLocale.language)),priority,count);
      list.append(row);
      return {box,count,priority};
    });
    const total=element('div',null,'farm-total');
    total.id='farm-total';total.setAttribute('aria-live','polite');
    const heading=element('div',null,'farm-targets');
    heading.append(element('h3',tr('討伐対象と平均討伐数','Targets and average kills')));
    const all=element('button',tr('全て狙う','All targets'));
    all.type='button';
    all.onclick=()=>{
      for(const {box} of targets)box.checked=true;
      change();
    };
    const reset=element('button',tr('優先度を自動に戻す','Reset priorities'));
    reset.type='button';
    reset.onclick=()=>{
      for(const {priority} of targets)priority.value='0';
      change();
    };
    heading.append(all,reset);
    const guide=element('p',tr(
      '優先1が最優先です。番号を付けた相手の後に「自動」の相手を狙います。同じ優先度なら討伐時間が短い順です。',
      'Rank 1 goes first. Auto follows numbered targets. Ties go to the faster clear.'),'muted');
    const preview=element('p',null,'ranking-summary farm-order');
    host.append(heading,guide,list,preview,total);
    host.append(element('p',tr(
      '各戦はHP満タンで開始。出現から5分未満かつ周回終了までに倒した分だけを数えます。倒し切れない相手が残れば次の出現まで待ちます。',
      'Start each fight at full HP. Only kills before despawn and by the end of the run count. Wait for the next wave if a target survives.'),'muted'));
    function update(){
      delay.disabled=!rejoin.checked;
      const valid=[minutes,travel,delay].every(input=>input.checkValidity());
      const selected=targets.filter(t=>t.box.checked).map(t=>t.box.value);
      const priorities={};
      for(const {box,priority} of targets){
        priority.disabled=!box.checked;
        if(+priority.value)priorities[box.value]=+priority.value;
      }
      const order=fieldFarmOrder(rows,selected,priorities);
      preview.hidden=!order.length;
      preview.textContent=tr('狙う順番　','Order · ')+order.map(b=>tr(b.name,b.en)).join(' → ');
      const kills=valid?fieldFarm(rows,selected,Number(minutes.value)*60,rejoin.checked?+delay.value:null,+travel.value,priorities):{};
      for(const {count,box} of targets){
        count.textContent=valid?fmt(kills[box.value])+tr(' 体',' kills'):'—';
      }
      if(!valid){
        total.textContent=tr('周回は1～1440分、移動は0～300秒、入り直しは1～300秒の整数で入力してください。','Enter whole minutes (1–1440), travel seconds (0–300) and re-entry seconds (1–300).');
        return;
      }
      state={minutes:+minutes.value,travel:+travel.value,delay:delay.disabled?(state.delay??30):+delay.value,rejoin:rejoin.checked,targets:selected,priorities};
      if(!selected.length){
        total.textContent=tr('狙う中ボスを選んでください。','Choose at least one target.');
        return;
      }
      const sum=Object.values(kills).reduce((a,b)=>a+b,0);
      total.textContent=tr(minutes.value+'分で平均 '+fmt(sum)+' 体',fmt(sum)+' kills on average in '+minutes.value+' min');
    }
    function change(){
      update();
      try{localStorage.setItem(key,JSON.stringify(state));}catch{}
    }
    controls.oninput=toggle.onchange=list.onchange=change;
    update();
  }
  window.addEventListener('storage',e=>{
    if(e.key===key){read();build();}
  });
  return {
    show(data){
      if(sourceLanguage===moncolleLocale.language && JSON.stringify(source)===JSON.stringify(data))return;
      source=data;
      build();
    }
  };
}
