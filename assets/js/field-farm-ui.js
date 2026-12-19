// Stage and gear pages share targets and timing but never overwrite the party.
function createFieldFarm(host, gearPage=false){
  const {tr}=gearUI;
  const key='moncolle-field-farm-v28';
  let state={}, source={}, reward, sourceLanguage;
  function read(){
    try{state=JSON.parse(localStorage.getItem(key))||{};}catch{state={};}
  }
  read();
  const fmt=n=>Number(n.toFixed(3)).toLocaleString('en-US');
  const find=id=>host.querySelector('#'+id);
  const element=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  function build(){
    sourceLanguage=moncolleLocale.language;
    const {rows=[],party='',settings={},fromFile=false}=source;
    host.replaceChildren(element('h2',tr('中ボス周回','Field boss farming')));
    const help=element('p',null,'muted');
    if(gearPage){
      const link=element('a',tr('ステージ計算機','Stage calculator'));
      link.href='../index.html#fieldTab';
      help.append(link,tr('の保存編成を使用。別の端末やローカル版では、ステージの設定ファイルも読み込めます。',' · Uses the saved party. You can also load a stage settings file.'));
      const label=element('label',tr('ステージ設定を読み込む','Load stage settings'),'farm-import');
      const file=element('input');
      file.type='file';file.accept='.json';file.id='farm-file';
      file.onchange=async()=>{
        if(!file.files.length)return;
        try{
          const data=JSON.parse(await file.files[0].text());
          source=loadStageParty(data);
          imported=data;
          source.fromFile=true;
          build();
        }catch{find('farm-error').textContent=tr('ステージ設定を読み込めません。','Invalid stage settings.');}
      };
      label.append(file);
      help.append(label,element('span',null,'warn'));
      help.lastChild.id='farm-error';
      if(fromFile){
        const reset=element('button',tr('保存編成に戻す','Use saved party'));
        reset.type='button';reset.onclick=refresh;
        help.append(reset);
      }
      host.append(help);
    }
    if(!rows.length){
      host.append(element('p',tr('ステージ計算機で攻撃できるキャラを編成してください。おすすめの場合は先に編成に反映してください。','Add an attacker in the stage calculator. Apply a suggested party first to use it here.'),'muted'));
      return;
    }
    const basis=settings.base==='stage'?tr('通常戦','Stage'):tr('レイド戦','Raid');
    const label=fromFile?tr('読込編成','Loaded party'):tr('現在の編成','Current party');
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
      '開始時と5分ごとに5種類から重複なしで3体が等確率で出現。チェックした相手を討伐時間が短い順に1体ずつ狙います。入り直すと再抽選し、対象がいない場合も入り直します。',
      'Three distinct bosses appear at the start and every five minutes. All ten draws are equally likely. Fight checked targets one at a time, fastest first. Re-entry rerolls even an empty draw.'),'muted'));
    const list=element('div',null,'farm-list');
    const targets=rows.map(b=>{
      const row=element('label',null,'farm-row');
      const box=element('input');box.type='checkbox';box.value=b.kind;
      box.checked=!Array.isArray(state.targets)||state.targets.includes(b.kind);
      const count=element('strong');
      count.dataset.kind=b.kind;
      row.append(box,element('b',tr(b.name,b.en)),element('span',formatFieldTime(b.seconds,moncolleLocale.language)),count);
      list.append(row);
      return {box,count};
    });
    const total=element('div',null,'farm-total');
    total.id='farm-total';total.setAttribute('aria-live','polite');
    const heading=element('div',null,'farm-targets');
    heading.append(element('h3',tr('討伐対象と平均討伐数','Targets and average kills')));
    const preset=(text,kind)=>{
      const button=element('button',text);
      button.type='button';
      button.onclick=()=>{
        for(const {box} of targets)box.checked=!kind||box.value===kind;
        change();
      };
      heading.append(button);
    };
    if(reward){
      const boss=rows.find(b=>b.kind===reward.kind);
      preset(tr(boss.name+'だけ狙う','Only '+boss.en),reward.kind);
    }
    preset(tr('全て狙う','All targets'));
    host.append(heading,list,total);
    host.append(element('p',tr(
      '各戦はHP満タンで開始。出現から5分未満かつ周回終了までに倒した分だけを数えます。倒し切れない相手が残れば次の出現まで待ちます。',
      'Start each fight at full HP. Only kills before despawn and by the end of the run count. Wait for the next wave if a target survives.'),'muted'));
    function update(){
      delay.disabled=!rejoin.checked;
      const valid=[minutes,travel,delay].every(input=>input.checkValidity());
      const selected=targets.filter(t=>t.box.checked).map(t=>t.box.value);
      const kills=valid?fieldFarm(rows,selected,Number(minutes.value)*60,rejoin.checked?+delay.value:null,+travel.value):{};
      for(const {count,box} of targets){
        count.textContent=valid?fmt(kills[box.value])+tr(' 体',' kills'):'—';
      }
      if(!valid){
        total.textContent=tr('周回は1～1440分、移動は0～300秒、入り直しは1～300秒の整数で入力してください。','Enter whole minutes (1–1440), travel seconds (0–300) and re-entry seconds (1–300).');
        return;
      }
      state={minutes:+minutes.value,travel:+travel.value,delay:delay.disabled?(state.delay??30):+delay.value,rejoin:rejoin.checked,targets:selected};
      if(!selected.length){
        total.textContent=tr('狙う中ボスを選んでください。','Choose at least one target.');
        return;
      }
      const sum=Object.values(kills).reduce((a,b)=>a+b,0);
      total.textContent=tr(minutes.value+'分で平均 '+fmt(sum)+' 体',fmt(sum)+' kills on average in '+minutes.value+' min');
      if(reward){
        const mean=kills[reward.kind]*reward.rate;
        total.append(element('div',reward.label+' · '+tr('平均 ','Avg. ')+fmt(mean)+reward.unit));
      }
    }
    function change(){
      update();
      try{localStorage.setItem(key,JSON.stringify(state));}catch{}
    }
    controls.oninput=toggle.onchange=list.onchange=change;
    update();
  }
  let rules,simulation,imported;
  function loadStageParty(data){
    if(!Array.isArray(data?.chars)||data.chars.length!==7)throw Error('Invalid party');
    rules??=createMoncolleCharacters(window.moncolleLocalCatalog);
    simulation??=createMoncolleSimulation(rules);
    const {normalizeChar}=stageInputs(rules);
    return stageFieldData({...data,chars:data.chars.map(normalizeChar)},rules,simulation);
  }
  function refresh(){
    imported=null;
    try{
      const raw=readStageParty();
      source=raw?loadStageParty(JSON.parse(raw)):{};
    }catch{source={};}
    build();
  }
  window.addEventListener('storage',e=>{
    if(e.key===key){read();build();}
    if(gearPage && !source.fromFile && (e.key===stageStorageKey||e.key===null))refresh();
  });
  return {
    show(data){
      if(sourceLanguage===moncolleLocale.language && JSON.stringify(source)===JSON.stringify(data))return;
      source=data;
      build();
    },
    setReward(value){
      reward=value;
      if(imported){
        source={...loadStageParty(imported),fromFile:true};
        build();
      }else refresh();
    }
  };
}
