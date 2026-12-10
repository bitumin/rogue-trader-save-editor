// One JSON part of a save (header.json, player.json or party.json) together with
// its Json.NET reference graph.
//
// Json.NET's PreserveReferencesHandling writes every shared object once as
// `{"$id":"N", ...}` and every other use as `{"$ref":"N"}`. Its reader is
// streaming, so the game requires each definition to appear *before* the
// references to it. Edits can break that (removing the object that happened to
// hold a definition, inserting a reference earlier in the document), so instead
// of tracking referrers on every mutation the document is normalised once,
// right before it is serialised: see `normalize`.

import { parse, stringify } from './lossless-json.js';

export class JsonDoc {
    /** @param {string} name entry name inside the archive @param {string} text */
    constructor(name, text) {
        this.name = name;
        this.originalText = text;
        this.root = parse(text);
        /** @type {Map<string, object>} every definition ever seen, including detached ones */
        this.byId = new Map();
        this.maxId = 0;
        this.#index(this.root);
        // An untouched document must serialise back to the bytes it was read from.
        this.isLossless = stringify(this.root) === text;
    }

    #index(node) {
        if (node === null || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            for (const item of node) this.#index(item);
            return;
        }
        const id = node.$id;
        if (typeof id === 'string') this.#register(id, node);
        for (const key of Object.keys(node)) this.#index(node[key]);
    }

    #register(id, node) {
        this.byId.set(id, node);
        const numeric = Number.parseInt(id, 10);
        if (Number.isSafeInteger(numeric) && numeric > this.maxId) this.maxId = numeric;
    }

    /** Follows a `{"$ref"}` to the object it points at; other values pass through. */
    deref(node) {
        if (node !== null && typeof node === 'object' && typeof node.$ref === 'string') {
            const target = this.byId.get(node.$ref);
            if (!target) throw new Error(`${this.name}: the reference to '${node.$ref}' does not exist.`);
            return target;
        }
        return node;
    }

    /** Reads `obj[key]`, following a reference. Returns undefined/null as stored. */
    get(obj, key) {
        return obj == null ? undefined : this.deref(obj[key]);
    }

    /** Array items with references followed. Missing or null arrays yield []. */
    items(array) {
        return Array.isArray(array) ? array.map(item => this.deref(item)) : [];
    }

    /** Creates a referenceable object: `$id` is always the first property. */
    create(properties = {}) {
        const id = String(++this.maxId);
        const node = { $id: id, ...properties };
        this.byId.set(id, node);
        return node;
    }

    /** Registers definitions inside a subtree that was built by hand or imported. */
    adopt(node) {
        this.#index(node);
        return node;
    }

    /** A `{"$ref"}` pointing at a referenceable object. */
    ref(target) {
        if (target === null || typeof target !== 'object' || typeof target.$id !== 'string') {
            throw new Error(`${this.name}: only objects with an $id can be referenced.`);
        }
        return { $ref: target.$id };
    }

    /**
     * Restores Json.NET's invariants in place:
     *  - every definition precedes its references in document order;
     *  - a definition that is still referenced but no longer in the tree (its
     *    owner was removed) moves to the first place that references it;
     *  - a definition appears exactly once.
     * References whose definition never existed are left alone and reported.
     * @returns {string[]} ids of dangling references
     */
    normalize() {
        // Where each definition currently sits in the tree.
        const location = new Map();
        const locate = (node, parent, key) => {
            if (node === null || typeof node !== 'object') return;
            if (Array.isArray(node)) {
                for (let i = 0; i < node.length; i++) locate(node[i], node, i);
                return;
            }
            if (typeof node.$id === 'string') location.set(node.$id, { parent, key });
            for (const k of Object.keys(node)) locate(node[k], node, k);
        };
        locate(this.root, null, null);

        const seen = new Set();
        const dangling = [];
        const visit = (node, parent, key) => {
            if (node === null || typeof node !== 'object') return;
            if (Array.isArray(node)) {
                for (let i = 0; i < node.length; i++) visit(node[i], node, i);
                return;
            }
            if (typeof node.$ref === 'string') {
                const id = node.$ref;
                if (seen.has(id)) return;
                const definition = this.byId.get(id);
                if (!definition) {
                    dangling.push(id);
                    return;
                }
                // The definition comes later (or was detached): move it here and
                // leave a reference where it used to be.
                const previous = location.get(id);
                if (previous?.parent) previous.parent[previous.key] = { $ref: id };
                parent[key] = definition;
                location.set(id, { parent, key });
                visit(definition, parent, key);
                return;
            }
            if (typeof node.$id === 'string') {
                if (seen.has(node.$id)) {
                    // Already emitted earlier (it was pulled out of a detached subtree).
                    if (parent) parent[key] = { $ref: node.$id };
                    return;
                }
                seen.add(node.$id);
                if (!this.byId.has(node.$id)) this.#register(node.$id, node);
            }
            for (const k of Object.keys(node)) visit(node[k], node, k);
        };
        visit(this.root, null, null);
        return dangling;
    }

    serialize() {
        this.normalize();
        return stringify(this.root);
    }

    get hasChanges() {
        return this.serialize() !== this.originalText;
    }

    /** Marks the current content as the saved baseline. */
    acceptChanges() {
        this.originalText = this.serialize();
    }
}
