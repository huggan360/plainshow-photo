pc
await until('photos', () => qa('.cloud-photo img').length >= 3); await until('RAW badge', () => q('.cloud-raw')); const tile = await until('the jpg', () => q('.cloud-photo__open[aria-label="truck.jpg"]')); tile.closest('.cloud-photo').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300 })); await until('menu', () => text('.ps-dropdown__item', 'Edit photo')); return 'right click offers ' + qa('.cloud-menu__panel .ps-dropdown__item').map((e) => e.textContent).join(', ');
----
pc
q('.cloud-photo__open[aria-label="truck.jpg"]').click(); const pen = await until('the pen', () => q('.cloud-viewer [aria-label="Edit photo"]')); setTimeout(() => pen.click(), 50); return 'pen in the viewer';
----
phone
await until('photos', () => qa('.cloud-photo img').length >= 3); const tile = q('.cloud-photo__open[aria-label="truck.jpg"]'); tile.click(); const pen = await until('the pen', () => q('.cloud-viewer [aria-label="Edit photo"]')); setTimeout(() => pen.click(), 50); return 'opened on the phone too';
----
pc
await until('the editor', () => q('.pe-picture')?.style.visibility === 'visible'); await until('strip', () => qa('.pe-strip img').length >= 3); window.slide = (name, v) => { const s = qa('input[type=range]').find((e) => e.getAttribute('aria-label') === name || e.closest('label,div')?.textContent.includes(name)); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(s, v); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); s.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return s; }; for (const name of ['Contrast', 'Shadows', 'Exposure']) { slide(name, 0); await wait(80); } slide('Exposure', 1); await until('saved', () => /All edits saved|Synced/.test(q('.pe-sync').textContent)); return 'editor open with ' + qa('.pe-strip img').length + ' photos, exposure set';
----
phone
await until('the editor', () => q('.pe-picture')?.style.visibility === 'visible'); const s = () => qa('input[type=range]').find((e) => e.getAttribute('aria-label') === 'Exposure'); const t0 = performance.now(); await until('the edit from the computer', () => s() && Number(s().value) === 1); return 'the edit is on the phone after ' + Math.round(performance.now() - t0) + ' ms';
----
pc offline
await wait(300); slide('Contrast', 40); await until('kept here', () => q('.pe-sync').textContent.includes('syncs when online')); return 'offline: ' + q('.pe-sync').textContent;
----
phone
const s = (n) => qa('input[type=range]').find((e) => e.getAttribute('aria-label') === n); const x = s('Shadows'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(x, 30); x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); await until('saved', () => /All edits saved|Synced/.test(q('.pe-sync').textContent)); await wait(1000); if (Number(s('Contrast').value) === 40) throw Error('contrast came through a cut line'); return 'phone changed shadows meanwhile';
----
pc online
const s = (n) => Number(qa('input[type=range]').find((e) => e.getAttribute('aria-label') === n).value); await until('both edits here', () => s('Shadows') === 30 && s('Contrast') === 40 && /All edits saved|Synced/.test(q('.pe-sync').textContent)); return 'back online: both edits kept';
----
phone
const s = (n) => Number(qa('input[type=range]').find((e) => e.getAttribute('aria-label') === n).value); await until('both edits there', () => s('Shadows') === 30 && s('Contrast') === 40 && s('Exposure') === 1); return 'phone has all three';
----
pc
await wait(2500); setTimeout(() => q('[aria-label="Back"]').click(), 50); return 'left the editor';
----
pc
const img = await until('edited picture in the gallery', () => { const i = q('.cloud-photo__open[aria-label="truck.jpg"] img'); return i?.src.includes('/preview?v=') && i.naturalWidth > 100 && i; }, 14000); await until('edited mark', () => q('.cloud-photo .bx-slider-alt')); return 'gallery shows the edited photo, ' + img.naturalWidth + ' px wide';
