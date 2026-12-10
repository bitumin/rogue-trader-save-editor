// Hash routing and small helpers shared by the shell and the pages.

import { isAbort } from '../app/files.js';
import { app } from '../app/state.js';

/** Runs a user action, reporting failures as a notice. Dismissed pickers are silent. */
export async function attempt(action) {
    try {
        return await action();
    }
    catch (error) {
        if (!isAbort(error)) {
            console.error(error);
            app.notify(error?.message ?? String(error), 'error');
        }
        return undefined;
    }
}

/** Current route as `{ page, args }`, e.g. #/characters/<id>/stats. */
export function currentRoute() {
    const [page = '', ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    return { page, args };
}

export function navigate(page, ...args) {
    const hash = `#/${[page, ...args].map(encodeURIComponent).join('/')}`;
    if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = hash;
}

/** Updates the address without re-rendering the page (for in-page selections). */
export function replaceRoute(page, ...args) {
    history.replaceState(null, '', `#/${[page, ...args].map(encodeURIComponent).join('/')}`);
}

/** Save names carry the campaign id as a suffix (`Name_<32 hex>`); hide it. */
export function displaySaveName(name) {
    return String(name ?? '').replace(/_[0-9a-f]{32}$/i, '') || 'Unnamed save';
}
