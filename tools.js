/* Luxmark free web tools: exposure math ported from the Luxmark iOS app
   (Luxmark/Engine/Exposure.swift and LongExposure.swift). No network use. */
(function (root) {
  "use strict";
  var log2 = Math.log2;

  // EV100 = log2(N² / t) − log2(ISO / 100)
  function ev100(aperture, seconds, iso) { return log2(aperture * aperture / seconds) - log2(iso / 100); }
  function seconds(ev, aperture, iso) { return aperture * aperture / Math.pow(2, ev + log2(iso / 100)); }
  function aperture(ev, secs, iso) { return Math.sqrt(secs * Math.pow(2, ev + log2(iso / 100))); }
  function lux(ev) { return 2.5 * Math.pow(2, ev); }

  var ISOS = [25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000,
    1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600];
  var APERTURES = [1.0, 1.1, 1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.5, 2.8, 3.2, 3.5, 4.0, 4.5, 5.0,
    5.6, 6.3, 7.1, 8.0, 9.0, 10, 11, 13, 14, 16, 18, 20, 22, 25, 29, 32];
  var FULL_APERTURES = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22, 32];
  var SHUTTERS = [8000, 6400, 5000, 4000, 3200, 2500, 2000, 1600, 1250, 1000, 800, 640, 500, 400, 320,
    250, 200, 160, 125, 100, 80, 60, 50, 40, 30, 25, 20, 15, 13, 10, 8, 6, 5, 4, 3]
    .map(function (d) { return 1 / d; })
    .concat([0.4, 0.5, 0.6, 0.8, 1, 1.3, 1.6, 2, 2.5, 3.2, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30]);

  // Closest marked value in stops (log scale), so 1/90 snaps to 1/100.
  function nearest(value, marks) {
    var best = marks[0];
    for (var i = 1; i < marks.length; i++) {
      if (Math.abs(log2(marks[i] / value)) < Math.abs(log2(best / value))) best = marks[i];
    }
    return best;
  }

  function shutterLabel(s) {
    if (s >= 0.4) return (Math.round(s) === s ? String(s) : s.toFixed(1)) + "\u2033";
    return "1/" + Math.round(1 / s);
  }
  function apertureLabel(n) { return n >= 10 ? "f/" + Math.round(n) : "f/" + n.toFixed(1); }

  // "45″", "2′ 08″", "1h 04′"
  function longLabel(secs) {
    var s = Math.round(secs);
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    if (s < 60) return s + "\u2033";
    if (s < 3600) return Math.floor(s / 60) + "\u2032 " + pad(s % 60) + "\u2033";
    return Math.floor(s / 3600) + "h " + pad(Math.floor((s % 3600) / 60)) + "\u2032";
  }
  // Marked third stop under 60 s, bulb label from 60 s.
  function timeLabel(secs) { return secs >= 60 ? longLabel(secs) : shutterLabel(nearest(secs, SHUTTERS)); }

  // Film stocks with the same reciprocity rules as the app.
  var FILMS = [
    { id: "hp5", name: "Ilford HP5 Plus", iso: 400, power: 1.31 },
    { id: "fp4", name: "Ilford FP4 Plus", iso: 125, power: 1.26 },
    { id: "delta100", name: "Ilford Delta 100", iso: 100, power: 1.26 },
    { id: "delta400", name: "Ilford Delta 400", iso: 400, power: 1.41 },
    { id: "delta3200", name: "Ilford Delta 3200", iso: 3200, power: 1.33 },
    { id: "panf", name: "Ilford Pan F Plus", iso: 50, power: 1.33 },
    { id: "sfx", name: "Ilford SFX 200", iso: 200, power: 1.43 },
    { id: "xp2", name: "Ilford XP2 Super", iso: 400, power: 1.31 },
    { id: "trix", name: "Kodak Tri-X 400", iso: 400, table: [[1, 2], [10, 50], [100, 1200]] },
    { id: "tmax100", name: "Kodak T-Max 100", iso: 100, table: [[1, 1.26], [10, 15], [100, 200]] },
    { id: "acros2", name: "Fujifilm Acros II", iso: 100, table: [[120, 120], [121, 171], [1000, 1414]] }
  ];
  function film(id) { for (var i = 0; i < FILMS.length; i++) if (FILMS[i].id === id) return FILMS[i]; return null; }

  function logInterp(x, a, b) {
    if (!(b[0] > a[0])) return b[1];
    var f = (Math.log(x) - Math.log(a[0])) / (Math.log(b[0]) - Math.log(a[0]));
    return Math.exp(Math.log(a[1]) + f * (Math.log(b[1]) - Math.log(a[1])));
  }

  // The time to actually expose for a metered time.
  function corrected(f, metered) {
    if (f.power) return metered > 1 ? Math.pow(metered, f.power) : metered;
    var rows = f.table;
    if (!(metered > rows[0][0])) return metered;
    for (var i = 0; i + 1 < rows.length; i++) {
      if (metered <= rows[i + 1][0]) return logInterp(metered, rows[i], rows[i + 1]);
    }
    return logInterp(metered, rows[rows.length - 2], rows[rows.length - 1]); // past the table: last slope
  }

  // Inverse by bisection: the metered time that the film turns into t.
  function meteredTime(t, f) {
    var lo = 1e-4, hi = t;
    for (var i = 0; i < 60; i++) {
      var mid = Math.sqrt(lo * hi);
      if (corrected(f, mid) < t) lo = mid; else hi = mid;
    }
    return hi;
  }

  function ndSeconds(base, stops) { return base * Math.pow(2, stops); }
  // UI strings for the translated pages, keyed by <html lang>; English is the fallback.
  var LANG = (typeof document !== "undefined" && document.documentElement.lang) || "en";
  var ND_TEXT = {
    en: ["No filter", " stop", " stops", "."], de: ["Kein Filter", " Blendenstufe", " Blendenstufen", ","],
    es: ["Sin filtro", " paso", " pasos", ","], fr: ["Sans filtre", " IL", " IL", ","],
    ja: ["フィルターなし", "段", "段", "."], ko: ["필터 없음", "스톱", "스톱", "."],
    "zh-Hans": ["无滤镜", " 档", " 档", "."], "zh-Hant": ["無濾鏡", " 格", " 格", "."]
  };
  function ndLabel(stops) {
    var tx = ND_TEXT[LANG] || ND_TEXT.en;
    if (stops === 0) return tx[0];
    var name = stops === 10 ? "ND1000" : "ND" + Math.pow(2, stops);
    return stops + (stops === 1 ? tx[1] : tx[2]) + " \u00b7 " + name + " \u00b7 " + (0.3 * stops).toFixed(1).replace(".", tx[3]);
  }

  // Parses "1/125", "0.5", "30", "30s", "2m", "1:30", "2′ 08″". Returns seconds or NaN.
  function parseTime(text) {
    var s = String(text).trim().toLowerCase().replace(/\u2033|"|sec(onds?)?|s$/g, "").replace(/\u2032|'/g, ":").replace(/\s+/g, "");
    var m;
    if ((m = s.match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/))) return +m[1] / +m[2];
    if ((m = s.match(/^(\d+)h(?:(\d+):?)?$/))) return +m[1] * 3600 + (m[2] ? +m[2] * 60 : 0);
    if ((m = s.match(/^(\d+(?:\.\d+)?)m(?:in)?$/))) return +m[1] * 60;
    if ((m = s.match(/^(\d+):(\d+(?:\.\d+)?)?:?$/))) return +m[1] * 60 + (m[2] ? +m[2] : 0);
    if ((m = s.match(/^\d+(?:\.\d+)?$|^\.\d+$/))) return +s;
    return NaN;
  }

  root.Lux = {
    ev100: ev100, seconds: seconds, aperture: aperture, lux: lux, nearest: nearest,
    ISOS: ISOS, APERTURES: APERTURES, FULL_APERTURES: FULL_APERTURES, SHUTTERS: SHUTTERS,
    shutterLabel: shutterLabel, apertureLabel: apertureLabel, longLabel: longLabel, timeLabel: timeLabel,
    FILMS: FILMS, film: film, corrected: corrected, meteredTime: meteredTime,
    ndSeconds: ndSeconds, ndLabel: ndLabel, parseTime: parseTime
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.Lux;
})(typeof window !== "undefined" ? window : globalThis);
