(function () {
  'use strict';

  const STORAGE_KEY = 'halyard.quoteQueue.v1';
  const MAX_EMAIL_CHARS = 20000;
  const FIELDS = [
    ['pickup', 'Pickup'],
    ['delivery', 'Delivery'],
    ['weight', 'Weight'],
    ['pickupDate', 'Pickup date'],
  ];

  const $ = (id) => document.getElementById(id);
  const els = {
    email: $('email'),
    read: $('read'),
    clear: $('clear'),
    sample: $('sample'),
    result: $('result'),
    resultFields: $('result-fields'),
    resultNote: $('result-note'),
    notices: $('notices'),
    queue: $('queue'),
    count: $('count'),
    empty: $('empty'),
    clearQueue: $('clear-queue'),
    storageStatus: $('storage-status'),
    phoneForm: $('phone-form'),
    phoneNote: $('phone-note'),
  };

  // Phone form fields: [input id, key checkPhoneRequest uses, error element id]
  const PHONE_FIELDS = [
    ['ph-pickup', 'pickupZip', 'ph-pickup-err'],
    ['ph-delivery', 'deliveryZip', 'ph-delivery-err'],
    ['ph-date', 'pickupDate', 'ph-date-err'],
    ['ph-trailer', 'trailer', 'ph-trailer-err'],
  ];

  // ---------- Notices ----------

  function notice(kind, text, key) {
    if (key) {
      const old = els.notices.querySelector('[data-key="' + key + '"]');
      if (old) old.remove();
    }
    const div = document.createElement('div');
    div.className = 'notice ' + kind;
    div.setAttribute('role', kind === 'info' ? 'status' : 'alert');
    if (key) div.dataset.key = key;
    div.textContent = text;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'small';
    close.textContent = 'Dismiss';
    close.addEventListener('click', () => div.remove());
    div.appendChild(close);
    els.notices.appendChild(div);
    return div;
  }

  // ---------- Storage ----------

  // Touching window.localStorage can itself throw (blocked cookies/site data,
  // some private modes), so every access is guarded.
  function openStorage() {
    try {
      const ls = window.localStorage;
      if (!ls) return null;
      const probe = '__halyard_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    } catch (e) {
      return null;
    }
  }

  const store = openStorage();

  function isValidItem(x) {
    return x && typeof x === 'object' && typeof x.id === 'string' && typeof x.createdAt === 'string';
  }

  function loadQueue() {
    if (!store) return [];
    let raw;
    try {
      raw = store.getItem(STORAGE_KEY);
    } catch (e) {
      notice('error', 'The browser stopped this page from reading its saved queue.', 'read-fail');
      return [];
    }
    if (!raw) return [];
    try {
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) throw new Error('not a list');
      return data.filter(isValidItem);
    } catch (e) {
      // Keep the unreadable copy rather than silently overwriting it.
      try { store.setItem(STORAGE_KEY + '.unreadable', raw); } catch (_) { /* ignore */ }
      notice('warn', 'The saved queue was damaged and could not be read, so the desk started a fresh one. ' +
        'The old data was kept under "' + STORAGE_KEY + '.unreadable".', 'corrupt');
      return [];
    }
  }

  function saveQueue() {
    if (!store) return false;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(queue));
      return true;
    } catch (e) {
      notice('error', 'This request could not be saved. Browser storage is full or was blocked. ' +
        'It is in the queue below for now, but it will disappear when you reload the page.', 'save-fail');
      return false;
    }
  }

  let queue = loadQueue();

  if (store) {
    els.storageStatus.textContent = 'Saved in this browser. The queue stays after a reload.';
    // Keep two open tabs in step.
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        queue = loadQueue();
        renderQueue();
      }
    });
  } else {
    els.storageStatus.textContent = 'Not saved: browser storage is blocked.';
    notice('warn', 'This browser is blocking storage for this page, so the queue cannot be saved. ' +
      'The desk still reads emails, but queued requests will be lost when you reload or close the tab. ' +
      'To fix this, allow site data (cookies and site storage) for this site in your browser settings.', 'blocked');
  }

  // ---------- Rendering ----------

  function missingBadge() {
    const s = document.createElement('span');
    s.className = 'missing';
    s.textContent = 'Missing';
    return s;
  }

  // A weight with no unit (e.g. "Weight: 38,000"). Older saved requests have no
  // weightUnitMissing field, so their wording is checked too.
  function weightNeedsUnit(item) {
    return !!item.weight && (item.weightUnitMissing === true || /\(unit not stated\)/.test(item.weight));
  }

  function unitFlag() {
    const s = document.createElement('span');
    s.className = 'flag';
    s.textContent = 'Ask shipper for unit';
    return s;
  }

  function fieldRow(dl, label, value, said, flag) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (value) {
      dd.appendChild(document.createTextNode(value));
      if (flag) dd.appendChild(unitFlag());
      if (said) {
        const s = document.createElement('span');
        s.className = 'said';
        s.textContent = '(email said "' + said + '")';
        dd.appendChild(s);
      }
    } else {
      dd.appendChild(missingBadge());
    }
    dl.append(dt, dd);
  }

  function saidIfDifferent(item) {
    // Show the original wording when it was relative ("Friday", "tomorrow").
    if (!item.pickupDateSaid || !item.pickupDate) return null;
    return /\d{4}/.test(item.pickupDateSaid) ? null : item.pickupDateSaid;
  }

  const isPhone = (item) => item.source === 'phone';

  function fieldRows(dl, item) {
    for (const [key, label] of FIELDS) {
      fieldRow(dl, label, item[key], key === 'pickupDate' ? saidIfDifferent(item) : null,
        key === 'weight' && weightNeedsUnit(item));
    }
    // Only phone requests ask for a trailer type, so only they show the row.
    if (isPhone(item)) fieldRow(dl, 'Trailer', item.trailer, null, false);
  }

  // Everything the broker has to ask the customer for before quoting.
  function toAsk(item) {
    const ask = FIELDS.filter(([k]) => !item[k]).map(([, l]) => l.toLowerCase());
    if (weightNeedsUnit(item)) ask.push('weight unit');
    if (isPhone(item) && !item.trailer) ask.push('trailer type');
    return ask;
  }

  function renderResult(item) {
    els.resultFields.replaceChildren();
    fieldRows(els.resultFields, item);
    const missing = toAsk(item);
    els.resultNote.textContent = missing.length
      ? 'Added to the queue. Ask the customer for: ' + missing.join(', ') + '.'
      : 'Added to the queue. Everything needed for a quote is here.';
    els.result.hidden = false;
  }

  function fmtTime(isoStr) {
    const d = new Date(isoStr);
    if (isNaN(d)) return '';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function renderQueue(freshId) {
    els.queue.replaceChildren();
    els.count.textContent = String(queue.length);
    els.empty.hidden = queue.length > 0;
    els.clearQueue.hidden = queue.length === 0;

    queue.forEach((item, i) => {
      const li = document.createElement('li');
      if (toAsk(item).length) li.classList.add('has-missing');
      if (item.id === freshId) li.classList.add('fresh');

      const top = document.createElement('div');
      top.className = 'q-top';
      const lane = document.createElement('span');
      lane.className = 'q-lane';
      lane.textContent = '#' + (queue.length - i) + '  ' +
        (item.pickup || '?') + ' → ' + (item.delivery || '?');
      const meta = document.createElement('span');
      meta.className = 'q-meta';
      meta.textContent = 'Added ' + fmtTime(item.createdAt) + (isPhone(item) ? ' by phone' : '');
      top.append(lane, meta);

      const dl = document.createElement('dl');
      dl.className = 'q-fields';
      fieldRows(dl, item);

      const foot = document.createElement('div');
      foot.className = 'q-foot';
      let details;
      if (isPhone(item)) {
        // A phone request has no email to show.
        details = document.createElement('span');
        details.className = 'q-meta';
        details.textContent = 'Taken by phone';
      } else {
        details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'Original email';
        const pre = document.createElement('pre');
        pre.textContent = item.email || '';
        details.append(summary, pre);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'small danger';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove request #' + (queue.length - i));
      remove.addEventListener('click', () => {
        queue = queue.filter((q) => q.id !== item.id);
        saveQueue();
        renderQueue();
      });
      foot.append(details, remove);

      li.append(top, dl, foot);
      els.queue.appendChild(li);
    });
  }

  // ---------- Actions ----------

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function readEmail() {
    const text = els.email.value;
    if (!text.trim()) {
      notice('info', 'Paste an email into the box first.', 'empty-email');
      els.email.focus();
      return;
    }
    const empty = els.notices.querySelector('[data-key="empty-email"]');
    if (empty) empty.remove();

    let parsed;
    try {
      parsed = window.HalyardParser.parseEmail(text, new Date());
    } catch (e) {
      notice('error', 'Something went wrong reading that email. Nothing was added to the queue. (' + e.message + ')', 'parse-fail');
      return;
    }

    const item = {
      id: newId(),
      createdAt: new Date().toISOString(),
      pickup: parsed.pickup ? parsed.pickup.value : null,
      delivery: parsed.delivery ? parsed.delivery.value : null,
      weight: parsed.weight ? parsed.weight.value : null,
      weightUnitMissing: !!(parsed.weight && parsed.weight.unitMissing),
      pickupDate: parsed.pickupDate ? parsed.pickupDate.value : null,
      pickupDateIso: parsed.pickupDate ? parsed.pickupDate.iso : null,
      pickupDateSaid: parsed.pickupDate ? parsed.pickupDate.said : null,
      email: text.length > MAX_EMAIL_CHARS ? text.slice(0, MAX_EMAIL_CHARS) + '\n[…email cut short]' : text,
    };

    queue.unshift(item);
    saveQueue();
    renderResult(item);
    renderQueue(item.id);
  }

  // ---------- Phone requests ----------
  // The form is never sent anywhere: submitting only adds to the queue in this browser.

  function showPhoneErrors(errors) {
    let first = null;
    for (const [inputId, key, errId] of PHONE_FIELDS) {
      const input = $(inputId);
      const err = $(errId);
      if (errors[key]) {
        err.textContent = errors[key];
        err.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        if (!first) first = input;
      } else {
        err.textContent = '';
        err.hidden = true;
        input.removeAttribute('aria-invalid');
      }
    }
    return first;
  }

  const phoneSubmit = els.phoneForm.querySelector('button[type="submit"]');
  let phoneBusy = false; // true for a moment after adding, so a double tap adds nothing

  function addPhoneRequest(e) {
    e.preventDefault();
    if (phoneBusy) return;
    if (!window.HalyardParser || !window.HalyardParser.checkPhoneRequest) {
      els.phoneNote.textContent = 'The desk could not load its checking code, so nothing was added. Reload the page and try again.';
      return;
    }

    const values = {};
    for (const [inputId, key] of PHONE_FIELDS) values[key] = $(inputId).value;
    // A half-typed date ("12/__/2026") reaches us as an empty value; the browser flags it here.
    values.pickupDateIncomplete = !!($('ph-date').validity && $('ph-date').validity.badInput);

    const checked = window.HalyardParser.checkPhoneRequest(values, new Date());
    const firstBad = showPhoneErrors(checked.errors);
    if (!checked.ok) {
      const n = Object.keys(checked.errors).length;
      els.phoneNote.textContent = 'Nothing was added. Fix the ' + (n === 1 ? 'field' : n + ' fields') + ' marked in red.';
      firstBad.focus();
      return;
    }

    const r = checked.request;
    const item = {
      id: newId(),
      createdAt: new Date().toISOString(),
      source: 'phone',
      pickup: r.pickup,
      delivery: r.delivery,
      weight: null,
      weightUnitMissing: false,
      pickupDate: r.pickupDate,
      pickupDateIso: r.pickupDateIso,
      pickupDateSaid: null,
      trailer: r.trailer,
      email: '',
    };
    queue.unshift(item);
    const saved = saveQueue();
    renderQueue(item.id);

    const ask = toAsk(item);
    els.phoneNote.textContent =
      (saved
        ? 'Added to the queue: ' + r.pickup + ' → ' + r.delivery + '.'
        : 'Added to the queue for now: ' + r.pickup + ' → ' + r.delivery + '. It could not be saved, so it will be gone after a reload.') +
      (ask.length ? ' Ask the customer for: ' + ask.join(', ') + '.' : '');
    els.phoneForm.reset();
    $('ph-pickup').focus();

    // Ignore a second tap that lands right after the first (common on phones).
    phoneBusy = true;
    phoneSubmit.disabled = true;
    setTimeout(() => {
      phoneBusy = false;
      phoneSubmit.disabled = false;
    }, 1200);
  }

  // Limit the date picker to dates the form accepts: today to one year ahead.
  function setPhoneDateRange() {
    if (!window.HalyardParser || !window.HalyardParser.phoneDateRange) return;
    const range = window.HalyardParser.phoneDateRange(new Date());
    $('ph-date').min = range.min;
    $('ph-date').max = range.max;
  }
  setPhoneDateRange();
  $('ph-date').addEventListener('focus', setPhoneDateRange); // stays right if the page is left open past midnight

  els.phoneForm.addEventListener('submit', addPhoneRequest);
  // Clear a field's error as soon as the broker starts fixing it.
  for (const [inputId, , errId] of PHONE_FIELDS) {
    for (const ev of ['input', 'change']) {
      $(inputId).addEventListener(ev, () => {
        $(inputId).removeAttribute('aria-invalid');
        $(errId).hidden = true;
      });
    }
  }

  const SAMPLES = [
    'Subject: Quote needed - Dallas to Atlanta\n\nHi team,\n\nCan you quote a dry van for us?\n\n' +
      'Pickup: Dallas, TX 75207\nDelivery: Atlanta, GA 30318\nWeight: 38,500 lbs\nPickup date: 12/9\n\n' +
      'Thanks,\nMarisol\nBluegate Supply Co. (fictional)',
    'hey guys need a reefer out of Fresno CA going to Denver, CO. about 42k lbs of produce, ' +
      'ready to load this Friday. let me know rate asap\n\n- Tom',
    'Subject: RE: lanes\n\nLooking for pricing on Chicago, IL -> Columbus, OH. 2 pallets, 900 lbs each, ' +
      'total 1,800 lbs. Pick up date TBD, must deliver by Dec 18.\n\nRegards,\nPriya',
  ];
  let sampleIdx = 0;

  els.read.addEventListener('click', readEmail);
  els.email.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      readEmail();
    }
  });
  els.clear.addEventListener('click', () => {
    els.email.value = '';
    els.result.hidden = true;
    els.email.focus();
  });
  els.sample.addEventListener('click', () => {
    els.email.value = SAMPLES[sampleIdx % SAMPLES.length];
    sampleIdx++;
    els.email.focus();
  });
  els.clearQueue.addEventListener('click', () => {
    if (!queue.length) return;
    if (!window.confirm('Remove all ' + queue.length + ' requests from the queue? This cannot be undone.')) return;
    queue = [];
    saveQueue();
    renderQueue();
  });

  renderQueue();
})();
