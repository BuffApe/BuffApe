// The copy menu's script, served with the Ctrl K dialog's in `/docs/search.js` (`script-src 'self'`,
// no inline script, no library). A click on "Copy page" or "Copy as Markdown" puts the page's `.md`
// on the clipboard: where `ClipboardItem` exists (Safari and iOS need the write to start inside the
// click), one item whose text is the fetch still running; else the fetch, then `writeText`. It says
// "Copied" in the button and to screen readers; a refusal shows a short note under the button and
// leaves the label alone. Focus goes back to the button. Esc or a click outside closes the menu.
// Its words are `data-*` on the menu, in the reader's language. Without it, the links open the `.md`.

export const COPY_SCRIPT = `(function () {
  'use strict';
  var menus = document.querySelectorAll('.dc-copy');
  if (!menus.length) return;
  function close(except) {
    menus.forEach(function (m) {
      var more = m.querySelector('details');
      if (more && more !== except) more.open = false;
    });
  }
  function say(menu, ok) {
    var status = menu.querySelector('.dc-copy-status');
    var label = menu.querySelector('.dc-copy-label');
    if (!label.dataset.word) label.dataset.word = label.textContent;
    status.textContent = ok ? menu.dataset.copied : menu.dataset.failed;
    menu.classList.toggle('dc-copy-failed', !ok);
    label.textContent = ok ? menu.dataset.copied : label.dataset.word;
    clearTimeout(menu.dcTimer);
    menu.dcTimer = setTimeout(function () {
      label.textContent = label.dataset.word;
      status.textContent = '';
      menu.classList.remove('dc-copy-failed');
    }, ok ? 2000 : 5000);
  }
  function markdown(link) {
    return fetch(link.href, { headers: { accept: 'text/markdown' } }).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      return res.text();
    });
  }
  function copy(menu, link) {
    var clipboard = navigator.clipboard;
    if (!clipboard || !window.fetch) return false;
    var done;
    if (window.ClipboardItem && clipboard.write) {
      var blob = markdown(link).then(function (text) {
        return new Blob([text], { type: 'text/plain' });
      });
      done = clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    } else {
      done = markdown(link).then(function (text) { return clipboard.writeText(text); });
    }
    done.then(function () { say(menu, true); }, function () { say(menu, false); });
    return true;
  }
  menus.forEach(function (menu) {
    menu.addEventListener('click', function (event) {
      var link = event.target.closest && event.target.closest('[data-copy-md]');
      if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (copy(menu, link)) {
        event.preventDefault();
        menu.querySelector('.dc-copy-main').focus();
      }
      close(null);
    });
    var more = menu.querySelector('details');
    if (more) more.addEventListener('toggle', function () { if (more.open) close(more); });
  });
  document.addEventListener('click', function (event) {
    if (!event.target.closest || !event.target.closest('.dc-copy')) close(null);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    menus.forEach(function (m) {
      var more = m.querySelector('details');
      if (more && more.open) {
        more.open = false;
        more.querySelector('summary').focus();
      }
    });
  });
})();
`;
