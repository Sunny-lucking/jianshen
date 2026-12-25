const DAY_MS = 86400000;

/** 全站榜 / 动态流统一使用的北京时间 */
export const BEIJING = 'Asia/Shanghai';

export function isValidTz(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** 某一时刻在指定时区的自然日 YYYY-MM-DD（en-CA 输出即 YYYY-MM-DD） */
export function dateInTz(tz, date = new Date()) {
  const zone = isValidTz(tz) ? tz : BEIJING;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function todayInTz(tz) {
  return dateInTz(tz);
}

function utcMs(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = utcMs(s);
  if (Number.isNaN(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === s;
}

export function isValidMonth(s) {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function addDays(ymd, n) {
  return new Date(utcMs(ymd) + n * DAY_MS).toISOString().slice(0, 10);
}

/** to - from 的天数差（to 更晚为正） */
export function diffDays(from, to) {
  return Math.round((utcMs(to) - utcMs(from)) / DAY_MS);
}

/** 周一 = 1 … 周日 = 7 */
export function weekdayOf(ymd) {
  const w = new Date(utcMs(ymd)).getUTCDay();
  return w === 0 ? 7 : w;
}

export function monthOf(ymd) {
  return String(ymd).slice(0, 7);
}

export function monthRange(month) {
  const [y, m] = String(month).split('-').map(Number);
  const start = `${month}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { start, end };
}

/** ymd 所在自然周（周一 00:00 至周日） */
export function weekRange(ymd) {
  const w = weekdayOf(ymd);
  const start = addDays(ymd, 1 - w);
  return { start, end: addDays(start, 6) };
}

export function nowIso() {
  return new Date().toISOString();
}
