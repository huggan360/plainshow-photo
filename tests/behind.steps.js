window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.q = (s) => document.querySelector(s); window.qa = (s) => [...document.querySelectorAll(s)]; window.until = async (what, test, ms = 30000) => { const end = performance.now() + ms; for (;;) { let v; try { v = await test(); } catch {} if (v) return v; if (performance.now() > end) throw Error('waited for ' + what + ' ' + (q('.pe-error')?.textContent ?? '')); await wait(40); } };
window.go = async (name) => { (await until(name, () => qa('.pe-thumb').find((e) => e.title === name + '.jpg'))).click(); await wait(150); await until('open', () => q('.pe-picture').style.visibility === 'visible' && q('.pe-bar__name').textContent.includes(name)); };
window.key = (k, more) => dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...more })); window.text = (sel, x) => qa(sel).find((e) => e.textContent.trim() === x);
window.slide = (label, v) => { const i = qa('.pe-panel input[type=range]').find((e) => e.getAttribute('aria-label') === label); if (!i) throw Error('no ' + label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return wait(70); };
window.click = async (x, y) => { const p = q('.pe-picture'), c = q('.pe-picture canvas'), r = c.getBoundingClientRect(); p.setPointerCapture = () => {}; const o = { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: r.left + r.width * x, clientY: r.top + r.height * y }; c.dispatchEvent(new PointerEvent('pointerdown', o)); await wait(20); c.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); await wait(60); };
window.depth = () => qa('.pe-panel input[type=range]').find((e) => e.getAttribute('aria-label') === 'Depth of the light')?.value;
window.red = () => Number(q('.pe-picture').dataset.marked ?? 0);
window.over = async (x, y) => { const c = q('.pe-picture canvas'), r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: r.left + r.width * x, clientY: r.top + r.height * y })); };
window.light = async (x, y) => { key('g'); await wait(120); text('.ps-btn', 'Add a light').click(); await wait(120); text('.ps-btn', 'Place the light').click(); await wait(60); if (!q('.pe-picture').style.cursor.includes('svg')) throw Error('no cursor'); await click(x, y); const t = performance.now(); await until('the depth', depth, 50000); await wait(200); return depth() + ', ' + Math.round(performance.now() - t) + ' ms'; };
await go('p177'); const r = await light(.51, .6); await slide('Glow', 85); await slide('Size', 45); await slide('Light rays', 75); await wait(400); return 'behind by itself at ' + r;
----
await slide('Depth of the light', 100); await wait(400); if (text('.pe-tabs button', 'In front').getAttribute('aria-pressed') !== 'true') throw Error('not in front'); return 'in front';
----
text('.pe-tabs button', 'Automatic').click(); await wait(300); const auto = depth(), was = red(); text('.ps-btn', 'Behind an object').click(); await wait(60); const t = performance.now(); await over(.52, .5); await until('red', () => red() > was + 1, 40000); await wait(100); return 'automatic ' + auto + ', red ' + was + ' to ' + red() + '% after ' + Math.round(performance.now() - t) + ' ms: ' + q('.pe-hint').textContent;
----
const t = performance.now(); await over(.1, .8); await wait(1200); const other = red(); await over(.52, .5); await wait(1200); await click(.52, .5); await until('chosen', () => Number(depth()) >= 0 && !q('.pe-hint'), 20000); await wait(600); return 'elsewhere ' + other + '%, chosen ' + depth() + ', red ' + red();
----
await wait(2400); return 'red gone: ' + red();
----
await go('p1011'); const r = await light(.5, .3); await slide('Glow', 70); await slide('Light rays', 85); await slide('Light on the scene', 50); await wait(400); return r;
----
await go('p1027'); const r = await light(.45, .4); await slide('Glow', 80); await slide('Light rays', 80); await wait(400); key('z', { ctrlKey: true }); await wait(300); key('z', { ctrlKey: true, shiftKey: true }); await wait(300); return r;
----
await go('p10'); const r = await light(.52, .5); await slide('Glow', 80); await slide('Light rays', 80); await wait(400); return r;
