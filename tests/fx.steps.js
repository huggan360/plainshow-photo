window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.q = (s) => document.querySelector(s); window.qa = (s) => [...document.querySelectorAll(s)]; window.until = async (what, test, ms = 30000) => { const end = performance.now() + ms; for (;;) { let v; try { v = await test(); } catch {} if (v) return v; if (performance.now() > end) throw Error('waited for ' + what + ' ' + (q('.pe-error')?.textContent ?? '')); await wait(40); } };
window.go = async (name) => { (await until(name, () => qa('.pe-thumb').find((e) => e.title === name + '.jpg'))).click(); await wait(150); await until('open', () => q('.pe-picture').style.visibility === 'visible' && q('.pe-bar__name').textContent.includes(name)); };
window.tap = async (name) => { dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true })); await wait(80); for (const x of qa('.pe-presets .pe-section > header > button[aria-expanded=false]')) x.click(); const b = await until(name, () => qa('.pe-panel button').find((e) => e.textContent.trim() === name)); b.click(); await wait(200); await until('no work left', () => !qa('.pe-job').some((j) => /depth|Prepar|model|edges/i.test(j.textContent)), 45000); await wait(250); if (q('.pe-error')) throw Error(q('.pe-error').textContent); };
await go('p177'); dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true })); await tap('Golden hour'); return 'golden';
----
await tap('Morning mist'); return 'mist';
----
await tap('Depth blur'); return 'depth';
----
await go('p1027'); await tap('Dream'); return 'dream';
----
await go('p274'); await tap('City lights'); return 'night';
----
await go('p1011'); await tap('Old film'); return 'film';
----
await go('p399'); await tap('Golden hour'); return 'golden on a bright one';
----
await go('p28'); await tap('Morning mist'); return 'mist in a wood';
