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
  function renderSpares(){
    const {tr,choices,name,mark}=gearUI;
    const rows=store.spares.get();
    const title=element('h3','',tr('手持ちの装備','Gear inventory')+' · '+rows.reduce((s,g)=>s+g.qty,0)+tr('個',''));
    const hint=element('p','gear-hint',tr('キャラごとに指定した装備は固定です。ここには余っている装備を登録してください。おすすめ編成の空き枠に、腕輪は火力の高い順、お守りと盾は耐久の低い順に割り振ります。','Keep assigned gear on its owner. Add spare items here. Suggestions give bracelets to strong attackers and charms and shields to less durable monsters.'));
    const form=element('div','spare-controls');
    const kind=element('select'),ticks=element('select'),qty=element('input'),add=element('button','',tr('＋ 追加','＋ Add'));
    kind.id='spare-kind';ticks.id='spare-value';qty.id='spare-qty';add.id='spare-add';
    qty.type='number';qty.min=1;qty.max=999;qty.step=1;qty.value=1;qty.inputMode='numeric';qty.required=true;
    add.type='button';
    for(const k of rules.gear.combatKinds)kind.add(new Option(name(k),k));
    kind.value=pool.querySelector('#spare-kind')?.value||'arm';
    kind.onchange=()=>choices(ticks,kind.value,false);
    kind.onchange();
    const last=pool.querySelector('#spare-value')?.value;
    if(last)ticks.value=last;
    for(const [text,input] of [[tr('種類','Type'),kind],[tr('効果','Effect'),ticks],[tr('個数','Qty'),qty]]){
      const field=element('label','field');
      field.append(element('span','',text),input);form.append(field);
    }
    function commit(items){
      store.spares.set(items);
      invalidate();
      renderSpares();
    }
    add.onclick=()=>{
      if(!qty.reportValidity())return;
      const existing=rows.find(g=>g.kind===kind.value && g.ticks===+ticks.value);
      if((existing?.qty||0)+Number(qty.value)>999){
        qty.setCustomValidity(tr('同じ効果は合計999個までです。','Maximum 999 per value.'));
        qty.reportValidity();qty.setCustomValidity('');return;
      }
      commit([...rows,{kind:kind.value,ticks:+ticks.value,qty:+qty.value}]);
    };
    form.append(add);
    const list=element('div','spare-list');
    list.setAttribute('aria-live','polite');
    rows.forEach((g,i)=>{
      const row=element('div','spare-row');
      const text=element('span');
      text.innerHTML=mark(g.kind);
      text.append(gearUI.summary(g));
      row.append(text);
      function adjust(delta){
        const btn=element('button','',delta===1?'＋':'−');
        btn.type='button';
        btn.disabled=delta===1 && g.qty>=999;
        btn.setAttribute('aria-label',gearUI.summary(g)+(delta>0?tr('を1個追加',' add one'):tr('を1個減らす',' remove one')));
        btn.onclick=()=>commit(rows.map((entry,j)=>j===i?{...g,qty:g.qty+delta}:entry));
        return btn;
      }
      const remove=element('button','spare-remove',tr('削除','Remove'));
      remove.type='button';
      remove.onclick=()=>commit(rows.filter((_,j)=>i!==j));
      row.append(adjust(-1),element('strong','',g.qty),adjust(1),remove);
      list.append(row);
    });
    pool.replaceChildren(title,hint,form,list);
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
    $('roster-result-cards').replaceChildren(...items.map(item => {
      const entry = rules.CATALOG_BY_ID[item.catalogId];
      const card = element('li', 'roster-result-card');
      const mutation = rules.MUTATIONS[entry.category]?.[item.mutation]?.[0];
      const traits = [`Lv${item.level}`, mutation && t(mutation),
        rules.supportsLimitBreak(entry.category) && t('{0}凸', item.limitBreak),
      ].filter(Boolean).join(' · ');
      card.append(icon(entry), element('strong', '', plainName(entry)), element('span', 'muted', traits));
      if (item.gear?.length) card.append(element('small','muted',item.gear.map(gearUI.summary).join(' · ')));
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
  goal.addEventListener('change', invalidate);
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
