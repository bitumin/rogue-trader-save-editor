// Lossless JSON for Owlcat save parts.
//
// The game writes its saves with Json.NET, and a plain JSON.parse/JSON.stringify
// round trip is *almost* byte-identical: the exception is that whole floats such
// as `365.0` come back as `365`, which changes the type the game deserialises.
// This parser keeps every number whose text would not survive a round trip as a
// JsonNumber carrying its original lexeme, so an untouched document serialises
// back to exactly the bytes that were read.

/** A number kept as its original JSON text (floats, exponents, 64-bit integers). */
export class JsonNumber {
    constructor(raw) {
        this.raw = raw;
    }
    valueOf() {
        return Number(this.raw);
    }
    toString() {
        return this.raw;
    }
    toJSON() {
        return Number(this.raw);
    }
}

/** Creates a JSON floating point value, written the way Json.NET writes doubles. */
export function float(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) throw new RangeError(`Cannot store ${value} as a JSON number.`);
    return new JsonNumber(formatDouble(n));
}

function formatDouble(n) {
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return `${n}.0`;
    const text = String(n);
    const match = /^(-?[\d.]+)e([+-])(\d+)$/.exec(text);
    if (!match) return text;
    // .NET "R" formatting: upper-case E and at least two exponent digits.
    return `${match[1]}E${match[2]}${match[3].padStart(2, '0')}`;
}

/** Reads a numeric JSON value (plain number or JsonNumber) as a JS number. */
export function num(value, fallback = 0) {
    if (typeof value === 'number') return value;
    if (value instanceof JsonNumber) return Number(value.raw);
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
    return fallback;
}

export function isNumeric(value) {
    return typeof value === 'number' || value instanceof JsonNumber;
}

const WHITESPACE = new Set([0x20, 0x0a, 0x0d, 0x09, 0xfeff]);
const INTEGER = /^-?(?:0|[1-9]\d*)$/;

export function parse(text) {
    let pos = 0;
    const length = text.length;

    function fail(message) {
        throw new SyntaxError(`${message} at position ${pos}`);
    }

    function skipWhitespace() {
        while (pos < length && WHITESPACE.has(text.charCodeAt(pos))) pos++;
    }

    function parseString() {
        // pos is at the opening quote.
        const start = pos++;
        let simple = true;
        for (; ;) {
            if (pos >= length) fail('Unterminated string');
            const code = text.charCodeAt(pos);
            if (code === 0x22) break;
            if (code === 0x5c) {
                simple = false;
                pos += 2;
            }
            else {
                pos++;
            }
        }
        pos++;
        return simple ? text.slice(start + 1, pos - 1) : JSON.parse(text.slice(start, pos));
    }

    function parseNumber() {
        const start = pos;
        for (; pos < length; pos++) {
            const code = text.charCodeAt(pos);
            const isNumberChar = (code >= 0x30 && code <= 0x39) || code === 0x2d || code === 0x2b || code === 0x2e || code === 0x65 || code === 0x45;
            if (!isNumberChar) break;
        }
        const raw = text.slice(start, pos);
        const value = Number(raw);
        if (raw === '' || Number.isNaN(value)) fail(`Invalid number '${raw}'`);
        if (INTEGER.test(raw) && Number.isSafeInteger(value) && !Object.is(value, -0)) return value;
        return new JsonNumber(raw);
    }

    function parseValue() {
        skipWhitespace();
        if (pos >= length) fail('Unexpected end of JSON');
        const code = text.charCodeAt(pos);
        if (code === 0x7b) {
            pos++;
            const obj = {};
            skipWhitespace();
            if (text.charCodeAt(pos) === 0x7d) {
                pos++;
                return obj;
            }
            for (; ;) {
                skipWhitespace();
                if (text.charCodeAt(pos) !== 0x22) fail('Expected a property name');
                const key = parseString();
                skipWhitespace();
                if (text.charCodeAt(pos) !== 0x3a) fail("Expected ':'");
                pos++;
                const value = parseValue();
                if (key === '__proto__') {
                    Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
                }
                else {
                    obj[key] = value;
                }
                skipWhitespace();
                const next = text.charCodeAt(pos++);
                if (next === 0x7d) return obj;
                if (next !== 0x2c) fail("Expected ',' or '}'");
            }
        }
        if (code === 0x5b) {
            pos++;
            const arr = [];
            skipWhitespace();
            if (text.charCodeAt(pos) === 0x5d) {
                pos++;
                return arr;
            }
            for (; ;) {
                arr.push(parseValue());
                skipWhitespace();
                const next = text.charCodeAt(pos++);
                if (next === 0x5d) return arr;
                if (next !== 0x2c) fail("Expected ',' or ']'");
            }
        }
        if (code === 0x22) return parseString();
        if (text.startsWith('true', pos)) {
            pos += 4;
            return true;
        }
        if (text.startsWith('false', pos)) {
            pos += 5;
            return false;
        }
        if (text.startsWith('null', pos)) {
            pos += 4;
            return null;
        }
        return parseNumber();
    }

    const result = parseValue();
    skipWhitespace();
    if (pos < length) fail('Unexpected trailing content');
    return result;
}

// Json.NET escapes the JSON control characters plus U+0085, U+2028 and U+2029.
const NEEDS_ESCAPE = /["\\\u0000-\u001f\u0085\u2028\u2029]/;
const ESCAPE_ALL = /["\\\u0000-\u001f\u0085\u2028\u2029]/g;
const SHORT_ESCAPES = { '"': '\\"', '\\': '\\\\', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

function quote(text) {
    if (!NEEDS_ESCAPE.test(text)) return `"${text}"`;
    return `"${text.replace(ESCAPE_ALL, ch => SHORT_ESCAPES[ch] ?? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;
}

/** Serialises compactly (no whitespace), matching Json.NET's Formatting.None. */
export function stringify(value) {
    const out = [];
    write(value, out);
    return out.join('');
}

function write(value, out) {
    if (value === null || value === undefined) {
        out.push('null');
        return;
    }
    switch (typeof value) {
        case 'string':
            out.push(quote(value));
            return;
        case 'number':
            if (!Number.isFinite(value)) throw new RangeError('Cannot serialise a non-finite number.');
            out.push(Number.isInteger(value) ? String(value) : formatDouble(value));
            return;
        case 'boolean':
            out.push(value ? 'true' : 'false');
            return;
        case 'bigint':
            out.push(value.toString());
            return;
        case 'object':
            break;
        default:
            throw new TypeError(`Cannot serialise a value of type ${typeof value}.`);
    }
    if (value instanceof JsonNumber) {
        out.push(value.raw);
        return;
    }
    if (Array.isArray(value)) {
        out.push('[');
        for (let i = 0; i < value.length; i++) {
            if (i > 0) out.push(',');
            write(value[i], out);
        }
        out.push(']');
        return;
    }
    out.push('{');
    let first = true;
    for (const key of Object.keys(value)) {
        const item = value[key];
        if (item === undefined) continue;
        if (!first) out.push(',');
        first = false;
        out.push(quote(key), ':');
        write(item, out);
    }
    out.push('}');
}

/** Deep copy that keeps JsonNumber lexemes. */
export function clone(value) {
    if (value === null || typeof value !== 'object') return value;
    if (value instanceof JsonNumber) return new JsonNumber(value.raw);
    if (Array.isArray(value)) return value.map(clone);
    const copy = {};
    for (const key of Object.keys(value)) copy[key] = clone(value[key]);
    return copy;
}
