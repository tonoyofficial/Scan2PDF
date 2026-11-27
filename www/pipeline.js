// NID কার্ড প্রসেসিং: শনাক্ত → ক্রপ → রং/ছায়া ঠিক → শার্প। সবকিছু OpenCV.js দিয়ে, অফলাইনে।
(function (root) {
  var CW = 1050, CH = 675; // 3.5 × 2.25 ইঞ্চি @ 300 DPI

  function order(p) { // [tl,tr,br,bl]
    var s = p.map(function (q) { return q.x + q.y; }), d = p.map(function (q) { return q.x - q.y; });
    return [p[s.indexOf(Math.min.apply(0, s))], p[d.indexOf(Math.max.apply(0, d))],
            p[s.indexOf(Math.max.apply(0, s))], p[d.indexOf(Math.min.apply(0, d))]];
  }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function findQuad(cv, sub, del) {
    var k = Math.min(1, 640 / Math.max(sub.cols, sub.rows));
    var sm = new cv.Mat(); del.push(sm);
    cv.resize(sub, sm, new cv.Size(Math.round(sub.cols * k), Math.round(sub.rows * k)), 0, 0, cv.INTER_AREA);
    var g = new cv.Mat(); del.push(g);
    cv.cvtColor(sm, g, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(g, g, new cv.Size(5, 5), 0);
    var e = new cv.Mat(); del.push(e);
    cv.Canny(g, e, 40, 120);
    var ker = cv.Mat.ones(3, 3, cv.CV_8U); del.push(ker);
    cv.dilate(e, e, ker, new cv.Point(-1, -1), 2);
    var cs = new cv.MatVector(), h = new cv.Mat(); del.push(cs, h);
    cv.findContours(e, cs, h, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    var total = sm.cols * sm.rows, best = null, bestA = 0;
    for (var i = 0; i < cs.size(); i++) {
      var c = cs.get(i), a = cv.contourArea(c);
      if (a > total * 0.3 && a < total * 0.99 && a > bestA) {
        var ap = new cv.Mat();
        cv.approxPolyDP(c, ap, 0.02 * cv.arcLength(c, true), true);
        if (ap.rows === 4 && cv.isContourConvex(ap)) {
          var pts = [];
          for (var j = 0; j < 4; j++) pts.push({ x: ap.data32S[j * 2] / k, y: ap.data32S[j * 2 + 1] / k });
          pts = order(pts);
          var w = (dist(pts[0], pts[1]) + dist(pts[3], pts[2])) / 2, hh = (dist(pts[0], pts[3]) + dist(pts[1], pts[2])) / 2;
          var r = Math.max(w, hh) / Math.min(w, hh);
          if (r > 1.3 && r < 1.9) { best = pts; bestA = a; }
        }
        ap.delete();
      }
      c.delete();
    }
    return best;
  }

  function enhance(cv, rgb, del) {
    var lab = new cv.Mat(); del.push(lab);
    cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
    var ch = new cv.MatVector(); del.push(ch);
    cv.split(lab, ch);
    var L = ch.get(0); del.push(L);
    // আলোর অনুমান: ছোট করে → dilate (লেখা/ছবি মুছে) → ব্লার → বড় করে
    var s = new cv.Mat(), bg = new cv.Mat(); del.push(s, bg);
    cv.resize(L, s, new cv.Size(CW / 8, CH / 8), 0, 0, cv.INTER_AREA);
    var k = cv.Mat.ones(21, 21, cv.CV_8U); del.push(k);
    cv.dilate(s, s, k);
    cv.GaussianBlur(s, s, new cv.Size(0, 0), 6);
    cv.resize(s, bg, new cv.Size(CW, CH), 0, 0, cv.INTER_CUBIC);
    var L32 = new cv.Mat(), B32 = new cv.Mat(), O = new cv.Mat(); del.push(L32, B32, O);
    L.convertTo(L32, cv.CV_32F); bg.convertTo(B32, cv.CV_32F);
    cv.max(B32, new cv.Mat(B32.rows, B32.cols, cv.CV_32F, new cv.Scalar(60)), B32);
    cv.divide(L32, B32, O, 245);            // ছায়া দূর + সাদা ব্যাকগ্রাউন্ড
    var L8 = new cv.Mat(); del.push(L8);
    O.convertTo(L8, cv.CV_8U);
    ch.set(0, L8);
    cv.merge(ch, lab);
    var out = new cv.Mat(); del.push(out);
    cv.cvtColor(lab, out, cv.COLOR_Lab2RGB);
    var bl = new cv.Mat(); del.push(bl);   // শার্প (unsharp mask)
    cv.GaussianBlur(out, bl, new cv.Size(0, 0), 1.6);
    cv.addWeighted(out, 1.7, bl, -0.7, 0, out);
    return out;
  }

  // img: RGBA Uint8ClampedArray (W×H), roi: গাইড ফ্রেমের এলাকা {x,y,w,h}
  function processCard(cv, img, W, H, roi) {
    var del = [];
    try {
      var src = new cv.Mat(H, W, cv.CV_8UC4); del.push(src);
      src.data.set(img);
      var m = 0.12, x = Math.max(0, Math.round(roi.x - roi.w * m)), y = Math.max(0, Math.round(roi.y - roi.h * m));
      var rect = new cv.Rect(x, y, Math.min(W - x, Math.round(roi.w * (1 + 2 * m))), Math.min(H - y, Math.round(roi.h * (1 + 2 * m))));
      var sub = src.roi(rect); del.push(sub);
      var q = findQuad(cv, sub, del), warped = new cv.Mat(); del.push(warped), found = !!q;
      if (q) {
        var w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
        var dw = w >= h ? CW : CH, dh = w >= h ? CH : CW;
        var a = cv.matFromArray(4, 1, cv.CV_32FC2, [].concat.apply([], q.map(function (p) { return [p.x, p.y]; })));
        var b = cv.matFromArray(4, 1, cv.CV_32FC2, [-6, -6, dw + 6, -6, dw + 6, dh + 6, -6, dh + 6]); del.push(a, b);
        var M = cv.getPerspectiveTransform(a, b); del.push(M);
        cv.warpPerspective(sub, warped, M, new cv.Size(dw, dh), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
        if (dh > dw) cv.rotate(warped, warped, cv.ROTATE_90_CLOCKWISE);
      } else { // কার্ড না পেলে গাইড ফ্রেম অনুযায়ী ক্রপ
        var r = src.roi(new cv.Rect(Math.round(roi.x), Math.round(roi.y), Math.round(roi.w), Math.round(roi.h))); del.push(r);
        cv.resize(r, warped, new cv.Size(CW, CH), 0, 0, cv.INTER_CUBIC);
      }
      var rgb = new cv.Mat(); del.push(rgb);
      cv.cvtColor(warped, rgb, cv.COLOR_RGBA2RGB);
      var fin = enhance(cv, rgb, del), rgba = new cv.Mat(); del.push(rgba);
      cv.cvtColor(fin, rgba, cv.COLOR_RGB2RGBA);
      return { data: new Uint8ClampedArray(rgba.data), w: CW, h: CH, found: found };
    } finally { del.forEach(function (o) { try { o.delete(); } catch (e) {} }); }
  }
  root.NID = { processCard: processCard, CW: CW, CH: CH };
  if (typeof module !== 'undefined') module.exports = root.NID;
})(typeof window !== 'undefined' ? window : globalThis);
