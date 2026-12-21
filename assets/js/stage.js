const stagePartySize = 7;

function stageSlotCost(character) {
  const id = character.category === 'manual' ? character.manualCharacter : character.catalogId;
  return id === 'tsukuyomi' ? 2 : 1;
}

function stagePartyLayout(chars) {
  const reserved = new Set();
  const overflow = new Set();
  for (let index = 0; index < chars.length; index++) {
    if (reserved.has(index) || stageSlotCost(chars[index]) === 1) continue;
    if (index + 1 >= stagePartySize) overflow.add(index);
    else reserved.add(index + 1);
  }
  return { reserved, overflow };
}

const stageStorageKey = 'stage-calculator-v27';
function readStageParty() {
  const PREVIOUS_STORAGE = 'stage-calculator-v18.10-20261127';
  const OLD_STORAGES = ['stage-calculator-v18.9-20261127', 'stage-calculator-v18.8-20261127', 'stage-calculator-v18.7-20261127', 'stage-calculator-v18.6-20261126', 'stage-calculator-v18.5-20261126', 'stage-calculator-v18.4-20261126', 'stage-calculator-v18.3-20261126', 'stage-calculator-v18-20261125', 'stage-calculator-v17.8-20261124', 'stage-calculator-v17.7-20261124', 'stage-calculator-v17.6-20261123', 'stage-calculator-v17.5-20261123', 'stage-calculator-v17.4-20261122', 'stage-calculator-v17.3-20261122', 'stage-calculator-v17.2-20261121', 'stage-calculator-v17.1-20261121', 'stage-calculator-v17-20261121', 'stage-calculator-v16-20261121', 'stage-calculator-v15-20261119', 'stage-calculator-v14-20261119', 'stage-calculator-v13-20261119', 'stage-calculator-v12-20261119', 'stage-calculator-v10-20261117'];
  return localStorage.getItem(stageStorageKey) || localStorage.getItem('stage-calculator-v19') || localStorage.getItem(PREVIOUS_STORAGE) || OLD_STORAGES.map(key => localStorage.getItem(key)).find(Boolean);
}

function stageInputs(rules) {
  const {t}=moncolleLocale;
  const {CHARACTERS,CATEGORY_LABELS,MUTATIONS,CATALOG_BY_ID,UNITS,ATTACK_PERIODS,attackType}=rules;
  const OLD_TRAIT_TO_CHARACTER = {
    none: 'none', gem: 'awakenedNyarowin', coin: 'nyarowin', both: 'kyonshina',
    boss: 'yamata', feed: 'kabochild', premium: 'ayatsuritch', roulette: 'doppa',
    heal: 'lovril', multi: 'kubinight', jk: 'jk', kingNidra: 'kingNidra',
  };

  const emptyChar = () => ({
    category:'normal', catalogId:'', mutation:'normal', level:'1', limitBreak:'0',
    manualName:'', manualAttack:'0', manualAttackUnit:'M', manualHp:'0', manualHpUnit:'M', manualType:'normal', manualCharacter:'none',
  });
  function migrateCharacter(c) {
    if (c && Object.hasOwn(CHARACTERS, c.character)) return c.character;
    return OLD_TRAIT_TO_CHARACTER[c?.trait] || 'none';
  }

  function normalizeChar(c) {
    const category = rules.savedCategory(c);
    if (Object.hasOwn(CATEGORY_LABELS, category) || category === 'manual') {
      const level = Math.min(150, Math.max(1, Math.round(Number(c.level) || 1)));
      const limitBreak = Math.min(10, Math.max(0, Math.round(Number(c.limitBreak) || 0)));
      const allowedMutation = MUTATIONS[category] || {};
      const mutation = Object.hasOwn(allowedMutation, c.mutation) ? c.mutation : 'normal';
      return {
        ...emptyChar(), ...c, gear:rules.gear.combat(c.gear), category, level:String(level), limitBreak:String(limitBreak), mutation,
        manualName: ['特性なし','特性無し'].includes(String(c.manualName || '').trim()) ? '' : String(c.manualName || ''),
        catalogId: CATALOG_BY_ID[c.catalogId]?.category === category ? c.catalogId : '',
        manualAttackUnit: Object.hasOwn(UNITS,c.manualAttackUnit) ? c.manualAttackUnit : 'M',
        manualHpUnit: Object.hasOwn(UNITS,c.manualHpUnit) ? c.manualHpUnit : 'M',
        manualType: Object.hasOwn(ATTACK_PERIODS, c.manualType) ? c.manualType : (category === 'manual' ? 'legend' : attackType(category)),
        manualCharacter: Object.hasOwn(CHARACTERS,c.manualCharacter) ? c.manualCharacter : 'none',
      };
    }
    if (!c || !Object.hasOwn(UNITS,c.unit) || !Number.isFinite(Number(c.power)) || Number(c.power) < 0) throw Error(t('戦力データが不正です'));
    const character = migrateCharacter(c);
    return {
      ...emptyChar(), category:'manual', manualName:character === 'none' ? '' : (CHARACTERS[character]?.label || ''),
      manualAttack:String(c.power), manualAttackUnit:c.unit,
      manualHp:String(Number(c.power)*20), manualHpUnit:c.unit,
      manualType:c.type === 'legend' ? 'legend' : 'normal', manualCharacter:character,
    };
  }
  return {emptyChar,normalizeChar};
}

function activeStageSlots(chars,{reserved,overflow}=stagePartyLayout(chars)){
  return chars.map((character,index)=>reserved.has(index)||overflow.has(index)
    ? {category:'normal',catalogId:'',level:'1'} : character);
}

// Use the same resolved rows as the editor, including equipment and pair bonuses.
function stagePartyPreview(chars, resolved) {
  const members = [];
  let slots = 0, power = 0;
  resolved.forEach((unit, index) => {
    if (!(unit.power > 0)) return;
    const character = chars[index];
    const width = stageSlotCost(character);
    members.push({character, index, width, power:unit.power});
    slots += width;
    power += unit.power;
  });
  return {members, slots, power};
}

function stageFieldData(state,rules,simulation){
  const slots=activeStageSlots(state.chars);
  const units=resolveFieldParty(slots,rules);
  const rows=fieldClearTimes(units,rules,simulation);
  const party=units.map((u,i)=>{
    if(!(u.power>0))return '';
    const entry=rules.CATALOG_BY_ID[slots[i].catalogId];
    const name=moncolleLocale.language==='en' ? entry?.nameEn||slots[i].manualName||'Manual' : u.name;
    return name+' Lv'+slots[i].level;
  }).filter(Boolean).join(' / ');
  return {rows,party};
}

function initializeMoncolleStage(rules) {
  'use strict';
  const { t } = moncolleLocale;
  const { CATALOG, CATALOG_BY_ID, CHARACTERS, MUTATIONS, UNITS, BOSS_MODEL,
    CATEGORY_LABELS, ATTACK_PERIODS, stageAttackPeriod, attackType, supportsLimitBreak,
    catalogEntries, formatStat, attackAtLevel, resolveParty } = rules;
  const simulation = createMoncolleSimulation(rules);
  const {fieldTimes, element, icon, plainName} = createRosterView(rules);
  const fieldFarmView=createFieldFarm(document.getElementById('field-farm'));
  function showAccuracy() {
    $('hitPreview').textContent = [7, 4, 1].map(n =>
      t('{0}体で{1}%', n, Math.round(simulation.normalHitChance(n) * 100))).join(' · ');
  }

  const catalogLabel = entry => rules.catalogLabel(entry, moncolleLocale.language);
  const matchesName = (entry, query) => [catalogLabel(entry), entry.name, entry.nameEn, entry.id]
    .some(value => value && value.toLowerCase() === query);
  const GEM_UNITS = [['QiD',48],['QD',45],['Td',42],['Dd',39],['Ud',36],['Dc',33],['No',30],['Oc',27],['Sp',24],['Sx',21],['Qi',18],['Qa',15],['T',12],['B',9],['M',6],['K',3]];
  const {emptyChar,normalizeChar}=stageInputs(rules);
  const emptyState = () => ({
    chars: Array.from({ length: stagePartySize }, emptyChar),
    roster: [],
    rebirth: '0', skill: '4.75', target: '0', targetUnit: 'QD', premiumRate: '25', enemyType: 'normal',
  });


  function validate(obj) {
    if (!obj || !Array.isArray(obj.chars) || obj.chars.length !== stagePartySize) throw Error(t('編成データが不正です'));
    const chars = obj.chars.map(normalizeChar);
    const savedSkill = Number(obj.skill);
    const savedPremiumRate = Number(obj.premiumRate);
    return {
      chars,
      roster: normalizeOwnedRoster(obj.roster, rules),
      rebirth: String(obj.rebirth ?? 0),
      skill: String(Number.isFinite(savedSkill) ? Math.min(4.75, Math.max(1, savedSkill)) : 4.75),
      target: String(obj.target ?? 0),
      targetUnit: GEM_UNITS.some(([u]) => u === obj.targetUnit) ? obj.targetUnit : 'QD',
      premiumRate: String(Number.isFinite(savedPremiumRate) ? Math.min(25, Math.max(0, Math.round(savedPremiumRate))) : 25),
      enemyType: 'normal',
    };
  }

  let state = emptyState();
  let imageReviews = [];
  try {
    const stored = readStageParty();
    if (stored) state = validate(JSON.parse(stored));
  } catch (_) {}

  const spareStorage = spareGearStorage(rules);
  const rosterStorage = ownedRosterStorage(rules,spareStorage);
  state.roster = rosterStorage.get(state.roster);
  window.addEventListener('storage', event => {
    if (event.key===spareGearKey)window.dispatchEvent(new Event('moncolle-roster-state'));
    if (event.key !== ownedRosterKey) return;
    state.roster = rosterStorage.get();
    window.dispatchEvent(new Event('moncolle-roster-state'));
  });

  const $ = id => document.getElementById(id);
  const charsEl = $('chars');
  const fitsAt = (id, index) => id !== 'tsukuyomi' || index < stagePartySize - 1;
  const choicesAt = (category, index) => catalogEntries(category).filter(entry => fitsAt(entry.id, index));
  const characterOptions = index => Object.entries(CHARACTERS).filter(([id]) =>
    fitsAt(id, index) || state.chars[index].manualCharacter === id
  ).map(([id,c]) => `<option value="${id}">${t(c.label)}</option>`).join('');
  const closeCatalog = initializeCatalogPicker(charsEl, choicesAt, catalogLabel, i => state.chars[i], (i,entry) => {
    state.chars[i].catalogId = entry.id;
    imageReviews[i] = undefined;
    updateDerivedRows();
    save();
  });
  for (const [unit] of [...GEM_UNITS].reverse()) $('targetUnit').add(new Option(unit, unit));

  function escapeAttribute(value) {
    return String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }
  function derivedHtml(r) {
    const trait = CHARACTERS[r.character] || CHARACTERS.none;
    const description = trait.trait === 'victoryTickets'
      ? t('ボス戦勝利時のチケット入手率　金×{0}・虹×{1}（重複不可）',trait.goldTicketRate,trait.rainbowTicketRate)
      : t(trait.label);
    return `HP ${formatStat(r.hp)}<br>${t('攻撃 {0}', formatStat(r.power, 'bag'))}${r.power > 0 ? t(r.character === 'typeZero' ? '（{0}秒に1回・暫定）' : '（{0}秒に1回）', stageAttackPeriod(r)) : ''}<br>${r.truePair?t('真の力｜'):''}${description}${r.trueTrio?'<br>'+t('3体の真の力：虹No.{0}相当',moncolleBossModel.trioEquivalents[r.character]):''}`;
  }
  function resolveStageParty(layout) {
    return resolveParty(activeStageSlots(state.chars,layout), state.enemyType);
  }
  function partyCard({character:c, index, width, power}) {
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
  function renderPartyPreview(resolved) {
    const {members, slots, power} = stagePartyPreview(state.chars, resolved);
    $('stage-party').hidden = !members.length;
    $('stage-party-count').textContent = t('{0}体 · {1}/7枠', members.length, slots);
    $('stage-party-power').textContent = formatStat(power);
    $('stage-party-cards').replaceChildren(...members.map(partyCard));
  }
  function updateDerivedRows() {
    const layout = stagePartyLayout(state.chars);
    const resolved = resolveStageParty(layout);
    renderPartyPreview(resolved);
    for (const [index, row] of Array.from(charsEl.children).entries()) {
      row.hidden = layout.reserved.has(index);
      if (row.hidden) continue;
      const derived = row.querySelector('[data-derived]');
      if (layout.overflow.has(index)) {
        derived.textContent = t('ツクヨミを入れるには連続した2枠が必要です。');
      } else {
        derived.innerHTML = derivedHtml(resolved[index]);
      }
      const c=state.chars[index];
      const entry=CATALOG_BY_ID[c.catalogId];
      if ((entry || c.category==='manual') && !layout.overflow.has(index)) {
        const label=t('キャラ{0}',index+1)+' · '+(entry?catalogLabel(entry):c.manualName||t('手動'));
        gearUI.strip(row,c,label,gear=>{
          state.chars[index].gear=gear;
          updateDerivedRows();
          save();
        });
      } else row.querySelector('.gear-strip')?.remove();
      const note = row.querySelector('[data-image-review]');
      const review = imageReviews[index];
      note.hidden = !review;
      if (!review) continue;
      const candidates = review.candidateIds.map(id => CATALOG_BY_ID[id]).filter(Boolean).map(catalogLabel);
      const details = [
        review.missing.length && review.missing.map(field => t(field)).join(' / '),
        review.needsReview && t('攻撃力または変異を確認してください'),
        candidates.length && t('候補 {0}', candidates.join(' / ')),
        review.attackLabel && t('読取攻撃力 {0}', review.attackLabel),
      ].filter(Boolean);
      note.textContent = t('画像の要確認：{0}', details.join('｜'));
    }
  }
  function renderCharacterRows() {
    closeCatalog();
    charsEl.innerHTML = state.chars.map((c,i) => {
      const entries = catalogEntries(c.category);
      const entry = CATALOG_BY_ID[c.catalogId];
      const searchValue = entry ? catalogLabel(entry) : '';
      const catalogField = entries.length ? `<span class="catalog-picker"><input type="search" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-haspopup="listbox" value="${escapeAttribute(searchValue)}" placeholder="${t('名前・No.で検索')}" aria-label="${t('キャラ{0}のキャラ名', i+1)}" data-i="${i}" data-role="catalog"></span>`
        : `<input value="${t('手動入力')}" aria-label="${t('キャラ{0}の入力方式', i+1)}" disabled>`;
      const mutations = MUTATIONS[c.category];
      const mutationField = mutations ? `<select aria-label="${t('キャラ{0}の変異', i+1)}" data-i="${i}" data-k="mutation">${Object.entries(mutations).map(([id,[label]])=>`<option value="${id}" ${c.mutation===id?'selected':''}>${t(label)}</option>`).join('')}</select>` : `<span></span>`;
      const hasLimitBreak = supportsLimitBreak(c.category);
      const growthFields = `<div class="growth-fields ${hasLimitBreak?'':'single'}">
        <label class="char-number"><span>Lv</span><input type="number" min="1" max="150" step="1" value="${c.level}" aria-label="${t('キャラ{0}のレベル', i+1)}" data-i="${i}" data-k="level"></label>
        ${hasLimitBreak ? `<label class="char-number"><span>${t('凸')}</span><input type="number" min="0" max="10" step="1" value="${c.limitBreak}" aria-label="${t('キャラ{0}の凸数', i+1)}" data-i="${i}" data-k="limitBreak"></label>` : ''}
      </div>`;
      const manual = c.category === 'manual';
      const fixedPeriod = manual && Object.hasOwn(rules.STAGE_PERIODS_BY_CHARACTER, c.manualCharacter);
      const manualFields = manual ? `<div class="manual-fields">
        <input value="${escapeAttribute(c.manualName||'')}" placeholder="${t('キャラ名（任意）')}" aria-label="${t('キャラ{0}の手動名', i+1)}" data-i="${i}" data-k="manualName">
        <input type="number" min="0" step="any" value="${escapeAttribute(c.manualAttack)}" placeholder="${t('Lv1攻撃')}" aria-label="${t('キャラ{0}のLv1攻撃力', i+1)}" data-i="${i}" data-k="manualAttack">
        <select aria-label="${t('キャラ{0}の攻撃単位', i+1)}" data-i="${i}" data-k="manualAttackUnit">${Object.keys(UNITS).map(u=>`<option ${c.manualAttackUnit===u?'selected':''}>${u}</option>`).join('')}</select>
        <input type="number" min="0" step="any" value="${escapeAttribute(c.manualHp)}" placeholder="Lv1 HP" aria-label="${t('キャラ{0}のLv1 HP', i+1)}" data-i="${i}" data-k="manualHp">
        <select aria-label="${t('キャラ{0}のHP単位', i+1)}" data-i="${i}" data-k="manualHpUnit">${Object.keys(UNITS).map(u=>`<option ${c.manualHpUnit===u?'selected':''}>${u}</option>`).join('')}</select>
        <select aria-label="${t('キャラ{0}の攻撃間隔', i+1)}" data-i="${i}" data-k="manualType" ${fixedPeriod ? 'disabled' : ''}>${fixedPeriod
          ? '<option>' + t('{0}（{1}秒）', catalogLabel(CATALOG_BY_ID[c.manualCharacter]), stageAttackPeriod({ character: c.manualCharacter })) + '</option>'
          : Object.entries(ATTACK_PERIODS).map(([type, seconds]) => `<option value="${type}" ${c.manualType===type?'selected':''}>${t('{0}（{1}秒）', t(type==='legend'?'伝説・幻':CATEGORY_LABELS[type]), seconds)}</option>`).join('')}</select>
        <select aria-label="${t('キャラ{0}の手動特性', i+1)}" data-i="${i}" data-k="manualCharacter">${characterOptions(i).replace(`value="${c.manualCharacter}"`,`value="${c.manualCharacter}" selected`)}</select>
      </div>` : '';
      return `<div class="char">
        <span class="name">${t('キャラ{0}', i+1)}</span>
        <select aria-label="${t('キャラ{0}のカテゴリ', i+1)}" data-i="${i}" data-k="category">${Object.entries(CATEGORY_LABELS).map(([category, label]) => `<option value="${category}" ${c.category===category?'selected':''}>${t(label)}</option>`).join('')}<option value="manual" ${c.category==='manual'?'selected':''}>${t('手動')}</option></select>
        ${catalogField}${mutationField}
        ${growthFields}
        <div class="derived" data-derived="${i}"></div>
        ${manualFields}
        <p class="muted image-review" data-image-review hidden></p>
      </div>`;
    }).join('');
    addGrowthShortcuts(charsEl);
    updateDerivedRows();
  }

  function renderInputs() {
    showAccuracy();
    renderCharacterRows();
    $('rebirth').value = state.rebirth;
    $('skill').value = state.skill;
    $('target').value = state.target;
    $('targetUnit').value = state.targetUnit;
    $('premiumRate').value = state.premiumRate;
    $('enemyType').value = state.enemyType;
  }

  function formatHourly(n) {
    if (!Number.isFinite(n)) return '—';
    if (n === 0) return t('0 QD/時');
    const exponent = Math.log10(Math.abs(n)) + 45;
    const found = GEM_UNITS.find(([, power]) => exponent >= power - 1e-10);
    if (!found) return t`${Number((n * 1e45).toPrecision(4)).toLocaleString('ja-JP')} ジェム/時`;
    const [unit, power] = found;
    const scaled = n * Math.pow(10, 45 - power);
    return t`${Number(scaled.toPrecision(4)).toLocaleString('ja-JP', { maximumFractionDigits: 9 })} ${unit}/時`;
  }
  function nextRebirthTarget(rebirth) {
    if (!Number.isInteger(rebirth) || rebirth < 0 || rebirth > 627) return null;
    let exponent;
    if (rebirth === 0) {
      exponent = Math.log10(500);
    } else if (rebirth <= 4) {
      exponent = Math.log10(8000) + (rebirth - 1) * Math.log10(8);
    } else {
      exponent = Math.log10(31_250_000) + (rebirth - 5) * Math.log10(5);
    }
    const found = GEM_UNITS.find(([, power]) => exponent >= power - 1e-10) || GEM_UNITS[GEM_UNITS.length - 1];
    const [unit, power] = found;
    const amount = Math.pow(10, exponent - power);
    if (!Number.isFinite(amount)) return null;
    return { amount: String(Number(amount.toPrecision(7))), unit };
  }
  function autofillNextRebirthTarget() {
    const nextTarget = nextRebirthTarget(Number(state.rebirth));
    if (!nextTarget) return;
    state.target = nextTarget.amount;
    state.targetUnit = nextTarget.unit;
    $('target').value = state.target;
    $('targetUnit').value = state.targetUnit;
  }
  const formatFoodExp = n => n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  function formatCount(n) {
    if (!Number.isFinite(n)) return '—';
    return Number(n.toPrecision(4)).toLocaleString('ja-JP', { maximumFractionDigits: 3 });
  }
  function duration(hours) {
    if (!Number.isFinite(hours) || hours < 0) return '—';
    if (hours === 0) return t('0分');
    if (hours > 1e9) return t`${hours.toExponential(2)}時間`;
    const minutes = Math.ceil(hours * 60);
    if (minutes < 60) return t`${minutes}分`;
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return t`${h.toLocaleString('ja-JP')}時間${m ? t`${m}分` : ''}`;
  }

  let showAllGem = false, showAllFeed = false, showAllCombined = false;
  let computeTimer = 0, computeGeneration = 0;
  let simulationCacheKey = '', simulationCacheRows = null;
  function setBusy(busy) {
    $('toggleGem').disabled = busy;
    $('toggleFeed').disabled = busy;
    $('toggleCombined').disabled = busy;
    $('reset').disabled = busy;
  }
  function clearRankings() {
    $('gemRanking').innerHTML = '';
    $('feedRanking').innerHTML = '';
    $('combinedRanking').innerHTML = '';
    $('feedSummary').textContent = '—';
    $('combinedSummary').textContent = '—';
    $('traitStatus').textContent = '';
  }
  function partySimulationKey(party, enemyType) {
    return `${simulation.MODEL.fullAccuracy}|${enemyType}|${party.map(c => [c.power,c.hp,c.type,c.character,c.bossDodge,c.reduction].join(',')).join(';')}`;
  }
  function yieldToBrowser() {
    return new Promise(resolve => {
      if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 24 });
      else setTimeout(resolve, 0);
    });
  }
  async function simulateAllStages(party, enemyType, generation) {
    const { stageCount, MODEL, estimate } = simulation;
    const key = partySimulationKey(party, enemyType);
    if (key === simulationCacheKey && simulationCacheRows) return simulationCacheRows;
    const rows = [];
    for (let index = 0; index < stageCount; index++) {
      const stage = index + 1;
      rows.push({ stage, ...estimate(stage, party, MODEL.runs, MODEL.seconds, 0, enemyType) });
      if (index % 3 === 2) {
        await yieldToBrowser();
        if (generation !== computeGeneration) return null;
      }
    }
    if (generation !== computeGeneration) return null;
    simulationCacheKey = key;
    simulationCacheRows = rows;
    return rows;
  }
  async function compute(generation) {
    computeTimer = 0;
    setBusy(true);
    const r = Number(state.rebirth), skill = Number(state.skill);
    const premiumInput = Number(state.premiumRate);
    const party = resolveStageParty();
    const data=stageFieldData(state,rules,simulation);
    const host=$('manual-field-times');
    host.replaceChildren(...(data.rows.length?[fieldTimes(data.rows)]:[]));
    fieldFarmView.show(data);
    const hasPower = party.some(c => Number(c.power) > 0);
    const premiumValid = Number.isFinite(premiumInput) && premiumInput >= 0 && premiumInput <= 25;
    const skillValid = Number.isFinite(skill) && skill >= 1 && skill <= 4.75;
    const valid = hasPower && Number.isInteger(r) && r >= 0 && r <= 627 && skillValid && premiumValid;
    const targetNumber = Number(state.target);
    const targetExponent = GEM_UNITS.find(([unit]) => unit === state.targetUnit)?.[1] ?? 45;
    const targetQD = targetNumber * Math.pow(10, targetExponent - 45);
    const targetValid = Number.isFinite(targetNumber) && targetNumber >= 0 && Number.isFinite(targetQD);
    if (!valid) {
      $('best').textContent = '—'; $('hour').textContent = '—'; $('targetTime').textContent = '—';
      $('bestSub').textContent = t('ステージ1～75から選択'); $('hourSub').textContent = t('1時間あたり'); $('targetTimeSub').textContent = t('現在の目標額まで');
      clearRankings();
      $('status').textContent = !hasPower ? t('キャラの戦力を1体以上入力すると計算します。')
        : !premiumValid ? t('高級餌になる確率は0～25%で入力してください。')
        : t('リバース数は0～627の整数、ジェムスキル倍率は1～4.75で入力してください。');
      setBusy(false); return;
    }
    const { foodRates, gemMultiplier, rankStages, normalHitChance } = simulation;
    const rates = foodRates(party, premiumInput);
    const factor = gemMultiplier(party, r, skill);
    if (!Number.isFinite(factor)) {
      clearRankings();
      $('targetTime').textContent = '—';
      $('targetTimeSub').textContent = t('現在の目標額まで');
      $('status').textContent = t('倍率が計算範囲を超えています。リバース数を小さくしてください。');
      setBusy(false); return;
    }
    const simulationRows = await simulateAllStages(party, state.enemyType, generation);
    if (!simulationRows || generation !== computeGeneration) return;
    const { gemRows, feedRows, combinedRows } = rankStages(simulationRows, factor, rates);
    const bestGem = gemRows[0], bestFeed = feedRows[0];
    if (!bestGem || bestGem.gemScore <= 0) {
      $('best').textContent = '—'; $('hour').textContent = t('0 QD/時'); $('targetTime').textContent = '—';
      $('bestSub').textContent = t('討伐可能なステージなし'); $('hourSub').textContent = t('1時間あたり'); $('targetTimeSub').textContent = t('現在の目標額まで');
      clearRankings();
      $('status').textContent = t('シミュレーション時間内に敵を倒せませんでした。');
      setBusy(false); return;
    }
    const bestCombined = combinedRows[0];

    $('best').textContent = String(bestGem.stage);
    $('bestSub').textContent = t`討伐 ${bestGem.kills.toFixed(3)}体/秒・死亡 ${bestGem.deaths.toFixed(3)}回/秒`;
    $('hour').textContent = formatHourly(bestGem.hour);
    $('hourSub').textContent = t`ステージ${bestGem.stage}での予測`;
    $('targetTime').textContent = targetValid && targetQD > 0 && bestGem.hour > 0 ? duration(targetQD / bestGem.hour) : '—';
    $('targetTimeSub').textContent = targetValid && targetQD > 0 ? t`ステージ${bestGem.stage}での予測` : t('目標額を入力してください');
    const traitParty = state.enemyType === 'boss' ? party.slice(0, BOSS_MODEL.charactersPerPlayer) : party;
    const activeLovrilCount = traitParty.filter(c => Number(c.power) > 0 && c.character === 'lovril').length;
    const activeJkCount = traitParty.filter(c => Number(c.power) > 0 && c.character === 'jk').length;
    const activeKingNidraCount = traitParty.filter(c => Number(c.power) > 0 && c.character === 'kingNidra').length;
    const traitNotes = [];
    if (state.enemyType === 'normal') {
      const count = party.filter(c => c.power > 0).length;
      const percent = rate => rate == null ? '—' : Number((rate * 100).toFixed(1)) + '%';
      traitNotes.push(t('開幕の命中率（推定） 味方{0}体 {1} · 敵7体 {2}',
        count, percent(normalHitChance(count)), percent(normalHitChance(7))));
      traitNotes.push(t('ステージ{0}の平均命中率（試算） 味方 {1} · 敵 {2}',
        bestGem.stage, percent(bestGem.allyHitRate), percent(bestGem.enemyHitRate)));
    }
    if (activeLovrilCount) {
      traitNotes.push(t`ラブリル×${activeLovrilCount}：${CHARACTERS.lovril.interval}秒ごとに自チーム全員を最大HPの${(state.enemyType === 'boss' ? CHARACTERS.lovril.bossHeal : CHARACTERS.lovril.stageHeal) * 100}%分回復（重複なし）`);
    }
    if (activeJkCount) {
      traitNotes.push(state.enemyType === 'boss'
        ? t`JK×${activeJkCount}（BOSS）：自チーム全員の回避率+5%（重複なし）・敵命中実測 ${bestGem.enemyHitRate === null ? '—' : `${(bestGem.enemyHitRate * 100).toFixed(1)}%`}`
        : t`JK×${activeJkCount}（通常）：各JKの敵ごとの初撃2倍・発動 ${formatCount(bestGem.jkBoostsPerSecond * 60)}回/分`);
    }
    if (state.enemyType === 'boss') {
      const dodgeUsers = traitParty.filter(c => Number(c.power) > 0 && Number(c.bossDodge) > 0);
      if (dodgeUsers.length) traitNotes.push(t`凸回避：${dodgeUsers.map(c => `${c.name} ${(c.bossDodge * 100).toFixed(0)}%`).join('・')}`);
      traitNotes.push(t`BOSS編成：自チーム${BOSS_MODEL.charactersPerPlayer}体／最大${BOSS_MODEL.maxPlayers}人・レイド全体${BOSS_MODEL.maxRaidCharacters}体`);
    }
    if (activeKingNidraCount) {
      traitNotes.push(t`キングニドラ×${activeKingNidraCount}：1.5倍発動 ${bestGem.kingProcRate === null ? '—' : `${(bestGem.kingProcRate * 100).toFixed(1)}%`}（攻撃ごと30%）`);
    }
    $('traitStatus').textContent = traitNotes.join('｜');
    $('status').textContent = targetValid ? '' : t('目標額は0以上の数値を入力してください。');
    $('gemRanking').innerHTML = gemRows.slice(0, showAllGem ? 75 : 10).map((row, i) => `
      <tr><td>${i + 1}</td><td>${row.stage}</td><td>${formatHourly(row.hour)}</td>
      <td>${targetValid && targetQD > 0 && row.hour > 0 ? duration(targetQD / row.hour) : '—'}</td>
      <td>${(row.gemScore / bestGem.gemScore * 100).toFixed(1)}%</td><td>${row.kills.toFixed(3)}</td></tr>`).join('');
    $('feedRanking').innerHTML = feedRows.slice(0, showAllFeed ? 30 : 10).map((row, i) => `
      <tr><td>${i + 1}</td><td>${row.stage}</td><td><strong>${formatFoodExp(row.foodExpHour)}</strong></td><td>${formatCount(row.foodHour)}</td>
      <td>${formatCount(row.premiumHour)}</td><td>${formatCount(row.normalHour)}</td>
      <td>${bestFeed.foodExpHour > 0 ? `${(row.foodExpHour / bestFeed.foodExpHour * 100).toFixed(1)}%` : '—'}</td><td>${row.kills.toFixed(3)}</td></tr>`).join('');
    $('combinedRanking').innerHTML = combinedRows.slice(0, showAllCombined ? 75 : 10).map((row, i) => `
      <tr><td>${i + 1}</td><td>${row.stage}</td><td>${row.foodEligible ? (row.combined * 100).toFixed(1) : '—'}</td>
      <td>${(row.gemRelative * 100).toFixed(1)}%</td><td>${row.foodEligible ? `${(row.foodRelative * 100).toFixed(1)}%` : '—'}</td>
      <td>${formatHourly(row.hour)}</td><td>${row.foodEligible ? formatCount(row.foodHour) : '—'}</td></tr>`).join('');
    $('feedSummary').textContent = bestFeed.foodExpHour > 0
      ? t`対象：ステージ46～75｜最適ステージ${bestFeed.stage}：${formatFoodExp(bestFeed.foodExpHour)} EXP/時｜餌 ${formatCount(bestFeed.foodHour)}/時（高級 ${formatCount(bestFeed.premiumHour)}/時・通常 ${formatCount(bestFeed.normalHour)}/時）｜餌ドロップ率 ${(rates.dropRate * 100).toFixed(0)}%・高級化率 ${(rates.premiumRate * 100).toFixed(0)}%`
      : t`対象：ステージ46～75｜この編成では餌を獲得できる敵を倒せませんでした。`;
    $('combinedSummary').textContent = bestCombined.combined > 0
      ? t`総合最適ステージ${bestCombined.stage}：総合指数 ${(bestCombined.combined * 100).toFixed(1)}（ジェム比 ${(bestCombined.gemRelative * 100).toFixed(1)}%・餌比 ${(bestCombined.foodRelative * 100).toFixed(1)}%）`
      : t('ステージ46以上で餌を獲得できないため、総合最適ステージはありません。');
    setBusy(false);
  }
  function scheduleCompute() {
    clearTimeout(computeTimer);
    const generation = ++computeGeneration;
    $('status').textContent = t('計算中…');
    computeTimer = setTimeout(() => compute(generation), 220);
  }
  function save(recalculate = true) {
    try { localStorage.setItem(stageStorageKey, JSON.stringify(state)); } catch (_) {}
    if (recalculate) scheduleCompute();
  }

  charsEl.addEventListener('input', event => {
    const el = event.target;
    if (el.dataset.i === undefined) return;
    if (el.dataset.role === 'catalog') {
      const index = Number(el.dataset.i);
      const c = state.chars[index];
      const entries = choicesAt(c.category, index);
      const query = el.value.trim().toLocaleLowerCase('ja-JP');
      const exact = entries.find(entry => matchesName(entry, query));
      if (exact) {
        c.catalogId = exact.id;
        imageReviews[index] = undefined;
        updateDerivedRows();
        save();
      }
      return;
    }
    if (!el.dataset.k) return;
    const c = state.chars[Number(el.dataset.i)];
    c[el.dataset.k] = el.dataset.k === 'level'
      ? String(Math.min(150,Math.max(1,Math.round(Number(el.value)||1))))
      : el.dataset.k === 'limitBreak'
        ? String(Math.min(10,Math.max(0,Math.round(Number(el.value)||0))))
        : el.value;
    updateDerivedRows();
    save();
  });
  charsEl.addEventListener('wheel', event => {
    const el = event.target;
    if (el.dataset?.i === undefined || event.deltaY === 0) return;
    const index = Number(el.dataset.i);
    const c = state.chars[index];
    if (el.dataset.k === 'mutation') {
      const mutationIds = Object.keys(MUTATIONS[c.category] || {});
      if (!mutationIds.length) return;
      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      const currentIndex = Math.max(0, mutationIds.indexOf(c.mutation));
      const nextIndex = (currentIndex + direction + mutationIds.length) % mutationIds.length;
      c.mutation = mutationIds[nextIndex];
      el.value = c.mutation;
      updateDerivedRows();
      save();
    }
  }, { passive:false });
  charsEl.addEventListener('change', event => {
    const el = event.target;
    if (el.dataset.i === undefined) return;
    const index = Number(el.dataset.i);
    const c = state.chars[index];
    if (el.dataset.role === 'catalog') {
      const entries = choicesAt(c.category, index);
      const query = el.value.trim().toLocaleLowerCase('ja-JP');
      const exact = entries.find(entry => matchesName(entry, query));
      const partial = entries.filter(entry => [catalogLabel(entry), entry.name, entry.nameEn].some(value => value?.toLowerCase().includes(query)));
      const entry = exact || (query && partial.length === 1 ? partial[0] : null);
      c.catalogId = entry?.id || '';
      el.value = entry ? catalogLabel(entry) : '';
      updateDerivedRows();
      save();
      return;
    } else if (el.dataset.k === 'category') {
      imageReviews[index] = undefined;
      c.gear = [];
      c.category = el.value;
      c.catalogId = '';
      c.mutation = 'normal';
      if (c.category !== 'manual') c.manualType = attackType(c.category);
    } else if (el.dataset.k) {
      c[el.dataset.k] = el.value;
      if (el.dataset.k === 'level') c.level = String(Math.min(150,Math.max(1,Math.round(Number(el.value)||1))));
      if (el.dataset.k === 'limitBreak') c.limitBreak = String(Math.min(10,Math.max(0,Math.round(Number(el.value)||0))));
      // Keep the next input or shortcut in the DOM while a field loses focus.
      if (el.tagName === 'INPUT') {
        el.value = c[el.dataset.k];
        updateDerivedRows();
        save();
        return;
      }
    }
    renderCharacterRows();
    save();
  });
  for (const id of ['rebirth','skill','target','targetUnit','premiumRate','enemyType']) {
    const el = $(id);
    const update = () => {
      state[id] = el.value;
      if (id === 'rebirth') autofillNextRebirthTarget();
      if (id === 'enemyType') updateDerivedRows();
      save();
    };
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  }
  function selectRankingTab(tab) {
    for (const name of ['gem','field','feed','combined']) {
      $(name+'Tab').setAttribute('aria-selected', String(name===tab));
      $(name+'Panel').classList.toggle('hidden', name!==tab);
    }
  }
  for (const name of ['gem','field','feed','combined']) {
    $(name+'Tab').addEventListener('click', () => selectRankingTab(name));
  }
  $('toggleGem').addEventListener('click', () => {
    showAllGem = !showAllGem;
    $('toggleGem').textContent = showAllGem ? t('上位10ステージのみ表示') : t('全75ステージを表示');
    scheduleCompute();
  });
  $('toggleFeed').addEventListener('click', () => {
    showAllFeed = !showAllFeed;
    $('toggleFeed').textContent = showAllFeed ? t('上位10ステージのみ表示') : t('全30ステージを表示');
    scheduleCompute();
  });
  $('toggleCombined').addEventListener('click', () => {
    showAllCombined = !showAllCombined;
    $('toggleCombined').textContent = showAllCombined ? t('上位10ステージのみ表示') : t('全75ステージを表示');
    scheduleCompute();
  });
  $('reset').addEventListener('click', () => {
    if (!confirm(t('入力を初期状態に戻しますか？'))) return;
    state = { ...emptyState(), roster: state.roster }; imageReviews = []; showAllGem = showAllFeed = showAllCombined = false;
    $('toggleGem').textContent = t('全75ステージを表示');
    $('toggleFeed').textContent = t('全30ステージを表示');
    $('toggleCombined').textContent = t('全75ステージを表示');
    selectRankingTab('gem');
    renderInputs(); save();
    window.dispatchEvent(new Event('moncolle-roster-state'));
  });
  $('download').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ version: '2.8.6', ...state, spareGear:spareStorage.get() }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'moncolle-calculator-v2.8.6-settings.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('load').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      const next = validate(imported);
      if(Array.isArray(imported.roster))next.roster=rosterStorage.set(next.roster,imported.spareGear);
      else {
        next.roster=state.roster;
        if(Array.isArray(imported.spareGear))spareStorage.set(imported.spareGear);
      }
      state = next;
      imageReviews = [];
      renderInputs();
      save();
      window.dispatchEvent(new Event('moncolle-roster-state'));
    }
    catch (error) { alert(t`読み込みに失敗しました：${error.message}`); }
    event.target.value = '';
  });

  window.moncolleCalculator = {
    attackAtLevel, supportsLimitBreak, categoryLabels: CATEGORY_LABELS,
    ownedParty: {
      fieldBoss:true, spares:spareStorage,
      showFieldTimes(times) {
        const host=$('recommended-field-times');
        host.hidden=!times?.length;
        host.replaceChildren();
        if(host.hidden)return;
        const panel=fieldTimes(times);
        panel.querySelector('h3').textContent=gearUI.tr('おすすめ編成の討伐時間（反映前）','Suggested party clear times (preview)');
        host.append(panel);
      },
      openFieldTab(){
        selectRankingTab('field');
        $('fieldTab').scrollIntoView({block:'start'});
      },
      get: () => state.roster,
      set(items) {
        state.roster = rosterStorage.set(items);
        save(false);
      },
      recommend(items, goal, isCurrent) {
        if(goal==='field')return recommendOwnedParty(items,{
          goal, rules, simulation, size:stagePartySize, slotCost:stageSlotCost, spares:spareStorage.get(),
          sevenMonsters:$('roster-size').value==='seven',
        });
        const settings = { rebirth: Number(state.rebirth), skill: Number(state.skill), premiumRate: Number(state.premiumRate) };
        if (!Number.isInteger(settings.rebirth) || settings.rebirth < 0 || settings.rebirth > 627 ||
            !Number.isFinite(settings.skill) || settings.skill < 1 || settings.skill > 4.75 ||
            !Number.isFinite(settings.premiumRate) || settings.premiumRate < 0 || settings.premiumRate > 25) {
          return { invalidSettings: true };
        }
        return recommendOwnedParty(items, {
          rules, simulation, spares:spareStorage.get(),
          size: stagePartySize, slotCost: stageSlotCost, goal, isCurrent,
          sevenMonsters: $('roster-size').value === 'seven',
          settings,
          yieldToBrowser: () => new Promise(resolve => setTimeout(resolve, 0)),
        });
      },
      apply(items) {
        const chars = packOwnedParty(items, stagePartySize, stageSlotCost);
        if (!chars) return false;
        state.chars = chars.map(item => item ? normalizeChar(item) : emptyChar());
        imageReviews = [];
        renderCharacterRows();
        save();
        return true;
      },
      watch: ['rebirth', 'skill', 'premiumRate', 'roster-size'],
      summary({ stage, hour, foodHour, foodExpHour, items, hasResult, field, overall, hitChance }) {
        const used = items.reduce((sum, item) => sum + stageSlotCost(item), 0);
        if(field)return t('総合火力 {0} · {1}体 · {2}/7枠 · 命中率 {3}%',formatStat(overall),items.length,used,Number((hitChance*100).toFixed(1)));
        return hasResult
          ? t('ステージ{0} · {1}体 · {2}/7枠 · {3} · 餌 {4}/時 · {5} EXP/時', stage, items.length, used, formatHourly(hour), formatCount(foodHour), formatFoodExp(foodExpHour))
          : t('指定した効率を計算できるステージなし · {0}体 · {1}/7枠', items.length, used);
      },
    },
    catalog: CATALOG.map(entry => ({
      id: entry.id,
      no: entry.no || null,
      modelId: entry.modelId || null,
      name: entry.name,
      nameEn: entry.nameEn,
      get label() { return catalogLabel(entry); },
      category: entry.category,
      attack: entry.attack,
      character: entry.character,
    })),
    mutations: Object.fromEntries(Object.entries(MUTATIONS).map(([category, values]) => [
      category,
      Object.entries(values).map(([id, [label, multiplier]]) => ({ id, label, multiplier })),
    ])),
    applyImportedParty(items) {
      if (!Array.isArray(items)) return { applied: 0, skipped: 0, review: 0 };
      let applied = 0, skipped = 0;
      imageReviews = items.slice(0, stagePartySize).map(item => item.review);
      items.slice(0, stagePartySize).forEach((item, index) => {
        const entry = CATALOG_BY_ID[item.catalogId];
        if (!entry) return;
        if (!fitsAt(entry.id, index) || stagePartyLayout(state.chars).reserved.has(index)) {
          skipped++;
          return;
        }
        const next = emptyChar();
        next.category = entry.category;
        next.catalogId = entry.id;
        next.level = String(Math.min(150, Math.max(1, Math.round(Number(item.level) || 1))));
        next.limitBreak = String(supportsLimitBreak(entry.category)
          ? Math.min(10, Math.max(0, Math.round(Number(item.limitBreak) || 0)))
          : 0);
        next.mutation = Object.hasOwn(MUTATIONS[entry.category] || {}, item.mutation) ? item.mutation : 'normal';
        next.manualType = entry.type;
        state.chars[index] = next;
        applied++;
      });
      if (applied) {
        renderCharacterRows();
        save();
      } else {
        updateDerivedRows();
      }
      const {reserved} = stagePartyLayout(state.chars);
      const review = imageReviews.filter((note, index) => note && !reserved.has(index)).length;
      return { applied, skipped, review };
    },
  };

  window.addEventListener('moncolle-language', () => {
    renderInputs();
    $('toggleGem').textContent = t(showAllGem ? '上位10ステージのみ表示' : '全75ステージを表示');
    $('toggleFeed').textContent = t(showAllFeed ? '上位10ステージのみ表示' : '全30ステージを表示');
    $('toggleCombined').textContent = t(showAllCombined ? '上位10ステージのみ表示' : '全75ステージを表示');
    scheduleCompute();
  });
  renderInputs();
  if(location.hash==='#fieldTab')selectRankingTab('field');
  scheduleCompute();
}

if (typeof module === 'object' && module.exports) module.exports = { stagePartyLayout, stageSlotCost, activeStageSlots, stagePartyPreview };
