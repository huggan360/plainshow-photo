window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.q = (s) => document.querySelector(s); window.qa = (s) => [...document.querySelectorAll(s)]; window.until = async (what, test, ms = 30000) => { const end = performance.now() + ms; for (;;) { let v; try { v = await test(); } catch {} if (v) return v; if (performance.now() > end) throw Error('waited for ' + what + ' ' + (q('.pe-error')?.textContent ?? '')); await wait(40); } };
window.press = (k, more) => dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...more })); window.tile = (name) => qa('.pe-frame').find((e) => e.textContent.trim() === name);
await until('open', () => q('.pe-picture')?.style.visibility === 'visible', 50000); press('t'); await wait(150); for (const b of qa('.pe-panel .pe-section > header > button[aria-expanded=false]')) b.click(); await until('previews', () => qa('.pe-frame img').length === qa('.pe-frame').length && qa('.pe-frame').length > 60, 40000); if (q('.pe-error')) throw Error(q('.pe-error').textContent); return qa('.pe-frame').length + ' frames in ' + qa('.pe-panel .pe-section').length + ' categories';
----
tile('Oak').click(); await until('worn', () => tile('Oak').getAttribute('aria-pressed') === 'true'); await until('width', () => q('.pe-worn input[type=range]')); await wait(500); return 'oak';
----
const i = q('.pe-worn input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 180); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); q('.pe-paints button[aria-label="#22324a"]').click(); await wait(500); return 'wider and blue';
----
tile('Torn paper').click(); await wait(500); if (qa('.pe-paints button')[0].getAttribute('aria-pressed') !== 'true') throw Error('kept the color'); return 'torn';
----
tile('The photo, blurred').click(); await wait(600); if (q('.pe-paints')) throw Error('offers a color it has no use for'); return 'blurred';
----
press('z', { ctrlKey: true }); await until('undone', () => tile('Torn paper').getAttribute('aria-pressed') === 'true'); tile('No frame').click(); await until('none', () => tile('No frame').getAttribute('aria-pressed') === 'true' && !q('.pe-worn')); return 'undo and no frame';
