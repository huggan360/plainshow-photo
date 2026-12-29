import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { cloud, cloudHost } from '../ui/cloud.ts';
import Editor from '../ui/Editor.tsx';
import { t, useWords } from '../ui/i18n.ts';

type Boot = { webroot: string; user: string; requestToken: string; api: string; cloud: string; words: Record<string, string> };
const boot = JSON.parse(document.getElementById('photo-boot')!.textContent!) as Boot, query = new URLSearchParams(location.search);
useWords(boot.words);
const base = boot.api.replace(/\/edit$/, ''), album = Number(query.get('album')) || 0, start = query.get('photo') ?? undefined;
const server = await cloud(boot.user, (app, path, init = {}) => {
    const headers: Record<string, string> = { requesttoken: boot.requestToken, 'X-Requested-With': 'XMLHttpRequest' }; let body = init.body;
    if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json); } else if (body) headers['Content-Type'] = 'application/octet-stream';
    return fetch((app === 'photo' ? base : boot.cloud) + path, { method: init.method, headers, body, credentials: 'same-origin' });
}, album);
// Cloud leaves the photos it was showing; a link of its own opens just the one.
const list = ((): string[] => { try { const all = JSON.parse(sessionStorage.getItem('plainshow-photo') ?? '[]') as string[]; return start && !all.includes(start) ? [start] : all; } catch { return start ? [start] : []; } })();
const host = cloudHost(server, list, async (name, file) => {
    const link = document.createElement('a'); link.href = URL.createObjectURL(file); link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}, { close: () => { if (history.length > 1) history.back(); else location.href = boot.cloud + (album ? '/photos/albums/' + album : '/photos'); } });
document.title = t('Edit photos') + ' | PlainShow';
createRoot(document.getElementById('app')!).render(<StrictMode><Editor host={host} start={start} /></StrictMode>);
