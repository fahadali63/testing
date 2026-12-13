// Copied from fahadali63/pinboard shared/time.ts (types stripped). Keep in step with Pinboard.
const fmtCache = new Map();
function fmt(tz) {
    let f = fmtCache.get(tz);
    if (!f) {
        f = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            weekday: 'short'
        });
        fmtCache.set(tz, f);
    }
    return f;
}
const WD = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6
};
export function localParts(date, tz) {
    const p = {};
    for (const part of fmt(tz).formatToParts(date))p[part.type] = part.value;
    return {
        y: +p.year,
        m: +p.month,
        d: +p.day,
        hh: +p.hour % 24,
        mm: +p.minute,
        wd: WD[p.weekday] ?? 0
    };
}
export function tzOffset(date, tz) {
    const l = localParts(date, tz);
    const asUtc = Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm);
    return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}
export function zonedToUtc(y, m, d, hh, mm, tz) {
    const guess = Date.UTC(y, m - 1, d, hh, mm);
    let t = guess - tzOffset(new Date(guess), tz) * 60000;
    const off2 = tzOffset(new Date(t), tz);
    t = guess - off2 * 60000;
    return new Date(t);
}
export function localIsoToUtc(iso, tz) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso);
    if (!m) return null;
    return zonedToUtc(+m[1], +m[2], +m[3], m[4] ? +m[4] : 9, m[5] ? +m[5] : 0, tz);
}
export const pad = (n)=>String(n).padStart(2, '0');
export const ymdOf = (l)=>`${l.y}-${pad(l.m)}-${pad(l.d)}`;
export function localIsoNow(tz, date = new Date()) {
    const l = localParts(date, tz);
    return `${ymdOf(l)}T${pad(l.hh)}:${pad(l.mm)}`;
}
export const daysInMonth = (y, m)=>new Date(Date.UTC(y, m, 0)).getUTCDate();
export const dayNum = (y, m, d)=>Math.floor(Date.UTC(y, m - 1, d) / 864e5);
export function fromDayNum(n) {
    const dt = new Date(n * 864e5);
    return {
        y: dt.getUTCFullYear(),
        m: dt.getUTCMonth() + 1,
        d: dt.getUTCDate(),
        wd: dt.getUTCDay()
    };
}
export function guessTimezone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch  {
        return 'UTC';
    }
}
