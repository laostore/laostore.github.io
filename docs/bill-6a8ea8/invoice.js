/* GiftCard Lao Store: draws the invoice picture (A4 portrait, 1654 x 2339 px = 200 dpi) from BillLogic.invoiceData().
   Browser only. It draws exactly what invoiceData() hands over, so no card code can appear. */
(function (root) {
  var VIOLET = '#5A3DF0', INK = '#17122B', MUTED = '#625B7A', DASH = '#D9D4EE', LIME = '#C8FF3C', LIME2 = '#3DE81E';
  var FAM = '"Archivo","Noto Sans Lao","Noto Sans Lao UI",system-ui,sans-serif';
  var W = 794, H0 = 1123, PX = 1654, S = PX / W; // the page is laid out in 794 x 1123 units; every unit is S pixels
  var MAX_ROWS = 7;

  function font(w, px) { return w + ' ' + px + 'px ' + FAM; }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  var mctx = null;
  function measure(text, f) {
    if (!mctx) mctx = document.createElement('canvas').getContext('2d');
    mctx.font = f; return mctx.measureText(text).width;
  }
  function fit(text, f, maxW) { // cut with an ellipsis when too wide
    text = String(text); if (measure(text, f) <= maxW) return text;
    var a = Array.from(text);
    while (a.length > 1 && measure(a.join('') + '…', f) > maxW) a.pop();
    return a.join('') + '…';
  }
  // The WhatsApp link as a QR: a matrix of booleans, or null when the QR library is not loaded.
  function qrModules(text) {
    var Q = root.qrcode; if (!Q || !text) return null;
    try {
      if (Q.stringToBytesFuncs && Q.stringToBytesFuncs['UTF-8']) Q.stringToBytes = Q.stringToBytesFuncs['UTF-8'];
      var q = Q(0, 'M'); q.addData(text); q.make();
      var n = q.getModuleCount(), m = [], r, k;
      for (r = 0; r < n; r++) { var row = []; for (k = 0; k < n; k++) row.push(!!q.isDark(r, k)); m.push(row); }
      return m;
    } catch (e) { return null; }
  }

  // Loads the fonts the picture uses, so the canvas never falls back to a plain font.
  function fontsReady() {
    var f = root.document && root.document.fonts; if (!f || !f.load) return Promise.resolve();
    var want = [['400 14px "Noto Sans Lao"', 'ກຂຄ'], ['700 14px "Noto Sans Lao"', 'ກຂຄ'], ['400 14px "Noto Sans Lao"', 'Ab1'], ['700 14px "Noto Sans Lao"', 'Ab1'],
      ['600 14px Archivo', 'Ab1'], ['700 14px Archivo', 'Ab1'], ['800 14px Archivo', 'Ab1'], ['900 14px Archivo', 'Ab1']];
    return Promise.all(want.map(function (w) { return f.load(w[0], w[1]).catch(function () {}); })).then(function () {});
  }

  function whiteLogo(logo, w, h) { // the shop logo is solid black on clear; paint it white for the violet header
    var c = document.createElement('canvas'); c.width = Math.round(w * S); c.height = Math.round(h * S);
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(logo, 0, 0, c.width, c.height); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, c.width, c.height);
    return c;
  }

  // d: BillLogic.invoiceData(...). opts: { logo: Image, slip: Image, qr: matrix }. Returns a canvas.
  function draw(d, opts) {
    opts = opts || {};
    var slip = opts.slip || null, logo = opts.logo || null, qr = opts.qr || null;

    /* ---- layout: all numbers are worked out first, because the page grows below A4 only when there are many lines ---- */
    var rows = d.lines.map(function (l) { return l; });
    if (rows.length > MAX_ROWS) {
      var rest = rows.slice(MAX_ROWS - 1), sum = rest.reduce(function (a, l) { return a + l.amountNum; }, 0);
      rows = rows.slice(0, MAX_ROWS - 1).concat([{ n: '', title: 'ແລະອີກ ' + rest.length + ' ລາຍການ', sub: '', qty: '', price: '', amount: root.BillLogic.formatNum(sum) }]);
    }
    var n = rows.length, rowH = n <= 3 ? 58 : 50, pitch = rowH + 8, TABLE_TOP = 348, ROWS_TOP = TABLE_TOP + 44 + 8;
    var totalTop = ROWS_TOP + n * pitch, T = totalTop + 56; // T: bottom of the table
    var leftW = slip ? 440 : 706;
    var kv = [['ວິທີຊຳລະ', d.payMethod], ['ຍອດຊຳລະ', d.totalText]];
    if (d.paidAt) kv.push(['ເວລາຮັບຊຳລະ', d.paidAt]);
    if (d.ref) kv.push(['ເລກອ້າງອີງ', d.ref]);
    var payH = 30 + kv.length * 31 + 16 + 30 + 46;
    var qrSize = qr ? 66 : 0, textX = 44 + (qr ? qrSize + 14 : 0);
    var info = [{ t: d.shopName, f: font(700, 15), c: INK, h: 20 }];
    if (d.whatsapp) info.push({ t: 'WhatsApp : ' + d.whatsapp, f: font(600, 13.5), c: MUTED, h: 19 });
    if (d.facebook) info.push({ t: 'Facebook : ' + d.facebook, f: font(600, 13.5), c: MUTED, h: 19 });
    var infoH = info.reduce(function (a, l) { return a + l.h; }, 0), footerH = Math.max(qrSize, infoH);
    var colTop = T + 112;
    var H = Math.max(H0, Math.round(colTop + payH + 16 + footerH + 26)), footerTop = H - 26 - footerH;

    /* ---- canvas ---- */
    var c = document.createElement('canvas'); c.width = PX; c.height = Math.round(H * S);
    var ctx = c.getContext('2d'); ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    var text = function (t, x, y, f, color, align) { ctx.font = f; ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(t, x, y); };
    var shadow = function (color, blur, dy) { ctx.shadowColor = color; ctx.shadowBlur = blur * S; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = dy * S; };
    var noShadow = function () { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };
    var check = function (x, y, s, color) { // a tick inside a box of s x s at x, y
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = s * 0.14; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x + s * 0.22, y + s * 0.53); ctx.lineTo(x + s * 0.42, y + s * 0.73); ctx.lineTo(x + s * 0.79, y + s * 0.31); ctx.stroke(); ctx.restore();
    };

    // violet page, circles, white wave at the bottom
    var g = ctx.createLinearGradient(230, -62, 564, 1185);
    g.addColorStop(0, '#5A3DF0'); g.addColorStop(0.52, '#3D23BC'); g.addColorStop(1, '#2A1380');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    [[690, 30, 215, 0.07], [780, 190, 130, 0.06], [20, 560, 170, 0.05]].forEach(function (a) {
      ctx.fillStyle = 'rgba(255,255,255,' + a[3] + ')'; ctx.beginPath(); ctx.arc(a[0], a[1], a[2], 0, Math.PI * 2); ctx.fill();
    });
    ctx.strokeStyle = LIME; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(404, 176, 17, 0, Math.PI * 2); ctx.stroke();
    var wl = T + 78, wr = T + 18;
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.moveTo(0, wl); ctx.bezierCurveTo(250, wl + 50, 520, wl + 8, W, wr); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

    // header: logo and status chips on the left, "Invoice" and the bill facts on the right
    if (logo) {
      var lw = 168, lh = Math.round(lw * (logo.naturalHeight || logo.height) / (logo.naturalWidth || logo.width));
      ctx.drawImage(whiteLogo(logo, lw, lh), 44, 34, lw, lh);
    } else text(d.shopName, 44, 74, font(800, 26), '#FFFFFF');
    var pill = function (x, label, lime) {
      var tw = measure(label, font(700, 15)), pw = 16 + 17 + 7 + tw + 16;
      if (lime) { var pg = ctx.createLinearGradient(x, 0, x + pw, 0); pg.addColorStop(0, LIME); pg.addColorStop(1, LIME2); ctx.fillStyle = pg; }
      else ctx.fillStyle = 'rgba(255,255,255,0.16)';
      rr(ctx, x, 128, pw, 34, 17); ctx.fill();
      check(x + 14, 128 + 8.5, 17, lime ? INK : '#FFFFFF');
      text(label, x + 16 + 17 + 7, 128 + 22.5, font(700, 15), lime ? INK : '#FFFFFF');
      return x + pw + 10;
    };
    pill(pill(44, 'ຊຳລະແລ້ວ', true), 'ຈັດສົ່ງແລ້ວ', false);
    text('Invoice', 750, 98, font(900, 76), '#FFFFFF', 'right');
    var facts = [['ເລກບິນ', d.no], d.orderNo ? ['ເລກອໍເດີ', d.orderNo] : null, ['ວັນທີອອກບິນ', d.issued]].filter(Boolean);
    facts.forEach(function (r, i) {
      var y = 130 + i * 29;
      text(r[0], 478, y, font(400, 13.5), 'rgba(255,255,255,0.82)');
      text(fit(r[1], font(700, 15), 190), 750, y, font(700, 15), '#FFFFFF', 'right');
      if (i < facts.length - 1) { ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(478, y + 9, 272, 1); }
    });

    // customer and total
    ctx.save(); shadow('rgba(20,8,80,0.28)', 34, 14); ctx.fillStyle = '#FFFFFF'; rr(ctx, 44, 222, 706, 104, 20); ctx.fill(); ctx.restore();
    var who = d.customerName || d.customerPhone || '-';
    text('ໃບເກັບເງິນໃຫ້', 74, 252, font(700, 12.5), MUTED);
    text(fit(who, font(700, 22), 360), 74, 283, font(700, 22), INK);
    if (d.customerName && d.customerPhone) text(d.customerPhone, 74, 308, font(600, 15), MUTED);
    var bigPx = 44, unitW = measure(d.unit, font(700, 20)) + 8;
    while (bigPx > 28 && measure(d.totalNum, font(900, bigPx)) + unitW > 290) bigPx -= 2;
    text('ຍອດລວມ', 720, 252, font(700, 12.5), MUTED, 'right');
    text(d.unit, 720, 300, font(700, 20), VIOLET, 'right');
    text(d.totalNum, 720 - unitW, 300, font(900, bigPx), VIOLET, 'right');

    // table
    ctx.fillStyle = '#FFFFFF'; rr(ctx, 44, TABLE_TOP, 706, 44, 22); ctx.fill();
    var hy = TABLE_TOP + 27.5, hf = font(700, 14);
    text('No', 66, hy, hf, VIOLET); text('ລາຍການ', 116, hy, hf, VIOLET); text('ຈຳນວນ', 463, hy, hf, VIOLET, 'center');
    text('ລາຄາ', 608, hy, hf, VIOLET, 'right'); text('ລວມ', 728, hy, hf, VIOLET, 'right');
    rows.forEach(function (r, i) {
      var y = ROWS_TOP + i * pitch, mid = y + rowH / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.13)'; rr(ctx, 44, y, 706, rowH, 18); ctx.fill();
      var nf = font(600, 15), two = !!r.sub && rowH >= 50;
      text(r.n, 66, mid + 5.5, nf, '#FFFFFF');
      if (two) { text(fit(r.title, font(700, 16), 300), 116, mid - 1, font(700, 16), '#FFFFFF'); text(r.sub, 116, mid + 16, font(400, 12), 'rgba(255,255,255,0.75)'); }
      else text(fit(r.title, font(700, 16), 300), 116, mid + 5.5, font(700, 16), '#FFFFFF');
      text(String(r.qty), 463, mid + 5.5, nf, '#FFFFFF', 'center'); text(r.price, 608, mid + 5.5, nf, '#FFFFFF', 'right'); text(r.amount, 728, mid + 5.5, nf, '#FFFFFF', 'right');
    });
    ctx.fillStyle = 'rgba(200,255,60,0.12)'; rr(ctx, 45, totalTop + 1, 704, 54, 18); ctx.fill();
    ctx.strokeStyle = LIME; ctx.lineWidth = 2; rr(ctx, 45, totalTop + 1, 704, 54, 18); ctx.stroke();
    text('ລວມທັງໝົດ', 116, totalTop + 33.5, font(700, 15), '#FFFFFF');
    text(d.totalNum + ' ' + d.unit, 728, totalTop + 34, font(800, 17), LIME, 'right');

    // payment and delivery
    var y0 = colTop;
    text('ການຊຳລະເງິນ', 44, y0 + 18, font(700, 18), VIOLET);
    kv.forEach(function (r, i) {
      var y = y0 + 30 + (i + 1) * 31 - 9;
      text(r[0], 44, y, font(400, 14.5), MUTED);
      text(fit(r[1], font(700, 14.5), leftW - 120), 44 + leftW, y, font(700, 14.5), INK, 'right');
      ctx.save(); ctx.strokeStyle = DASH; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(44, y + 8.5); ctx.lineTo(44 + leftW, y + 8.5); ctx.stroke(); ctx.restore();
    });
    var dy = y0 + 30 + kv.length * 31 + 16;
    text('ການຈັດສົ່ງ', 44, dy + 18, font(700, 18), VIOLET);
    var cy = dy + 30 + 4, cg = ctx.createLinearGradient(44, cy, 82, cy + 38); cg.addColorStop(0, LIME); cg.addColorStop(1, LIME2);
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(63, cy + 19, 19, 0, Math.PI * 2); ctx.fill(); check(44 + 6, cy + 6, 26, INK);
    text('ສົ່ງລະຫັດບັດໃຫ້ລູກຄ້າແລ້ວ', 94, cy + (d.sentAt ? 17 : 25), font(700, 14.5), INK);
    if (d.sentAt) text(d.sentAt, 94, cy + 36, font(600, 14), MUTED);

    // the customer's transfer slip, straddling the wave
    if (slip) {
      var sw0 = slip.naturalWidth || slip.width, sh0 = slip.naturalHeight || slip.height;
      var top = T + 22, availH = H - 52 - top, sw = Math.min(240, availH * sw0 / sh0), sh = sw * sh0 / sw0, sx = 750 - sw;
      ctx.save(); shadow('rgba(20,8,80,0.35)', 30, 14); ctx.fillStyle = '#FFFFFF'; rr(ctx, sx, top, sw, sh, 14); ctx.fill(); ctx.restore();
      ctx.save(); rr(ctx, sx, top, sw, sh, 14); ctx.clip(); ctx.drawImage(slip, sx, top, sw, sh); ctx.restore();
      text('ສະລິບໂອນເງິນຂອງລູກຄ້າ', sx + sw / 2, top + sh + 21, font(700, 12.5), MUTED, 'center');
    }

    // shop contact, bottom left
    if (qr) {
      var cells = qr.length, cell = Math.max(2, Math.floor(qrSize * S / cells)), qpx = cells * cell;
      var qx = Math.round(44 * S), qy = Math.round((footerTop + (footerH - qrSize) / 2) * S);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = INK;
      for (var r = 0; r < cells; r++) for (var k = 0; k < cells; k++) if (qr[r][k]) ctx.fillRect(qx + k * cell, qy + r * cell, cell, cell);
      ctx.restore();
    }
    var ty = footerTop + (footerH - infoH) / 2;
    info.forEach(function (l) { ty += l.h; text(l.t, textX, ty - (l.h > 18 ? 5 : 4), l.f, l.c); });
    return c;
  }

  root.GCInvoice = { draw: draw, qrModules: qrModules, fontsReady: fontsReady, WIDTH: PX };
})(typeof self !== 'undefined' ? self : this);
