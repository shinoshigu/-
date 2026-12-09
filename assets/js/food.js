(() => {
  'use strict';
  const maxLevel = 150;
  const expPerCandy = 1000;
  const cumulative = [0];
  for (let level = 1; level < maxLevel; level++) {
    cumulative[level] = cumulative[level - 1] + Math.ceil(3 * 1.08 ** (level - 1));
  }

  const current = document.getElementById('current-level');
  const target = document.getElementById('target-level');
  const required = document.getElementById('required-exp');
  const candies = document.getElementById('candy-count');
  const extra = document.getElementById('extra-exp');
  const error = document.getElementById('food-error');
  const formatter = () => new Intl.NumberFormat(moncolleLocale.language);

  function render() {
    const from = Number(current.value);
    const to = Number(target.value);
    const valid = Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= 1 && from <= maxLevel && to <= maxLevel;
    const message = !valid ? '現在レベルと目標レベルを1～150で入力してください。' : to < from ? '目標レベルは現在レベル以上にしてください。' : '';
    error.textContent = message ? moncolleLocale.t(message) : '';
    if (message) {
      required.textContent = candies.textContent = extra.textContent = '—';
      return;
    }
    const exp = cumulative[to - 1] - cumulative[from - 1];
    const count = Math.ceil(exp / expPerCandy);
    const format = formatter();
    required.textContent = `${format.format(exp)} EXP`;
    candies.textContent = `${format.format(count)} ${moncolleLocale.t('個')}`;
    extra.textContent = `${format.format(count * expPerCandy - exp)} EXP`;
  }
  for (const input of [current, target]) input.addEventListener('input', render);
  window.addEventListener('moncolle-language', render);
  render();
})();
