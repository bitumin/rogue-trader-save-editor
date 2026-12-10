// Tiny DOM helpers. No virtual DOM: elements build their subtree with `h` and
// replace it when their structure changes. Value edits write straight to the
// model and do not re-render, so focus is never lost while typing.

/**
 * Creates an element.
 * @param {string} tag tag name, optionally with classes: "div.card.wide"
 * @param {Record<string, any> | null} [props] attributes; `on*` functions become
 *   listeners, `dataset`/`style` objects are merged, booleans toggle attributes,
 *   and `value`/`checked`/`disabled`/... are set as properties.
 * @param {...any} children nodes, strings, numbers, arrays; null/false are skipped
 */
export function h(tag, props, ...children) {
    const [name, ...classes] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (classes.length) el.className = classes.join(' ');
    if (props) {
        for (const [key, value] of Object.entries(props)) {
            if (value === null || value === undefined || value === false) continue;
            if (key.startsWith('on') && typeof value === 'function') {
                el.addEventListener(key.slice(2).toLowerCase(), value);
            }
            else if (key === 'class') {
                el.classList.add(...String(value).split(/\s+/).filter(Boolean));
            }
            else if (key === 'dataset') {
                Object.assign(el.dataset, value);
            }
            else if (key === 'style' && typeof value === 'object') {
                for (const [name, entry] of Object.entries(value)) {
                    // Custom properties are only reachable through setProperty.
                    if (name.startsWith('--')) el.style.setProperty(name, entry);
                    else el.style[name] = entry;
                }
            }
            else if (PROPERTIES.has(key)) {
                el[key] = value;
            }
            else if (value === true) {
                el.setAttribute(key, '');
            }
            else {
                el.setAttribute(key, String(value));
            }
        }
    }
    append(el, children);
    return el;
}

const PROPERTIES = new Set(['value', 'checked', 'disabled', 'selected', 'readOnly', 'open', 'indeterminate', 'textContent', 'innerHTML', 'hidden']);

function append(parent, children) {
    for (const child of children) {
        if (child === null || child === undefined || child === false || child === true) continue;
        if (Array.isArray(child)) append(parent, child);
        else if (child instanceof Node) parent.append(child);
        else parent.append(document.createTextNode(String(child)));
    }
}

/** Replaces an element's children. */
export function mount(parent, ...children) {
    const fragment = document.createDocumentFragment();
    append(fragment, children);
    parent.replaceChildren(fragment);
    return parent;
}

let nextId = 0;
/** A document-unique id for label/control and ARIA pairing. */
export const uid = (prefix = 'rt') => `${prefix}-${++nextId}`;

/** Registers a custom element once (safe across hot reloads). */
export function define(name, constructor) {
    if (!customElements.get(name)) customElements.define(name, constructor);
}

/** Debounces a function by `delay` milliseconds. */
export function debounce(fn, delay = 200) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}

/** Case-insensitive "all words appear" matcher for search boxes. */
export function matcher(query) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return () => true;
    return text => {
        const haystack = text.toLowerCase();
        return words.every(word => haystack.includes(word));
    };
}

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    }
    catch {
        return false;
    }
}
