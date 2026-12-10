// Local file access, kept deliberately simple: a save is opened with a plain
// file input (or dropped on the page) and the edited save is downloaded. This
// works the same in every browser and never touches the original file.

/** True when the user dismissed the picker; not an error worth reporting. */
export const isAbort = error => error?.name === 'AbortError';

/** Asks the user for a save file. @returns {Promise<File>} */
export function pickSaveFile() {
    return new Promise((resolve, reject) => {
        const input = document.createElement('input');
        input.type = 'file';
        // No `accept`: macOS greys out names such as "Quick_1.zks.bck" when one is set.
        input.addEventListener('change', () => {
            if (input.files?.[0]) resolve(input.files[0]);
            else reject(new DOMException('No file chosen', 'AbortError'));
        });
        input.addEventListener('cancel', () => reject(new DOMException('No file chosen', 'AbortError')));
        input.click();
    });
}

export function download(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
