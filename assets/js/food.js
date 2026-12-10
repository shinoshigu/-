(() => {
  'use strict';
  const model = window.moncolleFoodModel;
  const get = id => document.getElementById(id);
  const current = get('current-level');
  const progress = get('current-exp');
  const currentNeed = get('current-need');
  const target = get('target-level');
  const view = get('food-view');
  const recoveryLevel = get('recovery-level');
  const recoveryProgress = get('recovery-exp');
  const recoveryNeed = get('recovery-need');
  const format = value => new Intl.NumberFormat(moncolleLocale.language).format(value);
  const tr = value => moncolleLocale.t(value);
  const integer = element => /^\d+$/.test(element.value.trim()) ? Number(element.value) : NaN;
  const validLevel = level => Number.isInteger(level) && level >= 1 && level <= model.MAX_LEVEL;

  function resetNeed(levelInput, needInput, expInput) {
    const level = integer(levelInput);
    const need = validLevel(level) ? model.xpToNext(level) : 0;
    needInput.textContent = validLevel(level) ? (level === model.MAX_LEVEL ? 'MAX' : format(need)) : '—';
    expInput.max = Math.max(0, need - 1);
    if (level === model.MAX_LEVEL) expInput.value = '0';
    else if (!Number.isInteger(integer(expInput)) || integer(expInput) >= need) expInput.value = '0';
  }

  function renderLeveling() {
    const from = integer(current), to = integer(target);
    const xp = integer(progress), need = validLevel(from) ? model.xpToNext(from) : 0;
    let message = '';
    if (!validLevel(from) || !validLevel(to)) message = '現在レベルと目標レベルを1～150で入力してください。';
    else if (to < from) message = '目標レベルは現在レベル以上にしてください。';
    else if (!Number.isInteger(xp) || xp < 0 ||
      (from < model.MAX_LEVEL && xp >= need) ||
      (from === model.MAX_LEVEL && xp !== 0)) {
      message = '現在EXPは0以上、次Lvまでの必要EXP未満で入力してください。';
    }
    get('food-error').textContent = message ? tr(message) : '';
    for (const id of ['required-exp', 'candy-count', 'extra-exp', 'detail-required', 'detail-candies', 'detail-extra']) get(id).textContent = '—';
    get('level-steps').replaceChildren();
    if (message) return;
    const result = model.levelCost(from, xp, to);
    const candy = model.candiesNeeded(result.exp);
    for (const id of ['required-exp', 'detail-required']) get(id).textContent = `${format(result.exp)} EXP`;
    for (const id of ['candy-count', 'detail-candies']) get(id).textContent = `${format(candy.candies)} ${tr('個')}`;
    for (const id of ['extra-exp', 'detail-extra']) get(id).textContent = `${format(candy.excess)} EXP`;
    const fragment = document.createDocumentFragment();
    for (const step of result.steps) {
      const row = document.createElement('tr');
      for (const value of [
        `Lv${step.level + 1}`,
        `${format(step.cost)} EXP`,
        `${format(step.runningExp)} EXP`,
        `${format(step.runningCandies)} ${tr('個')}`
      ]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      fragment.append(row);
    }
    get('level-steps').append(fragment);
  }

  function renderRecovery() {
    const level = integer(recoveryLevel), xp = integer(recoveryProgress);
    const valid = validLevel(level) && Number.isInteger(xp) &&
      (level === model.MAX_LEVEL ? xp === 0 : xp >= 0 && xp < model.xpToNext(level));
    get('recovery-error').textContent = valid ? '' : tr('回収Lvと現在EXPを確認してください。');
    for (const id of ['recovery-candies', 'recovery-fish', 'recovery-total', 'recovery-returned', 'recovery-discarded']) get(id).textContent = '—';
    if (!valid) return;
    const result = model.recovery(level, xp);
    get('recovery-candies').textContent = `${format(result.candies)} ${tr('個')}`;
    get('recovery-fish').textContent = `${format(result.fish)} ${tr('個')}`;
    get('recovery-total').textContent = `${format(result.total)} EXP`;
    get('recovery-returned').textContent = `${format(result.returned)} EXP`;
    get('recovery-discarded').textContent = `${format(result.discarded)} EXP`;
  }

  function renderView() {
    get('simple-result').hidden = view.value !== 'simple';
    get('detailed-result').hidden = view.value !== 'detailed';
    get('recovery-details').hidden = view.value !== 'detailed';
  }
  current.addEventListener('input', () => { resetNeed(current, currentNeed, progress); renderLeveling(); });
  recoveryLevel.addEventListener('input', () => { resetNeed(recoveryLevel, recoveryNeed, recoveryProgress); renderRecovery(); });
  for (const input of [progress, target]) input.addEventListener('input', renderLeveling);
  recoveryProgress.addEventListener('input', renderRecovery);
  view.addEventListener('change', renderView);
  window.addEventListener('moncolle-language', () => {
    resetNeed(current, currentNeed, progress);
    resetNeed(recoveryLevel, recoveryNeed, recoveryProgress);
    renderLeveling(); renderRecovery();
  });
  resetNeed(current, currentNeed, progress);
  resetNeed(recoveryLevel, recoveryNeed, recoveryProgress);
  renderView(); renderLeveling(); renderRecovery();
})();
