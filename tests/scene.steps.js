window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.q = (s) => document.querySelector(s); window.qa = (s) => [...document.querySelectorAll(s)]; window.until = async (what, test, ms = 30000) => { const end = performance.now() + ms; for (;;) { let v; try { v = await test(); } catch {} if (v) return v; if (performance.now() > end) throw Error('waited for ' + what + ' ' + (q('.pe-error')?.textContent ?? '')); await wait(40); } };
window.go = async (name) => { (await until(name, () => qa('.pe-thumb').find((e) => e.title === name + '.jpg'))).click(); await wait(150); await until('open', () => q('.pe-picture').style.visibility === 'visible' && q('.pe-bar__name').textContent.includes(name)); };
window.light = async () => { const old = q('.pe-note')?.textContent; q('[aria-label="Automatic light"]').click(); const jobs = new Set(), t = performance.now(); const said = await until('light', () => { qa('.pe-job').forEach((j) => jobs.add(j.textContent.replace(/\d+\s*%/, ''))); const n = qa('body *').find((e) => !e.children.length && /^Light set/.test(e.textContent)); return n?.textContent; }, 20000); return said + ' ' + Math.round(performance.now() - t) + ' ms ' + [...jobs].join(' | '); };
await go('p1027'); return await light();
----
await wait(4200); await go('p274'); return await light();
----
await wait(4200); await go('p10'); return await light();
----
await wait(4200); q('[aria-label="Automatic light"]').click(); await wait(500); if (qa('.pe-job').length) throw Error('looked again'); return 'second time from memory';
