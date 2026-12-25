// Both party editors handle the input event to recalculate and save the active slot.
function addGrowthShortcuts(container){
  const {t}=moncolleLocale;
  for(const input of container.querySelectorAll('.growth-fields input')){
    const button=document.createElement('button');
    button.type='button';
    button.className='growth-max';
    button.dataset.maxFor=input.dataset.k;
    button.textContent=t(input.dataset.k==='level'?'レベマ':'完凸');
    button.setAttribute('aria-label',t('キャラ{0}',Number(input.dataset.i)+1)+' · '+button.textContent);
    button.onclick=()=>{
      input.value=input.max;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    };
    input.closest('.growth-fields').append(button);
  }
}

function createRosterView(rules,store={}){
  const rosterVersion='2.9.0';
  const plainName = entry => moncolleLocale.language === 'en' ? entry.nameEn || entry.name : entry.name;
  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = value;
    return node;
  }

  function icon(entry, lazy = false) {
    const frame = element('span', 'roster-icon');
    const fallback = element('span', 'roster-icon-fallback', entry.no || plainName(entry).slice(0, 2));
    fallback.setAttribute('aria-hidden', 'true');
    const image = element('img');
    image.alt = '';
    image.width = image.height = 320;
    image.src = (store.iconBase || './icon/') + entry.id + '.png?v=' + rosterVersion;
    image.addEventListener('load', () => { fallback.hidden = true; });
    if (lazy) image.loading = 'lazy';
    image.addEventListener('error', () => { image.hidden = true; });
    frame.append(fallback, image);
    return frame;
  }

  function partyCard({character:c, index, width = 1, power}) {
    const {t} = moncolleLocale;
    const {CATALOG_BY_ID, MUTATIONS, supportsLimitBreak, formatStat} = rules;
    const manual = c.category === 'manual';
    const entry = CATALOG_BY_ID[manual ? c.manualCharacter : c.catalogId];
    const name = (manual && c.manualName.trim()) || (entry ? plainName(entry) : t('手動入力'));
    const card = element('li', 'stage-member');
    card.style.gridColumn = 'span ' + width;
    const meta = element('div', 'stage-member-meta');
    meta.append(element('span', 'stage-member-slot', width === 2 ? (index+1)+'–'+(index+2) : index+1));
    if (c.mutation !== 'normal' && MUTATIONS[c.category]?.[c.mutation]) {
      meta.append(element('span', 'stage-member-form', t(MUTATIONS[c.category][c.mutation][0])));
    }
    if (supportsLimitBreak(c.category) && Number(c.limitBreak) > 0) {
      meta.append(element('span', 'stage-member-lb', t('{0}凸', c.limitBreak)));
    }
    const portrait = entry ? icon(entry) : element('span', 'roster-icon', '?');
    const details = element('div', 'stage-member-details');
    const equipment = rules.gear.combat(c.gear);
    for (const kind of rules.gear.combatKinds) {
      const slot = element('span', 'stage-member-gear');
      const item = equipment.find(g => g.kind === kind);
      if (item) {
        const image = gearUI.picture(kind);
        image.alt = image.title = gearUI.summary(item);
        slot.append(image);
      }
      details.append(slot);
    }
    details.append(element('span', 'stage-member-level', 'Lv' + c.level));
    const attack = element('strong', 'stage-member-power', formatStat(power, 'bag'));
    attack.setAttribute('aria-label', t('攻撃 {0}', attack.textContent));
    const arm = element('span', '', '💪');
    arm.setAttribute('aria-hidden', 'true');
    attack.prepend(arm);
    card.append(meta, element('strong', 'stage-member-name', name), portrait, details, attack);
    return card;
  }

  function fieldTimes(rows){
    const {tr}=gearUI;
    const panel=element('section','field-times');
    panel.append(element('h3','',tr('中ボスの討伐時間（目安）','Estimated field boss clears')));
    const list=element('div','field-targets');
    for(const {kind,id,hp,hit,seconds} of rows){
      const link=element('a');
      link.href='./gear/index.html?field='+kind+'#loot-title';
      const time=formatFieldTime(seconds,moncolleLocale.language);
      const portraits=element('span','field-portraits');
      portraits.append(icon(rules.CATALOG_BY_ID[id]),gearUI.picture(kind));
      link.append(portraits,element('strong','',plainName(rules.CATALOG_BY_ID[id])),
        element('b','',time),element('span','','HP '+hp.toLocaleString('en-US')),
        element('span','',tr('攻撃力 約','ATK ~')+hit.toLocaleString('en-US')),
        element('span','field-link',gearUI.name(kind)+' ↗'));
      list.append(link);
    }
    panel.append(list,element('p','muted',tr(
      '敵味方とも命中率100%。味方はHP満タンで開始し、0秒に初撃を放ちます。以降はキャラごとの間隔で攻撃します。中ボスは攻撃してきた味方を約1.43秒ごとに狙います。復活は5秒後で、再攻撃まで被弾しないと仮定。敵の攻撃力は画像からの推定で、移動時間は含みません。',
      'Both sides always hit. Allies start at full HP and strike at 0s, then at individual intervals. Every ~1.43s the boss hits allies who have attacked it. Allies revive after 5s and are assumed safe until they attack again. Enemy ATK is estimated from HP bars. Travel is excluded.')));
    return panel;
  }
  return {element,icon,plainName,rosterVersion,fieldTimes,partyCard};
}

function initializeMoncolleRoster(rules, store, onApplied) {
  const { t } = moncolleLocale;
  const $ = id => document.getElementById(id);
  const owned = $('owned-roster');
  const catalog = $('roster-catalog-grid');
  const category = $('roster-category');
  const search = $('roster-search');
  const {element,icon,plainName,rosterVersion}=createRosterView(rules,store);
  const goal = $('roster-goal');
  const button = $('roster-recommend');
  const status = $('roster-status');
  const result = $('roster-result');
  const mustKey = store.fieldBoss ? 'mustStage' : 'mustBoss';
  const fixedBar = element('div', 'roster-fixed-bar');
  const fixedCount = element('strong');
  const clearFixed = element('button');
  clearFixed.type = 'button';
  fixedBar.append(fixedCount, clearFixed);
  owned.after(fixedBar);
  clearFixed.addEventListener('click', () => {
    store.set(store.get().map(item => ({ ...item, [mustKey]: false })));
    for (const checkbox of owned.querySelectorAll('input[type="checkbox"]')) checkbox.checked = false;
    invalidate();
    goal.focus({preventScroll:true});
  });
  const cancel=element('button');
  cancel.type='button';
  cancel.hidden=true;
  cancel.addEventListener('click',invalidate);
  if (!store.fieldBoss) button.after(cancel);
  function progress(done,total) {
    const count=done.toLocaleString()+' / '+total.toLocaleString();
    status.textContent=done<total
      ? gearUI.tr('編成と装備を比較中　','Comparing loadouts · ')+count
      : gearUI.tr('上位の候補を再試行中…　','Retesting finalists · ')+count;
  }
  let generation = 0;
  let recommendation;
  let running = false;
  let message = '';

  const label = entry => rules.catalogLabel(entry, moncolleLocale.language);
  const normalize = value => String(value).normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '');

  function updateStatus() {
    const items = store.get();
    const { required, used, message: warning } = store.fieldBoss
      ? requiredStageSlots(items, stagePartySize, stageSlotCost, $('roster-size').value === 'seven')
      : { required: items.filter(item => item.mustBoss) };
    const problem = warning || (!store.fieldBoss && required.length > 3
      ? 'ボス戦で「必ず入れる」を指定できるのは3体までです。' : '');
    fixedBar.hidden = !required.length;
    fixedCount.textContent = store.fieldBoss
      ? t('必ず入れる · {0}体（{1}/7枠）', required.length, used)
      : t('必ず入れる · {0}/3体', required.length);
    clearFixed.textContent = t('指定をすべて解除');
    cancel.hidden = !running;
    cancel.textContent = gearUI.tr('計算を中止','Cancel');
    button.disabled = running || !items.length || !!problem;
    result.hidden = !recommendation;
    if(!recommendation)store.showFieldTimes?.();
    status.classList.toggle('roster-warning', !!(problem || message));
    status.textContent = t(problem || (running ? '手持ちから編成を比較中…' : message));
  }

  function invalidate() {
    generation++;
    running = false;
    recommendation = undefined;
    message = '';
    updateStatus();
  }

  function renderCatalogCounts() {
    const counts = new Map();
    for (const item of store.get()) counts.set(item.catalogId, (counts.get(item.catalogId) || 0) + 1);
    for (const card of catalog.children) {
      const count = counts.get(card.dataset.catalogId) || 0;
      const badge = card.querySelector('.roster-count');
      badge.textContent = '×' + count;
      badge.hidden = count === 0;
    }
  }

  function renderCatalog() {
    const query = normalize(search.value);
    const items = category.value ? rules.catalogEntries(category.value) : rules.CATALOG;
    const cards = items.filter(entry => !query || [entry.name, entry.nameEn || '', label(entry), entry.id,
      entry.no ? 'No.' + entry.no : '',
    ].some(value => normalize(value).includes(query))).map(entry => {
      const card = element('button', 'roster-card');
      card.type = 'button';
      card.dataset.catalogId = entry.id;
      card.setAttribute('aria-label', t('{0}を手持ちに追加', label(entry)));
      card.append(icon(entry, true), element('span', 'roster-card-name', plainName(entry)),
        element('span', 'roster-count'));
      return card;
    });
    catalog.replaceChildren(...cards);
    $('roster-no-matches').hidden = cards.length > 0;
    renderCatalogCounts();
  }

  function editor(item, index, number, entry) {
    const row = element('div', 'roster-copy');
    const header = element('div', 'roster-copy-header');
    const toggle = element('label', 'roster-must');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.checked = !!item[mustKey];
    checkbox.dataset.index = index;
    checkbox.dataset.key = mustKey;
    checkbox.setAttribute('aria-label', t('{0}の{1}体目を必ず入れる', plainName(entry), number));
    toggle.append(checkbox, t('必ず入れる'));
    header.append(element('span', 'roster-copy-number', t('{0}体目', number)), toggle);
    row.append(header);
    const controls = [
      ['level', 'Lv', 1, 150],
      ...(rules.supportsLimitBreak(entry.category) ? [['limitBreak', '凸', 0, 10]] : []),
    ];
    const fields = element('div', 'roster-copy-fields');
    const shortcuts = element('div', 'roster-level-shortcuts');
    for (const [key, name, min, max] of controls) {
      const field = element('label', 'field');
      const input = element('input');
      input.type = 'number';
      input.min = min;
      input.max = max;
      input.step = 1;
      input.value = item[key];
      input.dataset.index = index;
      input.dataset.key = key;
      input.setAttribute('aria-label', t('{0} {1}体目の{2}', plainName(entry), number, t(name)));
      field.append(element('span', '', t(name)), input);
      fields.append(field);
      const presets = key === 'level' ? [[100, 'Lv100'], [max, t('レベマ')]] : [[max, t('完凸')]];
      for (const [value, label] of presets) {
        const button = element('button', '', label);
        button.type = 'button';
        const description = key === 'level' ? '{0}の{1}体目をLv{2}に設定' : '{0}の{1}体目を完凸（{2}凸）に設定';
        button.setAttribute('aria-label', t(description, plainName(entry), number, value));
        button.addEventListener('click', () => {
          input.value = value;
          updateCopy(input);
        });
        shortcuts.append(button);
      }
    }
    fields.append(shortcuts);
    const mutations = rules.MUTATIONS[entry.category];
    if (mutations) {
      const field = element('label', 'field roster-mutation');
      const select = element('select');
      select.dataset.index = index;
      select.dataset.key = 'mutation';
      select.setAttribute('aria-label', t('{0} {1}体目の{2}', plainName(entry), number, t('変異')));
      for (const [id, [name]] of Object.entries(mutations)) select.add(new Option(t(name), id));
      select.value = item.mutation;
      field.append(element('span', '', t('変異')), select);
      fields.append(field);
    }
    row.append(fields);
    return row;
  }

  const pool = element('section','spare-gear');
  owned.before(pool);
  function renderSpares(){
    const {tr,name}=gearUI;
    const {types,combatKinds}=rules.gear;
    const kinds=store.fieldBoss?Object.keys(types):combatKinds;
    const saved=store.spares.get();
    const groups=Object.fromEntries(Object.keys(types).map(k=>[k,saved.filter(g=>g.kind===k)]));
    const title=element('h3');
    const hint=element('p','gear-hint',tr('装備ごとに所持数を決めて、1個ずつ効果を入力します。おすすめ編成に自動で割り当てます。','Set the quantity for each type, then enter the effect of each copy. Gear is assigned automatically to the recommended party.'));
    const cards=element('div','equipment-gallery');
    const list=element('div','spare-list');
    function updateTitle(){
      const total=kinds.reduce((n,k)=>n+groups[k].length,0);
      title.replaceChildren(tr('手持ちの装備','Gear inventory')+' · '+total+tr('個',''),element('span','version','v'+rosterVersion));
    }
    function saveCopies(){
      store.spares.set(Object.values(groups).flat());
      invalidate();
      updateTitle();
    }
    updateTitle();
    for(const k of kinds){
      const {base,step,scale}=types[k];
      const items=groups[k];
      const cell=element('div','equipment-cell');
      const section=element('section','spare-group');
      const fields=element('div','spare-fields');
      const heading=element('h4');
      heading.append(gearUI.picture(k),name(k),element('span','',tr(...gearUI.desc[k])));
      section.append(heading,fields);
      list.append(section);

      const control=(text,label,cls='')=>{
        const btn=element('button',cls,text);
        btn.type='button';
        btn.setAttribute('aria-label',label);
        return btn;
      };
      const addLabel=tr(name(k)+'を1個追加','Add one '+name(k));
      const picture=control('',addLabel,'roster-card equipment-add');
      picture.dataset.addGear=k;
      picture.append(gearUI.picture(k),element('span','roster-card-name',name(k)));
      const counter=element('div','gear-counter');
      const minus=control('−',tr(name(k)+'の最後の1個を外す','Remove last '+name(k)));
      const plus=control('＋',addLabel);
      const qty=element('input');
      qty.type='number';qty.inputMode='numeric';qty.min=0;qty.max=Math.max(999,items.length);
      qty.step=1;qty.required=true;qty.dataset.gearCount=k;
      qty.setAttribute('aria-label',name(k)+tr('の所持数',' quantity'));
      counter.append(minus,qty,plus);
      cell.append(picture,counter);
      cards.append(cell);

      function renderCopies(){
        section.hidden=!items.length;
        minus.disabled=!items.length;
        plus.disabled=picture.disabled=items.length>=Number(qty.max);
        fields.replaceChildren(...items.map((item,i)=>{
          const row=element('div','spare-row');
          const label=element('label','gear-amount');
          const number=tr((i+1)+'個目','#'+(i+1));
          label.append(element('span','',number));
          const input=element('input');
          input.type='number';input.inputMode=scale===1?'numeric':'decimal';
          input.min=base/scale;input.max=(base+21*step)/scale;input.step=step/scale;
          input.dataset.effect=k;input.dataset.copy=i;input.required=true;
          input.value=item.ticks/scale;
          input.setAttribute('aria-label',[name(k),number,tr(...gearUI.desc[k])].join(' '));
          if(k==='bell')label.append('×',input);
          else label.append(input,k==='pouch'?tr('個','pcs'):'%');
          const edit=()=>{
            if(!input.validity.valid)return;
            const ticks=Math.round(input.valueAsNumber*scale);
            if(item.ticks===ticks)return;
            item.ticks=ticks;
            saveCopies();
          };
          input.oninput=edit;
          input.onchange=edit;
          input.onblur=()=>{input.value=item.ticks/scale;};
          input.onkeydown=e=>{
            if(e.key!=='Enter')return;
            e.preventDefault();
            if(input.reportValidity())input.blur();
          };
          const remove=control('×',tr(name(k)+'の'+number+'を削除','Remove '+name(k)+' '+number),'spare-remove');
          remove.onclick=()=>{
            items.splice(i,1);
            qty.value=items.length;
            saveCopies();
            renderCopies();
          };
          row.append(label,remove);
          return row;
        }));
      }
      // Retain the original tail while a multi-digit quantity is being edited.
      let original;
      function resize(count){
        if(count===items.length)return;
        if(count<items.length)items.length=count;
        while(items.length<count)items.push(original?.[items.length]??{kind:k,ticks:base,qty:1});
        saveCopies();
        renderCopies();
      }
      qty.value=items.length;
      qty.oninput=()=>{
        original??=items.slice();
        if(qty.validity.valid)resize(qty.valueAsNumber);
      };
      qty.onchange=()=>{if(qty.validity.valid)resize(qty.valueAsNumber);};
      qty.onblur=()=>{original=undefined;qty.value=items.length;};
      qty.onkeydown=e=>{
        if(e.key!=='Enter')return;
        e.preventDefault();
        if(qty.reportValidity())(fields.querySelector('input')??picture).focus();
      };
      const adjust=delta=>{
        original=undefined;
        resize(items.length+delta);
        qty.value=items.length;
      };
      minus.onclick=()=>adjust(-1);
      picture.onclick=plus.onclick=()=>adjust(1);
      renderCopies();
    }
    const info=element('p','gear-hint',store.fieldBoss
      ? tr('腕輪は火力、お守りと盾は耐久を補うように空き枠に配ります。','Bracelets go to strong attackers. Charms and shields help less durable monsters.')
      : tr('同じキャラに腕輪・お守り・盾を集中させる場合も含め、種類ごとに装備できる数だけ使います。','All usable pieces of each type are assigned. One monster can wear all three types.'));
    if(store.fieldBoss)info.append(tr('ポーチと鈴は中ボス報酬用です。',' Pouches and bells affect field boss loot only.'));
    pool.replaceChildren(title,hint,cards,list,info);
  }

  function renderOwned() {
    renderSpares();
    const groups = new Map();
    for (const [index, item] of store.get().entries()) {
      if (!groups.has(item.catalogId)) groups.set(item.catalogId, []);
      groups.get(item.catalogId).push({ item, index });
    }
    const cards = [];
    for (const [id, copies] of groups) {
      const entry = rules.CATALOG_BY_ID[id];
      const group = element('div', 'roster-group');
      const remove = element('button', 'roster-card roster-remove');
      remove.type = 'button';
      remove.dataset.remove = id;
      remove.setAttribute('aria-label', t('{0}を手持ちから1体外す', label(entry)));
      remove.append(icon(entry), element('span', 'roster-card-name', plainName(entry)),
        element('span', 'roster-count', '×' + copies.length));
      const editors = element('div', 'roster-copies');
      editors.append(...copies.map(({ item, index }, i) => editor(item, index, i + 1, entry)));
      group.append(remove, editors);
      cards.push(group);
    }
    owned.replaceChildren(...(cards.length ? cards : [
      element('p', 'muted', t('下の図鑑から、手持ちのキャラを追加してください。')),
    ]));
  }

  function renderResult() {
    if (!recommendation) return;
    const { items } = recommendation;
    $('roster-summary').textContent = store.summary(recommendation);
    result.querySelector('.reward-gear')?.remove();
    result.querySelector('.open-field')?.remove();
    store.showFieldTimes?.(recommendation.clearTimes);
    if(recommendation.clearTimes?.length && store.openFieldTab){
      const open=element('button','open-field',gearUI.tr('中ボスタブで討伐時間を見る','Show field boss clear times'));
      open.type='button';
      open.onclick=store.openFieldTab;
      $('roster-result-cards').after(open);
    }
    if(recommendation.rewards?.length){
      const note=element('div','reward-gear',gearUI.tr('報酬用の候補（火力計算の対象外）','Loot options (excluded from damage)'));
      for(const g of recommendation.rewards){
        const option=element('span','result-gear');
        option.append(gearUI.picture(g.kind),gearUI.summary(g));
        note.append(option);
      }
      $('roster-result-cards').after(note);
    }
    $('roster-result-cards').replaceChildren(...items.map((item,i) => {
      const entry = rules.CATALOG_BY_ID[item.catalogId];
      const card = element('li', 'roster-result-card');
      const mutation = rules.MUTATIONS[entry.category]?.[item.mutation]?.[0];
      const traits = [`Lv${item.level}`, mutation && t(mutation),
        rules.supportsLimitBreak(entry.category) && t('{0}凸', item.limitBreak),
      ].filter(Boolean).join(' · ');
      card.append(icon(entry), element('strong', '', plainName(entry)), element('span', 'muted', traits));
      if (item[mustKey]) card.append(element('span', 'roster-fixed-badge', t('指定済み')));
      if(recommendation.field){
        card.append(element('strong','field-score',gearUI.tr('貢献 ','Share ')+rules.formatStat(recommendation.contributions[i])));
      }
      for(const g of item.gear||[]){
        const badge=element('span','result-gear');
        badge.title=gearUI.summary(g);
        badge.setAttribute('aria-label',badge.title);
        badge.append(gearUI.picture(g.kind),gearUI.value(g.kind,g.ticks));
        card.append(badge);
      }
      return card;
    }));
  }

  catalog.addEventListener('click', event => {
    const card = event.target.closest('button[data-catalog-id]');
    if (!card) return;
    const catalogId = card.dataset.catalogId;
    const items = store.get();
    const previous = items.findLast(item => item.catalogId === catalogId);
    store.set([...items, { ...previous, catalogId, mustStage: false, mustBoss: false }]);
    renderOwned();
    renderCatalogCounts();
    invalidate();
  });
  owned.addEventListener('click', event => {
    const target = event.target.closest('button[data-remove]');
    if (!target) return;
    const id = target.dataset.remove;
    const items = [...store.get()];
    const index = items.findLastIndex(item => item.catalogId === id);
    if (index < 0) return;
    const position = Array.from(owned.children).indexOf(target.parentElement);
    items.splice(index, 1);
    store.set(items);
    renderOwned();
    renderCatalogCounts();
    invalidate();
    const remaining = Array.from(owned.querySelectorAll('button[data-remove]'));
    const focusTarget = remaining.find(button => button.dataset.remove === id)
      ?? remaining[Math.min(position, remaining.length - 1)]
      ?? owned;
    focusTarget.focus({ preventScroll: true });
  });
  function updateCopy(field) {
    if (!field.dataset.key) return;
    const index = Number(field.dataset.index);
    const key = field.dataset.key;
    const items = [...store.get()];
    if (!items[index]) return;
    items[index] = { ...items[index], [key]: key === mustKey ? field.checked : field.value };
    store.set(items);
    if (key !== mustKey) field.value = store.get()[index][key];
    invalidate();
  }
  owned.addEventListener('change', event => updateCopy(event.target));

  function matchesSelections(items) {
    if (includesRequiredCopies(store.get(), items, mustKey)) return true;
    recommendation = undefined;
    message = '「必ず入れる」の指定と計算結果が一致しません。ページを再読み込みして、もう一度計算してください。';
    updateStatus();
    return false;
  }

  button.addEventListener('click', async () => {
    invalidate();
    const current = generation;
    running = true;
    updateStatus();
    try {
      const found = await store.recommend(store.get(), goal.value, () => generation === current, progress);
      if (current !== generation) return;
      if (found?.invalidSettings) {
        message = '倍率・目標の入力範囲を確認してください。';
      } else if (found?.message) {
        message = found.message;
      } else if (found && matchesSelections(found.items)) {
        recommendation = found;
        renderResult();
      }
    } catch (error) {
      if (current !== generation) return;
      recommendation = undefined;
      console.error(error);
      message = 'おすすめ編成を計算できませんでした。';
    } finally {
      if (current === generation) {
        running = false;
        updateStatus();
      }
    }
  });
  $('roster-apply').addEventListener('click', () => {
    const chosen = recommendation;
    if (chosen && matchesSelections(chosen.items) && store.apply(chosen.items)){
      if(store.fieldBoss)invalidate();
      onApplied(chosen);
    }
  });
  for (const id of store.watch || []) $(id).addEventListener('input', invalidate);
  search.addEventListener('input', renderCatalog);
  category.addEventListener('change', renderCatalog);
  function updateMode(){
    if(!store.fieldBoss)return;
    const field=goal.value==='field';
    $('field-guide').hidden=!field;
    $('stage-guide').hidden=field;
  }
  goal.addEventListener('change',()=>{updateMode();invalidate();});
  updateMode();
  window.addEventListener('moncolle-roster-state', () => {
    invalidate();
    renderOwned();
    renderCatalogCounts();
  });
  function localize() {
    const selected = category.value;
    category.replaceChildren(new Option(t('すべて'), ''));
    for (const [id, name] of Object.entries(rules.CATEGORY_LABELS)) category.add(new Option(t(name), id));
    category.value = selected;
    renderCatalog();
    renderOwned();
    renderResult();
    updateStatus();
  }
  window.addEventListener('moncolle-language', localize);
  localize();
  return invalidate;
}
