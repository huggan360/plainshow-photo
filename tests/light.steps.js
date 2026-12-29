window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.q = (s) => document.querySelector(s); window.qa = (s) => [...document.querySelectorAll(s)]; window.until = async (what, test, ms = 30000) => { const end = performance.now() + ms; for (;;) { let v; try { v = await test(); } catch {} if (v) return v; if (performance.now() > end) throw Error('waited for ' + what + ' ' + (q('.pe-error')?.textContent ?? '')); await wait(40); } };
window.go = async (name) => { (await until(name, () => qa('.pe-thumb').find((e) => e.title === name + '.jpg'))).click(); await wait(150); await until('open', () => q('.pe-picture').style.visibility === 'visible' && q('.pe-bar__name').textContent.includes(name)); };
window.section = async (name) => { const s = await until(name, () => qa('.pe-section').find((e) => e.querySelector('header').textContent.trim() === name)); if (!s.classList.contains('is-open')) s.querySelector('button').click(); await wait(60); s.scrollIntoView(); return s; };
window.slide = async (name, label, v) => { const s = await section(name), i = [...s.querySelectorAll('input[type=range]')].find((e) => e.getAttribute('aria-label') === label); if (!i) throw Error('no ' + label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); await wait(60); };
window.values = () => Object.fromEntries(qa('.pe-section input[type=range]').map((e) => [e.getAttribute('aria-label'), e.value]).slice(0, 6));
window.pick = async (name, label) => { [...(await section(name)).querySelectorAll('.pe-tabs button')].find((b) => b.textContent === label).click(); await wait(350); };
await go('p122'); await until('auto', () => q('[aria-label="Automatic light"]')).then((b) => b.click()); await until('light', () => values().Exposure !== '0' || values().Whites !== '0'); return JSON.stringify(values());
----
await go('p10'); q('[aria-label="Automatic light"]').click(); await until('light', () => values().Exposure !== '0' || values().Whites !== '0'); return JSON.stringify(values());
----
await go('p984'); q('[aria-label="Automatic light"]').click(); await until('light', () => values().Exposure !== '0' || values().Whites !== '0'); return JSON.stringify(values());
----
await go('p1027'); q('[aria-label="Automatic light"]').click(); await until('light', () => values().Exposure !== '0' || values().Whites !== '0'); return JSON.stringify(values());
----
await go('p1011'); await slide('Vignette', 'Strength', -85); await slide('Vignette', 'Shape', -100); await slide('Vignette', 'Feather', 25); await slide('Vignette', 'Midpoint', 75); await wait(300); return 'square';
----
await slide('Vignette', 'Shape', 100); await slide('Vignette', 'Midpoint', 35); const s = await section('Vignette'); [...s.querySelectorAll('button')].find((b) => b.textContent === 'Place the middle').click(); await wait(80); const c = q('.pe-picture canvas').getBoundingClientRect(), at = (type) => q('.pe-picture canvas').dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: c.left + c.width * .4, clientY: c.top + c.height * .45 })); q('.pe-picture').setPointerCapture = () => {}; at('pointerdown'); at('pointerup'); await wait(350); if (q('.pe-hint')) throw Error('still placing'); return 'round, around the person';
----
(await section('Vignette')).querySelector('[title=Reset]').click(); await slide('Blur vignette', 'Strength', 80); await pick('Blur vignette', 'Zoom'); return 'zoom';
----
await pick('Blur vignette', 'Spin'); return 'spin';
----
await go('p274'); await slide('Blur vignette', 'Strength', 70); await pick('Blur vignette', 'Lens'); return 'lens';
----
await pick('Blur vignette', 'Motion'); return 'motion';
