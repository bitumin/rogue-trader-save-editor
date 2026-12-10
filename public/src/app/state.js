// Application state: the open save, where it came from, and whether it has
// unsaved edits. UI elements listen for events on the single `app` instance.
//
// Events: 'opened' (a save was opened, reopened or closed), 'edited' (the model
// changed), 'dirty' (the unsaved-changes flag flipped), 'busy', 'notice'.

import { Blueprints } from '../data/blueprints.js';
import { Game } from '../game/game.js';
import { nextManualSaveName, prepareHeaderForSave } from '../game/save-info.js';
import { SaveDocument } from '../save/save-document.js';
import * as files from './files.js';

class AppState extends EventTarget {
    /** @type {Game | null} */
    game = null;
    fileName = '';
    /** Snapshot of the file exactly as it was opened or last downloaded. @type {Blob | null} */
    originalBlob = null;
    dirty = false;
    busy = false;
    blueprints = new Blueprints();
    #blueprintsReady = null;
    #dirtyTimer = 0;

    /** Starts loading the blueprint index; opening a save waits for it. */
    loadBlueprints(url = 'data/blueprints.json') {
        this.#blueprintsReady ??= Blueprints.load(url)
            .then(async blueprints => {
                this.blueprints = blueprints;
                // Descriptions are a nicety: the editor works without them.
                await blueprints.loadDescriptions(url.replace(/[^/]*$/, 'descriptions.json')).catch(() => { });
                await blueprints.loadItemStats(url.replace(/[^/]*$/, 'item-stats.json')).catch(() => { });
            })
            .catch(error => {
                this.notify(`Names are unavailable: ${error.message} Identifiers will be shown instead.`, 'warning');
            });
        return this.#blueprintsReady;
    }

    #emit(type, detail) {
        this.dispatchEvent(new CustomEvent(type, { detail }));
    }

    notify(message, level = 'info') {
        this.#emit('notice', { message, level });
    }

    #setBusy(busy) {
        this.busy = busy;
        this.#emit('busy', busy);
    }

    #setDirty(dirty) {
        if (this.dirty === dirty) return;
        this.dirty = dirty;
        this.#emit('dirty', dirty);
    }

    /**
     * Opens a save. The file is copied into memory first, so the editor keeps
     * working if the file on disk changes or disappears.
     * @param {Blob} file
     * @param {{ name: string }} source
     */
    async open(file, source) {
        this.#setBusy(true);
        try {
            await this.loadBlueprints();
            const snapshot = new Blob([await file.arrayBuffer()], { type: 'application/zip' });
            const save = await SaveDocument.open(snapshot);
            this.game = new Game(save, this.blueprints);
            this.fileName = source.name;
            this.originalBlob = snapshot;
            this.#setDirty(false);
            this.#emit('opened');
            if (save.lossyParts.length > 0) {
                this.notify(`Heads up: ${save.lossyParts.join(', ')} uses formatting this editor cannot reproduce exactly. Editing still works, but keep a backup.`, 'warning');
            }
        }
        finally {
            this.#setBusy(false);
        }
    }

    close() {
        this.game = null;
        this.fileName = '';
        this.originalBlob = null;
        this.#setDirty(false);
        this.#emit('opened');
    }

    /** Throws away unsaved edits by reopening the file as it was opened or last saved. */
    async revert() {
        if (!this.originalBlob) return;
        await this.open(this.originalBlob, { name: this.fileName });
    }

    /** Call after any model mutation. */
    edited() {
        this.#emit('edited');
        clearTimeout(this.#dirtyTimer);
        this.#dirtyTimer = setTimeout(() => {
            if (this.game) this.#setDirty(this.game.save.hasChanges);
        }, 250);
    }

    /**
     * Downloads the edited save. The opened file is never modified.
     * @param {string} [label] when given, the download becomes a new manual save with
     *   this name in the game's load screen; otherwise it keeps the opened save's identity
     */
    async save(label) {
        if (!this.game) return;
        const game = this.game;
        const base = this.fileName.replace(/\.bck$/, '') || 'Manual_1_Edited.zks';
        const name = label ? nextManualSaveName([], label) : base;
        this.#setBusy(true);
        const undoHeader = prepareHeaderForSave(game, label ? { fileName: name, name: label } : {});
        try {
            const { blob, dangling } = await game.save.build();
            // Reopen what was built before handing it over: a file the editor
            // cannot read back must never replace a working save.
            const reopened = await SaveDocument.open(blob);
            files.download(blob, name);

            this.game = new Game(reopened, this.blueprints);
            this.fileName = name;
            this.originalBlob = blob;
            this.#setDirty(false);
            this.#emit('opened');
            this.notify(`Downloaded ${name}. Move it into your Saved Games folder.`, 'success');
            if (dangling.length > 0) {
                this.notify(`${dangling.length} internal reference(s) could not be resolved; they were left as found.`, 'warning');
            }
        }
        catch (error) {
            undoHeader?.();
            throw error;
        }
        finally {
            this.#setBusy(false);
        }
    }

    /** Downloads the file exactly as it was when opened (or last saved). */
    downloadOriginal() {
        if (this.originalBlob) files.download(this.originalBlob, `original-${this.fileName}`);
    }
}

export const app = new AppState();
