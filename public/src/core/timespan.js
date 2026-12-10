// .NET TimeSpan strings in the constant ("c") format the game uses:
// [-][d.]hh:mm:ss[.fffffff]

const PATTERN = /^(-)?(?:(\d+)\.)?(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,7}))?$/;

/**
 * @typedef {object} TimeParts
 * @property {boolean} negative
 * @property {number} days
 * @property {number} hours
 * @property {number} minutes
 * @property {number} seconds
 * @property {string} fraction up to seven digits of sub-second ticks, '' when none
 */

/** @returns {TimeParts} */
export function parseTimeSpan(text) {
    const match = PATTERN.exec(String(text ?? '').trim());
    if (!match) return { negative: false, days: 0, hours: 0, minutes: 0, seconds: 0, fraction: '' };
    return {
        negative: match[1] === '-',
        days: Number(match[2] ?? 0),
        hours: Number(match[3]),
        minutes: Number(match[4]),
        seconds: Number(match[5]),
        fraction: match[6] ?? '',
    };
}

const clamp = value => Math.max(0, Math.trunc(Number(value) || 0));

/** Formats parts back to a TimeSpan string, carrying overflow into larger units. */
export function formatTimeSpan(parts) {
    let total = clamp(parts.days) * 86400 + clamp(parts.hours) * 3600 + clamp(parts.minutes) * 60 + clamp(parts.seconds);
    const days = Math.floor(total / 86400);
    total -= days * 86400;
    const hours = Math.floor(total / 3600);
    total -= hours * 3600;
    const minutes = Math.floor(total / 60);
    const seconds = total - minutes * 60;
    const pad = value => String(value).padStart(2, '0');
    const fraction = /[1-9]/.test(parts.fraction ?? '') ? `.${parts.fraction.padEnd(7, '0')}` : '';
    return `${parts.negative ? '-' : ''}${days > 0 ? `${days}.` : ''}${pad(hours)}:${pad(minutes)}:${pad(seconds)}${fraction}`;
}

export function timeSpanToSeconds(text) {
    const parts = parseTimeSpan(text);
    const seconds = parts.days * 86400 + parts.hours * 3600 + parts.minutes * 60 + parts.seconds + Number(`0.${parts.fraction || '0'}`);
    return parts.negative ? -seconds : seconds;
}

export function secondsToTimeSpan(totalSeconds) {
    const negative = totalSeconds < 0;
    const absolute = Math.abs(totalSeconds);
    const whole = Math.floor(absolute);
    const ticks = Math.round((absolute - whole) * 1e7);
    return formatTimeSpan({ negative, days: 0, hours: 0, minutes: 0, seconds: whole, fraction: ticks > 0 ? String(ticks).padStart(7, '0') : '' });
}

/** "3d 4h 12m" style text for save lists. */
export function describeTimeSpan(text) {
    const parts = parseTimeSpan(text);
    const out = [];
    if (parts.days) out.push(`${parts.days}d`);
    if (parts.days || parts.hours) out.push(`${parts.hours}h`);
    out.push(`${parts.minutes}m`);
    return out.join(' ');
}
