function initializeMoncolleRoster(rules, store, onApplied) {
  const { t } = moncolleLocale;
  const $ = id => document.getElementById(id);
  const owned = $('owned-roster');
  const catalog = $('roster-catalog-grid');
  const category = $('roster-category');
  const search = $('roster-search');
  const goal = $('roster-goal');
  const button = $('roster-recommend');
  const status = $('roster-status');
  const result = $('roster-result');
  let generation = 0;
  let recommendation;
  let running = false;
  let message = '';

  const label = entry => rules.catalogLabel(entry, moncolleLocale.language);
  const plainName = entry => moncolleLocale.language === 'en' ? entry.nameEn || entry.name : entry.name;
  const normalize = value => String(value).normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '');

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
    image.width = 261;
    image.height = 286;
    image.src = (store.iconBase || './icon/') + entry.id + '.png';
    if (lazy) image.loading = 'lazy';
    image.addEventListener('error', () => { image.hidden = true; });
    frame.append(fallback, image);
    return frame;
  }

  function updateStatus() {
    const empty = store.get().length === 0;
    button.disabled = running || empty;
    result.hidden = !recommendation;
    status.textContent = t(running ? '手持ちから編成を比較中…' : message);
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
    row.append(element('span', 'roster-copy-number', t('{0}体目', number)));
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
      if (key === 'level') {
        for (const [level, label] of [[100, 'Lv100'], [max, t('レベマ')]]) {
          const button = element('button', '', label);
          button.type = 'button';
          button.setAttribute('aria-label', t('{0}の{1}体目をLv{2}に設定', plainName(entry), number, level));
          button.addEventListener('click', () => {
            input.value = level;
            updateCopy(input);
          });
          shortcuts.append(button);
        }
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
    gearUI.strip(row,item,plainName(entry)+' · '+t('{0}体目',number),gear=>{
      const items=[...store.get()];
      if(items[index]?.catalogId!==item.catalogId)return;
      items[index]={...items[index],gear};
      store.set(items);
      invalidate();
      renderOwned();
    },true);
    return row;
  }

  const pool = element('section','spare-gear');
  owned.before(pool);
  const gearDraft=new Map();
  function renderSpares(){
    const {tr,name,summary}=gearUI;
    const {types,combatKinds}=rules.gear;
    const kinds=store.fieldBoss?Object.keys(types):combatKinds;
    const saved=store.spares.get(), rows=saved.filter(g=>kinds.includes(g.kind));
    const title=element('h3','',tr('手持ちの装備','Gear inventory')+' · '+rows.reduce((s,g)=>s+g.qty,0)+tr('個',''));
    const hint=element('p','gear-hint',tr('効果を入力して画像を押すと1個追加します。キャラに固定した装備はここに含めません。','Enter the effect and tap an image to add one spare. Do not include items already assigned to a monster.'));
    const cards=element('div','equipment-gallery');
    const list=element('div','spare-list');
    list.setAttribute('aria-live','polite');
    function commit(items){
      store.spares.set(items);
      invalidate();
      renderSpares();
    }
    for(const k of kinds){
      const {base,step,scale}=types[k];
      const cell=element('div','equipment-cell');
      const button=element('button','roster-card equipment-add');
      button.type='button';
      button.dataset.addGear=k;
      button.setAttribute('aria-label',tr(name(k)+'を1個追加','Add one '+name(k)));
      const count=rows.filter(g=>g.kind===k).reduce((s,g)=>s+g.qty,0);
      button.append(gearUI.picture(k),element('span','roster-card-name',name(k)));
      if(count)button.append(element('span','roster-count','×'+count));
      const field=element('label','gear-amount');
      const input=element('input');
      input.type='number';input.inputMode=scale===1?'numeric':'decimal';
      input.min=base/scale;input.max=(base+21*step)/scale;input.step=step/scale;
      input.dataset.effect=k;input.required=true;
      input.value=gearDraft.get(k)??input.min;
      input.setAttribute('aria-label',name(k)+' · '+tr(...gearUI.desc[k]));
      input.oninput=()=>{input.setCustomValidity('');gearDraft.set(k,input.value);};
      const unit=k==='bell'?'×':k==='pouch'?tr('個','pcs'):'%';
      if(k==='bell')field.append(unit,input);else field.append(input,unit);
      const add=()=>{
        if(!input.reportValidity())return;
        const ticks=Math.round(input.valueAsNumber*scale);
        if(saved.some(g=>g.kind===k && g.ticks===ticks && g.qty>=999)){
          input.setCustomValidity(tr('同じ効果は999個までです。','Maximum 999 per effect.'));
          input.reportValidity();input.setCustomValidity('');return;
        }
        gearDraft.set(k,input.value);
        commit([...saved,{kind:k,ticks,qty:1}]);
        pool.querySelector('[data-add-gear="'+k+'"]').focus({preventScroll:true});
      };
      button.onclick=add;
      input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add();}};
      cell.append(button,field);
      cards.append(cell);
    }
    for(const g of rows){
      const row=element('div','spare-row');
      const text=element('span');
      text.append(gearUI.picture(g.kind),summary(g));
      const adjust=n=>commit(saved.map(entry=>entry===g?{...entry,qty:n}:entry));
      const change=(label,delta)=>{
        const btn=element('button','',label);
        btn.type='button';
        btn.disabled=delta>0 && g.qty>=999;
        btn.setAttribute('aria-label',summary(g)+(delta>0?tr('を1個追加',' add one'):tr('を1個減らす',' remove one')));
        btn.onclick=()=>adjust(g.qty+delta);
        return btn;
      };
      const qty=element('input');
      qty.type='number';qty.min=1;qty.max=999;qty.step=1;qty.required=true;qty.value=g.qty;
      qty.setAttribute('aria-label',summary(g)+tr('の個数',' quantity'));
      qty.onchange=()=>{if(qty.checkValidity())adjust(+qty.value);else qty.value=g.qty;};
      const remove=element('button','spare-remove',tr('削除','Remove'));
      remove.type='button';remove.onclick=()=>adjust(0);
      row.append(text,change('−',-1),qty,change('＋',1),remove);
      list.append(row);
    }
    const info=element('p','gear-hint',tr('腕輪は火力、お守りと盾は耐久を補うように空き枠に配ります。','Bracelets go to strong attackers. Charms and shields help less durable monsters.'));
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
      if(recommendation.field){
        const seconds=recommendation.seconds;
        const period=seconds?seconds+gearUI.tr('秒',' s'):gearUI.tr('初撃','Hit');
        card.append(element('strong','field-score',period+' '+rules.formatStat(recommendation.contributions[i])));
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
    store.set([...items, { ...previous, catalogId, gear:[] }]);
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
    items[index] = { ...items[index], [key]: field.value };
    store.set(items);
    field.value = store.get()[index][key];
    invalidate();
  }
  owned.addEventListener('change', event => updateCopy(event.target));

  button.addEventListener('click', async () => {
    invalidate();
    const current = generation;
    running = true;
    updateStatus();
    try {
      const found = await store.recommend(store.get(), goal.value, () => generation === current);
      if (current !== generation) return;
      if (found?.invalidSettings) {
        message = '倍率・目標の入力範囲を確認してください。';
      } else if (found?.message) {
        message = found.message;
      } else if (found) {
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
    if (chosen && store.apply(chosen.items)) onApplied(chosen);
  });
  for (const id of store.watch || []) $(id).addEventListener('input', invalidate);
  search.addEventListener('input', renderCatalog);
  category.addEventListener('change', renderCatalog);
  function updateMode(){
    if(!store.fieldBoss)return;
    const field=goal.value==='field';
    $('burst-controls').hidden=!field;
    $('burst-guide').hidden=!field;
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
