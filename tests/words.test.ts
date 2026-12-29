import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { words } from './tools/words.ts';

const all = words('.'), holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
for (const lang of ['sv', 'nl']) test(`every text is translated: ${lang}`, () => {
    const have = JSON.parse(readFileSync(`lang/${lang}.json`, 'utf8')) as Record<string, string>;
    assert.deepEqual(all.filter((w) => !have[w]), [], 'missing');
    assert.deepEqual(Object.keys(have).filter((w) => !all.includes(w) && !w.includes('1 photo')), [], 'no longer used');
    assert.deepEqual(Object.entries(have).filter(([k, v]) => holes(k) !== holes(v)).map(([k]) => k), [], 'placeholders');
    assert.deepEqual([...Object.keys(have), ...Object.values(have)].filter((v) => v.includes('·')), [], 'middle dots');
});
