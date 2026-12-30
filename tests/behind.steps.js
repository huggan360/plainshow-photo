window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.q = (s) => document.querySelector(s); window.qa = (s) => [...document.querySelectorAll(s)]; window.until = async (what, test, ms = 30000) => { const end = performance.now() + ms; for (;;) { let v; try { v = await test(); } catch {} if (v) return v; if (performance.now() > end) throw Error('waited for ' + what + ' ' + (q('.pe-error')?.textContent ?? '')); await wait(40); } };
window.go = async (name) => { (await until(name, () => qa('.pe-thumb').find((e) => e.title === name + '.jpg'))).click(); await wait(150); await until('open', () => q('.pe-picture').style.visibility === 'visible' && q('.pe-bar__name').textContent.includes(name)); };
window.key = (k, more) => dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...more })); window.text = (sel, x) => qa(sel).find((e) => e.textContent.trim() === x);
window.slide = (label, v) => { const i = qa('.pe-panel input[type=range]').find((e) => e.getAttribute('aria-label') === label); if (!i) throw Error('no ' + label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return wait(70); };
window.click = async (x, y) => { const p = q('.pe-picture'), c = q('.pe-picture canvas'), r = c.getBoundingClientRect(); p.setPointerCapture = () => {}; const o = { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: r.left + r.width * x, clientY: r.top + r.height * y }; c.dispatchEvent(new PointerEvent('pointerdown', o)); await wait(20); c.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); await wait(60); };
window.depth = () => qa('.pe-panel input[type=range]').find((e) => e.getAttribute('aria-label') === 'Depth of the light')?.value;
window.lightBehind = async (object, place) => { key('g'); await wait(120); text('.ps-btn', 'Add a light').click(); await wait(120); text('.ps-btn', 'Place the light').click(); await wait(50); await click(...place); text('.pe-tabs button', 'Behind something').click(); await wait(60); const hint = q('.pe-hint')?.textContent; await click(...object); const t = performance.now(), v = await until('the depth', () => depth(), 50000); await wait(200); return hint + ' ' + v + ', ' + Math.round(performance.now() - t) + ' ms'; };
await go('p177'); const r = await lightBehind([.51, .6], [.52, .5]); await slide('Glow', 85); await slide('Size', 45); await wait(400); return r;
----
await slide('Light rays', 80); await slide('Glow', 60); await wait(500); return 'rays past the hiker';
----
await slide('Depth of the light', 100); await wait(400); return 'up close again';
----
await go('p1011'); const r = await lightBehind([.5, .55], [.5, .45]); await slide('Glow', 85); await slide('Size', 45); await wait(400); return r;
----
await slide('Light on the scene', 80); await wait(500); return 'light on the scene from behind';
----
await go('p1027'); const r = await lightBehind([.45, .5], [.3, .4]); await slide('Glow', 85); await slide('Size', 50); await wait(400); key('z', { ctrlKey: true }); key('z', { ctrlKey: true }); key('z', { ctrlKey: true }); await wait(300); const gone = depth() === undefined; for (let i = 0; i < 3; i++) key('z', { ctrlKey: true, shiftKey: true }); await wait(400); return r + ', undone: ' + gone + ', redone: ' + depth();
----
await go('p10'); const r = await lightBehind([.52, .5], [.52, .42]); await slide('Glow', 85); await slide('Size', 40); await slide('Light rays', 60); await wait(400); return r;
----
text('.pe-tabs button', 'In front').click(); await wait(400); if (depth() !== undefined) throw Error('still behind'); return 'in front';
