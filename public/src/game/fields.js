// Field descriptors: a small declarative tree that model modules return for
// data-driven sections (party overview, difficulty, dynasty, biography). The UI
// renders any tree with one generic element (<rt-fields>), so adding an editable
// value never needs new markup.
//
// Every descriptor is a plain object with a `kind`. Values are read and written
// through `get()` / `set(value)` closures over the save's JSON.

/**
 * @typedef {object} Option
 * @property {string} value
 * @property {string} label
 */

/**
 * @typedef {object} ListRow
 * @property {string} title
 * @property {string} [subtitle]
 * @property {Field[]} fields
 * @property {() => void} [remove] present when the row can be removed
 */

/**
 * @typedef {object} ListAdd
 * @property {string} itemName e.g. "Colony", used for the "Add colony" button
 * @property {() => Option[]} options candidates to pick from (may be large; the UI searches them)
 * @property {(value: string) => void} add
 */

/**
 * @typedef {(
 *   { kind: 'integer', label: string, get: () => number, set?: (value: number) => void, min?: number, max?: number, help?: string } |
 *   { kind: 'double', label: string, get: () => number, set?: (value: number) => void, help?: string } |
 *   { kind: 'text', label: string, get: () => string, set?: (value: string) => void, help?: string } |
 *   { kind: 'boolean', label: string, get: () => boolean, set?: (value: boolean) => void, help?: string } |
 *   { kind: 'options', label: string, options: Option[], get: () => string, set?: (value: string) => void, help?: string } |
 *   { kind: 'time', label: string, get: () => string, set?: (value: string) => void, help?: string } |
 *   { kind: 'message', level: 'info' | 'warning' | 'error', text: string } |
 *   { kind: 'heading', label: string } |
 *   { kind: 'action', label: string, run: () => void, enabled?: () => boolean, danger?: boolean, help?: string } |
 *   { kind: 'group', label: string, collapsible?: boolean, fields: Field[] } |
 *   { kind: 'list', label: string, layout: 'rows' | 'cards', rows: () => ListRow[], add?: ListAdd, empty?: string }
 * )} Field
 */

/** A field without `set` is rendered read-only. */
export const integer = (label, get, set, extra = {}) => ({ kind: 'integer', label, get, set, ...extra });
export const double = (label, get, set, extra = {}) => ({ kind: 'double', label, get, set, ...extra });
export const text = (label, get, set, extra = {}) => ({ kind: 'text', label, get, set, ...extra });
export const boolean = (label, get, set, extra = {}) => ({ kind: 'boolean', label, get, set, ...extra });
/** @param {Option[] | string[]} options */
export const options = (label, options, get, set, extra = {}) => ({
    kind: 'options',
    label,
    options: options.map(option => (typeof option === 'string' ? { value: option, label: option } : option)),
    get,
    set,
    ...extra,
});
/** `get`/`set` exchange .NET TimeSpan strings (see core/timespan.js). */
export const time = (label, get, set, extra = {}) => ({ kind: 'time', label, get, set, ...extra });
export const message = (text, level = 'info') => ({ kind: 'message', level, text });
export const heading = label => ({ kind: 'heading', label });
export const action = (label, run, extra = {}) => ({ kind: 'action', label, run, ...extra });
export const group = (label, fields, extra = {}) => ({ kind: 'group', label, fields: fields.filter(Boolean), ...extra });
/** `rows` is a function so the list reflects additions and removals when re-rendered. */
export const list = (label, rows, extra = {}) => ({ kind: 'list', label, layout: 'rows', rows, ...extra });
