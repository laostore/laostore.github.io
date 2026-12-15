/* GiftCard Lao Store billing, home-screen app: keeps bills, stock codes, settings and QR pictures on this phone
   (localStorage) and offers the same small database the page uses inside Claude (doc/collection: get, set, update,
   delete, onSnapshot), plus a "downloads" helper that opens the iPhone share sheet. Nothing here talks to a server. */
(function () {
  'use strict';
  if (window.claude && window.claude.use) return; // inside Claude the real services are used
  var PREFIX = 'gcbill.db/';
  var META = { fromCache: false, hasPendingWrites: false };
  var mem = Object.create(null);
  var listeners = [], dirty = Object.create(null), flushTimer = null;
  var storage = null;
  try { storage = window.localStorage; storage.getItem(PREFIX + 'probe'); } catch (e) { storage = null; }

  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function last(path) { return path.split('/').pop(); }
  function fail(code) { return { code: code }; }

  if (storage) {
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k && k.indexOf(PREFIX) === 0) {
        try { mem[k.slice(PREFIX.length)] = JSON.parse(storage.getItem(k)); } catch (e) { /* a damaged entry is skipped, the rest still load */ }
      }
    }
    // Ask the browser not to clear this data when space runs low (a hint only; the backup card is the real safety net).
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  }

  function docSnap(path) {
    var ref = mem[path], has = path in mem;
    return { id: last(path), exists: has, data: function () { return has ? clone(ref) : undefined; }, metadata: META };
  }
  function colSnap(col) {
    var depth = col.split('/').length + 1, ids = Object.keys(mem).filter(function (p) { return p.indexOf(col + '/') === 0 && p.split('/').length === depth; }).sort();
    var docs = ids.map(docSnap);
    return { docs: docs, size: docs.length, empty: !docs.length, metadata: META };
  }

  function touch(path) {
    dirty[path] = true;
    if (!flushTimer) flushTimer = setTimeout(flush, 0); // many writes in a row (a restore) give one refresh
  }
  function flush() {
    flushTimer = null;
    var paths = Object.keys(dirty); dirty = Object.create(null);
    listeners.slice().forEach(function (l) {
      var hit = paths.some(function (p) { return l.col ? p.indexOf(l.col + '/') === 0 : p === l.path; });
      if (hit) l.fire();
    });
  }
  function put(path, data) {
    if (!storage) throw fail('unavailable');
    try { storage.setItem(PREFIX + path, JSON.stringify(data)); } catch (e) { throw fail(e && e.name === 'QuotaExceededError' ? 'resource-exhausted' : 'unavailable'); }
    mem[path] = data; touch(path);
  }

  function listen(entry, cb, onErr) {
    entry.fire = function () { try { cb(entry.snap()); } catch (e) { if (onErr) onErr(e); else throw e; } };
    listeners.push(entry);
    setTimeout(entry.fire, 0);
    return function () { var n = listeners.indexOf(entry); if (n >= 0) listeners.splice(n, 1); };
  }

  var db = {
    doc: function (path) {
      return {
        get: async function () { return docSnap(path); },
        set: async function (data) { put(path, clone(data)); },
        update: async function (patch) {
          if (!(path in mem)) throw fail('not-found');
          put(path, Object.assign({}, mem[path], clone(patch)));
        },
        delete: async function () {
          if (!storage) throw fail('unavailable');
          try { storage.removeItem(PREFIX + path); } catch (e) { throw fail('unavailable'); }
          delete mem[path]; touch(path);
        },
        onSnapshot: function (cb, onErr) { return listen({ path: path, snap: function () { return docSnap(path); } }, cb, onErr); }
      };
    },
    collection: function (col) {
      return {
        get: async function () { return colSnap(col); },
        onSnapshot: function (cb, onErr) { return listen({ col: col, snap: function () { return colSnap(col); } }, cb, onErr); }
      };
    }
  };

  // Another window of this app (same browser) changed something: take it over so nothing is overwritten with stale data.
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key.indexOf(PREFIX) !== 0) return;
    var path = e.key.slice(PREFIX.length);
    if (e.newValue == null) delete mem[path];
    else { try { mem[path] = JSON.parse(e.newValue); } catch (er) { return; } }
    touch(path);
  });

  /* ---------- downloads: share sheet first, then a picture to long-press ---------- */
  function overlay(blob, name) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob), isImg = /^image\//.test(blob.type);
      var box = document.createElement('div');
      box.setAttribute('style', 'position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;color:#fff;font:16px/1.5 system-ui,sans-serif;text-align:center');
      var msg = document.createElement('p'); msg.setAttribute('style', 'margin:0');
      var close = document.createElement('button'); close.type = 'button'; close.textContent = 'ປິດ';
      close.setAttribute('style', 'min-height:46px;padding:8px 28px;border:0;border-radius:12px;font-size:16px;font-weight:600');
      var done = function () { box.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); resolve({ status: 'saved' }); };
      close.addEventListener('click', done);
      if (isImg) {
        msg.textContent = 'ກົດຄ້າງທີ່ຮູບ ແລ້ວເລືອກ ບັນທຶກໃສ່ຮູບພາບ';
        var im = document.createElement('img'); im.src = url; im.alt = name;
        im.setAttribute('style', 'max-width:100%;max-height:68vh;border-radius:8px;background:#fff');
        box.append(msg, im, close);
      } else {
        msg.textContent = 'ກົດ ດາວໂຫຼດໄຟລ໌ ແລ້ວເກັບໄວ້ບ່ອນປອດໄພ';
        var a = document.createElement('a'); a.href = url; a.download = name; a.textContent = 'ດາວໂຫຼດໄຟລ໌';
        a.setAttribute('style', 'display:inline-block;min-height:46px;padding:10px 28px;border-radius:12px;background:#fff;color:#000;font-weight:600;text-decoration:none');
        box.append(msg, a, close);
      }
      document.body.appendChild(box);
    });
  }
  var downloads = {
    save: async function (req) {
      var blob = req.data, name = req.filename;
      try {
        var file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file] });
          return { status: 'saved' };
        }
      } catch (e) {
        if (e && e.name === 'AbortError') throw { code: 'declined' };
        // not allowed any more (the tap was too long ago) or not supported: show the picture instead
      }
      return overlay(blob, name);
    }
  };

  window.claude = { use: async function (name) { return name === 'db' ? db : name === 'downloads' ? downloads : null; } };
})();
