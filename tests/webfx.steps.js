pc
const all = (await (await fetch('/index.php/apps/plainshow/api/web/photos?limit=200')).json()).items; window.p = all.find((x) => x.name === 'p177.jpg'); sessionStorage.setItem('plainshow-photo', JSON.stringify([String(p.id), String(all.find((x) => x.name === 'p274.jpg').id)])); setTimeout(() => location.assign('/index.php/apps/plainshow_photo/edit?photo=' + p.id), 30); return 'found';
----
pc
await until('the editor', () => q('.pe-picture')?.style.visibility === 'visible'); q('[aria-label="Effects (G)"]').click(); await until('mist can be changed here', () => qa('.pe-section').some((e) => e.textContent.startsWith('Mist'))); return qa('.pe-kinds button').map((e) => e.textContent).join();
----
pc
qa('.pe-thumb')[1].click(); await wait(300); await until('the other', () => q('.pe-bar__name').textContent.includes('p274') && q('.pe-picture').style.visibility === 'visible'); if (qa('.pe-section').some((e) => e.textContent.startsWith('Mist'))) throw Error('offers depth without a map'); text('.pe-kinds button', 'City lights').click(); await wait(600); if (q('.pe-error')) throw Error(q('.pe-error').textContent); return qa('.pe-kinds button').map((e) => e.textContent).join();
----
pc
q('[aria-label="Edit (E)"]').click(); await wait(100); const s = qa('.pe-section').find((e) => e.textContent.startsWith('Presets')); s.querySelector('button').click(); (await until('the shared preset', () => text('.pe-presets button', 'From the web'))).click(); await wait(500); return 'preset used on the web';
