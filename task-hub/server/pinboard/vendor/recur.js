// Copied from fahadali63/pinboard shared/recur.ts (types stripped). Keep in step with Pinboard.
import { localParts, zonedToUtc, dayNum, fromDayNum, daysInMonth, ymdOf } from './time.js';
const WD_SHORT = [
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat'
];
function step(from, r, tz) {
    const n = Math.max(1, r.interval ?? 1);
    if (r.freq === 'hourly') return new Date(from.getTime() + n * 3600e3);
    const l = localParts(from, tz);
    let { y, m, d } = l;
    if (r.freq === 'daily') ({ y, m, d } = fromDayNum(dayNum(y, m, d) + n));
    else if (r.freq === 'weekdays') {
        let k = dayNum(y, m, d);
        do k++;
        while ([
            0,
            6
        ].includes(fromDayNum(k).wd))
        ({ y, m, d } = fromDayNum(k));
    } else if (r.freq === 'weekly') {
        const days = r.days?.length ? [
            ...r.days
        ].sort() : [
            l.wd
        ];
        let k = dayNum(y, m, d);
        for(let i = 0; i < 7 * n + 7; i++){
            k++;
            const wd = fromDayNum(k).wd;
            if (wd === 0 && n > 1) k += 7 * (n - 1);
            if (days.includes(fromDayNum(k).wd)) break;
        }
        ({ y, m, d } = fromDayNum(k));
    } else if (r.freq === 'monthly') {
        const total = m - 1 + n;
        y += Math.floor(total / 12);
        m = total % 12 + 1;
        d = Math.min(l.d, daysInMonth(y, m));
    } else if (r.freq === 'yearly') {
        y += n;
        d = Math.min(l.d, daysInMonth(y, m));
    }
    return zonedToUtc(y, m, d, l.hh, l.mm, tz);
}
export function nextDue(dueIso, r, tz, now = new Date()) {
    let t = new Date(dueIso);
    for(let i = 0; i < 2000; i++){
        t = step(t, r, tz);
        if (t > now) break;
    }
    if (r.until && ymdOf(localParts(t, tz)) > r.until) return null;
    return t;
}
export function describeRepeat(r) {
    if (!r) return 'Never';
    const n = r.interval ?? 1;
    const every = (unit)=>n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
    switch(r.freq){
        case 'hourly':
            return every('hour');
        case 'daily':
            return n === 1 ? 'Daily' : every('day');
        case 'weekdays':
            return 'Weekdays';
        case 'weekly':
            {
                const base = n === 1 ? 'Weekly' : every('week');
                return r.days?.length ? `${base} on ${r.days.map((d)=>WD_SHORT[d]).join(', ')}` : base;
            }
        case 'monthly':
            return n === 1 ? 'Monthly' : every('month');
        case 'yearly':
            return n === 1 ? 'Yearly' : every('year');
    }
}
