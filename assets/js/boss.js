(async function(){
  'use strict';
  const $=id=>document.getElementById(id), t=moncolleLocale.t, M=moncolleBossModel;
  const storage='boss-calculator-v19', en=()=>moncolleLocale.language==='en', tr=(ja,english)=>en()?english:ja;
  const fmt=n=>Math.round(n).toLocaleString(en()?'en-US':'ja-JP');
  const bounded=(x,min,max)=>Math.max(min,Math.min(max,Math.round(Number(x)||min)));
  const positive=x=>Number.isFinite(Number(x))&&Number(x)>0?Number(x):0;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const blank=()=>({category:'normal',catalogId:'',mutation:'normal',level:1,limitBreak:0});
  let rules,state;
  function label(e){return rules.catalogLabel(e,moncolleLocale.language);}
  function normalize(c){
    const e=rules.CATALOG_BY_ID[c?.catalogId||c?.id];const category=e?.category||(Object.hasOwn(rules.CATEGORY_LABELS,c?.category)?c.category:'normal');
    return {category,catalogId:e?.id||'',mutation:Object.hasOwn(rules.MUTATIONS[category]||{},c?.mutation)?c.mutation:'normal',level:bounded(c?.level,1,150),limitBreak:rules.supportsLimitBreak(category)?bounded(c?.limitBreak,0,10):0};
  }
  function save(){try{localStorage.setItem(storage,JSON.stringify(state));}catch{}}
  function options(obj,current){return Object.entries(obj).map(([key,name])=>`<option value="${esc(key)}" ${key===current?'selected':''}>${esc(t(name))}</option>`).join('');}
  function renderRows(){
    $('catalog-lists').replaceChildren();
    for(const cat of Object.keys(rules.CATEGORY_LABELS)){
      const list=document.createElement('datalist');list.id='catalog-'+cat;
      for(const e of rules.catalogEntries(cat))list.append(new Option(label(e),label(e)));
      $('catalog-lists').append(list);
    }
    $('chars').innerHTML=state.chars.map((c,i)=>{
      const e=rules.CATALOG_BY_ID[c.catalogId],mut=rules.MUTATIONS[c.category],limit=rules.supportsLimitBreak(c.category);
      return `<div class="char"><span class="name">${esc(t('キャラ{0}',i+1))}</span><select data-i="${i}" data-k="category" aria-label="${esc(t('キャラ{0}のカテゴリ',i+1))}">${options(rules.CATEGORY_LABELS,c.category)}</select><input type="search" list="catalog-${c.category}" value="${esc(e?label(e):'')}" placeholder="${esc(t('名前・No.で検索'))}" data-i="${i}" data-role="catalog" aria-label="${esc(t('キャラ{0}のキャラ名',i+1))}">${mut?`<select data-i="${i}" data-k="mutation" aria-label="${esc(t('キャラ{0}の変異',i+1))}">${options(Object.fromEntries(Object.entries(mut).map(([k,v])=>[k,v[0]])),c.mutation)}</select>`:'<span></span>'}<div class="growth-fields ${limit?'':'single'}"><label class="char-number"><span>Lv</span><input type="number" data-i="${i}" data-k="level" min="1" max="150" step="1" value="${c.level}" aria-label="${esc(t('キャラ{0}のレベル',i+1))}"></label>${limit?`<label class="char-number"><span>${esc(t('凸'))}</span><input type="number" data-i="${i}" data-k="limitBreak" min="0" max="10" step="1" value="${c.limitBreak}" aria-label="${esc(t('キャラ{0}の凸数',i+1))}"></label>`:''}</div><div class="derived" id="derived${i}"></div></div>`;
    }).join('');
  }
  function hpKey(i){return `${state.players}:${i}`;}
  function hpValue(i){return state.overrides[hpKey(i)]||M.difficulties[i].hp[state.players-1];}
  function title(d){return en()?d.en:d.name;}
  function renderHp(){
    $('hp-fields').innerHTML=M.difficulties.map((d,i)=>`<div class="field"><label for="boss-hp-${i}">${esc(title(d))} HP</label><input id="boss-hp-${i}" data-hp="${i}" type="number" min="1" step="1" value="${hpValue(i)}"></div>`).join('');
  }
  function duration(s){const h=Math.floor(s/3600),m=Math.floor(s%3600/60),v=s%60;return en()?`${h?h+'h ':''}${m?m+'m ':''}${v}s`:`${h?h+'時間 ':''}${m?m+'分 ':''}${v}秒`;}
  function update(){
    const rows=M.resolveParty(state.chars,rules),total=M.totals(rows),other=state.players>1?state.other:0;
    rows.forEach((r,i)=>{const el=$('derived'+i);el.textContent='';const e=rules.CATALOG_BY_ID[state.chars[i].catalogId];if(!e){el.textContent=tr('未選択','Not selected');return;}if(r.unsupported){el.textContent=tr('BOSS基礎値未登録','Boss stats unavailable');return;}el.append(document.createTextNode(`HP ${fmt(r.hp)} / ${tr('攻撃','ATK')} ${fmt(r.attack)}`));el.append(document.createElement('br'));el.append(document.createTextNode(r.paired?tr('真の力','True power'):t(rules.CHARACTERS[e.character]?.label||'特性なし')));if(r.provisional){el.append(document.createElement('br'));const warn=document.createElement('span');warn.className='boss-page-warning';warn.textContent=tr('変異補正は暫定','Variant estimate');el.append(warn);}});
    $('attack').textContent=fmt(total.attack);$('dps').textContent=(total.expected/2).toLocaleString(en()?'en-US':'ja-JP',{maximumFractionDigits:1});$('hp').textContent=fmt(total.hp);
    $('results').innerHTML=M.difficulties.map((d,i)=>{const hp=hpValue(i),r=M.estimate(hp,total.expected,other),source=state.overrides[hpKey(i)]?tr('手動','Custom'):d.estimated[state.players-1]?tr('推定','Estimated'):tr('実測','Measured');return `<div class="stat"><h3>${esc(title(d))}</h3><div class="value" id="time${i}">${r?esc(duration(r.seconds)):'—'}</div><div class="small">HP ${fmt(hp)}（${source}）</div><div class="small">${tr('攻撃回数','Attack cycles')}：${r?fmt(r.attacks):'—'}</div><div class="small">${tr('合計期待DPS','Combined DPS')}：${(total.expected/2+other).toLocaleString(en()?'en-US':'ja-JP',{maximumFractionDigits:1})}</div></div>`;}).join('');
    $('hp-note').textContent=tr('最高のソロHPは3,979,800を初期値にしています。別の実測値がある場合は下から変更できます。','Highest solo HP defaults to 3,979,800. Adjust below if your measured HP differs.');
    $('trait-note').textContent=tr('攻撃力は特性を掛ける前の合計です。期待DPSには火力特性を含みます。','Total attack excludes random traits; expected DPS includes their average effect.');
    $('other').disabled=state.players===1;save();
  }
  function localize(){for(const el of document.querySelectorAll('[data-en]')){el.dataset.ja??=el.textContent;el.textContent=en()?el.dataset.en:el.dataset.ja;}renderRows();renderHp();update();}
  function match(c,query){const q=query.trim().toLowerCase();if(!q)return null;return rules.catalogEntries(c.category).find(e=>[label(e),e.name,e.nameEn,e.id,e.no==null?'':String(e.no),e.no==null?'':`no.${e.no}`].some(v=>v&&String(v).toLowerCase()===q));}
  function catalogInput(el,commit){const c=state.chars[+el.dataset.i],e=match(c,el.value);c.catalogId=e?.id||'';if(commit&&e)el.value=label(e);update();}
  try{
    let data;if(location.protocol==='file:'){await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='../assets/data/characters.local.js';s.onload=resolve;s.onerror=()=>reject(Error('characters.local.js'));document.head.append(s);});data=window.moncolleLocalCatalog;}else{const r=await fetch('../assets/data/characters.json',{cache:'no-cache'});if(!r.ok)throw Error('characters.json HTTP '+r.status);data=await r.json();}
    rules=createMoncolleCharacters(data);state={chars:Array.from({length:3},blank),players:1,other:0,overrides:{}};
    try{const old=JSON.parse(localStorage.getItem(storage)||'null');if(old){if(Array.isArray(old.chars)&&old.chars.length===3)state.chars=old.chars.map(normalize);state.players=bounded(old.players,1,4);state.other=positive(old.other);for(const [k,v] of Object.entries(old.overrides||{}))if(/^[1-4]:[0-3]$/.test(k)&&positive(v))state.overrides[k]=positive(v);}}catch{}
    $('players').value=state.players;$('other').value=state.other;
    $('chars').addEventListener('input',ev=>{const el=ev.target;if(el.dataset.role==='catalog'){catalogInput(el,false);return;}if(el.dataset.k==='level'||el.dataset.k==='limitBreak'){if(el.value==='')return;state.chars[+el.dataset.i][el.dataset.k]=bounded(el.value,el.dataset.k==='level'?1:0,el.dataset.k==='level'?150:10);update();}});
    $('chars').addEventListener('change',ev=>{const el=ev.target,i=+el.dataset.i,c=state.chars[i];if(!c)return;if(el.dataset.role==='catalog'){catalogInput(el,true);return;}switch(el.dataset.k){case 'category':state.chars[i]=normalize({...blank(),category:el.value,level:c.level});renderRows();break;case 'mutation':c.mutation=el.value;break;case 'level':case 'limitBreak':c[el.dataset.k]=bounded(el.value,el.dataset.k==='level'?1:0,el.dataset.k==='level'?150:10);el.value=c[el.dataset.k];break;}update();});
    $('chars').addEventListener('wheel',ev=>{const el=ev.target;if(document.activeElement!==el||(!el.dataset.role&&el.dataset.k!=='mutation'))return;ev.preventDefault();const c=state.chars[+el.dataset.i],step=ev.deltaY>0?1:-1;if(el.dataset.role==='catalog'){const list=rules.catalogEntries(c.category),at=list.findIndex(e=>e.id===c.catalogId),e=list[Math.max(0,Math.min(list.length-1,at+step))];if(e){el.value=label(e);catalogInput(el,true);}}else{const opts=Array.from(el.options),index=Math.max(0,Math.min(opts.length-1,el.selectedIndex+step));el.selectedIndex=index;c.mutation=el.value;update();}},{passive:false});
    $('players').addEventListener('change',()=>{state.players=bounded($('players').value,1,4);renderHp();update();});
    $('other').addEventListener('input',()=>{state.other=positive($('other').value);update();});
    $('hp-fields').addEventListener('input',ev=>{if(ev.target.dataset.hp==null)return;const v=positive(ev.target.value);if(v){state.overrides[hpKey(+ev.target.dataset.hp)]=v;update();}});
    $('hp-fields').addEventListener('change',ev=>{if(ev.target.dataset.hp!=null)ev.target.value=hpValue(+ev.target.dataset.hp);});
    $('reset-hp').addEventListener('click',()=>{for(let i=0;i<4;i++)delete state.overrides[hpKey(i)];renderHp();update();});
    window.addEventListener('moncolle-language',localize);localize();$('startup-status').hidden=true;
  }catch(error){console.error(error);$('startup-status').textContent=t('計算機を起動できませんでした。{0}',error.message);}
})();
