/** Pointers that show what a click on the photo does: a cross where it lands, and beside it what it is for. */
const SIGNS = {
    light: '<circle cx="24" cy="24" r="3.2"/><path d="M24 16.5v2M24 29.5v2M16.5 24h2M29.5 24h2M18.7 18.7l1.4 1.4M27.9 27.9l1.4 1.4M29.3 18.7l-1.4 1.4M20.1 27.9l-1.4 1.4"/>',
    object: '<path d="M17 21v-4h4M27 17h4v4M31 27v4h-4M21 31h-4v-4"/><circle cx="24" cy="24" r="3"/>',
    behind: '<path d="M17 19h9v9h-9z"/><path d="M29 22h2.5v9.500h-9.500v-1"/>',
    focus: '<circle cx="24" cy="24" r="6.500"/><circle cx="24" cy="24" r="1.500"/>',
    middle: '<ellipse cx="24" cy="24" rx="8" ry="6"/><path d="M24 22v4M22 24h4"/>',
    color: '<path d="M18 31l1-3.500 7-7 2.500 2.500-7 7zM25 19.500l4.500 4.500M27 21l2-2.500a1.700 1.700 0 0 1 2.500 2.500l-2.500 2"/>',
    linear: '<path d="M17 18h14M19 24h10M22 30h4"/>',
    radial: '<ellipse cx="24" cy="24" rx="8" ry="6" stroke-dasharray="3 2"/>',
    heal: '<path d="M18.500 25.500l7-7a2.800 2.800 0 0 1 4 4l-7 7a2.800 2.800 0 0 1-4-4zM22 22l4 4"/>',
    brush: '',
} as const;
export type Sign = keyof typeof SIGNS;
const made = new Map<Sign, string>();
export function pointer(sign: Sign): string {
    if (!made.has(sign)) {
        const lines = '<path d="M9 1.500v5M9 11.500v5M1.500 9h5M11.500 9h5"/>' + SIGNS[sign], svg = `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#000" stroke-opacity=".75" stroke-width="3.600">${lines}</g><g stroke="#fff" stroke-width="1.600">${lines}</g></svg>`;
        made.set(sign, `url("data:image/svg+xml,${encodeURIComponent(svg)}") 9 9, crosshair`);
    }
    return made.get(sign)!;
}
