// The Ctrl K dialog's script (P2), served from the site at `/docs/search.js` (`script-src 'self'`,
// no inline script, no library). Ctrl K, Cmd K or `/` (outside a text field), a click in the top
// bar's box or its Enter opens it: `role="dialog"`, focus kept inside (keys are heard on the
// document while it is open, so Esc and Tab work wherever focus went), Esc or a click outside
// closes it and gives focus back. Typing asks `/docs/search.json`; the arrows move through the
// results, Enter opens one. Every word comes from its tag's `data-*`; results become text nodes and
// `<mark>` elements, never HTML. Without it, the box is a plain GET form to the results page.

export const SEARCH_SCRIPT = `(function () {
  'use strict';
  var me = document.currentScript;
  var cfg = me && me.dataset;
  if (!cfg || !cfg.json) return;
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || '');
  var NS = 'http://www.w3.org/2000/svg';
  var ICONS = {
    search: ['M19 11a8 8 0 1 1-16 0a8 8 0 0 1 16 0', 'm21 21-4.3-4.3'],
    file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M16 13H8', 'M16 17H8'],
    go: ['m9 18 6-6-6-6']
  };
  var overlay, box, input, status, list, opener, timer, pending, seq = 0, active = -1;

  function el(tag, cls, attrs) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    for (var k in attrs || {}) n.setAttribute(k, attrs[k]);
    return n;
  }
  function icon(name, cls) {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    ICONS[name].forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }
  function kbd(text) {
    var k = el('kbd', 'dc-kbd');
    k.textContent = text;
    return k;
  }
  function hint(keys, text) {
    var s = el('span', 'dc-hint');
    keys.forEach(function (k) { s.appendChild(kbd(k)); });
    s.appendChild(document.createTextNode(text));
    return s;
  }
  function marked(parts) {
    var f = document.createDocumentFragment();
    (parts || []).forEach(function (p) {
      if (p.match) {
        var m = el('mark');
        m.textContent = p.text;
        f.appendChild(m);
      } else f.appendChild(document.createTextNode(p.text));
    });
    return f;
  }

  function build() {
    overlay = el('div', 'dc-search');
    overlay.hidden = true;
    box = el('div', 'dc-search-box', { role: 'dialog', 'aria-modal': 'true', 'aria-label': cfg.label, tabindex: '-1' });
    var head = el('div', 'dc-search-head');
    input = el('input', 'dc-search-input', {
      type: 'search', role: 'combobox', autocomplete: 'off', spellcheck: 'false', maxlength: '100',
      'aria-label': cfg.label, placeholder: cfg.label, 'aria-expanded': 'true',
      'aria-controls': 'dc-search-list', 'aria-autocomplete': 'list'
    });
    var shut = el('button', 'dc-search-close', { type: 'button', 'aria-label': cfg.cancel });
    var word = el('span');
    word.textContent = cfg.cancel;
    shut.appendChild(kbd('Esc'));
    shut.appendChild(word);
    head.appendChild(icon('search'));
    head.appendChild(input);
    head.appendChild(shut);
    var body = el('div', 'dc-search-body');
    status = el('p', 'dc-search-status', { role: 'status', 'aria-live': 'polite' });
    list = el('div', 'dc-search-list', { id: 'dc-search-list', role: 'listbox', 'aria-label': cfg.label });
    body.appendChild(status);
    body.appendChild(list);
    var foot = el('div', 'dc-search-foot');
    foot.appendChild(hint(['\\u2191', '\\u2193'], cfg.move));
    foot.appendChild(hint([cfg.enter], cfg.open));
    foot.appendChild(hint(['Esc'], cfg.close));
    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(foot);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
    shut.addEventListener('click', close);
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(run, 120);
    });
    // A click on a part that can't take focus puts it back in the field.
    box.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('a, button, input')) input.focus();
    });
  }

  function options() { return Array.prototype.slice.call(list.querySelectorAll('[role="option"]')); }
  function select(i) {
    var all = options();
    all.forEach(function (a, n) { a.setAttribute('aria-selected', n === i ? 'true' : 'false'); });
    active = i;
    var on = all[i];
    if (on) {
      input.setAttribute('aria-activedescendant', on.id);
      if (on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }
  function clear(text) {
    list.textContent = '';
    status.textContent = text || '';
    select(-1);
  }
  function show(data) {
    clear(data.summary);
    var groups = {};
    var order = [];
    var n = 0;
    (data.results || []).forEach(function (r) {
      if (!/^\\/(?![\\/\\\\])/.test(r.path)) return;
      if (!groups[r.section]) { groups[r.section] = []; order.push(r.section); }
      groups[r.section].push(r);
    });
    order.forEach(function (section, g) {
      var group = el('div', 'dc-search-group', { role: 'group', 'aria-labelledby': 'dc-search-g' + g });
      var name = el('p', '', { id: 'dc-search-g' + g });
      name.textContent = section;
      group.appendChild(name);
      groups[section].forEach(function (r) {
        var a = el('a', 'dc-hit', { href: r.path, role: 'option', id: 'dc-search-o' + n++, tabindex: '-1' });
        if (r.locale !== cfg.locale) { a.setAttribute('lang', r.locale); a.setAttribute('dir', 'auto'); }
        var main = el('span', 'dc-hit-main');
        var title = el('span', 'dc-hit-title');
        var text = el('span', 'dc-hit-text');
        title.appendChild(marked(r.title));
        text.appendChild(marked(r.snippet));
        main.appendChild(title);
        main.appendChild(text);
        a.appendChild(icon('file'));
        a.appendChild(main);
        a.appendChild(icon('go', 'dc-hit-go'));
        a.addEventListener('mousemove', function () { select(options().indexOf(a)); });
        group.appendChild(a);
      });
      list.appendChild(group);
    });
    select(options().length ? 0 : -1);
  }
  function run() {
    var q = input.value.trim();
    if (pending) pending.abort();
    pending = null;
    var id = ++seq;
    if (!q) return clear();
    pending = new AbortController();
    var url = cfg.json + '?' + new URLSearchParams({ q: q.slice(0, 100), locale: cfg.locale || '' });
    return fetch(url, { signal: pending.signal, headers: { accept: 'application/json' } })
      .then(function (res) {
        if (res.ok) return res.json();
        // A refusal (429, 503) says why in its \`summary\`, in the reader's words.
        return Promise.resolve(res.json ? res.json() : null)
          .catch(function () { return null; })
          .then(function (data) {
            var err = new Error('search ' + res.status);
            err.summary = data && typeof data.summary === 'string' ? data.summary : '';
            throw err;
          });
      })
      .then(function (data) { if (id === seq) show(data); })
      .catch(function (err) {
        if (id === seq && err.name !== 'AbortError') clear(err.summary || cfg.error);
      });
  }

  function onKey(e) {
    var all = options();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && all.length) {
      e.preventDefault();
      var step = e.key === 'ArrowDown' ? 1 : -1;
      select((Math.max(active, step > 0 ? -1 : 0) + step + all.length) % all.length);
    } else if (e.key === 'Enter' && e.target === input) {
      e.preventDefault();
      if (all[active]) all[active].click();
    } else if (e.key === 'Tab') {
      var stops = [input].concat(all, [box.querySelector('.dc-search-close')]);
      var at = stops.indexOf(document.activeElement);
      var next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
      e.preventDefault();
      stops[next].focus();
    }
  }

  function open(q) {
    if (!overlay) build();
    if (!overlay.hidden) return;
    opener = document.activeElement;
    overlay.hidden = false;
    // Keys are heard on the document while open, wherever focus went.
    document.addEventListener('keydown', onKey, true);
    document.documentElement.classList.add('dc-search-open');
    input.value = q || '';
    input.focus();
    run();
  }
  function close() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    document.removeEventListener('keydown', onKey, true);
    document.documentElement.classList.remove('dc-search-open');
    clearTimeout(timer);
    if (pending) pending.abort();
    if (opener && opener.focus) opener.focus();
  }

  function typing(t) {
    return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  }
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented) return;
    var k = (e.key || '').toLowerCase();
    if (k === 'k' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      open();
    } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target)) {
      e.preventDefault();
      open();
    }
  });
  Array.prototype.forEach.call(document.querySelectorAll('form.pp-search'), function (form) {
    var field = form.querySelector('input[name="q"]');
    if (!field) return;
    form.appendChild(kbd(mac ? '\\u2318 K' : 'Ctrl K'));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      open(field.value);
    });
    field.addEventListener('click', function () { open(field.value); });
  });
})();
`;
