// MC Calculator maths engine — a JavaScript port of the Mac app's Swift engine
// (Sources/TallyCore: Lexer, Parser, Ops, Units, Currency, DateTime, Formatter, Engine).
// Keep the two in step: tests/check.js runs the same checks as the Mac app's `tally-check`.
(function (root) {
  'use strict';

  // ---------- dimensions and units ----------
  const D = (mass = 0, length = 0, time = 0, energy = 0, money = 0) => ({ mass, length, time, energy, money });
  const NONE = D(), MASS = D(1), LENGTH = D(0, 1), TIME = D(0, 0, 1), ENERGY = D(0, 0, 0, 1), MONEY = D(0, 0, 0, 0, 1), VOLUME = D(0, 3);
  const dEq = (a, b) => a.mass === b.mass && a.length === b.length && a.time === b.time && a.energy === b.energy && a.money === b.money;
  const dMul = (a, b) => D(a.mass + b.mass, a.length + b.length, a.time + b.time, a.energy + b.energy, a.money + b.money);
  const dPow = (a, n) => D(a.mass * n, a.length * n, a.time * n, a.energy * n, a.money * n);
  const dDiv = (a, b) => dMul(a, dPow(b, -1));
  const dIsNone = (a) => dEq(a, NONE);

  const U = (id, dims, factor, singular, plural, currency) => ({ id, dims, factor, singular, plural: plural || singular, currency: currency || null });
  const isCalendar = (u) => u.id === 'month' || u.id === 'year';

  const minute = U('min', TIME, 60, 'min');
  const hour = U('h', TIME, 3600, 'h');
  const day = U('day', TIME, 86400, 'day', 'days');
  const week = U('week', TIME, 604800, 'week', 'weeks');
  const fortnight = U('fortnight', TIME, 1209600, 'fortnight', 'fortnights');
  const month = U('month', TIME, 86400 * 365.25 / 12, 'month', 'months');
  const year = U('year', TIME, 86400 * 365.25, 'year', 'years');
  // Pay maths uses the payroll year: 52 weeks, and a month is 52/12 weeks.
  const payMonth = U('paymonth', TIME, 604800 * 52 / 12, 'month', 'months');
  const payYear = U('payyear', TIME, 604800 * 52, 'year', 'years');
  const payroll = (u) => (u.id === 'month' ? payMonth : u.id === 'year' ? payYear : u);

  const ALL_UNITS = [
    [U('s', TIME, 1, 's'), ['s', 'sec', 'secs', 'second', 'seconds']],
    [minute, ['min', 'mins', 'minute', 'minutes']],
    [hour, ['h', 'hr', 'hrs', 'hour', 'hours']],
    [day, ['d', 'day', 'days']],
    [week, ['wk', 'wks', 'week', 'weeks']],
    [fortnight, ['fortnight', 'fortnights']],
    [month, ['mo', 'month', 'months']],
    [year, ['yr', 'yrs', 'year', 'years']],
    [U('mg', MASS, 1e-6, 'mg'), ['mg']],
    [U('g', MASS, 0.001, 'g'), ['g', 'gram', 'grams']],
    [U('kg', MASS, 1, 'kg'), ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms']],
    [U('lb', MASS, 0.45359237, 'lb'), ['lb', 'lbs', 'pound', 'pounds']],
    [U('oz', MASS, 0.028349523, 'oz'), ['oz', 'ounce', 'ounces']],
    [U('stone', MASS, 6.35029318, 'stone'), ['stone']],
    [U('mm', LENGTH, 0.001, 'mm'), ['mm']],
    [U('cm', LENGTH, 0.01, 'cm'), ['cm']],
    [U('m', LENGTH, 1, 'm'), ['m', 'metre', 'metres', 'meter', 'meters']],
    [U('km', LENGTH, 1000, 'km'), ['km', 'kms', 'kilometre', 'kilometres', 'kilometer', 'kilometers']],
    [U('inch', LENGTH, 0.0254, 'in'), ['inch', 'inches']],
    [U('ft', LENGTH, 0.3048, 'ft'), ['ft', 'foot', 'feet']],
    [U('mi', LENGTH, 1609.344, 'mi'), ['mi', 'mile', 'miles']],
    [U('ml', VOLUME, 1e-6, 'ml'), ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters']],
    [U('L', VOLUME, 0.001, 'L'), ['l', 'litre', 'litres', 'liter', 'liters']],
    [U('glass', VOLUME, 0.00025, 'glass', 'glasses'), ['glass', 'glasses']],
    [U('cup', VOLUME, 0.00025, 'cup', 'cups'), ['cup', 'cups']],
    [U('kcal', ENERGY, 1, 'kcal'), ['kcal', 'kcals', 'cal', 'cals', 'calorie', 'calories']],
    [U('kJ', ENERGY, 1 / 4.184, 'kJ'), ['kj', 'kilojoule', 'kilojoules']],
    [U('AUD', MONEY, 1, 'AUD', null, 'AUD'), ['aud', 'dollar', 'dollars', 'bucks']],
    [U('USD', MONEY, 1, 'USD', null, 'USD'), ['usd']],
    [U('NZD', MONEY, 1, 'NZD', null, 'NZD'), ['nzd']],
    [U('CNY', MONEY, 1, 'CNY', null, 'CNY'), ['cny', 'rmb', 'yuan']],
    [U('EUR', MONEY, 1, 'EUR', null, 'EUR'), ['eur', 'euro', 'euros']],
    [U('GBP', MONEY, 1, 'GBP', null, 'GBP'), ['gbp']],
  ];
  const BY_ALIAS = new Map();
  for (const [u, aliases] of ALL_UNITS) for (const a of aliases) BY_ALIAS.set(a, u);
  const lookup = (w) => BY_ALIAS.get(w) || null;
  const currencyUnit = (code) => BY_ALIAS.get(code.toLowerCase());
  const AUD = currencyUnit('AUD');

  // ---------- rates ("units of currency per 1 AUD") ----------
  const BUILT_IN_RATES = { rates: { AUD: 1, USD: 0.66, NZD: 1.12, CNY: 4.70, EUR: 0.57, GBP: 0.50 }, date: 'estimate', source: 'built-in' };
  const RATE_CODES = ['AUD', 'USD', 'NZD', 'CNY', 'EUR', 'GBP'];
  function rateFactor(rates, unit) {            // AUD per 1 unit (1 for non-money units)
    if (!unit.currency) return unit.factor;
    const r = rates.rates[unit.currency];
    return r > 0 ? 1 / r : 1;
  }

  // ---------- display units ----------
  const DU = (unit) => ({ parts: [{ unit, exp: 1 }] });
  const duDims = (du) => du.parts.reduce((acc, p) => dMul(acc, dPow(p.unit.dims, p.exp)), NONE);
  const duFactor = (du, rates) => du.parts.reduce((acc, p) => acc * Math.pow(rateFactor(rates, p.unit), p.exp), 1);
  function duMul(a, b, sign = 1) {              // combine, cancelling identical units
    const out = a.parts.map((p) => ({ unit: p.unit, exp: p.exp }));
    for (const p of b.parts) {
      const i = out.findIndex((o) => o.unit === p.unit);
      if (i >= 0) out[i].exp += p.exp * sign; else out.push({ unit: p.unit, exp: p.exp * sign });
    }
    return { parts: out.filter((p) => p.exp !== 0) };
  }

  // ---------- values ----------
  const Q = (v, dims = NONE, unit = null, isPercent = false) => ({ v, dims, unit, isPercent });
  const plain = (v) => Q(v);
  const qOf = (amount, u, rates) => Q(amount * rateFactor(rates, u), u.dims, DU(u));
  const isPlain = (q) => dIsNone(q.dims) && !q.isPercent;
  const cloneQ = (q) => ({ v: q.v, dims: q.dims, unit: q.unit, isPercent: q.isPercent });
  const vQty = (q) => ({ t: 'qty', q });
  const vDate = (d) => ({ t: 'date', d });
  const vClock = (c) => ({ t: 'clock', c });
  const vText = (s, q) => ({ t: 'text', s, q: q || null });
  const quantityOf = (v) => (v.t === 'qty' ? v.q : v.t === 'text' ? v.q : null);
  function mkClock(minutes, zone = null, zoneName = null) {     // zone: IANA id, or null for the device's own
    let m = minutes % 1440;
    if (m < 0) m += 1440;
    return { minutes: m, zone, zoneName };
  }
  class EvalError extends Error {}
  const fail = (msg) => { throw new EvalError(msg); };

  // ---------- dates and time zones ----------
  const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  // Sunday = 1 … Saturday = 7
  const WEEKDAYS = { sun: 1, sunday: 1, mon: 2, monday: 2, tue: 3, tues: 3, tuesday: 3, wed: 4, wednesday: 4, thu: 5, thur: 5, thurs: 5, thursday: 5,
    fri: 6, friday: 6, sat: 7, saturday: 7 };
  const ZONES = {
    brisbane: ['Australia/Brisbane', 'Brisbane'], bne: ['Australia/Brisbane', 'Brisbane'], qld: ['Australia/Brisbane', 'Brisbane'], goldcoast: ['Australia/Brisbane', 'Brisbane'],
    sydney: ['Australia/Sydney', 'Sydney'], syd: ['Australia/Sydney', 'Sydney'], nsw: ['Australia/Sydney', 'Sydney'], canberra: ['Australia/Sydney', 'Canberra'],
    melbourne: ['Australia/Melbourne', 'Melbourne'], melb: ['Australia/Melbourne', 'Melbourne'],
    adelaide: ['Australia/Adelaide', 'Adelaide'], perth: ['Australia/Perth', 'Perth'], darwin: ['Australia/Darwin', 'Darwin'], hobart: ['Australia/Hobart', 'Hobart'],
    auckland: ['Pacific/Auckland', 'Auckland'], wellington: ['Pacific/Auckland', 'Wellington'], nz: ['Pacific/Auckland', 'NZ'], akl: ['Pacific/Auckland', 'Auckland'],
    london: ['Europe/London', 'London'], uk: ['Europe/London', 'London'], paris: ['Europe/Paris', 'Paris'], berlin: ['Europe/Berlin', 'Berlin'],
    newyork: ['America/New_York', 'New York'], nyc: ['America/New_York', 'New York'], la: ['America/Los_Angeles', 'LA'], losangeles: ['America/Los_Angeles', 'LA'],
    tokyo: ['Asia/Tokyo', 'Tokyo'], japan: ['Asia/Tokyo', 'Tokyo'], shanghai: ['Asia/Shanghai', 'Shanghai'], china: ['Asia/Shanghai', 'China'],
    beijing: ['Asia/Shanghai', 'Beijing'], shenzhen: ['Asia/Shanghai', 'Shenzhen'], hongkong: ['Asia/Hong_Kong', 'Hong Kong'], singapore: ['Asia/Singapore', 'Singapore'],
    bali: ['Asia/Makassar', 'Bali'], dubai: ['Asia/Dubai', 'Dubai'], utc: ['UTC', 'UTC'], gmt: ['GMT', 'GMT'],
  };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function zoneFor(word) {                      // → [zone id or null, display name] or null
    if (word === 'local' || word === 'here') return [null, 'here'];
    return has(ZONES, word) ? ZONES[word] : null;
  }
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  function addMonths(d, n) {                    // like Calendar.date(byAdding: .month): clamps to the month's last day
    const y = d.getFullYear(), m = d.getMonth() + n, last = new Date(y, m + 1, 0).getDate();
    return new Date(y, m, Math.min(d.getDate(), last), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  }
  const dayNumber = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
  function makeDate(dayOfMonth, monthNo, yearNo, now, preferFuture) {
    const thisYear = now.getFullYear();
    let d = new Date(yearNo == null ? thisYear : yearNo, monthNo - 1, dayOfMonth);
    if (isNaN(d)) return null;
    if (yearNo == null && preferFuture && d < startOfDay(now)) d = new Date(thisYear + 1, monthNo - 1, dayOfMonth);
    return d;
  }
  /// next = strictly after today; last = strictly before; plain = today or later.
  function weekdayDate(wd, mode, now) {
    const today = startOfDay(now), cur = today.getDay() + 1;
    let diff = (wd - cur + 7) % 7;
    if (mode === 'next') { if (diff === 0) diff = 7; }
    else if (mode === 'last') diff = diff === 0 ? -7 : diff - 7;
    return addDays(today, diff);
  }
  /// The Saturday-to-Friday week that holds a date.
  function satFriWeek(d) {
    const dayStart = startOfDay(d), back = (dayStart.getDay() + 1) % 7;   // days since Saturday
    const sat = addDays(dayStart, -back);
    return [sat, addDays(sat, 6)];
  }
  function zoneParts(instant, tz) {             // wall-clock parts of an instant in a zone
    if (tz == null) return { y: instant.getFullYear(), mo: instant.getMonth() + 1, d: instant.getDate(), h: instant.getHours(), mi: instant.getMinutes() };
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    const p = {};
    for (const x of f.formatToParts(instant)) p[x.type] = x.value;
    return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
  }
  function instantFor(y, mo, d, h, mi, tz) {    // the instant a wall-clock time happens in a zone
    if (tz == null) return new Date(y, mo - 1, d, h, mi);
    const wanted = Date.UTC(y, mo - 1, d, h, mi);
    let guess = wanted;
    for (let k = 0; k < 2; k++) {
      const p = zoneParts(new Date(guess), tz);
      guess += wanted - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    }
    return new Date(guess);
  }
  function minutesNow(now, tz = null) { const p = zoneParts(now, tz); return p.h * 60 + p.mi; }
  /// Re-express a clock time in another zone (using today's date for daylight saving).
  function convertClock(clock, tz, name, now) {
    const today = zoneParts(now, clock.zone);
    const instant = instantFor(today.y, today.mo, today.d, Math.trunc(clock.minutes / 60), Math.trunc(clock.minutes) % 60, clock.zone);
    return mkClock(minutesNow(instant, tz), tz, name);
  }

  // ---------- formatting ----------
  function fmtNumber(x, maxDecimals = 4, minDecimals = 0) {
    if (Number.isNaN(x)) return 'Not a number';
    if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
    if (Math.abs(x) >= 1e15 || (Math.abs(x) < 1e-6 && x !== 0)) {
      let [mant, exp] = x.toExponential(3).split('e');
      if (mant.includes('.')) mant = mant.replace(/0+$/, '').replace(/\.$/, '');
      const sign = exp[0] === '-' ? '-' : '';
      return mant + 'e' + sign + exp.replace(/^[+-]/, '').padStart(2, '0');
    }
    let s = x.toLocaleString('en-AU', { minimumFractionDigits: minDecimals, maximumFractionDigits: maxDecimals, useGrouping: true });
    if (s === '-0') s = '0';
    return s.replace(/-/g, '−');
  }
  function currencySymbol(code) {
    switch (code) {
      case 'AUD': return ['$', ''];
      case 'USD': return ['US$', ''];
      case 'NZD': return ['NZ$', ''];
      case 'CNY': return ['¥', ''];
      case 'EUR': return ['€', ''];
      case 'GBP': return ['£', ''];
      default: return ['', ' ' + code];
    }
  }
  function fmtMoney(amount, code) {
    const [p, s] = currencySymbol(code);
    return (amount < 0 ? '−' : '') + p + fmtNumber(Math.abs(amount), 2, 2) + s;
  }
  const unitName = (u, amount) => (Math.abs(amount) === 1 ? u.singular : u.plural);
  function baseUnitText(d) {
    const parts = [];
    const add = (sym, e) => { if (e !== 0) parts.push(e === 1 ? sym : sym + '^' + e); };
    add('AUD', d.money); add('kg', d.mass); add('m', d.length); add('kcal', d.energy); add('s', d.time);
    return parts.join('·');
  }
  function fmtQuantity(q, rates) {
    if (q.isPercent) return fmtNumber(q.v * 100, 2) + '%';
    const unit = q.unit;
    if (!unit || !dEq(duDims(unit), q.dims)) {
      if (dIsNone(q.dims)) return fmtNumber(q.v);
      return fmtNumber(q.v) + ' ' + baseUnitText(q.dims);
    }
    const amount = q.v / duFactor(unit, rates);
    const pos = unit.parts.filter((p) => p.exp > 0), neg = unit.parts.filter((p) => p.exp < 0);

    // Durations shown in hours: decimal when neat, else "8 h 20 min".
    if (unit.parts.length === 1 && unit.parts[0].exp === 1 && unit.parts[0].unit.id === 'h') {
      const hours = q.v / 3600, hundredths = Math.round(hours * 100);
      if (Math.abs(hours * 100 - hundredths) < 1e-6) return fmtNumber(hours, 2) + ' h';
      const totalMin = Math.round(q.v / 60), sign = totalMin < 0 ? '−' : '';
      return sign + Math.trunc(Math.abs(totalMin) / 60) + ' h ' + (Math.abs(totalMin) % 60) + ' min';
    }

    let text;
    if (pos.length === 1 && pos[0].exp === 1 && pos[0].unit.currency) {
      text = fmtMoney(amount, pos[0].unit.currency);
    } else if (pos.length === 0) {
      text = fmtNumber(amount);
    } else {
      const decimals = pos.some((p) => dEq(p.unit.dims, ENERGY)) ? 0 : (pos[0].unit.id === 'day' ? 1 : 2);
      text = fmtNumber(amount, decimals);
      const names = pos.map((p) => {
        const n = (pos.length === 1 && neg.length === 0) ? unitName(p.unit, amount) : p.unit.singular;
        return p.exp === 1 ? n : n + '^' + p.exp;
      });
      text += ' ' + names.join('·');
    }
    for (const n of neg) text += ' per ' + (n.exp === -1 ? n.unit.singular : n.unit.singular + '^' + (-n.exp));
    return text;
  }
  const DATE_FMT = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  function dateParts(d) { const p = {}; for (const x of DATE_FMT.formatToParts(d)) p[x.type] = x.value; return p; }
  const fmtDate = (d) => { const p = dateParts(d); return `${p.weekday} ${p.day} ${p.month} ${p.year}`; };
  const fmtShortDate = (d) => { const p = dateParts(d); return `${p.weekday} ${p.day} ${p.month}`; };
  function fmtClock(c) {
    const total = Math.round(c.minutes) % 1440, h24 = Math.trunc(total / 60), m = total % 60;
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    let s = `${h12}:${String(m).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`;
    if (c.zoneName) s += ' ' + c.zoneName;
    return s;
  }
  function fmtValue(v, rates) {
    switch (v.t) {
      case 'qty': return fmtQuantity(v.q, rates);
      case 'date': return fmtDate(v.d);
      case 'clock': return fmtClock(v.c);
      default: return v.s;
    }
  }

  // ---------- lexer ----------
  // tokens: {k:'num',n} {k:'clock',m} {k:'date',d,m,y} {k:'word',w} {k:'sym',s}
  const isDigit = (ch) => ch != null && ch >= '0' && ch <= '9';
  const isLetter = (ch) => ch != null && (ch === '_' || /\p{L}/u.test(ch));
  const isSpace = (ch) => /\s/.test(ch);
  function tokenize(text) {
    const c = Array.from(text);
    let i = 0;
    const out = [];
    const peek = (k = 0) => (i + k < c.length ? c[i + k] : null);
    /// Reads "am"/"pm" at i (optionally after spaces). Returns 0 = none, 1 = am, 2 = pm.
    const readMeridiem = () => {
      let j = i;
      while (j < c.length && c[j] === ' ') j++;
      if (!(j + 1 < c.length)) return 0;
      const two = (c[j] + c[j + 1]).toLowerCase();
      if (two !== 'am' && two !== 'pm') return 0;
      if (j + 2 < c.length && /\p{L}/u.test(c[j + 2])) return 0;
      i = j + 2;
      return two === 'am' ? 1 : 2;
    };
    const readInt = () => {
      let s = '';
      while (isDigit(peek())) { s += c[i]; i++; }
      return s === '' ? null : parseInt(s, 10);
    };

    while (i < c.length) {
      const ch = c[i];
      if (isSpace(ch)) { i++; continue; }

      if (isDigit(ch) || (ch === '.' && isDigit(peek(1)))) {
        const start = i;
        let s = '';
        while (i < c.length) {
          if (isDigit(c[i])) { s += c[i]; i++; continue; }
          // thousands comma: exactly three digits follow
          if (c[i] === ',' && isDigit(peek(1)) && isDigit(peek(2)) && isDigit(peek(3)) && !isDigit(peek(4))) { i++; continue; }
          break;
        }
        // clock "7:30"
        if (peek() === ':' && isDigit(peek(1)) && isDigit(peek(2)) && !s.includes('.')) {
          i++;
          const mm = parseInt(c[i] + c[i + 1], 10);
          i += 2;
          let h = parseInt(s, 10) || 0;
          const mer = readMeridiem();
          if (mer === 1 && h === 12) h = 0;
          if (mer === 2 && h < 12) h += 12;
          out.push({ k: 'clock', m: h * 60 + mm });
          continue;
        }
        // date "25/12/2026"
        if (peek() === '/' && isDigit(peek(1)) && !s.includes('.')) {
          const save = i;
          i++;
          const m = readInt();
          if (m != null && peek() === '/' && isDigit(peek(1))) {
            i++;
            let y = readInt();
            const d = parseInt(s, 10);
            if (y != null && !Number.isNaN(d) && d >= 1 && d <= 31 && m >= 1 && m <= 12) {
              if (y < 100) y += 2000;
              out.push({ k: 'date', d, m, y });
              continue;
            }
          }
          i = save;
        }
        if (peek() === '.' && isDigit(peek(1))) {
          s += '.'; i++;
          while (isDigit(peek())) { s += c[i]; i++; }
        }
        let value = Number(s);
        if (s === '' || Number.isNaN(value)) { i = start + 1; continue; }
        // "4pm", "4 pm"
        const mer = readMeridiem();
        if (mer !== 0) {
          let h = Math.trunc(value);
          if (mer === 1 && h === 12) h = 0;
          if (mer === 2 && h < 12) h += 12;
          out.push({ k: 'clock', m: h * 60 });
          continue;
        }
        // "80k"
        if ((peek() === 'k' || peek() === 'K') && !isLetter(peek(1))) { value *= 1000; i++; }
        out.push({ k: 'num', n: value });
        continue;
      }

      if (isLetter(ch)) {
        let s = '';
        while (i < c.length && (isLetter(c[i]) || isDigit(c[i]))) { s += c[i]; i++; }
        out.push({ k: 'word', w: s.toLowerCase() });
        continue;
      }

      i++;
      switch (ch) {
        case '+': out.push({ k: 'sym', s: '+' }); break;
        case '-': case '−': case '–': out.push({ k: 'sym', s: '-' }); break;
        case '*': case '×': case '·':
          if (ch === '*' && peek() === '*') { i++; out.push({ k: 'sym', s: '^' }); } else out.push({ k: 'sym', s: '*' });
          break;
        case '/': case '÷': out.push({ k: 'sym', s: '/' }); break;
        case '^': out.push({ k: 'sym', s: '^' }); break;
        case '(': case '[': out.push({ k: 'sym', s: '(' }); break;
        case ')': case ']': out.push({ k: 'sym', s: ')' }); break;
        case '%': case '=': case '$': case '€': case '£': case '¥': out.push({ k: 'sym', s: ch }); break;
        default: break;   // ignore anything else
      }
    }
    return out;
  }

  // ---------- operations ----------
  const Ops = {
    negate(v) {
      if (v.t !== 'qty') fail("Can't negate");
      const q = cloneQ(v.q); q.v = -q.v;
      return vQty(q);
    },
    add(a, b, sign, ctx) {
      if (a.t === 'qty' && b.t === 'qty') {
        const x = cloneQ(a.q), y = b.q;
        // "150 + 10%" → 165
        if (y.isPercent && !x.isPercent) { x.v *= 1 + sign * y.v; return vQty(x); }
        if (!dEq(x.dims, y.dims) || x.isPercent !== y.isPercent) fail("Can't mix units");
        const unit = x.unit || y.unit;
        x.v += sign * y.v;
        x.unit = unit;
        return vQty(x);
      }
      if (a.t === 'text' && a.q) return Ops.add(vQty(a.q), b, sign, ctx);
      if (b.t === 'text' && b.q) return Ops.add(a, vQty(b.q), sign, ctx);
      if (a.t === 'date' && b.t === 'qty' && dEq(b.q.dims, TIME)) return vDate(Ops.shift(a.d, b.q, sign));
      if (a.t === 'qty' && b.t === 'date' && dEq(a.q.dims, TIME) && sign > 0) return vDate(Ops.shift(b.d, a.q, 1));
      if (a.t === 'date' && b.t === 'date' && sign < 0) return vQty(Q(daysBetween(b.d, a.d) * 86400, TIME, DU(day)));
      if (a.t === 'clock' && b.t === 'qty' && dEq(b.q.dims, TIME)) return vClock(mkClock(a.c.minutes + sign * b.q.v / 60, a.c.zone, a.c.zoneName));
      if (a.t === 'clock' && b.t === 'clock' && sign < 0) return Ops.span(b, a, ctx);
      return fail("Can't add these");
    },
    /// Months and years move by calendar; everything else by exact time.
    shift(d, q, sign) {
      const u = q.unit;
      if (u && u.parts.length === 1 && isCalendar(u.parts[0].unit)) {
        const amount = q.v / u.parts[0].unit.factor;
        if (amount === Math.round(amount)) {
          const n = Math.trunc(sign * amount);
          return u.parts[0].unit.id === 'month' ? addMonths(d, n) : addMonths(d, n * 12);
        }
      }
      const days = sign * q.v / 86400;
      if (days === Math.round(days)) return addDays(d, days);
      return new Date(d.getTime() + sign * q.v * 1000);
    },
    /// Length of time between two clocks (overnight wraps) or two dates.
    span(a, b) {
      if (a.t === 'clock' && b.t === 'clock') {
        let mins = b.c.minutes - a.c.minutes;
        if (mins < 0) mins += 1440;
        return vQty(Q(mins * 60, TIME, DU(hour)));
      }
      if (a.t === 'date' && b.t === 'date') return vQty(Q(daysBetween(a.d, b.d) * 86400, TIME, DU(day)));
      return fail('to needs two times or two dates');
    },
    mul(a, b, divide, ctx) {
      const x = quantityOf(a), y0 = quantityOf(b);
      if (!x || !y0) fail("Can't multiply these");
      let y = y0;
      if (divide && y.v === 0) fail('Divide by zero');

      // A percent times something is just a scale: "$80 * 20%" → $16
      if ((y.isPercent || x.isPercent) && !(x.isPercent && y.isPercent)) {
        const base = cloneQ(y.isPercent ? x : y);
        const pct = y.isPercent ? y.v : x.v;
        base.v = divide ? (y.isPercent ? base.v / pct : pct / base.v) : base.v * pct;
        if (divide && x.isPercent) base.isPercent = true;
        return vQty(base);
      }

      // "$85,000 per year": money over a month or year uses the payroll year
      const yu = y.unit;
      if (divide && x.dims.money !== 0 && yu && yu.parts.length === 1 && yu.parts[0].exp === 1 && isCalendar(yu.parts[0].unit)) {
        const amount = y.v / yu.parts[0].unit.factor, pay = payroll(yu.parts[0].unit);
        y = Q(amount * pay.factor, y.dims, DU(pay));
      }
      const dims = divide ? dDiv(x.dims, y.dims) : dMul(x.dims, y.dims);
      const q = Q(divide ? x.v / y.v : x.v * y.v, dims);
      q.unit = Ops.combineUnits(x.unit, y.unit, divide, dims);
      return vQty(q);
    },
    combineUnits(a, b, divide, dims) {
      if (dIsNone(dims)) return null;
      const left = a || { parts: [] };
      const combined = b ? duMul(left, b, divide ? -1 : 1) : left;
      if (combined.parts.length === 0) return null;
      if (dEq(duDims(combined), dims) && combined.parts.length <= 2) return combined;
      // Pick one unit from the inputs that matches the answer, else let the formatter use base units.
      const candidates = (a ? a.parts : []).concat(b ? b.parts : []);
      const u = candidates.find((p) => dEq(p.unit.dims, dims));
      if (u) return DU(u.unit);
      return dEq(duDims(combined), dims) ? combined : null;
    },
    sum(items, ctx) {
      let total = null;
      for (const item of items) {
        const q = quantityOf(item);
        if (!q) continue;
        if (!total) { total = vQty(q); continue; }
        try { total = Ops.add(total, vQty(q), 1, ctx); } catch (e) { if (!(e instanceof EvalError)) throw e; }
      }
      return total || vQty(plain(0));
    },
    convert(v, target, ctx) {
      const q0 = quantityOf(v);
      if (!q0) fail('Nothing to convert');
      const q = cloneQ(q0), td = duDims(target);
      if (dEq(q.dims, td)) { q.unit = target; q.isPercent = false; return vQty(q); }

      // "$1,642 per week in month" → per month
      if (dEq(td, TIME) && q.dims.time === -1 && target.parts.length === 1) {
        const tgt = q.dims.money !== 0 ? DU(payroll(target.parts[0].unit)) : target;
        let top = (q.unit ? q.unit.parts : []).filter((p) => p.exp > 0);
        if (top.length === 0 || !dEq(duDims({ parts: top }), dMul(q.dims, TIME))) top = [];
        const unit = duMul({ parts: top }, tgt, -1);
        if (dEq(duDims(unit), q.dims)) { q.unit = unit; return vQty(q); }
      }
      // body weight ↔ energy, 7,700 kcal per kg ("0.5 kg per week in kcal per day")
      const kcalPerKg = 7700;
      if (q.dims.mass === 1 && q.dims.energy === 0) {
        const d = Object.assign({}, q.dims, { mass: 0, energy: 1 });
        if (dEq(d, td)) { q.v *= kcalPerKg; q.dims = d; q.unit = target; return vQty(q); }
      }
      if (q.dims.energy === 1 && q.dims.mass === 0) {
        const d = Object.assign({}, q.dims, { energy: 0, mass: 1 });
        if (dEq(d, td)) { q.v /= kcalPerKg; q.dims = d; q.unit = target; return vQty(q); }
      }
      return fail("Can't convert");
    },
  };

  // ---------- parser (recursive descent; evaluates as it reads) ----------
  const MACRO_KCAL = { protein: 4, carb: 4, carbs: 4, carbohydrate: 4, carbohydrates: 4, fat: 9, fats: 9, alcohol: 7 };

  class Parser {
    constructor(tokens, ctx) { this.t = tokens; this.i = 0; this.ctx = ctx; }
    peek(k = 0) { return this.i + k < this.t.length ? this.t[this.i + k] : null; }
    word(k = 0) { const tok = this.peek(k); return tok && tok.k === 'word' ? tok.w : null; }
    isSym(s, k = 0) { const tok = this.peek(k); return !!tok && tok.k === 'sym' && tok.s === s; }
    isWord(w, k = 0) { return this.word(k) === w; }
    next() { const tok = this.peek(); this.i++; return tok; }
    get atEnd() { return this.i >= this.t.length; }
    get rates() { return this.ctx.rates; }
    isUnitWord(k = 0) { const w = this.word(k); return w != null && !has(this.ctx.variables, w) && lookup(w) != null; }

    parseLine() {
      let v = this.expression();
      while (!this.atEnd) {
        const w = this.word();
        if (w != null && ['in', 'to', 'into', 'as'].includes(w)) { this.i++; v = this.conversion(v); }
        else fail('Unexpected token');
      }
      return v;
    }
    expression() { return this.additive(); }

    additive() {
      let left = this.range();
      for (;;) {
        const plus = this.isSym('+') || this.isWord('plus') || this.isWord('add');
        const minus = this.isSym('-') || this.isWord('minus') || this.isWord('less');
        if (!plus && !minus) break;
        if (this.isWord('gst', 1)) {          // "100 + gst", "110 - gst"
          this.i += 2;
          left = this.scale(left, plus ? 1.1 : 1 / 1.1);
          continue;
        }
        this.i++;
        const right = this.range();
        left = Ops.add(left, right, plus ? 1 : -1, this.ctx);
      }
      return left;
    }

    /// "7:30am to 4pm", "1 nov to 25 dec", "1 nov until 25 dec".
    range() {
      const left = this.multiplicative();
      if (!(this.isWord('to') || this.isWord('until') || this.isWord('till'))) return left;
      if (left.t === 'clock' || left.t === 'date') {
        if (this.isWord('to') && (this.isUnitWord(1) || zoneFor(this.word(1) || '') != null)) return left;
        this.i++;
        const right = this.multiplicative();
        return Ops.span(left, right, this.ctx);
      }
      return left;
    }

    multiplicative() {
      let left = this.unary();
      for (;;) {
        if (this.isSym('*') || this.isWord('times') || this.isWord('x') || (this.isWord('multiplied') && this.isWord('by', 1))) {
          if (this.isWord('multiplied')) this.i++;
          this.i++;
          left = Ops.mul(left, this.unary(), false, this.ctx);
        } else if (this.isSym('/') || this.isWord('per') || this.isWord('over') || (this.isWord('divided') && this.isWord('by', 1))) {
          if (this.isWord('divided')) this.i++;
          this.i++;
          left = Ops.mul(left, this.unary(), true, this.ctx);
        } else if (this.isWord('mod')) {
          this.i++;
          const r = this.unary();
          if (!(left.t === 'qty' && r.t === 'qty' && r.q.v !== 0)) fail('mod');
          const q = cloneQ(left.q); q.v = left.q.v % r.q.v;
          left = vQty(q);
        } else if (this.isWord('of') && left.t === 'qty' && left.q.isPercent) {
          const p = left.q; this.i++;
          left = this.scale(this.unary(), p.v);
        } else if (this.isWord('off') && left.t === 'qty' && left.q.isPercent) {
          const p = left.q; this.i++;
          left = this.scale(this.unary(), 1 - p.v);
        } else if (this.isWord('on') && left.t === 'qty' && left.q.isPercent) {
          const p = left.q; this.i++;
          left = this.scale(this.unary(), 1 + p.v);
        } else if (left.t === 'qty' && left.q.unit != null && this.peek() && this.peek().k === 'num' && this.word(1) != null && lookup(this.word(1))) {
          // "9h 45m", "1 kg 200 g": add neighbours of the same kind
          const q = left.q, w = this.word(1);
          let u = lookup(w);
          if (dEq(q.dims, TIME) && w === 'm') u = minute;
          if (!dEq(u.dims, q.dims)) break;
          const n = this.next().n;
          this.i++;
          left = Ops.add(left, vQty(qOf(n, u, this.rates)), 1, this.ctx);
        } else {
          break;
        }
      }
      return left;
    }

    unary() {
      if (this.isSym('-')) { this.i++; return Ops.negate(this.unary()); }
      if (this.isSym('+')) { this.i++; return this.unary(); }
      return this.power();
    }

    power() {
      const base = this.postfix();
      if (!this.isSym('^')) return base;
      this.i++;
      const ex = this.unary();
      if (!(base.t === 'qty' && ex.t === 'qty' && dIsNone(ex.q.dims))) fail('power');
      const b = base.q, n = ex.q.v;
      if (dIsNone(b.dims)) return vQty(plain(Math.pow(b.v, n)));
      if (n !== Math.round(n)) fail('power of unit');
      const q = Q(Math.pow(b.v, n), dPow(b.dims, n));
      if (b.unit) q.unit = { parts: b.unit.parts.map((p) => ({ unit: p.unit, exp: p.exp * n })) };
      return vQty(q);
    }

    postfix() {
      let v = this.primary();
      for (;;) {
        const tok = this.peek();
        if (!tok) break;
        if (tok.k === 'sym' && tok.s === '%' && v.t === 'qty' && isPlain(v.q)) {
          this.i++;
          const q = cloneQ(v.q); q.v /= 100; q.isPercent = true; v = vQty(q);
          continue;
        }
        if (tok.k !== 'word') break;
        const w = tok.w;

        // number + unit / currency
        if (v.t === 'qty' && isPlain(v.q) && !has(this.ctx.variables, w) && lookup(w)) {
          this.i++; v = vQty(qOf(v.q.v, lookup(w), this.rates)); continue;
        }
        // number + month → date ("25 dec", "25 dec 2026")
        if (v.t === 'qty' && isPlain(v.q) && has(MONTHS, w)) {
          this.i++;
          let yearNo = null;
          const p = this.peek();
          if (p && p.k === 'num' && p.n >= 1900 && p.n <= 2200 && p.n === Math.round(p.n)) { yearNo = p.n; this.i++; }
          const d = makeDate(Math.trunc(v.q.v), MONTHS[w], yearNo, this.ctx.now, false);
          if (!d) fail('date');
          v = vDate(d); continue;
        }
        // GST
        if (['ex', 'exc', 'excl', 'excluding'].includes(w) && this.isWord('gst', 1)) { this.i += 2; v = this.scale(v, 1 / 1.1); continue; }
        if (['inc', 'incl', 'including', 'with'].includes(w) && this.isWord('gst', 1)) { this.i += 2; v = this.scale(v, 1.1); continue; }
        // grams of a macro → kcal
        if (has(MACRO_KCAL, w) && v.t === 'qty' && (dEq(v.q.dims, MASS) || isPlain(v.q))) {
          this.i++;
          const grams = isPlain(v.q) ? v.q.v : v.q.v * 1000;
          v = vQty(qOf(grams * MACRO_KCAL[w], lookup('kcal'), this.rates)); continue;
        }
        // clock + zone ("3pm brisbane")
        if (v.t === 'clock' && zoneFor(w)) {
          this.i++;
          const [tz, name] = zoneFor(w);
          v = vClock({ minutes: v.c.minutes, zone: tz, zoneName: name }); continue;
        }
        break;
      }
      return v;
    }

    primary() {
      const tok = this.next();
      if (!tok) fail('Missing value');
      switch (tok.k) {
        case 'num': return vQty(plain(tok.n));
        case 'clock': return vClock(mkClock(tok.m));
        case 'date': {
          const d = makeDate(tok.d, tok.m, tok.y, this.ctx.now, false);
          if (!d) fail('date');
          return vDate(d);
        }
        case 'sym': {
          if (tok.s === '(') {
            const v = this.expression();
            if (this.isSym(')')) this.i++;
            return v;
          }
          if (['$', '€', '£', '¥'].includes(tok.s)) {
            const code = tok.s === '€' ? 'EUR' : tok.s === '£' ? 'GBP' : tok.s === '¥' ? 'CNY' : 'AUD';
            const inner = this.postfix();
            if (!(inner.t === 'qty' && isPlain(inner.q))) fail('Bad money');
            return vQty(qOf(inner.q.v, currencyUnit(code), this.rates));
          }
          return fail('Unexpected token');
        }
        default: return this.wordPrimary(tok.w);
      }
    }

    wordPrimary(w) {
      const ctx = this.ctx;
      if (has(ctx.variables, w)) return ctx.variables[w];
      if (has(ctx.lineRefs, w)) return ctx.lineRefs[w];
      switch (w) {
        case 'prev': case 'ans': case 'previous':
          if (!ctx.previous) fail('No previous line');
          return ctx.previous;
        case 'sum': case 'total': return Ops.sum(ctx.block, ctx);
        case 'average': case 'avg': case 'mean': {
          const s = Ops.sum(ctx.block, ctx), n = ctx.block.filter((v) => quantityOf(v) != null).length;
          return this.scale(s, 1 / Math.max(n, 1));
        }
        case 'pi': return vQty(plain(Math.PI));
        case 'today': return vDate(startOfDay(ctx.now));
        case 'tomorrow': return vDate(addDays(startOfDay(ctx.now), 1));
        case 'yesterday': return vDate(addDays(startOfDay(ctx.now), -1));
        case 'now': case 'time': return vClock(mkClock(minutesNow(ctx.now)));
        case 'noon': case 'midday': return vClock(mkClock(720));
        case 'midnight': return vClock(mkClock(0));
        case 'next': case 'last': case 'this': case 'coming': {
          const nw = this.word();
          if (nw != null && has(WEEKDAYS, nw)) { this.i++; return vDate(weekdayDate(WEEKDAYS[nw], w === 'coming' ? 'this' : w, ctx.now)); }
          return fail('next what?');
        }
        case 'gst':
          // "gst on 100" → 10, "gst in 110" → 10
          if (this.isWord('in') || this.isWord('from')) { this.i++; return this.scale(this.unary(), 1 / 11); }
          if (this.isWord('on') || this.isWord('of') || this.isWord('for')) { this.i++; return this.scale(this.unary(), 0.1); }
          return vQty(plain(0.1));
        case 'sqrt': case 'round': case 'floor': case 'ceil': case 'abs': {
          const arg = this.unary();
          if (arg.t !== 'qty') fail(w);
          const q = cloneQ(arg.q), f = q.unit ? duFactor(q.unit, this.rates) : 1;
          let x = q.v / f;
          switch (w) {
            case 'sqrt': if (!dIsNone(q.dims)) fail('sqrt of unit'); x = Math.sqrt(x); break;
            case 'round': x = x < 0 ? -Math.round(-x) : Math.round(x); break;
            case 'floor': x = Math.floor(x); break;
            case 'ceil': x = Math.ceil(x); break;
            default: x = Math.abs(x);
          }
          q.v = x * f;
          return vQty(q);
        }
        default: break;
      }
      if (has(WEEKDAYS, w)) return vDate(weekdayDate(WEEKDAYS[w], 'this', ctx.now));
      if (has(MONTHS, w)) {
        // "dec 25", "dec 25 2026"
        const p = this.peek();
        if (p && p.k === 'num') {
          this.i++;
          let yearNo = null;
          const y = this.peek();
          if (y && y.k === 'num' && y.n >= 1900 && y.n <= 2200) { yearNo = Math.trunc(y.n); this.i++; }
          const date = makeDate(Math.trunc(p.n), MONTHS[w], yearNo, ctx.now, false);
          if (!date) fail('date');
          return vDate(date);
        }
        return fail('month');
      }
      const u = lookup(w);
      if (u) {
        // "days until 25 dec", "weeks since 1 jan"
        const dir = this.word();
        if (dEq(u.dims, TIME) && dir != null && ['until', 'till', 'to', 'since', 'from'].includes(dir)) {
          this.i++;
          const target = this.unary();
          if (target.t !== 'date') fail('until needs a date');
          const today = startOfDay(ctx.now);
          let date = target.d;
          const back = dir === 'since' || dir === 'from';
          // a past date with no year in "until" means next year
          if (!back && date < today) date = addMonths(date, 12);
          const secs = (back ? daysBetween(date, today) : daysBetween(today, date)) * 86400;
          return vQty(Q(secs, TIME, DU(u.id === 'd' ? day : u)));
        }
        return vQty(qOf(1, u, this.rates));   // bare unit, e.g. "/h", "per week"
      }
      return fail('Unknown word ' + w);
    }

    conversion(v) {
      // "15 as % of 60", "0.25 as %"
      if (this.isSym('%')) {
        this.i++;
        if (this.isWord('of')) {
          this.i++;
          const whole = this.expression();
          if (!(v.t === 'qty' && whole.t === 'qty' && dEq(v.q.dims, whole.q.dims) && whole.q.v !== 0)) fail('as % of');
          return vQty(Q(v.q.v / whole.q.v, NONE, null, true));
        }
        if (!(v.t === 'qty' && dIsNone(v.q.dims))) fail('as %');
        const q = cloneQ(v.q); q.isPercent = true;
        return vQty(q);
      }
      // zones
      const w = this.word();
      if (w != null && zoneFor(w)) {
        this.i++;
        const [tz, name] = zoneFor(w);
        if (v.t === 'clock') return vClock(convertClock(v.c, tz, name, this.ctx.now));
        return fail('Zone needs a time');
      }
      return Ops.convert(v, this.unitTarget(), this.ctx);
    }

    unitTerm() {
      if (this.isSym('$')) { this.i++; return AUD; }
      if (this.isSym('€')) { this.i++; return currencyUnit('EUR'); }
      if (this.isSym('£')) { this.i++; return currencyUnit('GBP'); }
      if (this.isSym('¥')) { this.i++; return currencyUnit('CNY'); }
      const w = this.word(), u = w != null ? lookup(w) : null;
      if (!u) fail('Unknown unit');
      this.i++;
      return u;
    }

    unitTarget() {
      if (this.isWord('per')) { this.i++; return { parts: [{ unit: this.unitTerm(), exp: -1 }] }; }
      let d = DU(this.unitTerm());
      while (this.isWord('per') || this.isSym('/')) {
        this.i++;
        d = duMul(d, DU(this.unitTerm()), -1);
      }
      return d;
    }

    scale(v, k) {
      if (v.t === 'qty') { const q = cloneQ(v.q); q.v *= k; return vQty(q); }
      if (v.t === 'text' && v.q) { const q = cloneQ(v.q); q.v *= k; return vQty(q); }
      return fail("Can't scale");
    }
  }

  // ---------- engine ----------
  const JOINS = [['new york', 'newyork'], ['los angeles', 'losangeles'], ['gold coast', 'goldcoast'], ['hong kong', 'hongkong'], ['per cent', '%'], ['percent', '%']];
  const KEYWORDS = new Set(['in', 'to', 'into', 'as', 'of', 'off', 'on', 'per', 'over', 'plus', 'minus', 'add', 'less',
    'times', 'x', 'multiplied', 'divided', 'by', 'mod', 'until', 'till', 'since', 'from', 'for',
    'gst', 'ex', 'exc', 'excl', 'excluding', 'inc', 'incl', 'including', 'with',
    'prev', 'ans', 'previous', 'sum', 'total', 'average', 'avg', 'mean', 'pi',
    'today', 'tomorrow', 'yesterday', 'now', 'time', 'noon', 'midday', 'midnight',
    'next', 'last', 'this', 'coming', 'sqrt', 'round', 'floor', 'ceil', 'abs', 'local', 'here']);
  /// Words that can follow a value. A line letter in front of any other word is read as prose ("a car", "I owe").
  const AFTER_VALUE_WORDS = new Set(['plus', 'minus', 'add', 'less', 'times', 'x', 'multiplied', 'divided', 'over', 'per', 'mod',
    'in', 'to', 'into', 'as', 'of', 'off', 'on', 'until', 'till', 'ex', 'exc', 'excl', 'excluding', 'inc', 'incl', 'including', 'with']);
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const replaceCI = (s, find, rep) => s.replace(new RegExp(escapeRe(find), 'gi'), rep);
  const trimSpaces = (s) => s.replace(/^[ \t]+|[ \t]+$/g, '');
  const onlyNameChars = (s) => /^[\p{L} _]*$/u.test(s);

  /// Line letters in order: a, b, c … z, aa, ab …
  function letterName(index) {
    let n = index, out = '';
    do { out = String.fromCharCode(97 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
    return out;
  }
  const EMPTY = { kind: 'empty', value: null, text: null, variable: null, letter: null };

  class Engine {
    constructor(rates = BUILT_IN_RATES, now = () => new Date()) { this.rates = rates; this.now = now; }
    newContext() { return { rates: this.rates, now: this.now(), variables: {}, lineRefs: {}, previous: null, block: [] }; }

    isReserved(w) {
      return KEYWORDS.has(w) || lookup(w) != null || has(MONTHS, w) || has(WEEKDAYS, w) || has(ZONES, w) || has(MACRO_KCAL, w) || w === 'am' || w === 'pm';
    }
    isKnown(w, ctx) {
      return has(ctx.variables, w) || has(ctx.lineRefs, w) || this.isReserved(w) && w !== 'am' && w !== 'pm';
    }

    /// `lineLetters`: give every line with an answer a letter that later lines can use as its value.
    evaluateDocument(doc, lineLetters = false) {
      const ctx = this.newContext();
      const results = [];
      let multiWordVars = [];
      let letterIndex = 0;

      for (const raw of doc.split('\n')) {
        const trimmed = trimSpaces(raw);
        if (trimmed === '') { results.push(EMPTY); ctx.block = []; continue; }
        if (trimmed.startsWith('#')) { results.push({ kind: 'heading', value: null, text: null, variable: null, letter: null }); ctx.block = []; continue; }
        if (trimmed.startsWith('//')) { results.push({ kind: 'comment', value: null, text: null, variable: null, letter: null }); continue; }
        let line = Engine.stripComment(trimmed);
        const [label, body] = Engine.splitLabel(line);
        line = body;

        // variable assignment: "weekly pay = $1,642"
        let assignTo = null;
        // "Food: $200" also names the line "food" (unless the label is a word the engine already knows)
        let assignName = label != null && !label.split(' ').filter(Boolean).some((w) => this.isKnown(w, ctx)) ? label : null;
        const eq = line.indexOf('=');
        if (eq >= 0 && !/\p{N}/u.test(line.slice(0, eq))) {
          const name = trimSpaces(line.slice(0, eq)).toLowerCase();
          if (name !== '' && onlyNameChars(name)) { assignName = name; line = line.slice(eq + 1); }
        }
        if (assignName != null) {
          assignTo = assignName.split(' ').filter(Boolean).join('_');
          if (assignName.includes(' ') && !multiWordVars.includes(assignName)) {
            multiWordVars.push(assignName);
            multiWordVars = multiWordVars.map((v, i) => [v, i]).sort((a, b) => b[0].length - a[0].length || a[1] - b[1]).map((p) => p[0]);
          }
        }
        for (const name of multiWordVars) line = replaceCI(line, name, name.replace(/ /g, '_'));

        const value = this.evaluateLine(line, ctx);
        if (!value) { results.push({ kind: 'none', value: null, text: null, variable: assignTo, letter: null }); continue; }
        if (assignTo != null) ctx.variables[assignTo] = value;
        ctx.previous = value;
        // a line that totals starts a fresh block, so "total * $35/h" doesn't count twice
        const words = new Set(line.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean));
        if (['sum', 'total', 'average', 'avg', 'mean'].some((w) => words.has(w))) ctx.block = [value]; else ctx.block.push(value);
        const result = { kind: 'result', value, text: fmtValue(value, this.rates), variable: assignTo, letter: null };
        if (lineLetters) {
          let name = letterName(letterIndex);
          while (this.isReserved(name)) { letterIndex++; name = letterName(letterIndex); }
          letterIndex++;
          ctx.lineRefs[name] = value;
          result.letter = name;
        }
        results.push(result);
      }
      return results;
    }

    /// One expression on its own (used by the keypad).
    evaluateExpression(expression, previous = null) {
      const ctx = this.newContext();
      ctx.previous = previous;
      const v = this.evaluateLine(expression, ctx);
      if (!v) return { kind: 'none', value: null, text: null, variable: null, letter: null };
      return { kind: 'result', value: v, text: fmtValue(v, this.rates), variable: null, letter: null };
    }

    evaluateLine(input, ctx) {
      let line = input;
      for (const [a, b] of JOINS) line = replaceCI(line, a, b);
      const lower = trimSpaces(line.toLowerCase());

      const m = this.macros(lower);
      if (m) return m;
      const w = this.week(lower, ctx);
      if (w) return w;

      const raw = tokenize(line);
      const tokens = [];
      raw.forEach((tok, idx) => {
        if (tok.k !== 'word') { tokens.push(tok); return; }
        if (!this.isKnown(tok.w, ctx)) return;
        // a one-letter line name in front of an ordinary word is prose: "a car", "I owe $50"
        const after = idx + 1 < raw.length && raw[idx + 1].k === 'word' ? raw[idx + 1].w : null;
        if (tok.w.length === 1 && !has(ctx.variables, tok.w) && has(ctx.lineRefs, tok.w) && after != null
            && !AFTER_VALUE_WORDS.has(after) && !has(ctx.variables, after) && !has(ctx.lineRefs, after)) return;
        tokens.push(tok);
      });
      // drop dangling operators left behind by ignored words ("$5 + tip")
      const isOp = (tok, ops) => tok.k === 'sym' && ops.includes(tok.s);
      while (tokens.length && isOp(tokens[tokens.length - 1], ['+', '-', '*', '/', '^', '='])) tokens.pop();
      while (tokens.length && isOp(tokens[0], ['+', '*', '/', '^', '='])) tokens.shift();
      if (!tokens.length) return null;
      try {
        return new Parser(tokens, ctx).parseLine();
      } catch (e) {
        if (e instanceof EvalError) return null;
        throw e;
      }
    }

    static stripComment(s) { const r = s.indexOf(' //'); return r >= 0 ? s.slice(0, r) : s; }

    /// "Rent: $450" → ["rent", "$450"]. Times like "7:30" are left alone.
    static splitLabel(s) {
      const colon = s.indexOf(':');
      if (colon < 0) return [null, s];
      const before = s.slice(0, colon), after = s.slice(colon + 1);
      const first = Array.from(before)[0];
      if (!(first != null && /\p{L}/u.test(first) && (after.startsWith(' ') || after === ''))) return [null, s];
      const name = trimSpaces(before).toLowerCase();
      return [onlyNameChars(name) ? name : null, after];
    }

    /// "macros 180p 250c 70f" → "2,350 kcal · P 31% C 43% F 27%"
    macros(s) {
      if (!s.startsWith('macros')) return null;
      const body = s.slice('macros'.length), grams = {};
      for (const m of body.matchAll(/(\d+(?:\.\d+)?)\s*g?\s*(p|c|f)\b/g)) grams[m[2]] = Number(m[1]);
      if (!Object.keys(grams).length) return null;
      const p = (grams.p || 0) * 4, c = (grams.c || 0) * 4, f = (grams.f || 0) * 9, total = p + c + f;
      if (!(total > 0)) return null;
      const pct = (x) => Math.round(x / total * 100) + '%';
      const text = `${fmtNumber(total, 0)} kcal · P ${pct(p)} C ${pct(c)} F ${pct(f)}`;
      return vText(text, qOf(total, lookup('kcal'), this.rates));
    }

    /// "week of 7 nov" / "week ending 7 nov" / "this week" → Sat–Fri range.
    week(s, ctx) {
      let rest = null;
      if (s === 'this week') rest = 'today';
      else if (s === 'next week') rest = 'today + 7 days';
      else if (s === 'last week') rest = 'today - 7 days';
      else if (s.startsWith('week of ')) rest = s.slice(8);
      else if (s.startsWith('week ending ')) rest = s.slice(12);
      if (rest == null) return null;
      let v;
      try { v = new Parser(tokenize(rest), ctx).parseLine(); } catch (e) { if (e instanceof EvalError) return null; throw e; }
      if (v.t !== 'date') return null;
      const [sat, fri] = satFriWeek(v.d);
      const dm = (d) => { const p = dateParts(d); return `${p.day} ${p.month}`; };
      return vText(`Sat ${dm(sat)} – Fri ${dm(fri)}`, null);
    }
  }

  const api = { Engine, BUILT_IN_RATES, RATE_CODES, AFTER_VALUE_WORDS, lookupUnit: lookup, isPlainValue: (v) => !!v && v.t === 'qty' && isPlain(v.q), letterName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MCEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
