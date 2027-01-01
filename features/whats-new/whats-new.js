(function () {
  var STATE_ID = 'whats-new';

  function isNoticeId(value) {
    if (typeof value !== 'string' || !/^\d{14}$/.test(value)) {
      return false;
    }
    var iso = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6, 8)
      + 'T' + value.slice(8, 10) + ':' + value.slice(10, 12) + ':' + value.slice(12, 14) + 'Z';
    var date = new Date(iso);
    return !isNaN(date.getTime()) && date.toISOString().slice(0, 19) + 'Z' === iso;
  }

  function validateNotices(value) {
    if (!Array.isArray(value)) {
      throw new Error('Announcements must be an array.');
    }
    var ids = new Set();
    return value.map(function (notice) {
      if (!notice || !isNoticeId(notice.id) || ids.has(notice.id)
        || notice.type !== 'new-feature' || typeof notice.title !== 'string' || !notice.title.trim()
        || typeof notice.message !== 'string' || !notice.message.trim()) {
        throw new Error('Invalid announcement.');
      }
      ids.add(notice.id);
      return notice;
    }).sort(function (left, right) {
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
  }

  function showNotice(notice, onDismiss) {
    var header = document.querySelector('.app-header');
    if (!header) {
      throw new Error('Cannot show announcement: app header is missing.');
    }

    var banner = document.createElement('div');
    banner.className = 'whats-new-banner whats-new-banner--' + notice.type;
    var viewport = document.createElement('div');
    viewport.className = 'whats-new-viewport';
    viewport.setAttribute('role', 'status');
    var track = document.createElement('div');
    track.className = 'whats-new-track';
    function createNoticeText() {
      var item = document.createElement('span');
      item.className = 'whats-new-text';
      var title = document.createElement('span');
      title.className = 'whats-new-title';
      title.textContent = notice.title;
      var message = document.createElement('span');
      message.textContent = notice.message;
      item.appendChild(title);
      item.appendChild(document.createTextNode(' '));
      item.appendChild(message);
      return item;
    }
    var text = createNoticeText();
    var duplicate = createNoticeText();
    duplicate.classList.add('whats-new-duplicate');
    duplicate.setAttribute('aria-hidden', 'true');
    track.appendChild(text);
    track.appendChild(duplicate);
    viewport.appendChild(track);

    var controls = document.createElement('div');
    controls.className = 'whats-new-controls';
    function addScrollButton(label, symbol, direction) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'whats-new-button';
      button.setAttribute('aria-label', label);
      button.textContent = symbol;
      button.addEventListener('click', function () {
        viewport.scrollBy({ left: direction * Math.max(1, viewport.clientWidth * 0.8), behavior: 'auto' });
      });
      controls.appendChild(button);
    }
    addScrollButton('Scroll announcement left', '\u2039', -1);
    addScrollButton('Scroll announcement right', '\u203a', 1);

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'whats-new-button whats-new-close';
    close.setAttribute('aria-label', 'Dismiss announcement');
    close.textContent = '\u00d7';
    banner.appendChild(viewport);
    banner.appendChild(controls);
    banner.appendChild(close);
    header.insertAdjacentElement('afterend', banner);
    document.body.classList.add('has-whats-new');

    function updateLayout() {
      var textWidth = text.getBoundingClientRect().width;
      var overflow = Math.max(0, textWidth - viewport.getBoundingClientRect().width);
      banner.classList.toggle('has-overflow', overflow > 0);
      var gap = parseFloat(window.getComputedStyle(track).columnGap) || 0;
      var distance = textWidth + gap;
      banner.style.setProperty('--whats-new-distance', distance + 'px');
      banner.style.setProperty('--whats-new-duration', Math.max(5000, distance / 35 * 1000) + 'ms');
      var headerTop = parseFloat(window.getComputedStyle(header).top) || 0;
      document.body.style.setProperty('--whats-new-header-bottom', (headerTop + header.offsetHeight) + 'px');
      document.body.style.setProperty('--whats-new-height', banner.offsetHeight + 'px');
    }
    var observer = typeof ResizeObserver === 'function' ? new ResizeObserver(updateLayout) : null;
    if (observer) {
      observer.observe(header);
      observer.observe(banner);
      observer.observe(viewport);
    }
    window.addEventListener('resize', updateLayout);
    updateLayout();
    close.addEventListener('click', function () {
      if (observer) { observer.disconnect(); }
      window.removeEventListener('resize', updateLayout);
      banner.remove();
      document.body.classList.remove('has-whats-new');
      document.body.style.removeProperty('--whats-new-header-bottom');
      document.body.style.removeProperty('--whats-new-height');
      onDismiss().catch(function (error) {
        console.error('Unable to save announcement dismissal:', error);
      });
    });
  }

  async function initialize() {
    var store = window.KaPStores.STORE_NAMES.METADATA;
    var state = await window.KaPDB.readByKey(store, STATE_ID);
    if (!state || typeof state.isNewVisitor !== 'boolean'
      || (state.lastDismissedId !== null && !isNoticeId(state.lastDismissedId))) {
      throw new Error('Invalid announcement state.');
    }
    var response = await fetch('./whats-new.json', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('Unable to load announcements (HTTP ' + response.status + ').');
    }
    var notices = validateNotices(await response.json());
    var latest = notices.length ? notices[notices.length - 1] : null;

    if (state.isNewVisitor) {
      state.isNewVisitor = false;
      state.lastDismissedId = latest ? latest.id : null;
      await window.KaPDB.upsert(store, state);
      return;
    }

    if (!latest || (state.lastDismissedId && latest.id <= state.lastDismissedId)) {
      return;
    }
    if (notices.length > 1) {
      var previousId = notices[notices.length - 2].id;
      if (!state.lastDismissedId || previousId > state.lastDismissedId) {
        state.lastDismissedId = previousId;
        await window.KaPDB.upsert(store, state);
      }
    }
    showNotice(latest, async function () {
      state.lastDismissedId = latest.id;
      await window.KaPDB.upsert(store, state);
    });
  }

  window.KaPWhatsNew = { initialize: initialize };
})();
