pc
const all = (await (await fetch('/index.php/apps/plainshow/api/web/photos?limit=200')).json()).items; window.p = all.find((x) => x.name === 'p177.jpg'); sessionStorage.setItem('plainshow-photo', JSON.stringify([String(p.id), String(all.find((x) => x.name === 'p274.jpg').id)])); setTimeout(() => location.assign('/index.php/apps/plainshow_photo/edit?photo=' + p.id), 30); return 'found';
----
pc
await until('the editor', () => q('.pe-picture')?.style.visibility === 'visible'); q('[aria-label="Effects (G)"]').click(); await until('mist can be changed here', () => qa('.pe-section').some((e) => e.textContent.startsWith('Mist'))); return 'mist can be changed';
----
pc
qa('.pe-thumb')[1].click(); await wait(300); await until('the other', () => q('.pe-bar__name').textContent.includes('p274') && q('.pe-picture').style.visibility === 'visible'); if (qa('.pe-section').some((e) => e.textContent.startsWith('Mist'))) throw Error('offers depth without a map'); q('[aria-label="Presets (P)"]').click(); await wait(100); for (const x of qa('.pe-presets .pe-section > header > button[aria-expanded=false]')) x.click(); (await until('City lights', () => text('.pe-preset__use', 'City lights'))).click(); await wait(900); if (q('.pe-error')) throw Error(q('.pe-error').textContent); await until('previews', () => qa('.pe-preset__look img').length === qa('.pe-preset').length); return qa('.pe-preset').length + ' presets with previews, note: ' + q('.pe-presets .pe-help').textContent;
----
pc
q('[aria-label="Presets (P)"]').click(); await wait(100); (await until('the shared preset', () => text('.pe-preset__use', 'From the web'))).click(); await wait(500); return 'preset used on the web';
