window.until = async (what, test, ms = 15000) => { const end = performance.now() + ms; while (!test()) { if (performance.now() > end) throw Error('waited for ' + what); await new Promise((r) => setTimeout(r, 50)); } };
window.q = (s) => document.querySelector(s); window.byText = (s, text) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === text);
window.slide = (label, value) => { const e = document.querySelector(`input[type=range][aria-label="${label}"]`); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); };
window.point = (type, u, v, more = {}) => { const e = q('.pe-picture canvas'), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, buttons: 1, clientX: r.left + u * r.width, clientY: r.top + v * r.height, ...more })); };
window.wait = (ms) => new Promise((r) => setTimeout(r, ms)); Element.prototype.setPointerCapture = () => {};
await until('the RAW', () => q('.pe-picture')?.style.visibility === 'visible'); await until('thumbnails', () => document.querySelectorAll('.pe-thumb img').length === 4, 25000);
return 'opened ' + q('.pe-meta').textContent;
----
slide('Exposure', .6); slide('Highlights', -60); slide('Shadows', 45); slide('Vibrance', 30); await wait(1100);
if (edits.get('sony.ARW').settings['light.exposure'] !== .6) throw Error('not saved'); return 'autosaved ' + JSON.stringify(edits.get('sony.ARW').settings);
----
q('[aria-label="Masking (W)"]').click(); await wait(80); byText('.pe-kinds button', 'Subject').click(); await until('progress', () => q('.pe-job progress')); const seen = q('.pe-job').textContent;
await until('the mask', () => !q('.pe-job')); byText('.pe-kinds button', 'Linear gradient').click(); await wait(60); point('pointerdown', .5, .05); await wait(40); point('pointermove', .5, .5); await wait(40); point('pointerup', .5, .5); await wait(900);
const m = Object.values(edits.get('sony.ARW').masks); if (m.length !== 2 || m.find((x) => x.name === 'Subject').parts[0].computedFor !== '1') throw Error(JSON.stringify(m)); return 'masks, status said: ' + seen;
----
slide('Exposure', -1.2); await wait(60); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true })); await wait(150); if (!q('.pe-dialog')) throw Error('no copy dialog'); return 'copy dialog';
----
byText('.pe-dialog footer button', 'Copy').click(); await wait(80); const th = document.querySelectorAll('.pe-thumb'); th[1].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); th[3].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); await wait(80);
document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true })); await until('bulk paste', () => edits.has('view.jpg') && !q('.pe-job')); const v = edits.get('view.jpg'), p = Object.values(v.masks);
if (v.settings['light.exposure'] !== .6 || p.length !== 1 || p[0].parts[0].computedFor) throw Error(JSON.stringify(v)); if (edits.has('nikon.NEF')) throw Error('pasted to an unselected photo'); return 'pasted to 3 photos, AI mask queued';
----
document.querySelectorAll('.pe-thumb')[3].click(); await until('the JPEG', () => edits.get('view.jpg') && Object.values(edits.get('view.jpg').masks)[0].parts[0].computedFor === '1'); q('[aria-label="Crop (R)"]').click(); await wait(80); slide('Straighten', 6); byText('.pe-tabs button', '1:1').click(); await wait(900);
return 'AI mask found again; crop ' + JSON.stringify(edits.get('view.jpg').settings['geometry.crop'].map((n) => +n.toFixed(3)));
----
document.querySelectorAll('.pe-thumb')[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 820 })); await wait(80); if (!q('.pe-menu')) throw Error('no menu'); return 'right-click menu';
----
document.body.click(); q('.pe-menu')?.remove; document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true })); await wait(150); byText('.pe-dialog footer button', 'Save').click(); await until('the export', () => window.savedFile, 20000); const c = new OffscreenCanvas(1, 1); return 'saved ' + JSON.stringify(savedFile);
