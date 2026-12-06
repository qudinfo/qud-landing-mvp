(() => {
  const form = document.getElementById('broker-application-form');
  const dialog = form.closest('dialog');
  const menu = document.createElement('div');
  menu.id = 'application-picker-menu';
  menu.className = 'broker-picker-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('popover', 'manual');
  menu.hidden = true;
  dialog.append(menu);

  const triggers = new Map();
  let current = null;
  let activeIndex = -1;
  let prefix = '';
  let lastTyped = 0;

  function closeMenu() {
    if (!current) return;
    const trigger = triggers.get(current);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    if (menu.hidePopover) menu.hidePopover();
    menu.hidden = true;
    current = null;
    activeIndex = -1;
    prefix = '';
  }

  function placeMenu() {
    if (!current) return;
    const field = triggers.get(current).getBoundingClientRect();
    const bounds = dialog.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = Math.max(bounds.top, viewport?.offsetTop || 0) + 4;
    const bottom = Math.min(bounds.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - 4;
    if (field.bottom <= top || field.top >= bottom) {
      closeMenu();
      return;
    }
    const below = bottom - field.bottom - 3;
    const above = field.top - top - 3;
    menu.style.width = field.width + 'px';
    const opensAbove = below < menu.scrollHeight + 2 && above > below;
    menu.style.maxHeight = Math.max(0, opensAbove ? above : below) + 'px';
    menu.style.left = field.left + 'px';
    menu.style.top = (opensAbove ? field.top - 3 - menu.offsetHeight : field.bottom + 3) + 'px';
  }

  function activate(index, reveal = true) {
    const row = menu.children[index];
    if (!row || current.options[index].disabled) return;
    menu.children[activeIndex]?.classList.remove('is-active');
    activeIndex = index;
    row.classList.add('is-active');
    triggers.get(current).setAttribute('aria-activedescendant', row.id);
    if (!reveal) return;
    if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight;
    }
  }

  function renderOptions() {
    const rows = Array.from(current.options, (option, index) => {
      const row = document.createElement('div');
      row.className = 'broker-picker-option';
      row.id = current.id + '-option-' + index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(option.selected));
      if (option.disabled) row.setAttribute('aria-disabled', 'true');
      row.textContent = option.label;
      return row;
    });
    menu.replaceChildren(...rows);
    activeIndex = -1;
    const selected = current.selectedIndex;
    const initial = selected >= 0 && !current.options[selected].disabled
      ? selected : Array.from(current.options).findIndex(option => !option.disabled);
    activate(initial);
  }

  function sync(select) {
    const trigger = triggers.get(select);
    trigger.disabled = select.disabled;
    trigger.textContent = select.selectedOptions[0]?.label || '';
    trigger.toggleAttribute('data-placeholder', !select.value);
    trigger.setAttribute('aria-required', String(select.required));
    if (select.validity.valid) trigger.removeAttribute('aria-invalid');
    if (select !== current) return;
    if (select.disabled) closeMenu();
    else {
      renderOptions();
      placeMenu();
    }
  }

  function openMenu(select) {
    closeMenu();
    current = select;
    const trigger = triggers.get(select);
    trigger.focus({ preventScroll: true });
    trigger.setAttribute('aria-expanded', 'true');
    menu.setAttribute('aria-labelledby', trigger.getAttribute('aria-labelledby'));
    menu.hidden = false;
    menu.showPopover?.();
    renderOptions();
    placeMenu();
    if (current) activate(activeIndex);
  }

  function choose(select, index) {
    const option = select.options[index];
    closeMenu();
    if (!option || option.disabled || index === select.selectedIndex) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function handleKey(event, select) {
    const { key } = event;
    if (key === 'Tab') {
      if (select === current) choose(select, activeIndex);
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    if (key === 'Escape' && select === current) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (select === current) choose(select, activeIndex);
      else openMenu(select);
      return;
    }
    const indices = Array.from(select.options, option => option.index).filter(i => !select.options[i].disabled);
    if (!indices.length) return;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault();
      const wasOpen = select === current;
      if (!wasOpen) openMenu(select);
      const position = indices.indexOf(activeIndex);
      if (key === 'Home') activate(indices[0]);
      else if (key === 'End') activate(indices[indices.length - 1]);
      else if (wasOpen) {
        const next = position + (key === 'ArrowDown' ? 1 : -1);
        activate(indices[Math.max(0, Math.min(next, indices.length - 1))]);
      }
    } else if (key.length === 1 && !event.altKey) {
      event.preventDefault();
      const now = performance.now();
      prefix = (now - lastTyped < 650 ? prefix : '') + key.toLocaleLowerCase();
      lastTyped = now;
      const match = indices.find(i => select.options[i].label.trim().toLocaleLowerCase().startsWith(prefix));
      if (match !== undefined) {
        if (select === current) activate(match);
        else choose(select, match);
      }
    }
  }

  for (const select of form.querySelectorAll('.broker-select select')) {
    const label = select.labels[0];
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'broker-picker-trigger';
    trigger.id = select.id + '-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-controls', menu.id);
    trigger.setAttribute('aria-expanded', 'false');
    label.id ||= select.id + '-label';
    label.htmlFor = trigger.id;
    trigger.setAttribute('aria-labelledby', label.id);
    select.after(trigger);
    select.hidden = true;
    triggers.set(select, trigger);
    sync(select);

    trigger.addEventListener('click', () => select === current ? closeMenu() : openMenu(select));
    trigger.addEventListener('keydown', event => handleKey(event, select));
    trigger.addEventListener('blur', () => { if (select === current) closeMenu(); });
    select.addEventListener('change', () => sync(select));
    select.addEventListener('invalid', event => {
      event.preventDefault();
      trigger.setAttribute('aria-invalid', 'true');
      if (select === form.querySelector(':invalid')) trigger.focus();
    });
    new MutationObserver(() => sync(select)).observe(select, {
      attributes: true, childList: true, subtree: true, characterData: true,
      attributeFilter: ['disabled', 'required', 'label', 'selected', 'value']
    });
  }

  function pointedIndex(event) {
    return Array.prototype.indexOf.call(menu.children, event.target.closest('[role="option"]'));
  }

  menu.addEventListener('pointermove', event => {
    if (current && event.pointerType !== 'touch') activate(pointedIndex(event), false);
  });
  menu.addEventListener('mousedown', event => { if (pointedIndex(event) >= 0) event.preventDefault(); });
  menu.addEventListener('click', event => {
    const index = pointedIndex(event);
    if (current && index >= 0 && !current.options[index].disabled) choose(current, index);
  });
  document.addEventListener('pointerdown', event => {
    if (current && !menu.contains(event.target) && !triggers.get(current).contains(event.target)) closeMenu();
  }, true);
  form.addEventListener('reset', () => {
    closeMenu();
    queueMicrotask(() => { for (const select of triggers.keys()) sync(select); });
  });
  dialog.addEventListener('close', closeMenu);
  dialog.addEventListener('scroll', placeMenu);
  window.addEventListener('resize', placeMenu);
  window.visualViewport?.addEventListener('resize', placeMenu);
  window.visualViewport?.addEventListener('scroll', placeMenu);
})();
