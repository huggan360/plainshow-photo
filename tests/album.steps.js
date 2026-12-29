alice
window.api = async (path, json, method = 'POST') => { const b = JSON.parse(q('#cloud-boot').textContent); const r = await fetch(b.apiBase + path, { method, headers: { requesttoken: b.requestToken, 'Content-Type': 'application/json' }, body: JSON.stringify(json) }); if (!r.ok) throw Error(path + ' ' + r.status); return r.json(); }; const list = (await (await fetch(JSON.parse(q('#cloud-boot').textContent).apiBase + '/api/web/photos?limit=240', { headers: { requesttoken: JSON.parse(q('#cloud-boot').textContent).requestToken } })).json()).items, ids = ['Birdie.jpg', 'Frog.jpg', 'Gorilla.jpg', 'Library.jpg'].map((n) => list.find((p) => p.name === n).id); const a = await api('/api/web/albums', { name: 'Trip' }); await api(`/api/web/albums/${a.id}/photos`, { ids }); await api(`/api/web/albums/${a.id}/people`, { person: 'bob' }); setTimeout(() => { location.href = '/photos/albums/' + a.id; }, 50); return 'album made and shared';
----
alice
await until('album', () => qa('.cloud-photo img').length === 4); const b = await until('edit album', () => text('.ps-btn', 'Edit album')); setTimeout(() => b.click(), 50); return 'album page has Edit album';
----
alice
await until('the editor', () => q('.pe-picture')?.style.visibility === 'visible'); await until('whole album in the strip', () => qa('.pe-strip img').length === 4); const s = qa('input[type=range]').find((e) => e.getAttribute('aria-label') === 'Saturation'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(s, -100); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); await until('saved', () => /All edits saved|Synced/.test(q('.pe-sync').textContent)); dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true })); const d = await until('what to copy', () => q('[role=dialog], dialog')); const boxes = d.querySelectorAll('input[type=checkbox]').length; [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Copy').click(); await wait(200); dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true })); await wait(200); dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true })); const seen = new Set(); await until('finishing starts', () => { const j = q('.pe-job'); if (j) seen.add(j.textContent); return [...seen].some((x) => x.includes('Finishing')); }); await until('all finished', () => { const j = q('.pe-job'); if (j) seen.add(j.textContent); return !j; }, 25000); return boxes + ' choices, pasted to the album: ' + [...seen].join(' | ');
----
alice
await wait(2000); setTimeout(() => q('[aria-label="Back"]').click(), 50); return 'back to the album';
----
alice
const n = await until('four edited photos', () => { const i = qa('.cloud-photo img').filter((e) => e.src.includes('/preview?v=') && e.naturalWidth); return i.length === 4 && i.length; }, 14000); return n + ' photos show their edits in the album';
----
bob
setTimeout(() => { location.href = '/photos/albums'; }, 50); return 'going to the albums';
----
bob
const a = await until('the shared album', () => q('.cloud-album')); setTimeout(() => a.click(), 50); return 'sees ' + a.textContent;
----
bob
await until('edited photos', () => qa('.cloud-photo img').filter((e) => e.src.includes('/preview?v=') && e.naturalWidth).length === 4, 14000); if (text('.ps-btn', 'Edit album')) throw Error('may edit someone else\'s photos'); q('.cloud-photo__open').click(); await until('viewer', () => q('.cloud-viewer img')?.naturalWidth); if (q('.cloud-viewer [aria-label="Edit photo"]')) throw Error('pen on someone else\'s photo'); return 'sees the edited photos, without a pen';
