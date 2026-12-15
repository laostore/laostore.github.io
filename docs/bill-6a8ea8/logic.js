/* GiftCard Lao Store: pure bill and stock logic. Works in the browser (window.BillLogic) and in Node (tests). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BillLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var STATUS_LABEL = { waiting: 'ລໍຖ້າຊຳລະ', paid: 'ຊຳລະແລ້ວ', sent: 'ສົ່ງລະຫັດແລ້ວ' };
  var CURRENCY_LABEL = { LAK: 'ກີບ', THB: 'ບາດ' };
  var CHANNELS = ['whatsapp', 'facebook', 'page', 'instagram'];
  var CHANNEL_LABEL = { whatsapp: 'WhatsApp', facebook: 'Facebook', page: 'Page', instagram: 'Instagram', other: 'ບໍ່ລະບຸ' };
  var LAOS_OFFSET_MS = 7 * 3600 * 1000;
  var BATCH_SIZE = 200;

  function formatMoney(n, cur) {
    n = Math.round(Number(n));
    if (!isFinite(n)) n = 0;
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s + ' ' + (CURRENCY_LABEL[cur] || CURRENCY_LABEL.LAK);
  }
  function formatKip(n) { return formatMoney(n, 'LAK'); }
  function curOf(bill) { return bill && bill.currency === 'THB' ? 'THB' : 'LAK'; }

  // Lao rule: digits only, drop one leading 0, prefix 856. A number typed with + (or 00) is international and kept as typed.
  function normalizePhone(raw) {
    var text = String(raw == null ? '' : raw).trim();
    var international = /^(\+|00)/.test(text);
    var digits = text.replace(/\D/g, '');
    if (international) digits = digits.replace(/^00/, '');
    else {
      digits = digits.replace(/^0/, '');
      if (digits.indexOf('856') !== 0) digits = '856' + digits;
    }
    var national = digits.indexOf('856') === 0 ? digits.slice(3) : digits;
    return national.length >= 8 ? digits : '';
  }

  function displayPhone(normalized) {
    var d = String(normalized || '');
    if (d.indexOf('856') === 0 && d.length >= 11) {
      var n = d.slice(3);
      return '0' + n.slice(0, 2) + ' ' + n.slice(2, 6) + ' ' + n.slice(6);
    }
    return d ? '+' + d : '';
  }

  function waLink(phone, text) {
    var p = normalizePhone(phone);
    return p ? 'https://wa.me/' + p + '?text=' + encodeURIComponent(text) : '';
  }

  function validLines(lines) {
    return (lines || []).filter(function (l) {
      var q = Number(l && l.qty), p = Number(l && l.price);
      return Number.isInteger(q) && q >= 1 && isFinite(p) && p >= 0 && l.price !== '' && l.price != null;
    });
  }

  function billTotal(lines) {
    return validLines(lines).reduce(function (sum, l) { return sum + Number(l.qty) * Number(l.price); }, 0);
  }

  function nextBillNo(existing) {
    var max = 0;
    (existing || []).forEach(function (no) {
      var m = /^GC-(\d+)$/.exec(String(no));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    var n = String(max + 1);
    while (n.length < 4) n = '0' + n;
    return 'GC-' + n;
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function formatDateTime(ms) {
    var d = new Date(Number(ms) + LAOS_OFFSET_MS);
    return pad2(d.getUTCDate()) + '/' + pad2(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() +
      ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }

  function lineLabel(l) { return (l.card + (l.value ? ' ' + l.value : '')).trim(); }

  var RULE = '──────────────────';

  // What a bill says at the very end. Thanks only once the customer has paid; while waiting it asks them to pay first;
  // a cancelled bill says neither. kind is 'thanks', 'pay' or (no line at all) null.
  function closingLine(bill) {
    if (!bill || bill.voided) return null;
    // title and note are for the receipt picture; text is the last line of the copied message
    if (bill.status === 'waiting') return { kind: 'pay', title: 'ກະລຸນາໂອນເງິນກ່ອນ', note: 'ຮ້ານຈະສົ່ງລະຫັດບັດໃຫ້ ຫຼັງກວດຍອດໂອນແລ້ວ', text: 'ລູກຄ້າສາມາດຊຳລະເງິນໄດ້ທີ່ໃບເສັດນີ້ໄດ້ເລີຍ' };
    return { kind: 'thanks', title: 'ຂອບໃຈທີ່ໃຊ້ບໍລິການ', note: '', text: 'ຂອບໃຈທີ່ໃຊ້ບໍລິການ' };
  }

  // Plain text for WhatsApp, laid out like a till receipt. Only known fields are printed, so a card code can never leak into a bill.
  function billText(bill, shop) {
    var cur = curOf(bill), out = [];
    out.push(shop.name);
    out.push('ໃບບິນ ' + bill.no + (bill.voided ? ' (ຍົກເລີກ)' : ''));
    out.push(RULE);
    out.push('ວັນທີ: ' + formatDateTime(bill.createdAt));
    if (bill.orderNo) out.push('ອໍເດີ: ' + bill.orderNo);
    out.push('ລູກຄ້າ: ' + [bill.customerName || '', displayPhone(bill.customerPhone)].filter(Boolean).join(' · '));
    out.push(RULE);
    validLines(bill.lines).forEach(function (l, i) {
      out.push((i + 1) + '. ' + lineLabel(l) + ' × ' + l.qty + ' = ' + formatMoney(l.qty * l.price, cur));
    });
    out.push(RULE);
    out.push('ລວມ: *' + formatMoney(billTotal(bill.lines), cur) + '*');
    // in the message a waiting bill reads as an order that has been received; the picture carries the terms and the shop's number
    out.push('ສະຖານະ: ' + (bill.voided ? 'ຍົກເລີກ' : bill.status === 'waiting' ? 'ຮັບອໍເດີແລ້ວ' : (STATUS_LABEL[bill.status] || '')));
    var end = closingLine(bill);
    if (end) { out.push(RULE); out.push(end.text); }
    return out.join('\n');
  }

  function summarize(bills, fromMs, toMs) {
    var s = { byCurrency: { LAK: { paid: 0, pending: 0 }, THB: { paid: 0, pending: 0 } }, count: 0, voided: 0, byCard: {} };
    (bills || []).forEach(function (b) {
      if (b.createdAt < fromMs || b.createdAt >= toMs) return;
      if (b.voided) { s.voided++; return; }
      s.count++;
      var cur = curOf(b), total = billTotal(b.lines);
      if (b.status === 'waiting') { s.byCurrency[cur].pending += total; return; }
      s.byCurrency[cur].paid += total;
      validLines(b.lines).forEach(function (l) {
        var c = s.byCard[l.card] || (s.byCard[l.card] = { qty: 0, totals: { LAK: 0, THB: 0 } });
        c.qty += Number(l.qty);
        c.totals[cur] += l.qty * l.price;
      });
    });
    return s;
  }

  function channelOf(bill) { return bill && CHANNELS.indexOf(bill.channel) >= 0 ? bill.channel : 'other'; }

  // Sold bills only (paid or code sent), so it matches the summary tiles. A cancelled or waiting bill is not a sale.
  function channelSummary(bills, fromMs, toMs) {
    var out = {};
    (bills || []).forEach(function (b) {
      if (b.createdAt < fromMs || b.createdAt >= toMs || b.voided || b.status === 'waiting') return;
      var k = channelOf(b), r = out[k] || (out[k] = { count: 0, totals: { LAK: 0, THB: 0 } });
      r.count++; r.totals[curOf(b)] += billTotal(b.lines);
    });
    return out;
  }

  // Past customers for the form's quick-pick chips. Every channel is matched by name; WhatsApp is matched by phone number
  // when digits are typed and by name when letters are. Newest first, one chip per customer, and a customer already typed in full is not offered again.
  function suggestCustomers(bills, channel, q, limit) {
    var text = String(q || '').trim().toLowerCase();
    var wa = channel === 'whatsapp' && !/[^\d\s+()\-]/.test(text);
    var digits = text.replace(/\D/g, '').replace(/^0/, '');
    if (wa ? digits.length < 3 : !text) return [];
    var typed = wa ? normalizePhone(q) : '';
    var seen = {}, out = [];
    (bills || []).slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).forEach(function (b) {
      var key, value;
      if (wa) {
        if (!b.customerPhone || String(b.customerPhone).indexOf(digits) < 0 || b.customerPhone === typed) return;
        key = b.customerPhone; value = displayPhone(key);
      } else {
        var name = String(b.customerName || '').trim();
        if (!name || channelOf(b) !== channel) return;
        key = name.toLowerCase();
        if (key.indexOf(text) < 0 || key === text) return;
        value = name;
      }
      if (seen[key]) return;
      seen[key] = true; out.push({ value: value });
    });
    return out.slice(0, limit || 4);
  }

  // ---- a customer's order text -> bill lines ----
  // The storefront sends numbered lines such as "1. iTunes $10 × 2". Only the card, the value and the quantity are read from the text:
  // the price always comes from the shop's own price list, so nobody can change a price by editing the message.
  var ORDER_MAX_QTY = 200;
  function asciiDigits(s) { return String(s).replace(/[໐-໙]/g, function (d) { return String('໐໑໒໓໔໕໖໗໘໙'.indexOf(d)); }); }
  function squash(s) { return String(s).toLowerCase().replace(/[\s,]/g, ''); }
  function groupCurrencyOf(cfg, group) {
    var c = cfg.groupCur && cfg.groupCur[group];
    return c === 'THB' || c === 'LAK' ? c : (String(group).toUpperCase() === 'THB' ? 'THB' : 'LAK');
  }
  // cfg: { cards:[{name, group}], groups:{ group:[{value, price}] }, groupCur:{ group:'LAK'|'THB' } }
  // Returns { lines:[{card, value, qty, price}], currency, skipped:[{text, reason:'unknown'|'qty'|'currency'}] }.
  // The order number the storefront stamps on every order: OD-MMDD-XXXX. A text that holds two different numbers is not trusted.
  function findOrderNo(text) {
    var re = /(^|[^A-Za-z0-9-])([Oo][Dd]-\d{4}-[A-Za-z0-9]{4})(?![A-Za-z0-9-])/g, m, found = {}, list = [];
    var src = String(text == null ? '' : text);
    while ((m = re.exec(src))) { var n = m[2].toUpperCase(); if (!found[n]) { found[n] = true; list.push(n); } re.lastIndex = m.index + m[1].length + m[2].length; }
    return list.length === 1 ? list[0] : '';
  }
  // The customer's phone, from the "ເບີໂທ 020 5625 9666" line the storefront adds. Only a labelled line is read, so prices and quantities
  // are never mistaken for a number; a text that holds two different numbers is not trusted. Returns the number as normalizePhone gives it, or ''.
  function findOrderPhone(text) {
    var re = /(?:^|\n)[ \t]*(?:ເບີໂທ|ເບີ|tel|phone)[ \t]*[:：]?[ \t]*([+0-9໐-໙][0-9໐-໙ \t\-().]{6,22})/gi, m, found = {}, list = [];
    var src = String(text == null ? '' : text);
    while ((m = re.exec(src))) {
      var n = normalizePhone(asciiDigits(m[1]));
      if (n && !found[n]) { found[n] = true; list.push(n); }
    }
    return list.length === 1 ? list[0] : '';
  }
  // The bill already made for an order (a cancelled one does not count), so the same order is not billed twice.
  function findOrderBill(bills, orderNo) {
    var no = String(orderNo || '').toUpperCase();
    if (!no) return null;
    return (bills || []).filter(function (b) { return !b.voided && String(b.orderNo || '').toUpperCase() === no; })[0] || null;
  }
  function parseOrder(text, cfg) {
    cfg = cfg || {};
    var cards = (cfg.cards || []).filter(function (c) { return c && String(c.name || '').trim(); })
      .sort(function (a, b) { return String(b.name).length - String(a.name).length; });
    var out = { lines: [], currency: null, skipped: [], orderNo: findOrderNo(text), phone: findOrderPhone(text) };
    String(text == null ? '' : text).split(/\r?\n/).forEach(function (raw) {
      var m = /^\s*\d{1,3}\s*[.)]\s*(.+?)(?:\s*[×*]|\s+[xX])\s*([0-9໐-໙]{1,4})\s*(?:=.*)?$/.exec(raw);
      if (!m) return;
      var label = m[1].trim(), qty = parseInt(asciiDigits(m[2]), 10), hit = null;
      for (var i = 0; i < cards.length && !hit; i++) {
        var name = String(cards[i].name).trim();
        if (label.toLowerCase().indexOf(name.toLowerCase()) !== 0) continue;
        var rest = squash(label.slice(name.length));
        if (!rest) continue;
        var v = ((cfg.groups || {})[cards[i].group] || []).filter(function (x) {
          return squash(x.value) === rest && x.price !== '' && x.price != null && isFinite(Number(x.price)) && Number(x.price) >= 0;
        })[0];
        if (v) hit = { card: cards[i], v: v };
      }
      var skip = function (reason) { out.skipped.push({ text: raw.trim(), reason: reason }); };
      if (!hit) return skip('unknown');
      if (!(qty >= 1 && qty <= ORDER_MAX_QTY)) return skip('qty');
      var cur = groupCurrencyOf(cfg, hit.card.group);
      if (out.currency && out.currency !== cur) return skip('currency');
      out.currency = cur;
      var same = out.lines.filter(function (l) { return l.card === hit.card.name && l.value === hit.v.value; })[0];
      if (same) same.qty += qty;
      else out.lines.push({ card: hit.card.name, value: hit.v.value, qty: qty, price: Number(hit.v.price) });
    });
    return out;
  }

  function searchBills(bills, q) {
    var text = String(q || '').trim().toLowerCase();
    var digits = text.replace(/\D/g, '').replace(/^0/, '');
    var list = (bills || []).slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
    if (!text) return list;
    return list.filter(function (b) {
      return String(b.no).toLowerCase().indexOf(text) >= 0 ||
        String(b.customerName || '').toLowerCase().indexOf(text) >= 0 ||
        String(b.orderNo || '').toLowerCase().indexOf(text) >= 0 ||
        (digits.length >= 3 && String(b.customerPhone || '').indexOf(digits) >= 0);
    });
  }

  /* ---------- stock ---------- */
  function normCode(c) { return String(c).trim().toUpperCase(); }

  function parseCodes(text) {
    return String(text || '').split(/[\r\n,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function findDuplicates(batches, codes) {
    var seen = {};
    (batches || []).forEach(function (b) { (b.codes || []).forEach(function (c) { seen[normCode(c.c)] = true; }); });
    var dups = [];
    (codes || []).forEach(function (c) {
      var k = normCode(c);
      if (seen[k]) dups.push(c); else seen[k] = true;
    });
    return dups;
  }

  function uniqueNew(batches, codes) {
    var seen = {};
    (batches || []).forEach(function (b) { (b.codes || []).forEach(function (c) { seen[normCode(c.c)] = true; }); });
    var out = [];
    (codes || []).forEach(function (c) {
      var k = normCode(c);
      if (!seen[k]) { seen[k] = true; out.push(c); }
    });
    return out;
  }

  function splitBatches(card, value, codes, now, makeId) {
    var out = [];
    for (var i = 0; i < codes.length; i += BATCH_SIZE) {
      out.push({
        id: makeId(), card: card, value: value, addedAt: now,
        codes: codes.slice(i, i + BATCH_SIZE).map(function (c) { return { c: c, s: 0, b: '', t: 0 }; })
      });
    }
    return out;
  }

  function sameItem(b, card, value) { return b.card === card && b.value === value; }

  function stockSummary(batches) {
    var map = {};
    (batches || []).forEach(function (b) {
      var k = b.card + '\u0000' + b.value;
      var r = map[k] || (map[k] = { card: b.card, value: b.value, available: 0, sold: 0, removed: 0 });
      (b.codes || []).forEach(function (c) {
        if (c.s === 1) r.sold++; else if (c.s === 2) r.removed++; else r.available++;
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return a.card.localeCompare(b.card) || a.value.localeCompare(b.value, undefined, { numeric: true });
    });
  }

  function availableCount(batches, card, value) {
    var n = 0;
    (batches || []).forEach(function (b) {
      if (!sameItem(b, card, value)) return;
      (b.codes || []).forEach(function (c) { if (!c.s) n++; });
    });
    return n;
  }

  function oldestFirst(batches) {
    return (batches || []).slice().sort(function (a, b) { return (a.addedAt - b.addedAt) || String(a.id).localeCompare(String(b.id)); });
  }

  function planAssignment(bill, batches) {
    var lines = bill.lines || [], assigned = bill.assigned || [];
    var needs = [], totals = {};
    lines.forEach(function (l, li) {
      var tracked = (batches || []).some(function (b) { return sameItem(b, l.card, l.value); });
      if (!tracked) return;
      var have = assigned.filter(function (a) { return a.li === li; }).length;
      var need = Number(l.qty) - have;
      if (need <= 0) return;
      needs.push({ li: li, card: l.card, value: l.value, need: need });
      var k = l.card + '\u0000' + l.value;
      totals[k] = (totals[k] || 0) + need;
    });
    var short = [];
    Object.keys(totals).forEach(function (k) {
      var parts = k.split('\u0000'), have = availableCount(batches, parts[0], parts[1]);
      if (totals[k] > have) short.push({ card: parts[0], value: parts[1], need: totals[k], have: have });
    });
    if (short.length) return { ok: false, short: short, picks: [] };
    var used = {}, picks = [], ordered = oldestFirst(batches);
    needs.forEach(function (n) {
      var left = n.need;
      ordered.forEach(function (b) {
        if (left <= 0 || !sameItem(b, n.card, n.value)) return;
        (b.codes || []).forEach(function (c, i) {
          if (left <= 0 || c.s || used[b.id + ':' + i]) return;
          used[b.id + ':' + i] = true; left--;
          picks.push({ li: n.li, batch: b.id, i: i, c: c.c });
        });
      });
    });
    return { ok: true, short: [], picks: picks };
  }

  function changeCodes(batches, refs, make) {
    var out = {};
    refs.forEach(function (r) {
      if (!out[r.batch]) {
        var b = (batches || []).filter(function (x) { return x.id === r.batch; })[0];
        if (!b) return;
        out[r.batch] = b.codes.map(function (c) { return { c: c.c, s: c.s, b: c.b, t: c.t }; });
      }
      if (out[r.batch][r.i]) out[r.batch][r.i] = make(out[r.batch][r.i]);
    });
    return out;
  }
  function applyPicks(batches, picks, billNo, now) {
    return changeCodes(batches, picks, function (c) { return { c: c.c, s: 1, b: billNo, t: now }; });
  }
  function returnCodes(batches, refs) {
    return changeCodes(batches, refs, function (c) { return { c: c.c, s: 0, b: '', t: 0 }; });
  }

  // Only codes that are still available can be removed; sold ones keep their bill number.
  function removeCodes(batches, refs) {
    return changeCodes(batches, refs, function (c) {
      return c.s === 0 ? { c: c.c, s: 2, b: '', t: 0 } : { c: c.c, s: c.s, b: c.b, t: c.t };
    });
  }

  function maskCode(c) {
    var t = String(c == null ? '' : c);
    return t.length <= 4 ? '\u2022\u2022\u2022\u2022' : '\u2022\u2022\u2022\u2022 ' + t.slice(-4);
  }

  function assignedCodes(bill, batches) {
    var out = [];
    (bill.assigned || []).forEach(function (a) {
      var b = (batches || []).filter(function (x) { return x.id === a.batch; })[0];
      var code = b && b.codes && b.codes[a.i], line = (bill.lines || [])[a.li];
      if (code && line) out.push({ li: a.li, label: lineLabel(line), c: code.c });
    });
    return out;
  }

  function codesText(bill, batches) {
    var groups = [], by = {};
    assignedCodes(bill, batches).forEach(function (x) {
      if (!by[x.li]) { by[x.li] = { label: x.label, codes: [] }; groups.push(by[x.li]); }
      by[x.li].codes.push(x.c);
    });
    return groups.map(function (g) { return g.label + ':\n' + g.codes.join('\n'); }).join('\n\n');
  }

  function isLow(available, threshold) { return Number(available) <= Number(threshold); }

  function qrForCurrency(qrs, currency, preferredId) {
    var list = (qrs || []).filter(function (q) { return q.currency === currency; })
      .sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });
    var pick = preferredId && list.filter(function (q) { return q.id === preferredId; })[0];
    return pick || list[0] || null;
  }

  /* ---------- shop availability: what the storefront shows as ມີ / ໝົດ ---------- */
  var AVAIL_MAX = 600, AVAIL_TEXT = 120;
  function itemKey(card, value) { return card + '\u0000' + value; }

  // The items the storefront sells: every card with a price in its price group, one per value (a value with no price is not shown there).
  function storeItems(cfg) {
    var out = [], seen = {};
    ((cfg && cfg.cards) || []).forEach(function (c) {
      var name = String((c && c.name) || '').trim();
      var rows = name && cfg.groups && Array.isArray(cfg.groups[c.group]) ? cfg.groups[c.group] : [];
      rows.forEach(function (r) {
        var value = String(r && r.value != null ? r.value : '').trim(), p = r && r.price;
        if (!value || p === '' || p == null || !isFinite(Number(p)) || Number(p) < 0) return;
        var k = itemKey(name, value);
        if (seen[k]) return;
        seen[k] = true; out.push({ card: name, value: value });
      });
    });
    return out;
  }

  // modes: [[card, value, 'closed' | 'open'], ...] is what the shop keeps by hand. 'closed' stops selling, 'open' keeps selling when the stock is empty.
  function cleanModes(list) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (m) {
      if (!Array.isArray(m) || m.length !== 3) return;
      var c = m[0], v = m[1], k = m[2];
      if (typeof c !== 'string' || typeof v !== 'string' || !c || !v || c.length > AVAIL_TEXT || v.length > AVAIL_TEXT) return;
      if (k !== 'closed' && k !== 'open') return;
      var key = itemKey(c, v);
      if (seen[key]) return;
      seen[key] = true; out.push([c, v, k]);
    });
    return out.slice(0, AVAIL_MAX);
  }
  // mode '' puts the item back to automatic.
  function setMode(modes, card, value, mode) {
    var out = cleanModes(modes).filter(function (m) { return !(m[0] === card && m[1] === value); });
    if (mode === 'closed' || mode === 'open') out.push([card, value, mode]);
    return cleanModes(out);
  }

  // One row per storefront item. out: it shows as ໝົດ. why: '' (on), 'stock' (every code is used up), 'closed' (closed by hand), 'forced-open' (kept on by hand with no code left).
  // An item that was never put into the stock is not tracked: it stays on unless it is closed by hand.
  function availabilityRows(cfg, batches, modes) {
    var have = {};
    stockSummary(batches).forEach(function (r) { have[itemKey(r.card, r.value)] = r.available; });
    var by = {};
    cleanModes(modes).forEach(function (m) { by[itemKey(m[0], m[1])] = m[2]; });
    return storeItems(cfg).map(function (it) {
      var k = itemKey(it.card, it.value), tracked = Object.prototype.hasOwnProperty.call(have, k), av = tracked ? have[k] : null, mode = by[k] || '';
      var empty = tracked && av === 0, out, why;
      if (mode === 'closed') { out = true; why = 'closed'; }
      else if (mode === 'open') { out = false; why = empty ? 'forced-open' : ''; }
      else { out = empty; why = empty ? 'stock' : ''; }
      return { card: it.card, value: it.value, tracked: tracked, available: av, mode: mode, out: out, why: why };
    });
  }

  function pairsSig(pairs) {
    return JSON.stringify(pairs.map(function (p) { return [p[0], p[1]]; }).sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; }));
  }
  // The price list the storefront shows, taken from the shop's price table: one entry per card that has at least one priced value.
  // Prices are public (the page shows them), so they ride in the same file as the sold-out names. Never counts, never codes.
  var CAT_CARDS = 40, CAT_VALUES = 60, CAT_TEXT = 40, CAT_PRICE_MAX = 1000000000;
  function buildCatalog(cfg) {
    var out = [], seen = {};
    ((cfg && cfg.cards) || []).forEach(function (c) {
      var name = String((c && c.name) || '').trim();
      if (!name || name.length > CAT_TEXT || seen[name] || out.length >= CAT_CARDS) return;
      var rows = cfg.groups && Array.isArray(cfg.groups[c.group]) ? cfg.groups[c.group] : [];
      var cur = cfg.groupCur && cfg.groupCur[c.group] === 'THB' ? 'THB' : (cfg.groupCur && cfg.groupCur[c.group] === 'LAK' ? 'LAK' : (String(c.group || '').toUpperCase() === 'THB' ? 'THB' : 'LAK'));
      var vals = [], vseen = {};
      rows.forEach(function (r) {
        var value = String(r && r.value != null ? r.value : '').trim(), p = r && r.price;
        if (!value || value.length > CAT_TEXT || vseen[value] || p === '' || p == null || !isFinite(Number(p))) return;
        var price = Math.round(Number(p));
        if (price <= 0 || price > CAT_PRICE_MAX || vals.length >= CAT_VALUES) return;
        vseen[value] = true; vals.push([value, price]);
      });
      if (!vals.length) return;
      vals.sort(function (a, b) { return a[1] - b[1]; });
      seen[name] = true; out.push({ n: name, c: cur, v: vals });
    });
    return out;
  }
  // Checks a catalog read from the public file. Returns a clean copy, or null if anything is off (the page then keeps its own list).
  function cleanCatalog(x) {
    if (!Array.isArray(x) || !x.length || x.length > CAT_CARDS) return null;
    var out = [], seen = {};
    for (var i = 0; i < x.length; i++) {
      var c = x[i];
      if (!c || typeof c !== 'object' || typeof c.n !== 'string' || !c.n.trim() || c.n.length > CAT_TEXT || seen[c.n] || (c.c !== 'LAK' && c.c !== 'THB')) return null;
      if (!Array.isArray(c.v) || !c.v.length || c.v.length > CAT_VALUES) return null;
      var vals = [], vseen = {};
      for (var j = 0; j < c.v.length; j++) {
        var p = c.v[j];
        if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || !p[0].trim() || p[0].length > CAT_TEXT || vseen[p[0]]) return null;
        if (typeof p[1] !== 'number' || !isFinite(p[1]) || Math.floor(p[1]) !== p[1] || p[1] <= 0 || p[1] > CAT_PRICE_MAX) return null;
        vseen[p[0]] = true; vals.push([p[0], p[1]]);
      }
      seen[c.n] = true; out.push({ n: c.n, c: c.c, v: vals });
    }
    return out;
  }
  function catalogSig(cards) {
    var list = cleanCatalog(cards);
    if (!list) return '';
    list = list.map(function (c) { return [c.n, c.c, c.v.slice().sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; })]; })
      .sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    return '#' + JSON.stringify(list);
  }
  // The public file the storefront reads: the names that are sold out, and (when there is one) the price list. No counts and no codes.
  function buildStatus(rows, now, cards) {
    var o = { v: 1, updated: Number(now) || 0, out: rows.filter(function (r) { return r.out; }).map(function (r) { return [r.card, r.value]; }) };
    var cat = cleanCatalog(cards);
    if (cat) o.cards = cat;
    return o;
  }
  // A text that is the same for the same sold-out list and price list, whatever their order. Takes rows (and the catalog) or a status file;
  // null for something that is neither. A file with a damaged price list counts as one with none.
  function statusSig(x, cards) {
    var pairs, cat;
    if (Array.isArray(x)) { pairs = x.filter(function (r) { return r && r.out; }).map(function (r) { return [r.card, r.value]; }); cat = cards; }
    else if (x && typeof x === 'object' && x.v === 1 && Array.isArray(x.out) && x.out.length <= AVAIL_MAX) {
      pairs = x.out; cat = x.cards;
      for (var i = 0; i < pairs.length; i++) {
        if (!Array.isArray(pairs[i]) || pairs[i].length !== 2 || typeof pairs[i][0] !== 'string' || typeof pairs[i][1] !== 'string') return null;
      }
    } else return null;
    return pairsSig(pairs) + catalogSig(cat);
  }

  /* ---------- invoice: the A4 picture sent to the customer once the codes are delivered ---------- */
  var FACEBOOK_DEFAULT = 'GiftCard Lao Store';
  function formatNum(n) {
    n = Math.round(Number(n));
    if (!isFinite(n)) n = 0;
    return (n < 0 ? '-' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function oneLine(t, max) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, max); }

  // What moves a bill to another status also records when: paidAt when the payment is confirmed, sentAt when the codes are sent.
  // Going back clears the later time, so the invoice never shows a time for a step that was undone. Times are never made up for old bills.
  function statusPatch(bill, next, now) {
    var p = { status: next }, b = bill || {};
    if (next === 'waiting') { p.paidAt = 0; p.sentAt = 0; }
    else if (next === 'paid') { p.sentAt = 0; if (b.status === 'waiting') p.paidAt = now; }
    else if (next === 'sent') { p.sentAt = now; }
    return p;
  }

  // Everything the invoice picture prints, as plain text, so it can be tested without drawing. Only known fields are read:
  // card codes (bill.assigned) are never looked at, so a code can never reach the picture.
  // extra: { method, ref } typed by the shop; now: the time of drawing.
  function invoiceData(bill, shop, extra, now) {
    var cur = curOf(bill), ex = extra || {}, sh = shop || {}, lines = validLines(bill.lines), total = billTotal(bill.lines);
    var wa = normalizePhone(sh.whatsapp), method = oneLine(ex.method, 30), ref = oneLine(ex.ref, 40);
    var fb = sh.facebook == null ? FACEBOOK_DEFAULT : oneLine(sh.facebook, 40);
    return {
      shopName: sh.name || FACEBOOK_DEFAULT,
      no: bill.no, orderNo: bill.orderNo ? String(bill.orderNo) : '',
      issued: formatDateTime(bill.createdAt),
      customerName: oneLine(bill.customerName, 60), customerPhone: displayPhone(bill.customerPhone),
      cur: cur, unit: CURRENCY_LABEL[cur], total: total, totalNum: formatNum(total), totalText: formatMoney(total, cur),
      lines: lines.map(function (l, i) {
        return { n: (i < 9 ? '0' : '') + (i + 1), title: lineLabel(l), sub: 'ບັດດິຈິຕອນ', qty: Number(l.qty), price: formatNum(l.price), amount: formatNum(l.qty * l.price), amountNum: l.qty * l.price };
      }),
      payMethod: method ? 'ໂອນຜ່ານ ' + method : 'ໂອນເງິນຜ່ານທະນາຄານ',
      paidAt: bill.paidAt ? formatDateTime(bill.paidAt) : '',
      ref: ref,
      sentAt: bill.sentAt ? formatDateTime(bill.sentAt) : '',
      whatsapp: wa ? displayPhone(wa) : '', waLink: wa ? 'https://wa.me/' + wa : '',
      facebook: fb,
      printedAt: formatDateTime(now || Date.now())
    };
  }

  /* ---------- backup file (bills, stock codes, settings, QR) ---------- */
  var BACKUP_VERSION = 1;
  var BACKUP_MAX_CHARS = 30 * 1024 * 1024;
  var BACKUP_LIMITS = { bills: 50000, stock: 20000, qrs: 100 };
  var BACKUP_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function isImgData(s) { return typeof s === 'string' && s.length <= 6000000 && /^data:image\/(png|jpeg|webp|gif);base64,/.test(s); }
  function copyJson(x) { return JSON.parse(JSON.stringify(x)); }
  function okBill(b) {
    return isObj(b) && Array.isArray(b.lines) && b.lines.every(isObj) && typeof b.total === 'number' && isFinite(b.total) &&
      typeof b.createdAt === 'number' && isFinite(b.createdAt) &&
      (b.status == null || typeof b.status === 'string') && (b.assigned == null || Array.isArray(b.assigned)) &&
      (b.customerName == null || typeof b.customerName === 'string') && (b.customerPhone == null || typeof b.customerPhone === 'string');
  }
  function okBatch(s) {
    return isObj(s) && typeof s.card === 'string' && typeof s.value === 'string' && Array.isArray(s.codes) &&
      s.codes.every(function (c) { return isObj(c) && typeof c.c === 'string' && c.c.length <= 200; });
  }
  function okQr(q) { return isObj(q) && typeof q.label === 'string' && isImgData(q.img) && (q.text == null || typeof q.text === 'string'); }

  // parts: { settings, logo, bills: {id: doc}, stock: {id: doc}, qrs: {id: doc} }. Returns the object that is written to the backup file.
  function buildBackup(parts, now) {
    parts = parts || {};
    var out = { app: 'gcbill', version: BACKUP_VERSION, exportedAt: Number(now) || 0, settings: parts.settings || null, logo: parts.logo || null, avail: parts.avail || null, bills: {}, stock: {}, qrs: {} };
    ['bills', 'stock', 'qrs'].forEach(function (k) {
      Object.keys(parts[k] || {}).forEach(function (id) { out[k][id] = parts[k][id]; });
    });
    return out;
  }

  // Reads backup text and checks every part, because the text can come from a paste. Never throws.
  function parseBackup(text) {
    var fail = function (msg) { return { ok: false, error: msg }; };
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return fail('ຍັງບໍ່ມີຂໍ້ມູນສຳຮອງ ເລືອກໄຟລ໌ ຫຼື ວາງຂໍ້ຄວາມກ່ອນ');
    if (raw.length > BACKUP_MAX_CHARS) return fail('ໄຟລ໌ສຳຮອງໃຫຍ່ເກີນໄປ');
    var obj;
    try { obj = JSON.parse(raw); } catch (e) { return fail('ອ່ານໄຟລ໌ບໍ່ອອກ ກວດວ່າວາງຂໍ້ຄວາມຄົບທັງໝົດ'); }
    if (!isObj(obj) || obj.app !== 'gcbill') return fail('ນີ້ບໍ່ແມ່ນໄຟລ໌ສຳຮອງຂອງລະບົບອອກບິນນີ້');
    if (obj.version !== BACKUP_VERSION) return fail('ໄຟລ໌ສຳຮອງຮຸ່ນນີ້ຍັງບໍ່ຮອງຮັບ');
    var data = { settings: null, logo: null, avail: null, bills: {}, stock: {}, qrs: {} }, counts = { bills: 0, stock: 0, codes: 0, qrs: 0, settings: false, logo: false };
    if (obj.settings != null) {
      var s = obj.settings;
      if (!isObj(s) || (s.cards != null && !Array.isArray(s.cards)) || (s.groups != null && !isObj(s.groups))) return fail('ການຕັ້ງຄ່າຮ້ານໃນໄຟລ໌ເສຍຫາຍ');
      data.settings = copyJson(s); counts.settings = true;
    }
    if (obj.logo != null) {
      if (!isObj(obj.logo) || !isImgData(obj.logo.img)) return fail('ໂລໂກ້ໃນໄຟລ໌ເສຍຫາຍ');
      data.logo = { img: obj.logo.img }; counts.logo = true;
    }
    if (obj.avail != null) {
      if (!isObj(obj.avail) || !Array.isArray(obj.avail.modes)) return fail('ການຕັ້ງຄ່າ ມີ/ໝົດ ຂອງໜ້າຮ້ານໃນໄຟລ໌ເສຍຫາຍ');
      data.avail = { modes: cleanModes(obj.avail.modes) };
    }
    var checks = { bills: okBill, stock: okBatch, qrs: okQr }, names = { bills: 'ບິນ', stock: 'ສະຕັອກ', qrs: 'QR' };
    var keys = Object.keys(checks);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], src = obj[k];
      if (src == null) continue;
      if (!isObj(src)) return fail(names[k] + 'ໃນໄຟລ໌ເສຍຫາຍ');
      var ids = Object.keys(src);
      if (ids.length > BACKUP_LIMITS[k]) return fail(names[k] + 'ໃນໄຟລ໌ຫຼາຍເກີນໄປ');
      for (var j = 0; j < ids.length; j++) {
        var id = ids[j], doc = src[id];
        if (!BACKUP_ID.test(id) || !checks[k](doc) || (k === 'bills' && doc.no != null && doc.no !== id)) {
          return fail(names[k] + ' ' + String(id).slice(0, 24) + ' ໃນໄຟລ໌ເສຍຫາຍ ຈຶ່ງບໍ່ກູ້ຄືນ');
        }
        data[k][id] = copyJson(doc);
        counts[k]++;
        if (k === 'stock') counts.codes += doc.codes.length;
      }
    }
    if (!counts.bills && !counts.stock && !counts.qrs && !counts.settings && !counts.logo) return fail('ໄຟລ໌ສຳຮອງນີ້ບໍ່ມີຂໍ້ມູນ');
    return { ok: true, data: data, counts: counts, exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : 0 };
  }

  return {
    buildBackup: buildBackup, parseBackup: parseBackup,
    storeItems: storeItems, cleanModes: cleanModes, setMode: setMode, availabilityRows: availabilityRows, buildStatus: buildStatus, statusSig: statusSig, buildCatalog: buildCatalog, cleanCatalog: cleanCatalog,
    STATUS_LABEL: STATUS_LABEL, CURRENCY_LABEL: CURRENCY_LABEL,
    formatMoney: formatMoney, formatKip: formatKip, curOf: curOf,
    normalizePhone: normalizePhone, displayPhone: displayPhone, waLink: waLink,
    validLines: validLines, billTotal: billTotal, nextBillNo: nextBillNo, formatDateTime: formatDateTime,
    lineLabel: lineLabel, closingLine: closingLine, billText: billText, summarize: summarize, searchBills: searchBills, suggestCustomers: suggestCustomers, parseOrder: parseOrder, findOrderNo: findOrderNo, findOrderPhone: findOrderPhone, findOrderBill: findOrderBill, ORDER_MAX_QTY: ORDER_MAX_QTY,
    CHANNELS: CHANNELS, CHANNEL_LABEL: CHANNEL_LABEL, channelOf: channelOf, channelSummary: channelSummary,
    normCode: normCode, parseCodes: parseCodes, findDuplicates: findDuplicates, uniqueNew: uniqueNew, splitBatches: splitBatches,
    stockSummary: stockSummary, availableCount: availableCount, planAssignment: planAssignment,
    applyPicks: applyPicks, returnCodes: returnCodes, removeCodes: removeCodes, maskCode: maskCode, assignedCodes: assignedCodes, codesText: codesText,
    isLow: isLow, qrForCurrency: qrForCurrency,
    formatNum: formatNum, statusPatch: statusPatch, invoiceData: invoiceData, FACEBOOK_DEFAULT: FACEBOOK_DEFAULT
  };
});
