pc
const all = (await (await fetch('/index.php/apps/plainshow/api/web/photos?limit=200')).json()).items; window.p = all.find((x) => x.name === 'p177.jpg'); sessionStorage.setItem('plainshow-photo', JSON.stringify([String(p.id), String(all.find((x) => x.name === 'p274.jpg').id)])); setTimeout(() => location.assign('/index.php/apps/plainshow_photo/edit?photo=' + p.id), 30); return 'found';
----
pc
await until('the editor', () => q('.pe-picture')?.style.visibility === 'visible'); q('[aria-label="3D (D)"]').click(); await until('mist can be changed here', () => qa('.pe-section').some((e) => e.textContent.startsWith('Fog'))); return 'mist can be changed';
----
pc
q('[aria-label="3D (D)"]').click(); await wait(150); text('.ps-btn', 'Add a light').click(); (await until('place', () => text('.ps-btn', 'Place'))).click(); await until('hint', () => q('.pe-hint')); const c = q('.pe-picture canvas'), r = c.getBoundingClientRect(), o = { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: r.left + r.width * .51, clientY: r.top + r.height * .6 }; c.dispatchEvent(new PointerEvent('pointerdown', o)); c.dispatchEvent(new PointerEvent('pointerup', o)); await wait(400); const v = await until('depth', () => qa('input[type=range]').find((e) => e.getAttribute('aria-label') === 'Depth')?.value); if (v < 15 || v > 64) throw Error('depth ' + v); q('[aria-label="See it in 3D"]').click(); const m = await until('mesh', () => q('.pe-mesh')); if (Number(m.dataset.hits) < 20) throw Error('rays ' + m.dataset.hits); q('.pe-mesh__bar [aria-label="Close"]').click(); return 'light behind the hiker by itself, ' + v;
----
pc
qa('.pe-thumb')[1].click(); await wait(300); await until('the other', () => q('.pe-bar__name').textContent.includes('p274') && q('.pe-picture').style.visibility === 'visible'); if (qa('.pe-section').some((e) => e.textContent.startsWith('Fog'))) throw Error('offers depth without a map'); q('[aria-label="Presets (P)"]').click(); await wait(100); for (const x of qa('.pe-presets .pe-section > header > button[aria-expanded=false]')) x.click(); (await until('City lights', () => text('.pe-preset__use', 'City lights'))).click(); await wait(900); if (q('.pe-error')) throw Error(q('.pe-error').textContent); await until('previews', () => qa('.pe-preset__look img').length === qa('.pe-preset').length); return qa('.pe-preset').length + ' presets with previews, note: ' + (q('.pe-presets .pe-help')?.textContent ?? 'none');
----
pc
q('[aria-label="Presets (P)"]').click(); await wait(100); (await until('the shared preset', () => text('.pe-preset__use', 'From the web'))).click(); await wait(500); return 'preset used on the web';
