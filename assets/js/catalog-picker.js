// Shared by the stage and boss party editors.
function initializeCatalogPicker(container, entriesFor, label, getSlot, selectEntry) {
  'use strict';
  const selector = 'input[data-role="catalog"]';
  const icons = new URL('../../icon/', document.querySelector('script[src*="catalog-picker.js"]').src);
  let input = null, list = null, entries = [], cursor = -1;
  const normalized = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();

  function choices(field, query) {
    const index = Number(field.dataset.i);
    const slot = getSlot(index);
    const source = entriesFor(slot.category, index);
    const term = normalized(query);
    let result = source;
    if (term) {
      result = source.filter(e => [label(e),e.name,e.nameEn,e.id,e.no].some(s => normalized(s).includes(term)));
    }
    return slot.category === 'normal' ? result.slice().sort((a,b) => Number(a.no)-Number(b.no)) : result;
  }
  function nextIndex(index, direction, length) {
    if (index < 0) return direction > 0 ? 0 : length-1;
    return (index + direction + length) % length;
  }
  function close() {
    if (!input) return;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    input.removeAttribute('aria-controls');
    list.remove();
    input = list = null;
    entries = [];
    cursor = -1;
  }
  function highlight(index) {
    if (cursor >= 0) list.children[cursor]?.setAttribute('aria-selected','false');
    cursor = index;
    const option = list.children[index];
    if (!option) return;
    option.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',option.id);
    // Only scroll the menu, keeping the party and page at their original position.
    const top = option.offsetTop, bottom = top + option.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }
  function open(field, filtering) {
    close();
    entries = choices(field, filtering ? field.value : '');
    if (!entries.length) return;
    input = field;
    list = document.createElement('div');
    list.className = 'catalog-menu';
    list.id = 'party-catalog-menu';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label',field.getAttribute('aria-label'));
    entries.forEach((entry,i) => {
      const option = document.createElement('div');
      option.id = 'party-catalog-option-' + i;
      option.setAttribute('role','option');
      option.setAttribute('aria-selected','false');
      option.dataset.option = i;
      const icon = document.createElement('img');
      icon.width = icon.height = 32;
      icon.alt = '';
      icon.loading = 'lazy';
      icon.src = new URL(entry.id+'.png?v=2.7.8',icons).href;
      icon.onerror = () => icon.remove();
      option.append(icon, label(entry));
      list.append(option);
    });
    field.parentElement.append(list);
    const rect = field.getBoundingClientRect();
    if (innerHeight-rect.bottom < Math.min(240,list.scrollHeight) && rect.top > innerHeight-rect.bottom) list.classList.add('above');
    field.setAttribute('aria-expanded','true');
    field.setAttribute('aria-controls',list.id);
    const selected = entries.findIndex(e=>e.id===getSlot(Number(field.dataset.i)).catalogId);
    highlight(selected < 0 && filtering && entries.length === 1 ? 0 : selected);
  }
  function commit(field, entry) {
    field.value = label(entry);
    selectEntry(Number(field.dataset.i),entry);
  }
  container.addEventListener('input', event=>{
    if (event.target.matches(selector)) open(event.target,true);
  });
  container.addEventListener('mousedown', event=>{
    if (event.target.closest('.catalog-menu')) event.preventDefault();
  });
  container.addEventListener('click', event=>{
    const field = event.target;
    if (field.matches(selector)) {
      if (field===input) close(); else open(field,false);
    } else if (list && field.closest('[role="option"]')?.parentElement===list) {
      commit(input,entries[Number(field.closest('[role="option"]').dataset.option)]);
      close();
    }
  });
  container.addEventListener('keydown', event=>{
    const field = event.target;
    if (!field.matches(selector) || event.isComposing || event.keyCode===229) return;
    if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      if (field!==input) open(field,false);
      if (!entries.length) return;
      event.preventDefault();
      highlight(nextIndex(cursor,event.key==='ArrowDown'?1:-1,entries.length));
    } else if (field===input && event.key==='Enter' && cursor>=0) {
      event.preventDefault();
      commit(field,entries[cursor]);
      close();
    } else if (field===input && event.key==='Escape') {
      event.preventDefault();
      close();
    }
  });
  container.addEventListener('wheel', event=>{
    if (!event.deltaY || event.ctrlKey) return;
    // Inside the open menu, let native scrolling move the list without committing a character.
    // CSS overscroll-behavior keeps the page from scrolling at the menu boundaries.
    if (list?.contains(event.target)) return;
    const field = event.target.closest(selector);
    if (!field) return;
    const direction = Math.sign(event.deltaY);
    const visible = field===input;
    const options = visible ? entries : choices(field,'');
    if (!options.length) return;
    event.preventDefault();
    const id = getSlot(Number(field.dataset.i)).catalogId;
    const index = nextIndex(visible?cursor:options.findIndex(e=>e.id===id),direction,options.length);
    if (visible) highlight(index);
    commit(field,options[index]);
  }, {passive:false});

  // Native touch scrolling within the list. A swipe past either end wraps to the opposite end.
  let touchY=0, atTop=false, atBottom=false;
  container.addEventListener('touchstart', event=>{
    if (!list?.contains(event.target)) return;
    touchY=event.touches[0].clientY;
    atTop=list.scrollTop<=1;
    atBottom=list.scrollTop+list.clientHeight>=list.scrollHeight-1;
  },{passive:true});
  container.addEventListener('touchend', event=>{
    if (!list?.contains(event.target) || entries.length<2) return;
    const dy=event.changedTouches[0].clientY-touchY;
    if (atTop && dy>32) highlight(entries.length-1);
    else if (atBottom && dy< -32) highlight(0);
  },{passive:true});
  container.addEventListener('focusout',event=>{if (input && event.target===input) close();});
  document.addEventListener('pointerdown',event=>{
    if (input && event.target!==input && !list.contains(event.target)) close();
  });
  return close;
}
