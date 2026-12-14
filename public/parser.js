/*
 * Halyard Freight quote desk: email reader.
 *
 * Reads a pasted quote-request email and pulls out four fields:
 * pickup, delivery, weight and pickup date. This is plain pattern-matching
 * code. It makes no network calls and uses no AI model.
 * A field the email doesn't clearly state is returned as null ("Missing").
 *
 * Runs in the browser (window.HalyardParser) and in Node (require) for tests.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HalyardParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------- Locations ----------

  const STATES =
    'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND ' +
    'OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AB BC MB NB NL NS ON PE QC SK';
  const STATE_RE = '(?:' + STATES.split(' ').join('|') + ')';
  const CITY_WORD = "[A-Z][A-Za-z.'\\-]*";
  const CITY = CITY_WORD + '(?: ' + CITY_WORD + '){0,3}';
  // "Dallas, TX", "Fort Worth TX 76102", "ST. LOUIS, MO"
  const LOC_SRC = '(' + CITY + ')(?:,[ \\t]*|[ \\t]+)(' + STATE_RE + ')\\b(?:[ \\t]+(\\d{5}(?:-\\d{4})?))?';

  // Capitalised words that can be swept into the front of a city name.
  const LEAD_STOP = new Set([
    'pickup', 'pick', 'up', 'pu', 'delivery', 'deliver', 'del', 'drop', 'from', 'to', 'origin',
    'destination', 'dest', 'shipper', 'consignee', 'receiver', 'load', 'loading', 'loads', 'shipping',
    'ship', 'ships', 'going', 'headed', 'in', 'at', 'out', 'of', 'hi', 'hello', 'hey', 'need', 'needs',
    'truck', 'van', 'reefer', 'flatbed', 'lane', 'the', 'a', 'and', 'then', 'into', 'dry', 'team',
    'please', 'quote', 'rate', 'for', 'is', 'will', 'be', 'on', 'new', 'request', 'ftl', 'ltl',
  ]);
  // "New" was listed for "New load ..." but must not break "New York", "New Orleans" etc.
  const KEEP_PAIRS = /^new (york|orleans|haven|brunswick|bedford|castle|britain|london|rochelle|braunfels|albany|ulm|iberia|hampshire|jersey|mexico)$/i;

  // Pickup wording, including the forms used when delivery is mentioned first:
  // "picking up at our plant in Dallas", "Load is in Fresno", "freight is at ...".
  const PICK_LOC_KW =
    /\b(?:pick\s*-?\s*up|pickup|pu|p\/u|origin|orig|shipper|from|out\s+of|load(?:s|ing)?\s+(?:at|in)|picks?\s+up|picking\s+up|picked\s+up|(?:load|loads|freight|product|pallets?|shipment)\s+(?:is|are|will\s+be|sits?)\s+(?:in|at)|ships?\s+from|shipping\s+from|loading\s+from)\b/gi;
  const DROP_LOC_KW = /\b(?:deliver(?:y|ing|ed|s)?|drop(?:\s*-?\s*off)?|dest(?:ination)?|consignee|receiver|ship\s+to|to|going|headed|into|del|cons)\b/gi;

  const CONNECTOR = /^[ \t]*,?[ \t]*(?:to|->|-->|→|=>|>|–|—|-|thru|through|going\s+to|headed\s+to)[ \t]*$/i;

  function cleanCity(city) {
    const words = city.split(' ');
    while (words.length > 1) {
      const w = words[0].toLowerCase().replace(/[.:,]/g, '');
      if (!LEAD_STOP.has(w)) break;
      if (KEEP_PAIRS.test(words.slice(0, 2).join(' '))) break;
      words.shift();
    }
    return words.join(' ');
  }

  function titleCase(s) {
    // Only reformat ALL-CAPS city names; leave "McAllen" etc. alone.
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s.'\-])([a-z])/g, (m, p, c) => p + c.toUpperCase());
  }

  function findLocations(text) {
    const re = new RegExp(LOC_SRC, 'g');
    const out = [];
    let m;
    while ((m = re.exec(text))) {
      const rawCity = m[1];
      const city = cleanCity(rawCity);
      const start = m.index + (rawCity.length - city.length);
      const value = titleCase(city) + ', ' + m[2] + (m[3] ? ' ' + m[3] : '');
      out.push({ start, end: m.index + m[0].length, value });
    }
    return out;
  }

  // All-lower-case lane: "dallas tx to atlanta ga". Read ONLY in this exact shape,
  // because two-letter state codes ("in", "or", "me", "ok", "hi") are also everyday
  // words; anything looser would invent places.
  const LC_WORD = "[a-z][a-z.'\\-]*";
  const LC_CITY = LC_WORD + '(?: ' + LC_WORD + '){0,3}';
  const LC_STATE = '(' + STATES.toLowerCase().split(' ').join('|') + ')';
  const LC_LANE = new RegExp(
    '(?<![A-Za-z])(' + LC_CITY + '),?[ \\t]+' + LC_STATE +
    '[ \\t]+(?:to|->|-->|→|=>|>|–|—)[ \\t]+(' + LC_CITY + '),?[ \\t]+' + LC_STATE + '(?![A-Za-z])'
  );

  function lowerCaseCity(raw) {
    const words = cleanCity(raw).split(' ');
    const joined = words.join(' ');
    if (joined.replace(/[^a-z]/g, '').length < 3) return null;
    if (!KEEP_PAIRS.test(joined) && words.some((w) => LEAD_STOP.has(w.replace(/[.:,]/g, '')))) return null;
    return joined.replace(/(^|[\s.'\-])([a-z])/g, (m, p, c) => p + c.toUpperCase());
  }

  function findLowerCaseLane(text) {
    const m = LC_LANE.exec(text);
    if (!m) return null;
    const from = lowerCaseCity(m[1]);
    const to = lowerCaseCity(m[3]);
    if (!from || !to) return null;
    return [from + ', ' + m[2].toUpperCase(), to + ', ' + m[4].toUpperCase()];
  }

  // A bare ZIP code next to pickup or delivery wording: "PU 75207 DEL 30318".
  const ZIP_RE = /(?<![\d,.$#\/-])\b(\d{5})(?:-\d{4})?\b(?![\d\/]|[,.]\d)/g;
  // A 5-digit number is a street number, not a ZIP, when a street follows it:
  // "12345 Main Street", "12345 N Industrial Blvd". This rejects streets instead of
  // listing words allowed after a ZIP, so a ZIP reads in any order ("to 75201 from 43215").
  const STREET_AFTER =
    /^[ \t]+(?:[NSEW]\.?[ \t]+)?(?:[A-Za-z]+[ \t]+){0,2}(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|way|pkwy|parkway|hwy|highway|ct|court|pl|place|cir|circle|ter|terrace)\b/i;
  const CAP_WORD_AFTER = /^[ \t]+([A-Z][A-Za-z]*)/;
  const LANE_WORD =
    /^(?:del|deliver\w*|drop\w*|dest\w*|to|from|pu|pick\w*|origin|shipper|consignee|receiver|on|ready|and|then|earliest|by|asap|weight|wt)$/i;
  const WEIGHT_AFTER = /^[ \t]*[kK]?[ \t]*(?:lbs?|pounds?|#|kgs?|kilos?|kilograms?|tons?|tonnes?|mt)\b|^[ \t]*#/i;

  function looksLikeStreet(after) {
    if (STREET_AFTER.test(after)) return true;
    const w = CAP_WORD_AFTER.exec(after);
    return !!w && !LANE_WORD.test(w[1]);
  }

  function findZips(text) {
    const out = [];
    let m;
    ZIP_RE.lastIndex = 0;
    while ((m = ZIP_RE.exec(text))) {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (WEIGHT_AFTER.test(after)) continue; // "40000 lbs" is a weight
      if (looksLikeStreet(after)) continue; // "12345 Main St" is a street number
      out.push({ start: m.index, end: m.index + m[0].length, value: 'ZIP ' + m[0] });
    }
    return out;
  }

  // ---------- Weight ----------

  const WEIGHT_RE =
    /(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)[ \t]*([kK])?[ \t]*(lbs?\b\.?|pounds?\b|#|kgs?\b|kilos?\b|kilograms?\b|tons?\b|tonnes?\b|mt\b)/g;

  function fmtNum(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function describeWeight(amount, unitRaw) {
    const u = unitRaw.toLowerCase();
    if (u.startsWith('lb') || u.startsWith('pound') || u === '#') {
      return { value: fmtNum(amount) + ' lbs', lbs: Math.round(amount) };
    }
    if (u.startsWith('kg') || u.startsWith('kilo')) {
      const lbs = amount * 2.20462;
      return { value: fmtNum(amount) + ' kg (≈ ' + fmtNum(lbs) + ' lbs)', lbs: Math.round(lbs) };
    }
    if (u.startsWith('tonne') || u === 'mt') {
      const lbs = amount * 2204.62;
      return { value: amount + ' metric tons (≈ ' + fmtNum(lbs) + ' lbs)', lbs: Math.round(lbs) };
    }
    // US short ton
    const lbs = amount * 2000;
    return { value: amount + ' tons (≈ ' + fmtNum(lbs) + ' lbs)', lbs: Math.round(lbs) };
  }

  // A number right after these words is a ceiling ("max 42,000 lbs", "under 44,000 lbs"),
  // not the shipment's weight, so it is never reported as the weight.
  // Approximate weights ("about 42k lbs") are still the weight and are kept.
  const LIMIT_BEFORE =
    /\b(?:max(?:imum)?(?:\.?\s+(?:weight|wt|gross|of|is))?|under|up\s+to|no\s+more\s+than|not\s+(?:to\s+)?(?:exceed|go\s+over)|not\s+over|less\s+than|below|at\s+most|limit(?:ed)?(?:\s+(?:to|of|is))?|cap(?:acity)?(?:\s+(?:of|is))?|legal\s+(?:limit|max))[\s:.]*~?\s*$/;

  function findWeights(text) {
    const out = [];
    let m;
    WEIGHT_RE.lastIndex = 0;
    while ((m = WEIGHT_RE.exec(text))) {
      let amount = parseFloat(m[1].replace(/,/g, ''));
      if (m[2]) amount *= 1000;
      if (!(amount > 0)) continue;
      const before = text.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12).toLowerCase();
      out.push({
        index: m.index,
        weighted: /\b(total|gross|weight|wt|weighs|weighing|approx|about|~)\b|~/.test(before),
        perPiece: /^\s*(each|ea\b|per)/.test(after),
        limit: LIMIT_BEFORE.test(before),
        ...describeWeight(amount, m[3]),
      });
    }
    return out;
  }

  function pickWeight(weights) {
    weights = weights.filter((w) => !w.limit);
    if (!weights.length) return null;
    const total = weights.find((w) => w.weighted && !w.perPiece);
    if (total) return total;
    const notEach = weights.filter((w) => !w.perPiece);
    const pool = notEach.length ? notEach : weights;
    return pool.reduce((a, b) => (b.lbs > a.lbs ? b : a));
  }

  // A labelled weight with only a number: "38,500", "approx 38k". The unit is not
  // stated, so the number is shown as written and never converted to lbs.
  const BARE_WEIGHT = /^\s*(?:approx(?:imately|\.)?|about|around|roughly|~)?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kK])?\s*$/;

  function bareWeight(value) {
    const n = BARE_WEIGHT.exec(value);
    if (!n) return null;
    const amount = parseFloat(n[1].replace(/,/g, '')) * (n[2] ? 1000 : 1);
    if (!(amount > 0)) return null;
    // unitMissing tells the page to flag it: the broker must ask the shipper for the unit.
    return { value: (n[2] ? fmtNum(amount) : n[1]) + ' (unit not stated)', lbs: null, unitMissing: true };
  }

  // ---------- Dates ----------

  const MONTH_RE =
    '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }

  function makeDate(y, m, d) {
    if (m < 0 || m > 11 || d < 1) return null;
    const dt = new Date(y, m, d);
    return dt.getMonth() === m && dt.getDate() === d ? dt : null;
  }

  // A date with no year: use this year, unless that is well in the past.
  function inferYear(m, d, today) {
    const dt = makeDate(today.getFullYear(), m, d);
    if (!dt) return makeDate(today.getFullYear() + 1, m, d); // e.g. Feb 29
    if (dt < addDays(today, -60)) return makeDate(today.getFullYear() + 1, m, d);
    return dt;
  }

  function fullYear(y) {
    y = parseInt(y, 10);
    return y < 100 ? 2000 + y : y;
  }

  function iso(d) {
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function prettyDate(d) {
    return DAY_NAMES[d.getDay()] + ', ' + MONTH_NAMES[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function findDates(text, now) {
    const today = startOfDay(now);
    const found = [];
    const overlaps = (s, e) => found.some((f) => s < f.end && e > f.start);
    const add = (start, end, date, kind) => {
      if (overlaps(start, end)) return;
      found.push({ start, end, date, kind, said: text.slice(start, end) });
    };
    let m;

    // 2026-12-05
    const isoRe = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;
    while ((m = isoRe.exec(text))) {
      const d = makeDate(+m[1], +m[2] - 1, +m[3]);
      if (d) add(m.index, m.index + m[0].length, d, 'date');
    }

    // 12/5, 12/05/26, 12/05/2026, 12-05-2026
    const numRe = /(?<![\d\/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d\/])|\b(\d{1,2})-(\d{1,2})-(\d{4}|\d{2})\b/g;
    while ((m = numRe.exec(text))) {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
      if (/^\s*(truck|load|trailer|pallet|ftl|ltl)/i.test(after)) continue; // "1/2 truck"
      const mo = +(m[1] || m[4]) - 1;
      const da = +(m[2] || m[5]);
      const yr = m[3] || m[6];
      const d = yr ? makeDate(fullYear(yr), mo, da) : inferYear(mo, da, today);
      if (d) add(m.index, m.index + m[0].length, d, 'date');
    }

    // Dec 5, December 5th, Dec. 5, 2026
    const monDayRe = new RegExp('\\b' + MONTH_RE + '\\.?[ \\t]+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?[ \\t]+(\\d{4}))?', 'gi');
    while ((m = monDayRe.exec(text))) {
      if (m[1] === 'may') continue; // the verb "may"
      const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
      const d = m[3] ? makeDate(+m[3], mo, +m[2]) : inferYear(mo, +m[2], today);
      if (d) add(m.index, m.index + m[0].length, d, 'date');
    }

    // 5 Dec, 5th of December
    const dayMonRe = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?[ \\t]+(?:of[ \\t]+)?' + MONTH_RE + '\\b(?:,?[ \\t]+(\\d{4}))?', 'gi');
    while ((m = dayMonRe.exec(text))) {
      if (m[2] === 'may') continue;
      const mo = MONTHS[m[2].slice(0, 3).toLowerCase()];
      const d = m[3] ? makeDate(+m[3], mo, +m[1]) : inferYear(mo, +m[1], today);
      if (d) add(m.index, m.index + m[0].length, d, 'date');
    }

    // today / tomorrow
    const relRe = /\b(day after tomorrow|today|tonight|tomorrow|tmrw|tmw)\b/gi;
    while ((m = relRe.exec(text))) {
      const w = m[1].toLowerCase();
      const n = w === 'day after tomorrow' ? 2 : w === 'today' || w === 'tonight' ? 0 : 1;
      add(m.index, m.index + m[0].length, addDays(today, n), 'relative');
    }

    // Monday, next Fri, this Thursday
    const wdRe = /\b(?:(this|next|coming)[ \t]+)?(mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(day)?\b/gi;
    while ((m = wdRe.exec(text))) {
      // Abbreviations count only when capitalised ("Fri"), so "sat"/"sun" as words don't.
      if (!m[3] && m[2][0] !== m[2][0].toUpperCase()) continue;
      // "Friday, Dec 5": the explicit date already covers it.
      const rest = text.slice(m.index + m[0].length);
      const lead = /^,?[ \t]*/.exec(rest)[0].length;
      if (found.some((f) => f.start === m.index + m[0].length + lead)) continue;
      const target = WEEKDAYS[m[2].slice(0, 3).toLowerCase()];
      let diff = (target - today.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      add(m.index, m.index + m[0].length, addDays(today, diff), 'relative');
    }

    // ASAP
    const asapRe = /\b(asap|a\.s\.a\.p\.?|immediately|right away)/gi;
    while ((m = asapRe.exec(text))) add(m.index, m.index + m[0].length, null, 'asap');

    return found.sort((a, b) => a.start - b.start);
  }

  const PICK_DATE_KW = /\b(?:pick\s*-?\s*up|pickup|pu|p\/u|ready|avail(?:able)?|ship(?:s|ping)?|load(?:s|ing)?|picks?|picking)\b/gi;
  const DROP_DATE_KW =
    /\b(?:deliver(?:y|ed|ing|s)?|drop(?:\s*-?\s*off)?|due|arriv(?:e|al|ing)|eta|del|need(?:s|ed)?\s+(?:it\s+)?(?:there\s+)?by|must\s+be\s+there|no\s+later\s+than|nlt)\b/gi;

  function lastMatch(re, s) {
    re.lastIndex = 0;
    let m;
    let pos = -1;
    while ((m = re.exec(s))) pos = m.index;
    return pos;
  }

  function lineBounds(text, idx) {
    const start = text.lastIndexOf('\n', idx - 1) + 1;
    let end = text.indexOf('\n', idx);
    if (end === -1) end = text.length;
    return { start, end };
  }

  // Lines like "Sent: Monday, December 1, 2026 9:14 AM" or "On Mon, ... wrote:"
  function isHeaderLine(line) {
    return (
      (/^\s*(sent|date|received)\s*:/i.test(line) && /\d{1,2}:\d{2}/.test(line)) ||
      /^\s*>?\s*on\s.+wrote:\s*$/i.test(line)
    );
  }

  function classify(text, idx, pickRe, dropRe, reach) {
    const { start } = lineBounds(text, idx);
    const ctx = text.slice(Math.max(start, idx - reach), idx);
    const p = lastMatch(pickRe, ctx);
    const d = lastMatch(dropRe, ctx);
    if (p === -1 && d === -1) return 'none';
    return p > d ? 'pickup' : 'delivery';
  }

  // A pickup window: "12/9-12/10", "Dec 9 to Dec 11", "Dec 9-10".
  // Returns the last day of the window, or null if the date stands alone.
  function windowEnd(text, chosen, now) {
    const sep = /^[ \t]*(?:-|–|—|to|thru|through|until|till)[ \t]*/i.exec(text.slice(chosen.end));
    if (!sep) return null;
    const at = chosen.end + sep[0].length;
    const maxEnd = addDays(chosen.date, 14);
    const next = findDates(text, now).find((d) => d.start === at && d.date);
    if (next) return next.date > chosen.date && next.date <= maxEnd ? { date: next.date, end: next.end } : null;
    if (chosen.kind !== 'date') return null;
    // "Dec 9 - 22 pallets" is a count, not a window, so a unit after the number rules it out.
    const day = /^(\d{1,2})(?:st|nd|rd|th)?(?=[ \t]*$|[ \t]*[,.;)\n]|[ \t]+(?:from|to|for|at|in|on|and|then|pick\w*|pu|ready|del\w*|ship\w*)\b)/im.exec(text.slice(at));
    if (!day) return null;
    const d = makeDate(chosen.date.getFullYear(), chosen.date.getMonth(), +day[1]);
    return d && d > chosen.date && d <= maxEnd ? { date: d, end: at + day[0].length } : null;
  }

  // ---------- Labelled lines ("Pickup: Dallas, TX") ----------

  const LABEL_LINE = /^[\s>*•\-]*([A-Za-z][A-Za-z \/.#\-]{0,30}?)\s*[:=]\s*(.+?)\s*$/;
  const EMPTY_VALUE = /^(tbd|tba|n\/?a|unknown|not sure|\?+|none|-+|—)$/i;
  const UNKNOWN_WEIGHT =
    /^\s*(?:tbd|tba|tbc|n\/?a|unknown|not\s+(?:sure|known|yet\s+known)|to\s+be\s+(?:confirmed|advised|determined)|will\s+(?:confirm|advise|update|send)|pending|\?+)\b|^\s*\?+\s*$/i;

  function labelKind(label) {
    const l = label.toLowerCase().replace(/\s+/g, ' ').trim();
    const isDate = /\b(date|day|time|window|when)\b|^ready\b|^ship date|^avail/.test(l);
    const pick = /^(pick ?-?up|pu|p\/u|origin|orig|shipper|ship(ping)? from|from|load(ing)? (at|in)|ready)\b/.test(l);
    const drop = /^(deliver(y|ing)?|drop( ?-?off)?|dest(ination)?|consignee|receiver|ship to|to|del|cons)\b/.test(l);
    if (isDate) return pick ? 'pickupDate' : drop ? 'deliveryDate' : 'date';
    if (pick) return 'pickup';
    if (drop) return 'delivery';
    if (/^(total |gross |approx(imate)? )?(weight|wt|lbs)\b/.test(l)) return 'weight';
    return null;
  }

  function cleanLocValue(v, now) {
    let s = v;
    const cut = s.search(/[ \t]*(?:[,;(]|\s[-–—]\s)?[ \t]*\b(?:on|ready|by|asap|between|appt|appointment|date|eta|fcfs)\b/i);
    if (cut > 0) s = s.slice(0, cut);
    const dates = findDates(s, now);
    if (dates.length && dates[0].start > 0) s = s.slice(0, dates[0].start);
    s = s.replace(/[\s,;:.\-–—(]+$/, '').trim();
    if (!s || EMPTY_VALUE.test(s) || !/[A-Za-z0-9]/.test(s)) return null;
    return s.length > 120 ? s.slice(0, 117) + '…' : s;
  }

  // ---------- Main ----------

  function parseEmail(text, now) {
    now = now || new Date();
    text = String(text || '').replace(/\r\n?/g, '\n');
    // Treat quoted-reply markers as plain text so a forwarded request still reads.
    text = text.replace(/^[ \t]*(?:>[ \t]?)+/gm, '');

    const result = { pickup: null, delivery: null, weight: null, pickupDate: null };
    let labelledPickupDate = null;
    let weightUnknown = false; // the email says the weight isn't known yet

    // 1. Labelled lines win.
    let offset = 0;
    for (const line of text.split('\n')) {
      const m = LABEL_LINE.exec(line);
      if (m && !isHeaderLine(line)) {
        let kind = labelKind(m[1]);
        // "From:" / "To:" are usually email headers (a person), so only take
        // them as places when the value actually looks like one.
        if (/^\s*(from|to|cc)\s*$/i.test(m[1]) &&
            !(new RegExp(LOC_SRC).test(m[2]) || /\b\d{5}\b/.test(m[2]))) {
          kind = null;
        }
        const valueStart = offset + line.lastIndexOf(m[2]);
        if (kind === 'pickup' && !result.pickup) {
          const v = cleanLocValue(m[2], now);
          if (v) result.pickup = { value: v };
        } else if (kind === 'delivery' && !result.delivery) {
          const v = cleanLocValue(m[2], now);
          if (v) result.delivery = { value: v };
        } else if (kind === 'weight' && !result.weight) {
          if (UNKNOWN_WEIGHT.test(m[2])) weightUnknown = true;
          const w = pickWeight(findWeights(m[2]));
          if (w) result.weight = { value: w.value, lbs: w.lbs };
          else {
            const b = bareWeight(m[2]);
            if (b) result.weight = b;
          }
        } else if ((kind === 'pickupDate' || kind === 'date') && !labelledPickupDate) {
          const d = findDates(m[2], now)[0];
          if (d) labelledPickupDate = { ...d, start: valueStart + d.start, end: valueStart + d.end };
        }
      }
      offset += line.length + 1;
    }

    // 2. Locations in running text.
    if (!result.pickup || !result.delivery) {
      const locs = findLocations(text).filter((l) => !isHeaderLine(text.slice(lineBounds(text, l.start).start, lineBounds(text, l.start).end)));
      // "Dallas, TX to Atlanta, GA" / "Dallas TX -> Atlanta GA"
      for (let i = 0; i + 1 < locs.length && !result.pickup && !result.delivery; i++) {
        if (CONNECTOR.test(text.slice(locs[i].end, locs[i + 1].start))) {
          result.pickup = { value: locs[i].value };
          result.delivery = { value: locs[i + 1].value };
        }
      }
      for (const l of locs) {
        const kind = classify(text, l.start, PICK_LOC_KW, DROP_LOC_KW, 40);
        if (kind === 'pickup' && !result.pickup && (!result.delivery || result.delivery.value !== l.value)) {
          result.pickup = { value: l.value };
        } else if (kind === 'delivery' && !result.delivery && (!result.pickup || result.pickup.value !== l.value)) {
          result.delivery = { value: l.value };
        }
      }

      // 2b. An all-lower-case lane, only when nothing else was found.
      if (!result.pickup && !result.delivery) {
        const lane = findLowerCaseLane(text);
        if (lane) {
          result.pickup = { value: lane[0] };
          result.delivery = { value: lane[1] };
        }
      }

      // 2c. A bare ZIP code tied to pickup or delivery wording.
      if (!result.pickup || !result.delivery) {
        const inLoc = (z) => locs.some((l) => z.start < l.end && z.end > l.start);
        for (const z of findZips(text)) {
          const b = lineBounds(text, z.start);
          if (inLoc(z) || isHeaderLine(text.slice(b.start, b.end))) continue;
          const kind = classify(text, z.start, PICK_LOC_KW, DROP_LOC_KW, 20);
          if (kind === 'pickup' && !result.pickup) result.pickup = { value: z.value };
          else if (kind === 'delivery' && !result.delivery) result.delivery = { value: z.value };
        }
      }
    }

    // 3. Weight in running text (not when a labelled weight says it isn't known yet).
    if (!result.weight && !weightUnknown) {
      const w = pickWeight(findWeights(text));
      if (w) result.weight = { value: w.value, lbs: w.lbs };
    }

    // 4. Pickup date: a labelled one, else the first date tied to pickup,
    //    else the first date not tied to delivery.
    let chosen = labelledPickupDate;
    if (!chosen) {
      const dates = findDates(text, now).filter((d) => {
        const b = lineBounds(text, d.start);
        return !isHeaderLine(text.slice(b.start, b.end));
      });
      const tagged = dates.map((d) => ({ d, kind: classify(text, d.start, PICK_DATE_KW, DROP_DATE_KW, 60) }));
      const hit = tagged.find((t) => t.kind === 'pickup') || tagged.find((t) => t.kind === 'none');
      chosen = hit ? hit.d : null;
    }
    if (chosen) {
      if (chosen.kind === 'asap') {
        result.pickupDate = { value: 'ASAP (no date given)', iso: null, said: chosen.said };
      } else {
        const until = windowEnd(text, chosen, now);
        if (until) {
          // "pickup 12/9-12/10": show the whole window in the email's own words.
          result.pickupDate = {
            value: prettyDate(chosen.date) + ' to ' + prettyDate(until.date),
            iso: iso(chosen.date),
            isoEnd: iso(until.date),
            said: text.slice(chosen.start, until.end),
          };
        } else {
          result.pickupDate = { value: prettyDate(chosen.date), iso: iso(chosen.date), said: chosen.said };
        }
      }
    }

    return result;
  }

  // ---------- Phone requests (the "Shipper phoned?" form) ----------
  // Checks what the broker typed. Nothing is guessed: an empty optional field
  // stays empty and shows as Missing in the queue. Nothing is sent anywhere.

  const ZIP_ONLY = /^\d{5}(?:-\d{4})?$/;
  const TRAILERS = ['Dry van', 'Reefer', 'Flatbed', 'Step deck', 'Other'];

  const MAX_DAYS_AHEAD = 365;

  function zipError(raw, which) {
    const zip = String(raw == null ? '' : raw).trim();
    if (!zip) return 'Enter the ' + which + ' ZIP code: 5 digits, like 43215.';
    if (!ZIP_ONLY.test(zip)) return 'A ZIP code is 5 digits, like 43215. "' + zip + '" is not.';
    if (zip.slice(0, 5) === '00000') return '00000 is not a real ZIP code. Check the ' + which + ' ZIP.';
    return null;
  }

  // The earliest and latest pickup dates the form accepts, as YYYY-MM-DD.
  // The page also uses these for the date picker's range.
  function phoneDateRange(now) {
    const today = startOfDay(now || new Date());
    return { min: iso(today), max: iso(addDays(today, MAX_DAYS_AHEAD)) };
  }

  // input: { pickupZip, deliveryZip, pickupDate (YYYY-MM-DD or ''), trailer,
  //          pickupDateIncomplete (true when the broker half-typed a date) }
  function checkPhoneRequest(input, now) {
    input = input || {};
    const today = startOfDay(now || new Date());
    const errors = {};
    const pickupErr = zipError(input.pickupZip, 'pickup');
    const deliveryErr = zipError(input.deliveryZip, 'delivery');
    if (pickupErr) errors.pickupZip = pickupErr;
    if (deliveryErr) errors.deliveryZip = deliveryErr;

    // Same ZIP twice is almost always a typing slip, so ask instead of accepting it.
    if (!pickupErr && !deliveryErr) {
      const a = String(input.pickupZip).trim().slice(0, 5);
      const b = String(input.deliveryZip).trim().slice(0, 5);
      if (a === b) errors.deliveryZip = 'Pickup and delivery are both ' + a + '. Check the ZIP codes.';
    }

    let date = null;
    const rawDate = String(input.pickupDate == null ? '' : input.pickupDate).trim();
    if (input.pickupDateIncomplete) {
      // The browser reports a half-typed date as empty; never save it as Missing.
      errors.pickupDate = 'That date is not complete. Finish it, or clear it if the date is not known.';
    } else if (rawDate) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate);
      date = m ? makeDate(+m[1], +m[2] - 1, +m[3]) : null;
      if (!date) {
        errors.pickupDate = 'Pick the pickup date from the calendar, or leave it empty.';
      } else if (date < today) {
        errors.pickupDate = 'That pickup date (' + prettyDate(date) + ') has already passed. Choose today or later, or leave it empty.';
      } else if (date > addDays(today, MAX_DAYS_AHEAD)) {
        errors.pickupDate = 'That pickup date (' + prettyDate(date) + ') is more than a year away. Check the year.';
      }
    }

    const trailer = String(input.trailer || '').trim();
    if (trailer && TRAILERS.indexOf(trailer) === -1) errors.trailer = 'Choose a trailer type from the list.';

    if (Object.keys(errors).length) return { ok: false, errors };
    return {
      ok: true,
      errors: {},
      request: {
        pickup: 'ZIP ' + String(input.pickupZip).trim(),
        delivery: 'ZIP ' + String(input.deliveryZip).trim(),
        pickupDate: date ? prettyDate(date) : null,
        pickupDateIso: date ? iso(date) : null,
        trailer: trailer || null,
      },
    };
  }

  return { parseEmail, checkPhoneRequest, phoneDateRange, TRAILERS, _internals: { findDates, findWeights, findLocations } };
});
