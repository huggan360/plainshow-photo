export type Words = Record<string, string>;
let words: Words = {};
export const useWords = (next: Words) => { words = next; };
/** Texts that read differently for one. */
const ONE: Words = {
    '{n} photos': '1 photo', '{n} minutes ago': '1 minute ago', '{n} hours ago': '1 hour ago', 'Edits pasted to {n} photos.': 'Edits pasted to 1 photo.', 'Edits removed from {n} photos.': 'Edits removed from 1 photo.', 'Preset used on {n} photos.': 'Preset used on 1 photo.',
    'Remove every edit from {n} photos? The originals are not touched.': 'Remove every edit from 1 photo? The original is not touched.',
};
/** The English text is the key; {name} placeholders are filled in after translating. */
export const t = (text: string, values: Record<string, string | number> = {}) => {
    const key = values.n === 1 ? ONE[text] ?? text : text;
    return (words[key] ?? key).replace(/\{(\w+)\}/g, (all, key) => String(values[key] ?? all));
};
