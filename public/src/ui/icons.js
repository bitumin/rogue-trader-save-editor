// Inline SVG icons (24x24, stroke based). Drawn for this project; no icon font.

const PATHS = {
    open: 'M3 7h6l2 2h10v10H3z',
    save: 'M5 3h12l4 4v14H3V3zM7 3v6h8V3M7 21v-7h10v7',
    saveAs: 'M5 3h12l4 4v6M3 3v18h8M7 3v6h8V3M15 19l2 2 4-5',
    overview: 'M3 12a9 9 0 1 1 18 0M12 12l4-5M5 19h14',
    characters: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6 8-6s8 2 8 6',
    inventory: 'M4 8h16l-1.5 12h-13zM8 8V6a4 4 0 0 1 8 0v2',
    dynasty: 'M4 20V9l4 3 4-7 4 7 4-3v11zM4 20h16',
    about: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5',
    plus: 'M12 5v14M5 12h14',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
    unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5',
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    close: 'M6 6l12 12M18 6L6 18',
    folder: 'M3 6h6l2 2h10v11H3z',
    file: 'M6 3h8l5 5v13H6zM14 3v5h5',
    download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
    upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
    reload: 'M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5',
    warning: 'M12 3l10 18H2zM12 10v5M12 18v.5',
    help: 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2 6.4 20.3l1.2-6.3L3 9.6l6.3-.8z',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
    external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
    check: 'M5 12l5 5 9-10',
    swap: 'M7 7h13l-3-3M17 17H4l3 3',
};

/** @param {keyof typeof PATHS} name */
export function icon(name, size = 18) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', PATHS[name] ?? PATHS.about);
    svg.append(path);
    return svg;
}
