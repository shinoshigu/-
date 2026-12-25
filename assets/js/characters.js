// Shared by the calculator, image import and catalog validation.
function createMoncolleCharacters(data) {
  'use strict';
  const bossRules = typeof module === 'object' && module.exports
    ? require('./boss-model.js') : globalThis.moncolleBossModel;

  const gear = typeof module==='object' && module.exports ? require('./equipment.js') : moncolleGear;
  // December bag stats. Raid values stay on their separately measured scale.
  const stageRanks = {...bossRules.equivalents, yamata:72, ayatsuritch:73};
  const pairRank = stageRanks.ayatsuritch;
  const CHARACTERS = data.traits;
  const MUTATIONS = data.mutations;
  const growth = data.normalGrowth;
  if (!Number.isFinite(CHARACTERS.lovril.interval) || CHARACTERS.lovril.interval <= 0)
    throw new Error('ラブリルの回復間隔には正の秒数を指定してください');
  const CATEGORY_LABELS = { normal: '通常', legend: '伝説', illusion: '幻', boss: 'ボス' };
  const ATTACK_PERIODS = { normal: 1, legend: 2.5, boss: 2 };
  const STAGE_PERIODS_BY_CHARACTER = Object.freeze({ tsukuyomi: 1.5, typeZero: 3, hera: 1.5, zeus: 1.5 });
  function stageAttackPeriod(unit) {
    if (Object.hasOwn(STAGE_PERIODS_BY_CHARACTER, unit.character)) return STAGE_PERIODS_BY_CHARACTER[unit.character];
    return ATTACK_PERIODS[unit.type] ?? ATTACK_PERIODS.normal;
  }
  const categories = Object.fromEntries(Object.keys(CATEGORY_LABELS).map(key => [key, []]));
  function attackType(category) { return category === 'illusion' ? 'legend' : category; }
  function supportsLimitBreak(category) { return attackType(category) === 'legend' || category === 'boss'; }
  const CATALOG_BY_ID = Object.create(null);
  const normalStats = new Map();
  for (const row of data.characters) {
    if (row.category !== 'normal') continue;
    if (!Number.isInteger(row.no) || row.no < 1 || normalStats.has(row.no))
      throw new Error('図鑑番号を確認してください ' + row.id);
    const scale = growth.ratio ** (row.no - 1);
    normalStats.set(row.no, {
      hp: row.hp ?? growth.hp * scale,
      attack: row.attack ?? growth.attack * scale,
    });
  }
  function rainbowStats(no) {
    // No.81 is the observed equivalent for Tsukuyomi; its normal card is not in the catalog yet.
    const base = normalStats.get(no) || (no === 81 ? {
      hp: growth.hp * growth.ratio ** (no - 1),
      attack: growth.attack * growth.ratio ** (no - 1),
    } : null);
    if (!base) throw new Error('対応する虹の図鑑番号を確認してください ' + no);
    const multiplier = MUTATIONS.normal.rainbow[1];
    return { hp:base.hp * multiplier, attack:base.attack * multiplier };
  }
  const modelIds = new Set();
  const CATALOG = data.characters.map(row => {
    const { id, name, category, no, modelId } = row;
    if (typeof id !== 'string' || !/^[a-z][a-zA-Z0-9_-]*$/.test(id) ||
        typeof name !== 'string' || !name.trim() || !Object.hasOwn(categories, category) || CATALOG_BY_ID[id])
      throw new Error('キャラID・名前・カテゴリを確認してください ' + id);
    if (modelId && modelIds.has(modelId)) throw new Error('画像モデルIDが重複しています ' + modelId);
    if (modelId) modelIds.add(modelId);
    const { hp, attack } = category === 'normal' ? normalStats.get(no) : rainbowStats(stageRanks[id]);
    const character = row.character ?? 'none';
    if (!Number.isFinite(hp) || hp <= 0 || !Number.isFinite(attack) || attack <= 0 || !Object.hasOwn(CHARACTERS, character))
      throw new Error('基礎ステータス・特性を確認してください ' + id);
    const entry = { id, no, name, nameEn: row.nameEn, category, modelId, hp, attack, character, type: attackType(category) };
    if (row.drawDenominator) entry.drawDenominator = row.drawDenominator;
    if (row.availability) entry.availability = row.availability;
    CATALOG_BY_ID[id] = entry;
    categories[category].push(entry);
    return entry;
  });
  categories.normal.sort((a, b) => a.no - b.no);
  function catalogEntries(category) { return Object.hasOwn(categories, category) ? categories[category] : []; }
  function savedCategory(slot) {
    const entry = CATALOG_BY_ID[slot?.catalogId || slot?.id];
    return entry?.category || (slot?.category === 'christmas' ? 'legend' : slot?.category);
  }

  const UNITS = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
  const BOSS_MODEL = {
    charactersPerPlayer: 3,
    maxPlayers: 4,
    maxRaidCharacters: 12,
    baseHitRate: 1,
    dodgePerLimitBreak: 0.02,
    jkOwnTeamDodge: CHARACTERS.jk.teamDodge,
    effectScope: {
      lovril: 'ownTeam',
      jk: 'ownTeam',
    },
  };

  function catalogLabel(c, language = 'ja') { const name = language === 'en' ? c.nameEn || c.name : c.name; return c.category === 'normal' ? `No.${String(c.no).padStart(2,'0')} ${name}` : name; }
  function formatStat(n, display = 'detail') {
    if (!Number.isFinite(n) || n <= 0) return '0';
    const units = [['T',1e12],['B',1e9],['M',1e6],['K',1e3]];
    const found = units.find(([,v]) => n >= v);
    if (!found) return Number(n.toPrecision(5)).toLocaleString('ja-JP',{maximumFractionDigits:3});
    if (display === 'bag') return `${Math.floor(n / (found[1] / 10)) / 10}${found[0]}`;
    return `${Number((n/found[1]).toPrecision(4)).toLocaleString('ja-JP',{maximumFractionDigits:3})}${found[0]}`;
  }
  function mutationMultiplier(c) { return MUTATIONS[c.category]?.[c.mutation]?.[1] || 1; }
  function limitBreakCount(c) {
    return supportsLimitBreak(c.category)
      ? Math.min(10, Math.max(0, Number(c.limitBreak) || 0))
      : 0;
  }
  function limitBreakMultiplier(c) {
    return 1 + 0.05 * limitBreakCount(c);
  }
  function levelGrowth(level) { return 1 + ((Number(level) || 1) - 1) / 20; }
  function attackAtLevel(entry, mutation, level, limitBreak, paired, enemyType = 'stage') {
    if (enemyType === 'boss') {
      return bossRules.characterStats(entry, {mutation, level}, paired, 0).attack;
    }
    const base = paired && (entry.id === 'mikon' || entry.id === 'ponja') ? rainbowStats(pairRank).attack : entry.attack;
    const form = {category:entry.category, mutation, limitBreak};
    return base * levelGrowth(level) * mutationMultiplier(form) * limitBreakMultiplier(form);
  }
  function bossDodgeRate(c) { return BOSS_MODEL.dodgePerLimitBreak * limitBreakCount(c); }
  function pairedSlots(chars) {
    const mikonIndexes = chars.flatMap((c,i) => c.catalogId === 'mikon' ? [i] : []);
    const ponjaIndexes = chars.flatMap((c,i) => c.catalogId === 'ponja' ? [i] : []);
    const pairCount = Math.min(mikonIndexes.length, ponjaIndexes.length);
    return new Set([...mikonIndexes.slice(0,pairCount), ...ponjaIndexes.slice(0,pairCount)]);
  }
  function resolveParty(chars, enemyType = 'normal') {
    const truePowerIndexes = pairedSlots(chars);
    const trioActive = enemyType === 'boss' &&
      bossRules.hasTrueTrio(chars.slice(0, BOSS_MODEL.charactersPerPlayer));
    return chars.map((c,index) => {
      const entry = CATALOG_BY_ID[c.catalogId];
      const mods = gear.effects(c.gear);
      const levelMultiplier = levelGrowth(c.level);
      if (entry && entry.category === c.category) {
        const truePair = truePowerIndexes.has(index);
        const baseHp = truePair ? rainbowStats(pairRank).hp : entry.hp;
        const growthMultiplier = levelMultiplier * mutationMultiplier(c);
        const limitMultiplier = limitBreakMultiplier(c);
        const raid = enemyType === 'boss' || enemyType === 'field'
          ? bossRules.characterStats(entry,c,truePair,limitBreakCount(c),trioActive) : null;
        const power = raid?.attack ?? attackAtLevel(entry, c.mutation, c.level, c.limitBreak, truePair);
        return { power:raid ? power : power*mods.attack, hp:raid?.hp ?? baseHp*growthMultiplier*limitMultiplier*mods.hp, reduction:mods.reduction, type:entry.type, character:entry.character, name:entry.name, truePair, trueTrio:trioActive && Object.hasOwn(bossRules.trioEquivalents, entry.id), bossDodge:bossDodgeRate(c) };
      }
      if (Object.hasOwn(categories, c.category)) {
        return { power:0, hp:0, type:attackType(c.category), character:'none', name:'未選択', truePair:false, bossDodge:bossDodgeRate(c) };
      }
      const attack = Math.max(0,Number(c.manualAttack)||0) * (UNITS[c.manualAttackUnit]||1);
      const enteredHp = Math.max(0,Number(c.manualHp)||0) * (UNITS[c.manualHpUnit]||1);
      const hp = (enteredHp || attack*20) * levelMultiplier;
      return { power:attack*levelMultiplier*mods.attack, hp:hp*mods.hp, reduction:mods.reduction, type:c.manualType || 'normal', character:c.manualCharacter||'none', name:c.manualName||'手動入力', truePair:false, bossDodge:0 };
    });
  }

  return { gear, CATALOG, CATALOG_BY_ID, CHARACTERS, MUTATIONS, UNITS, BOSS_MODEL, CATEGORY_LABELS, ATTACK_PERIODS, STAGE_PERIODS_BY_CHARACTER, stageAttackPeriod, attackType, supportsLimitBreak,
    catalogEntries, savedCategory, catalogLabel, formatStat, attackAtLevel, pairedSlots, resolveParty };
}

if (typeof module === 'object' && module.exports) module.exports = createMoncolleCharacters;
