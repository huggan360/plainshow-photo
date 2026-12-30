import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent as Pointer, ReactNode } from 'react';
import { exifOf, withExif } from '../core/exif.ts';
import { isRaw } from '../core/raw.ts';
import type { RawInfo } from '../core/raw.ts';
import { aiParts, AUTO, blend, BOUND, CLEAN, COLORS, copy, covered, DEFAULTS, DEPTH_MAP, empty, forget, get, GROUPS, isAi, isEdited, clouds, lamps, MAX_CLOUDS, look as wear, MAX_LAMPS, MADE, merge, opens, paste, pendingAi, same, set, usesClean, usesDepth, withAi, withLamps } from '../core/recipe.ts';
import { autoFocus, autoLight, behind, brightest, mood, stand } from '../core/auto.ts';
import { mostly, SCENE_NAMES } from '../core/scene.ts';
import type { Kinds } from '../core/scene.ts';
import type { AiKind, Clip, GroupId, Json, Cloud, Lamp, Mask, MaskKind, MaskPart, Recipe, Settings } from '../core/recipe.ts';
import { BLURS, fromSource, inFrame, MAX_MASKS, orientedSize, outputSize, Renderer, toSource } from '../core/render.ts';
import type { Spot } from '../core/render.ts';
import { FilePanel, Grip, Menubar, SettingsDialog, Shortcuts, SyncState, usePref } from './Chrome.tsx';
import type { Menu } from './Chrome.tsx';
import { Curve, Dialog, Histogram, Range, Section, Slider, Wheel } from './controls.tsx';
import type { Bitmap, Host, Photo, Place, SaveAs } from './host.ts';
import { Offline } from '../core/sync.ts';
import { FramesPanel } from './Frames.tsx';
import { t } from './i18n.ts';
import { Compare } from './Compare.tsx';
import { PresetFields, PresetsPanel } from './Presets.tsx';
import { LOOKS } from './presets.ts';
import type { Preset } from './presets.ts';
import { Shapes, Spots } from './Shapes.tsx';
import { finished, open, packMask, paint, Thumbnails, unpackMask, search } from './images.ts';
import type { Stroke } from './images.ts';
import { pointer } from './cursors.ts';
import { Mesh } from './Mesh.tsx';
import type { Zone } from './Mesh.tsx';
import { world } from '../core/mesh.ts';
import { choices, noiseOf, styleOf, suggest } from '../core/suggest.ts';
import type { Facts } from '../core/suggest.ts';
import type { Sign } from './cursors.ts';

const AGED = ['retro.dust', 'retro.shift', 'retro.lines'];
type Tool = 'edit' | 'presets' | 'fx' | '3d' | 'frame' | 'crop' | 'heal' | 'mask';
/** Something placed on the picture with a click or a drag. */
type Spotting = 'sun' | 'cloud' | 'aim' | 'focus' | 'effects' | 'blur';
type Job = { id: string; text: string; part: number; stop: () => void; /** A model works on the open photo: shown on it, and nothing can be changed meanwhile. */ model?: boolean };
const VIGNETTE = ['effects.vignette', 'effects.midpoint', 'effects.feather', 'effects.shape', 'effects.center'];
const uid = () => crypto.randomUUID().slice(0, 13);
const GROUP_NAMES: Record<GroupId, string> = { profile: 'Profile', whiteBalance: 'White balance', light: 'Light', presence: 'Presence', curve: 'Tone curve', mixer: 'Color mixer', grading: 'Color grading', noise: 'Denoise', detail: 'Detail', lens: 'Lens', effects: 'Vignettes and grain', frame: 'Frame', fx: 'Automatic effects', geometry: 'Crop and geometry', healing: 'Healing', aiMasks: 'AI masks (found again in each photo)', manualMasks: 'Brush and gradient masks' };
const MASKS: { kind: MaskKind; name: string; icon: string }[] = [
    { kind: 'subject', name: 'Subject', icon: 'bx-user' }, { kind: 'sky', name: 'Sky', icon: 'bx-cloud' }, { kind: 'background', name: 'Background', icon: 'bx-landscape' }, { kind: 'object', name: 'Object', icon: 'bx-pointer' },
    { kind: 'brush', name: 'Brush', icon: 'bx-brush' }, { kind: 'linear', name: 'Linear gradient', icon: 'bx-move-vertical' }, { kind: 'radial', name: 'Radial gradient', icon: 'bx-circle' }, { kind: 'color', name: 'Color range', icon: 'bx-palette' }, { kind: 'luminance', name: 'Luminance range', icon: 'bx-sun' }];
const BLUR_NAMES = { soft: 'Soft', lens: 'Lens', zoom: 'Zoom', spin: 'Spin', motion: 'Motion' }, WARM = 'linear-gradient(90deg,#5b8fe8,#c9c9c4,#f0a338)';
const RATIOS: [string, number | null][] = [['Free', null], ['Original', 0], ['1:1', 1], ['4:5', 4 / 5], ['3:2', 3 / 2], ['16:9', 16 / 9]];
const SWATCH: Record<string, string> = { red: '#e0483e', orange: '#e8873a', yellow: '#e3c53c', green: '#58ab52', aqua: '#45b7b0', blue: '#4a7fdc', purple: '#8a5fd6', magenta: '#d054a8' };
/** Where each color sits on the wheel; the same places as in the shader. */
const HUES: Record<string, number> = { red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 240, purple: 280, magenta: 320 };
const RAINBOW = `linear-gradient(90deg,${[180, 240, 300, 0, 60, 120, 180].map((h) => `hsl(${h} 65% 52%)`).join()})`, VIVID = 'linear-gradient(90deg,#8a8a86,#a08a7a,#c9803f,#e0483e)', WHEEL = `linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map((h) => `hsl(${h} 65% 52%)`).join()})`;
/** A mixer slider's track: where that color goes when it is dragged. */
const mixTrack = (color: string, what: string) => { const h = HUES[color]; return `linear-gradient(90deg,${{ hue: `hsl(${h - 30} 68% 52%),hsl(${h} 68% 52%),hsl(${h + 30} 68% 52%)`, sat: `hsl(${h} 0% 48%),hsl(${h} 45% 50%),hsl(${h} 90% 52%)`, lum: `hsl(${h} 60% 14%),hsl(${h} 65% 50%),hsl(${h} 75% 86%)` }[what]})`; };
/** The whole photo or one mask: the same sections edit both. */
type Scope = { mask: boolean; get: (key: string) => Json; put: (values: Settings, done?: boolean) => void; touched: (...prefixes: string[]) => boolean; reset: (...prefixes: string[]) => () => void };
/** Colors light often has: hue and how colored. */
const LIGHTS: [string, number, number][] = [['White', 0, 0], ['Sun', 45, 30], ['Lamp', 33, 50], ['Candle', 22, 75], ['Moon', 215, 35], ['Turquoise', 185, 80], ['Pink', 320, 80], ['Green', 125, 75]];
const lightColor = (l: { hue: number; sat: number }) => `hsl(${l.hue} 100% ${100 - l.sat * .45}%)`;
/** How a tool starts out; changed in its panel before it is used. */
const FIRST: Partial<Record<MaskKind, Settings>> = { radial: { feather: .5 }, color: { hue: 30, width: 50, satFrom: .2, satTo: 1, lumFrom: 0, lumTo: 1, soft: .3 }, luminance: { min: .6, max: 1, soft: .15 } };
/** What the models find once for a photo, whichever mask asks. */
const ONCE = new Set<string>(['subject', 'background', 'sky']), family = (kind: string) => (kind === 'background' ? 'subject' : kind);
/** Which of the ways to find it this part asks for: each "find it again" takes the next one. */
const wayOf = (part?: { shape: Settings }) => (part?.shape.way as number | undefined) ?? 0;
type Placing = { kind: MaskKind; mode: MaskPart['mode']; mask: string | null; shape: Settings; /** Pick the color again for this part. */ part?: string };
const bare = (key: string) => (/^(curve|mixer|grade)\./.test(key) ? key : key.split('.').pop()!);

/** The largest crop inside the wanted one whose corners all lie in the picture. */
function fitCrop(recipe: Recipe, w: number, h: number): Recipe {
    const c = get(recipe, 'geometry.crop') as number[];
    const at = (k: number) => set(recipe, { 'geometry.crop': [c[0] + c[2] * (1 - k) / 2, c[1] + c[3] * (1 - k) / 2, c[2] * k, c[3] * k] });
    const inside = (r: Recipe) => [[0, 0], [1, 0], [0, 1], [1, 1], [.5, 0], [.5, 1], [0, .5], [1, .5]].every(([u, v]) => toSource(set(r, { 'retro.frame': 'none' }), w, h, u, v).every((n) => n > -1e-4 && n < 1.0001));
    if (inside(recipe)) return recipe;
    let low = 0, high = 1;
    for (let i = 0; i < 18; i++) { const k = (low + high) / 2; if (inside(at(k))) low = k; else high = k; }
    return at(Math.max(.02, low));
}

const MARKED = 'marked';
export default function Editor({ host, start, album, opened = 0, viewer: look = false }: { host: Host; start?: string; album?: string; /** Raise to load the list again and go to `start`. */ opened?: number; /** The photo was opened to look at. */ viewer?: boolean }) {
    const [photos, setPhotos] = useState<Photo[]>([]), [current, setCurrent] = useState<string | null>(null), [selected, setSelected] = useState<Set<string>>(new Set());
    const [recipe, setRecipe] = useState<Recipe>(empty), [readyFor, setReadyFor] = useState(''), [split, setSplit] = useState(false), [error, setError] = useState(''), [info, setInfo] = useState<RawInfo | null>(null);
    const [tool, setTool] = useState<Tool>('edit'), [mask, setMask] = useState<string | null>(null), [overlay, setOverlay] = useState(true), [placing, setPlacing] = useState<Placing | null>(null);
    const [spotting, setSpotting] = useState<Spotting | null>(null), [brush, setBrush] = useState({ size: .12, soft: .6, strength: 1, erase: false }), [sizing, setSizing] = useState(false), [spotNow, setSpotNow] = useState(-1), [lampAt, setLampAt] = useState(0), lampNow = useRef(0), [cloudAt, setCloudAt] = useState(0), cloudNow = useRef(0), [heal, setHeal] = useState({ r: .03, clone: false }), [ratio, setRatio] = useState<number | null>(null);
    const [before, setBefore] = useState(false), [zoom, setZoom] = useState(1), [pan, setPan] = useState([0, 0]), [box, setBox] = useState([800, 600]);
    const [histogram, setHistogram] = useState<ImageData | null>(null), [thumbs, setThumbs] = useState<Record<string, string>>({}), [edited, setEdited] = useState<Set<string>>(new Set());
    const [saved, setSaved] = useState<'saved' | 'saving' | 'queued'>('saved'), [jobs, setJobs] = useState<Job[]>([]), [note, setNote] = useState(''), [clip, setClip] = useState<Clip | null>(null), [hasClip, setHasClip] = useState(false);
    const [dialog, setDialog] = useState<'copy' | 'save' | 'reset' | 'preset' | 'settings' | 'keys' | null>(null), [own, setOwn] = useState<Preset[]>([]), [peek, setPeek] = useState<Recipe | null>(null), [menu, setMenu] = useState<{ x: number; y: number } | null>(null), [channel, setChannel] = useState('rgb'), [color, setColor] = useState<string>('orange'), [cursor, setCursor] = useState<[number, number] | null>(null);
    const [savedAt, setSavedAt] = useState<number | null>(null), [reached, setReached] = useState(true), [only, setOnly] = useState(false), [quiet, setQuiet] = useState(false), [full, setFull] = useState(false), [side, setSide] = usePref<Place | ''>('side', 'local'), [sideWidth, setSideWidth] = usePref<number>('side-width', 250), [panel, setPanel] = usePref<boolean>('panel', true), [panelWidth, setPanelWidth] = usePref<number>('panel-width', 300), [filmstrip, setFilmstrip] = usePref<boolean>('strip', true), [looking, setLooking] = usePref<boolean>('looking', true), [naming, setNaming] = useState<string | null>(null), [keep, setKeep] = usePref<boolean>('preset-keep', false);
    const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), renderer = useRef<Renderer | null>(null), live = useRef(recipe), bitmaps = useRef(new Map<string, Bitmap>());
    const history = useRef<{ list: Recipe[]; at: number }>({ list: [empty()], at: 0 }), timer = useRef<ReturnType<typeof setTimeout>>(undefined), dirty = useRef<{ photo: Photo; recipe: Recipe } | null>(null), drag = useRef<{ from: [number, number]; id: string; part: string; start: number[]; grip: string } | null>(null), loading = useRef(0);
    /** What a click would choose, shown in red like a mask. Counts up with each finding; 0 shows nothing. */
    const working = jobs.find((j) => j.model);
    const markedShare = useRef(0), [marked, setMarked] = useState(0), aim = useRef<{ busy: boolean; next: [number, number] | null; wait?: ReturnType<typeof setTimeout>; held: boolean; n: number; stop?: AbortController }>({ busy: false, next: null, held: false, n: 0 });
    const strip = useMemo(() => new Thumbnails(host), [host]), photo = photos.find((p) => p.id === current) ?? null;
    // Ready for this very photo: when another one is chosen, what is on screen still belongs to the one before.
    const ready = !!photo && readyFor === photo.id + ' ' + photo.version;
    live.current = recipe;

    const say = useCallback((text: string) => { setNote(text); setTimeout(() => setNote((now) => (now === text ? '' : now)), 4000); }, []);
    const oops = useCallback((e: unknown) => setError(t(e instanceof Error ? e.message : String(e))), []);
    const known = useRef(new Map<string, Bitmap>()), learn = useCallback((kind: string, found: Bitmap) => {
        if (!ONCE.has(kind)) return; known.current.set(kind, found);
        // The background is everything that is not the subject.
        if (kind !== 'sky') known.current.set(kind === 'subject' ? 'background' : 'subject', { ...found, data: found.data.map((v) => 255 - v) });
    }, []);
    const shapes = useCallback((part: MaskPart): Bitmap | null => {
        if (part.kind !== 'brush') { const found = bitmaps.current.get(part.id), once = found || part.shape?.point ? undefined : known.current.get(part.kind); return found ?? (once ? { ...once, version: part.kind + once.version } : null); }
        const strokes = (part.shape.strokes ?? []) as unknown as Stroke[], version = JSON.stringify(strokes), old = bitmaps.current.get(part.id);
        if (old?.version === version) return old;
        const [w, h] = renderer.current?.size ?? [1, 1], made = { ...paint(strokes, w / h), version }; bitmaps.current.set(part.id, made); return made;
    }, []);

    // ---- finishing: photos edited without being open get their AI masks and preview here, one at a time
    const later = useRef<{ list: Photo[]; busy: boolean }>({ list: [], busy: false }), openId = useRef<string | null>(null); openId.current = current;
    const finish = useCallback(async (more: Photo[]) => {
        const q = later.current; for (const p of more) if (!q.list.some((x) => x.id === p.id)) q.list.push(p);
        if (q.busy || !q.list.length) return; q.busy = true; const id = 'finish', stop = new AbortController(); let r: Renderer | null = null, n = 0;
        const step = (text: string, inner = 0) => setJobs((all) => [...all.filter((j) => j.id !== id), { id, text, part: (n + inner) / (n + q.list.length + 1), stop: () => { stop.abort(); q.list = []; } }]);
        try { while (q.list.length && !stop.signal.aborted) {
            const p = q.list.shift()!; if (p.id === openId.current) continue; const label = t('Finishing {name}', { name: p.name }); step(label);
            let edit = await host.loadEdit(p) ?? empty(); const todo = host.segment ? pendingAi(edit, p.version) : []; if (!todo.length && !host.savePreview) { n++; continue; }
            r ??= new Renderer(new OffscreenCanvas(1, 1)); r.load((await open(await host.bytes(p), p, false, r.maxSize)).source); const found = new Map<string, Bitmap>(), once = new Map<string, Omit<Bitmap, 'version'>>(), [w, h] = r.size;
            for (const ai of todo) {
                const part = edit.masks[ai.mask]?.parts.find((x) => x.id === ai.part); if (!part && ai.mask) continue;
                const had = part?.shape.point ? undefined : once.get(ai.kind + wayOf(part)), made = had ?? await search(host, r, ai.kind, (part?.shape.point as [number, number]) ?? null, (v, text) => step(label + ', ' + text.toLowerCase(), v * .9), stop.signal, wayOf(part));
                if (!had && ONCE.has(ai.kind)) { once.set(ai.kind + wayOf(part), made); if (ai.kind !== 'sky') once.set((ai.kind === 'subject' ? 'background' : 'subject') + wayOf(part), { ...made, data: made.data.map((v) => 255 - v) }); }
                found.set(ai.part, { ...made, version: p.version }); await host.saveMask(p, ai.part, await packMask(made));
            }
            if (todo.length) { // whatever changed meanwhile stays
                edit = withAi(await host.loadEdit(p) ?? empty(), new Set(found.keys()), p.version); await host.saveEdit(p, edit);
            }
            for (const x of aiParts(edit)) if (x.computedFor === p.version && !found.has(x.part)) { const file = await host.loadMask(p, x.part).catch(() => null); if (file) found.set(x.part, { ...await unpackMask(file), version: p.version }); }
            const parts = (x: MaskPart): Bitmap | null => (x.kind === 'brush' ? { ...paint((x.shape.strokes ?? []) as unknown as Stroke[], w / h), version: x.id } : found.get(x.id) ?? null);
            if (host.savePreview) await host.savePreview(p, ...await finished(r, edit, parts));
            const url = await strip.draw(p, edit, parts); if (url) setThumbs((m) => ({ ...m, [p.id]: url })); n++;
        } } catch (e) { if (!stop.signal.aborted && !(e instanceof Offline)) oops(e); } finally { r?.dispose(); q.busy = false; setJobs((all) => all.filter((j) => j.id !== id)); }
        if (q.list.length && !stop.signal.aborted) void finish([]);
    }, [host, strip]);

    // ---- saving: a moment after the last change, and at once when leaving a photo
    const looks = useRef<ReturnType<typeof setTimeout>>(undefined);
    const flush = useCallback(async (leaving = false) => {
        clearTimeout(timer.current);
        const work = dirty.current; if (!work) return; dirty.current = null; setSaved('saving');
        try { const state = await host.saveEdit(work.photo, work.recipe); if (!dirty.current) { setSaved(state); setSavedAt(Date.now()); } }
        catch (e) { dirty.current ??= work; setSaved('queued'); oops(e); }
        setEdited((s) => { const next = new Set(s); if (isEdited(work.recipe)) next.add(work.photo.id); else next.delete(work.photo.id); return next; });
        if (host.savePreview && renderer.current && openId.current === work.photo.id && !dirty.current) { const turn = loading.current; clearTimeout(looks.current); looks.current = setTimeout(() => { void (async () => { if (turn === loading.current && renderer.current && !dirty.current) await host.savePreview!(work.photo, ...await finished(renderer.current, live.current, shapes)); })().catch(() => undefined); }, leaving ? 0 : 1500); }
        const url = await strip.draw(work.photo, work.recipe, shapes); if (url) setThumbs((all) => { if (all[work.photo.id]) URL.revokeObjectURL(all[work.photo.id]); return { ...all, [work.photo.id]: url }; });
    }, [host, strip, shapes, oops]);
    const openReady = useRef(false);
    const change = useCallback((next: Recipe, done = true) => {
        if (!openReady.current) return; // what is on screen still belongs to the photo before
        live.current = next; setRecipe(next);
        if (photo) { dirty.current = { photo, recipe: next }; setSaved('saving'); clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 700); }
        const h = history.current;
        if (done && !same(h.list[h.at], next)) { h.list = [...h.list.slice(0, h.at + 1), next].slice(-200); h.at = h.list.length - 1; }
    }, [photo, flush]);
    const put = (values: Settings, done = true) => change(set(live.current, values), done);
    const step = (by: number) => { const h = history.current, at = h.at + by; if (at < 0 || at >= h.list.length) return; h.at = at; change(h.list[at], false); };

    // ---- opening
    // Searches belong to the photo that is open: they stop when another one is opened, and `finish` takes over.
    const asked = useRef(new Set<string>()), searching = useRef(new Set<string>()), measuring = useRef<Promise<void> | null>(null), searches = useRef(new Set<AbortController>());
    const lastOpened = useRef(-1);
    useEffect(() => { host.photos().then(async (list) => {
        setPhotos(list); const stay = lastOpened.current === opened && list.some((p) => p.id === openId.current); lastOpened.current = opened; const first = stay ? undefined : list.find((p) => p.id === start) ?? list[0]; if (first && first.id !== current) { await flush(); setCurrent(first.id); setSelected(new Set([first.id])); }
        for (const p of list) { const r = await host.loadEdit(p).catch(() => null); if (r && isEdited(r)) setEdited((s) => new Set(s).add(p.id)); const url = await strip.draw(p, r); if (url) setThumbs((all) => (all[p.id] ? all : { ...all, [p.id]: url })); }
    }).catch(oops); }, [host, opened]);
    useEffect(() => { setOnly(look && looking); setQuiet(true); if (look && looking) setTool('edit'); }, [opened]);
    useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
    useEffect(() => { if (host.files) document.title = photo ? photo.name + ' - PlainShow Photo' : 'PlainShow Photo'; }, [host, photo?.name]);
    useEffect(() => () => strip.dispose(), [strip]);
    useEffect(() => { const go = () => void flush(true); addEventListener('pagehide', go); return () => { removeEventListener('pagehide', go); go(); }; }, [flush]);
    // Only when the editor goes away: signing in to Cloud also changes the host, with a photo still open.
    useEffect(() => () => { loading.current++; renderer.current?.dispose(); renderer.current = null; }, []);
    useEffect(() => {
        if (!photo) return; const turn = ++loading.current; setReadyFor(''); setError(''); setMask(null); setPlacing(null); setSpotting(null); setSpotNow(-1); setPeek(null); setMarked(0); aim.current.next = null; zoomTo(1); known.current.clear(); asked.current.clear(); searching.current.clear(); measuring.current = null; for (const s of searches.current) s.abort(); fits.current.clear(); arrivals.current = []; openReady.current = false;
        (async () => {
            renderer.current ??= new Renderer(canvas.current!);
            const [bytes, stored] = await Promise.all([host.bytes(photo), host.loadEdit(photo)]); if (turn !== loading.current) return;
            if (turn !== loading.current || !renderer.current) return; const { source, info } = await open(bytes, photo, false, renderer.current.maxSize); if (turn !== loading.current) return;
            const r = stored ?? empty();
            bitmaps.current.clear(); await fetchAi(photo, r, () => turn === loading.current);
            if (turn !== loading.current) return; renderer.current.load(source); history.current = { list: [r], at: 0 }; live.current = r; setRecipe(r); setInfo(info); setReadyFor(photo.id + ' ' + photo.version); setSaved('saved'); openReady.current = true; take();
        })().catch((e) => { if (turn === loading.current) oops(e); });
    }, [photo?.id, photo?.version]);
    const fetchAi = (p: Photo, r: Recipe, wanted: () => boolean) => Promise.all(aiParts(r).filter((x) => x.computedFor === p.version && !bitmaps.current.has(x.part)).map(async (x) => { const file = await host.loadMask(p, x.part).catch(() => null), made = file && { ...await unpackMask(file), version: p.version }; if (made && wanted()) { bitmaps.current.set(x.part, made); learn(x.kind, made); } }));
    const choose = async (id: string) => { const left = photo; clearTimeout(looks.current); const unfinished = left && (host.savePreview ? history.current.at > 0 : false) || left && !!host.segment && openReady.current && pendingAi(live.current, left.version).length > 0; await flush(true); setCurrent(id); if (unfinished) setTimeout(() => void finish([left!]), 1200); };

    // ---- edits from other devices show up while you look, and join what you are doing
    const arrivals = useRef<[Recipe, Recipe][]>([]), take = useCallback(() => {
        for (const [before, after] of arrivals.current.splice(0)) {
            const mine = live.current, next = merge(before, mine, after); if (same(next, mine)) continue;
            live.current = next; setRecipe(next); if (dirty.current) dirty.current.recipe = next;
            const h = history.current; h.list[h.at] = next;
        }
    }, []);
    const ids = photos.map((p) => p.id).join();
    useEffect(() => { if (!host.watch || !ids) return; return host.watch(ids.split(','), (id, before, after) => {
        setEdited((s) => { const next = new Set(s); if (isEdited(after)) next.add(id); else next.delete(id); return next; });
        const p = photos.find((x) => x.id === id); if (!p) return; void strip.draw(p, after, shapes).then((url) => { if (url) setThumbs((all) => ({ ...all, [id]: url })); });
        if (id !== openId.current) return;
        void fetchAi(p, after, () => id === openId.current)
            .then(() => { if (id === openId.current) { setSavedAt(Date.now()); arrivals.current.push([before, after]); if (!drag.current && openReady.current) take(); } });
    }, (n, there) => { setReached(there); setSaved((now) => { if (now === 'queued' && !n) setSavedAt(Date.now()); return now === 'saving' ? now : n ? 'queued' : 'saved'; }); }); }, [host, ids]);

    // ---- drawing
    useEffect(() => { const o = new ResizeObserver(([e]) => setBox([e.contentRect.width, e.contentRect.height])); if (stage.current) o.observe(stage.current); return () => o.disconnect(); }, []);
    const view = useRef({ zoom, pan }); view.current = { zoom, pan }; const calm = tool === 'edit' || tool === 'presets' || tool === 'fx' || tool === '3d' || tool === 'frame';
    const size = renderer.current?.size ?? [3, 2], trying = tool === 'mask' && placing && !placing.part && (placing.kind === 'color' || placing.kind === 'luminance') ? placing : null, trial = trying?.mask ?? 'trial';
    /** A range is shown while it is still being set, before there is a mask. */
    const tried = (r: Recipe, p: Placing): Recipe => { const part: MaskPart = { id: 'trial', kind: p.kind, mode: p.mode, shape: p.shape }, old = p.mask ? r.masks[p.mask] : undefined; return { ...r, masks: { ...r.masks, [trial]: old ? { ...old, parts: [...old.parts, part] } : { id: trial, name: '', visible: true, amount: 100, order: 1e6, parts: [part], settings: {} } } }; };
    const unedited = { ...empty(), settings: Object.fromEntries(Object.entries(recipe.settings).filter(([k]) => k.startsWith('geometry.'))) }, red = marked > 0 && !before && !peek, pointed = (r: Recipe): Recipe => (red ? { ...r, masks: { ...r.masks, [MARKED]: { id: MARKED, name: '', visible: true, amount: 100, order: -1e6, settings: {}, parts: [{ id: MARKED, kind: 'object', mode: 'add', shape: {} }] } } } : r), shown = pointed(before ? unedited : peek ?? (trying ? tried(recipe, trying) : recipe)), uncropped = tool === 'crop' && !before;
    const [pw, ph] = uncropped ? orientedSize(shown, ...size as [number, number]) : outputSize(shown, ...size as [number, number]);
    const fit = Math.min((box[0] - 48) / pw, (box[1] - 48) / ph), scale = Math.max(.01, fit * zoom), cw = pw * scale, ch = ph * scale;
    useEffect(() => {
        if (!ready || !renderer.current) return;
        let again = 0; const frame = requestAnimationFrame(() => { try {
            const c = canvas.current!, dpr = Math.min(devicePixelRatio, pw / cw), w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
            if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
            const how = { bitmaps: shapes, uncropped, overlay: red ? MARKED : before || tool !== 'mask' ? null : trying ? trial : overlay ? mask : null }; renderer.current!.render(shown, how);
            // While nothing changes, the light gets traced ever more exactly.
            const more = () => { again = requestAnimationFrame(() => { try { if (renderer.current?.refine(shown, how)) more(); c.dataset.paths = String(renderer.current?.traced ?? 0); } catch (e) { oops(e); } }); }; again = window.setTimeout(more, 250) * -1;
        } catch (e) { oops(e); } });
        return () => { cancelAnimationFrame(frame); if (again < 0) clearTimeout(-again); else cancelAnimationFrame(again); };
    }, [ready, recipe, before, peek, tool, overlay, mask, placing, cw, ch, jobs, marked]);
    useEffect(() => { if (!ready) return; const wait = setTimeout(() => { try { setHistogram(renderer.current!.pixels(live.current, { max: 256, bitmaps: shapes })); } catch { /* the photo changed */ } }, 120); return () => clearTimeout(wait); }, [ready, recipe]);

    // ---- AI masks: found per photo, remembered by the version they were found in
    const settle = useCallback(async (part: { id: string; kind: AiKind }, found: Omit<Bitmap, 'version'>) => {
        if (!photo) return; const turn = loading.current, version = photo.version, ids = new Set([part.id]); bitmaps.current.set(part.id, { ...found, version });
        // Stored before the edit says it is there.
        await host.saveMask(photo, part.id, await packMask(found)); if (turn !== loading.current) return;
        change(withAi(live.current, ids, version), false); const h = history.current; h.list = h.list.map((r, i) => (MADE.some((m) => m.kind === part.kind) && i !== h.at ? r : withAi(r, ids, version))); // not a step to undo
    }, [host, photo, change]);
    const segment = useCallback(async (part: { id: string; kind: AiKind; shape: Settings }) => {
        if (!host.segment || !photo || !renderer.current) return;
        const stop = new AbortController(), id = part.id, turn = loading.current, step = (p: number, text: string) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, part: p, text } : j)));
        // Removing noise takes a while and disturbs nothing, so it stays in the corner.
        setJobs((all) => [...all.filter((j) => j.id !== id), { id, text: t('Preparing'), part: 0, model: part.kind !== 'clean', stop: () => { stop.abort(); if (part.kind === 'clean') { setJobs((now) => now.filter((j) => j.id !== id)); put({ 'detail.ai': 0 }); } } }]); searches.current.add(stop);
        try {
            const found = await search(host, renderer.current, part.kind, (part.shape.point as [number, number]) ?? null, step, stop.signal, wayOf(part));
            if (turn !== loading.current || stop.signal.aborted) return;
            if (!part.shape.point) learn(part.kind, { ...found, version: photo.version }); await settle(part, found);
        } catch (e) { if (!stop.signal.aborted) oops(e); } finally { searches.current.delete(stop); setJobs((all) => all.filter((j) => j.id !== id)); }
    }, [host, photo, settle, learn, oops]);
    /** Finds a part again in another way. It becomes a new part, so that undo brings the old one back. */
    const again = async (part: MaskPart) => {
        if (!host.segment || !photo || !renderer.current || jobs.some((j) => j.id === part.id)) return; const stop = new AbortController(), id = part.id, turn = loading.current, way = wayOf(part) + 1, version = photo.version, on = photo, kind = part.kind as AiKind;
        setJobs((all) => [...all, { id, text: t('Preparing'), part: 0, model: true, stop: () => stop.abort() }]); searches.current.add(stop);
        try {
            const found = await host.segment(kind, await createImageBitmap(renderer.current.pixels(empty(), { max: 1536 })), (part.shape.point as [number, number]) ?? null, (p, text) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, part: p, text } : j))), stop.signal, way);
            if (turn !== loading.current || stop.signal.aborted) return; if (!part.shape.point) learn(kind, { ...found, version: version + way });
            // The subject and its background are one search, wherever they are used in this photo.
            const made: [string, Omit<Bitmap, 'version'>][] = [], masks = Object.fromEntries(Object.entries(live.current.masks).map(([key, m]) => [key, { ...m, parts: m.parts.map((p) => {
                if (p.id !== part.id && (part.shape.point || p.shape.point || !ONCE.has(p.kind) || family(p.kind) !== family(kind))) return p;
                const next = { ...p, id: uid(), shape: { ...p.shape, way }, computedFor: version }, bitmap = p.kind === kind ? found : { ...found, data: found.data.map((v) => 255 - v) }; bitmaps.current.set(next.id, { ...bitmap, version }); made.push([next.id, bitmap]); return next;
            }) }]));
            await Promise.all(made.map(async ([key, bitmap]) => host.saveMask(on, key, await packMask(bitmap)))); if (turn !== loading.current) return;
            change({ ...live.current, masks: { ...live.current.masks, ...Object.fromEntries(Object.entries(masks).filter(([key]) => live.current.masks[key])) } }); say(t('Found in another way. Undo brings back the one before.'));
        } catch (e) { if (!stop.signal.aborted) oops(e); } finally { searches.current.delete(stop); setJobs((all) => all.filter((j) => j.id !== id)); }
    };
    /** Lets the models look at the chosen photos from the start: masks, and how far away everything is. */
    const lookAgain = () => { known.current.clear(); asked.current.clear(); searching.current.clear(); bitmaps.current.delete(DEPTH_MAP); void apply((r) => forget(r, uid), 'The AI looks at {n} photos again.'); };
    // What each photo is of. Found once; null means there is no telling here, and its colors decide.
    const scenes = useRef(new Map<string, Promise<Kinds | null>>()), [sceneOf, setSceneOf] = useState<{ key: string; kinds: Kinds } | null>(null), photoKey = (p: Photo) => p.id + ' ' + p.version;
    const recogniseScene = useCallback((p: Photo, picture: () => ImageData): Promise<Kinds | null> => {
        const key = photoKey(p), had = scenes.current.get(key); if (had || !host.scene) return had ?? Promise.resolve(null);
        const stop = new AbortController(), id = 'scene ' + key; setJobs((all) => [...all, { id, text: t('Recognising the scene'), part: 0, model: true, stop: () => stop.abort() }]);
        const found = (async () => {
            try { const kinds = await host.scene!(await createImageBitmap(picture()), (part, text) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, part, text } : j))), stop.signal); setSceneOf({ key, kinds }); return kinds; }
            catch { scenes.current.delete(key); return null; } // offline before the model was here: asked again next time
            finally { setJobs((all) => all.filter((j) => j.id !== id)); }
        })(); scenes.current.set(key, found); return found;
    }, [host]);
    const kindsHere = photo && sceneOf?.key === photoKey(photo) ? sceneOf.kinds : null;
    // The previews of presets with automatic light need it too.
    useEffect(() => { if (tool === 'presets' && ready && photo && renderer.current) void recogniseScene(photo, () => renderer.current!.pixels(empty(), { max: 768 })).then((kinds) => { if (kinds) setSceneOf({ key: photoKey(photo), kinds }); }); }, [tool, ready, photo, recogniseScene]);
    /** Measures how far away everything is, once at a time. */
    const measure = useCallback(() => { if (measuring.current) return measuring.current; const now: Promise<void> = segment({ id: DEPTH_MAP, kind: 'depth', shape: {} }).finally(() => { if (measuring.current === now) measuring.current = null; }); return measuring.current = now; }, [segment]);
    useEffect(() => {
        if (!ready || !photo) return; const here = photo.id + photo.version;
        for (const m of Object.values(recipe.masks)) for (const p of m.parts) {
            if (!isAi(p.kind) || (p.computedFor === photo.version && bitmaps.current.has(p.id))) continue; const key = p.id + here, one = p.shape.point ? '' : family(p.kind) + here, had = one ? known.current.get(p.kind) : undefined;
            if (had) { if (!asked.current.has(key + 'had')) { asked.current.add(key + 'had'); void settle(p, had).catch(oops); } continue; }
            // A subject and its background are one search: the second one waits for the first.
            if (!host.segment || asked.current.has(key) || searching.current.has(one)) continue;
            asked.current.add(key); if (one) searching.current.add(one); void segment(p).finally(() => searching.current.delete(one));
        }
        const depth = aiParts(recipe).find((x) => x.kind === 'depth'), key = DEPTH_MAP + here;
        if (depth && depth.computedFor !== photo.version && bitmaps.current.has(DEPTH_MAP)) { const h = history.current, ids = new Set([DEPTH_MAP]); change(withAi(live.current, ids, photo.version), false); h.list[h.at] = withAi(h.list[h.at], ids, photo.version); }
        else if (depth && host.segment && !bitmaps.current.has(DEPTH_MAP) && !asked.current.has(key)) { asked.current.add(key); void measure(); }
        for (const { id, kind, key: holds, uses } of MADE) {
            if (kind === 'depth' || !uses(recipe)) continue; const once = id + here;
            if (get(recipe, holds) !== photo.version && bitmaps.current.has(id)) { const h = history.current, ids = new Set([id]); change(withAi(live.current, ids, photo.version), false); h.list[h.at] = withAi(h.list[h.at], ids, photo.version); }
            else if (host.segment && !bitmaps.current.has(id) && !asked.current.has(once)) { asked.current.add(once); void segment({ id, kind, shape: {} }).then(() => { if (!bitmaps.current.has(id) && kind === 'clean') asked.current.delete(once); }); }
        }
    }, [ready, recipe, photo, segment, measure, settle]);

    // ---- masks
    const list = Object.values(recipe.masks).sort((a, b) => a.order - b.order), active = mask ? recipe.masks[mask] : undefined;
    const putMask = (next: Mask, done = true) => change({ ...live.current, masks: { ...live.current.masks, [next.id]: next } }, done);
    const dropMask = (id: string) => { const masks = { ...live.current.masks }; delete masks[id]; change({ ...live.current, masks }); setMask(null); };
    const addPart = (kind: MaskKind, mode: MaskPart['mode'], to: string | null, shape: Settings, done = true) => {
        const part: MaskPart = { id: uid(), kind, mode, shape }, old = to ? live.current.masks[to] : undefined, id = old?.id ?? uid();
        putMask(old ? { ...old, parts: [...old.parts, part] } : { id, name: t(MASKS.find((m) => m.kind === kind)!.name), visible: true, amount: 100, order: list.length ? list[list.length - 1].order + 1 : 0, settings: {}, parts: [part] }, done);
        setMask(id); setOverlay(true); return { id, part: part.id };
    };
    /** The settings a tool was last used with. */
    const drafts = useRef<Partial<Record<MaskKind, Settings>>>({}), draft = (shape: Settings) => { if (placing) { drafts.current[placing.kind] = shape; setPlacing({ ...placing, shape }); } };
    const begin = (kind: MaskKind, mode: MaskPart['mode'] = 'add', to: string | null = null) => {
        if (!to && list.length >= MAX_MASKS) { say(t('A photo can have up to {n} masks.', { n: MAX_MASKS })); return; }
        if (ONCE.has(kind)) { setPlacing(null); addPart(kind, mode, to, {}); return; }
        if (placing?.kind === kind && placing.mask === to && placing.mode === mode) { setPlacing(null); return; }
        if (!to) setMask(null); setPlacing({ kind, mode, mask: to, shape: drafts.current[kind] ?? FIRST[kind] ?? {} });
    };

    // ---- pointer on the picture
    const at = (e: { clientX: number; clientY: number }): [number, number] => { const r = canvas.current!.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const source = (p: [number, number]) => toSource(uncropped ? set(live.current, { 'geometry.crop': [0, 0, 1, 1], 'retro.frame': 'none' }) : live.current, size[0], size[1], ...p);
    const setShape = (d: { id: string; part: string }, shape: Settings, done: boolean) => { const m = live.current.masks[d.id]; if (m) putMask({ ...m, parts: m.parts.map((p) => (p.id === d.part ? { ...p, shape } : p)) }, done); };
    const closeAt = ([x, y]: number[]) => { const map = bitmaps.current.get(DEPTH_MAP); if (!map) return 50; const at = (n: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(n * size))); return Math.round(map.data[at(y, map.height) * map.width + at(x, map.width)] / 2.55); };
    const putLamp = (i: number, next: Partial<Lamp>, done = true) => put(withLamps(lamps(live.current).map((l, k) => (k === i ? { ...l, ...next } : l))), done), pickLamp = (i: number) => { lampNow.current = i; setLampAt(i); };
    const putCloud = (i: number, next: Partial<Cloud>, done = true) => put({ 'fx.clouds': clouds(live.current).map((c, k) => (k === i ? { ...c, ...next } : c)) as unknown as Json }, done), pickCloud = (i: number) => { cloudNow.current = i; setCloudAt(i); };
    const mark = (found: Omit<Bitmap, 'version'> | null) => { const n = found ? ++aim.current.n : 0; if (found) { bitmaps.current.set(MARKED, { ...found, version: 'marked ' + n }); let on = 0; for (let i = 0; i < found.data.length; i += 97) if (found.data[i] > 127) on++; markedShare.current = Math.round(9700 * on / found.data.length); } setMarked(n); };
    const aiming = ready && !!host.segment && placing?.kind === 'object';
    /** Shows what is under the pointer while an object is being chosen. One search at a time, always for the latest place. */
    const seek = async () => {
        const a = aim.current; if (a.busy) return; a.busy = true; const turn = loading.current;
        try { while (a.next && turn === loading.current && renderer.current) {
            const p = a.next, stop = a.stop = new AbortController(), id = 'aim'; a.next = null;
            const late = setTimeout(() => setJobs((all) => [...all.filter((j) => j.id !== id), { id, text: t('Finding the object'), part: 0, stop: () => { stop.abort(); setSpotting(null); setPlacing(null); } }]), 700);
            try { const found = await search(host, renderer.current, 'object', p, (part, text) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, part, text } : j))), stop.signal); if (!stop.signal.aborted && turn === loading.current && !a.held) mark(found); }
            finally { clearTimeout(late); setJobs((all) => all.filter((j) => j.id !== id)); }
        } } catch { /* the click asks again, and says what is wrong */ } finally { a.busy = false; }
    };
    useEffect(() => { const a = aim.current; if (aiming) { a.held = false; return () => { clearTimeout(a.wait); a.next = null; a.stop?.abort(); if (!a.held) setMarked(0); }; } return undefined; }, [aiming, photo?.id]);
    const spot = (what: Spotting, p: [number, number], done: boolean) => {
        const s = source(p).map((n) => Math.round(Math.min(1.2, Math.max(-.2, n)) * 1000) / 1000);
        if (what === 'sun') putLamp(lampNow.current, { x: s[0], y: s[1] }, done);
        else if (what === 'cloud') putCloud(cloudNow.current, { x: s[0], y: s[1] }, done);
        else if (what === 'aim') putLamp(lampNow.current, { aim: [s[0], s[1], closeAt(s)] }, done); // at the thing that is there
        else if (what === 'focus') { const map = bitmaps.current.get(DEPTH_MAP); if (!map) return; const at = (n: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(n * size))); put({ 'fx.focus': Math.round(map.data[at(s[1], map.height) * map.width + at(s[0], map.width)] / 2.55) }, done); }
        else put({ [what + '.center']: inFrame(live.current, size[0], size[1], ...p).map((n) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000) }, done);
    };
    /** A range around the color under the pointer. */
    const colorAt = (s: [number, number], from: Settings): Settings => {
        const px = renderer.current!.pixels(empty(), { max: 800 }), i = (Math.min(px.height - 1, Math.max(0, Math.floor(s[1] * px.height))) * px.width + Math.min(px.width - 1, Math.max(0, Math.floor(s[0] * px.width)))) * 4, [r, g, b] = [px.data[i] / 255, px.data[i + 1] / 255, px.data[i + 2] / 255];
        const top = Math.max(r, g, b), d = top - Math.min(r, g, b), sat = top ? d / top : 0, hue = !d ? 0 : (top === r ? (g - b) / d + 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 % 360, light = r * .2126 + g * .7152 + b * .0722, near = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100, width = from.width as number | undefined;
        // Greys have no hue of their own.
        return { soft: from.soft ?? .3, hue: Math.round(hue), width: sat < .1 ? 360 : width && width < 360 ? width : 50, satFrom: sat < .1 ? 0 : near(sat - .3), satTo: near(sat + .35), lumFrom: near(light - .35), lumTo: near(light + .35) };
    };
    const down = (e: Pointer<HTMLElement>) => {
        if (!ready || e.button > 1) return; const p = at(e), s = source(p); e.currentTarget.setPointerCapture(e.pointerId);
        if (spotting && e.button === 0) { drag.current = { from: p, id: spotting, part: '', start: [], grip: 'spot' }; spot(spotting, p, false); return; }
        const painting = tool === 'mask' && !placing && active?.parts.at(-1)?.kind === 'brush';
        if (e.button === 1 || calm || (tool === 'mask' && !placing && !painting)) { drag.current = { from: [e.clientX, e.clientY], id: '', part: '', start: [...pan], grip: 'pan' }; return; }
        if (tool === 'heal') { const spots = get(live.current, 'heal.spots') as unknown as Spot[], x = s[0] + heal.r * 2.6 * size[1] / size[0]; put({ 'heal.spots': [...spots, { x: s[0], y: s[1], sx: x < .97 ? x : s[0] * 2 - x, sy: s[1], r: heal.r, feather: .5, clone: heal.clone }] as unknown as Json }); setSpotNow(spots.length); return; }
        if (tool !== 'mask') return;
        if (painting || placing?.kind === 'brush') {
            const stroke = { ...brush, points: [s] }; if (e.altKey) stroke.erase = true;
            const to = painting ? { id: active!.id, part: active!.parts.at(-1)!.id } : addPart('brush', placing!.mode, placing!.mask, { strokes: [] }, false); setPlacing(null);
            const m = live.current.masks[to.id], old = m.parts.find((q) => q.id === to.part)!.shape.strokes as Json[]; setShape(to, { strokes: [...old, stroke as unknown as Json] }, false); drag.current = { from: s, ...to, start: [], grip: 'brush' };
        } else if (placing?.kind === 'object') { addPart('object', placing.mode, placing.mask, { point: s }); setPlacing(null); }
        else if (placing?.kind === 'color') { const { mask: id, part } = placing; if (id && part) { const old = live.current.masks[id]?.parts.find((q) => q.id === part); if (old) setShape({ id, part }, colorAt(s, old.shape), true); } else addPart('color', placing.mode, id, colorAt(s, placing.shape)); setPlacing(null); }
        else if (placing?.kind === 'luminance') { /* set in the panel */ }
        else if (placing) { const to = addPart(placing.kind, placing.mode, placing.mask, placing.kind === 'linear' ? { x0: s[0], y0: s[1], x1: s[0], y1: s[1] + .01 } : { ...placing.shape, x: s[0], y: s[1], rx: .01, ry: .01 }, false); drag.current = { from: s, ...to, start: [], grip: placing.kind }; setPlacing(null); }
    };
    const move = (e: Pointer<HTMLElement>) => {
        const p = at(e); setCursor(p); const d = drag.current; if (!d) { if (aiming) { const a = aim.current, s = source(p); clearTimeout(a.wait); if (s.every((n) => n >= 0 && n <= 1)) a.wait = setTimeout(() => { a.next = s; void seek(); }, 110); } return; }
        if (d.grip === 'pan') { setPan([d.start[0] + e.clientX - d.from[0], d.start[1] + e.clientY - d.from[1]]); return; }
        if (d.grip.startsWith('crop')) { moveCrop(d, p); return; }
        if (d.grip === 'spot') { spot(d.id as Spotting, p, false); return; }
        const s = source(p), shape = live.current.masks[d.id]?.parts.find((q) => q.id === d.part)?.shape; if (!shape) return;
        if (d.grip === 'linear') setShape(d, { ...shape, x1: s[0], y1: s[1] }, false);
        if (d.grip === 'radial') setShape(d, { ...shape, rx: Math.max(.01, Math.abs(s[0] - d.from[0]) * size[0] / size[1]), ry: Math.max(.01, Math.abs(s[1] - d.from[1])) }, false);
        if (d.grip === 'brush') { const all = shape.strokes as unknown as Stroke[], last = all[all.length - 1], q = last.points[last.points.length - 1]; if (Math.hypot(q[0] - s[0], q[1] - s[1]) > last.size * .08) setShape(d, { strokes: [...all.slice(0, -1), { ...last, points: [...last.points, s] }] as unknown as Json }, false); }
    };
    const up = () => { const d = drag.current; drag.current = null;
        // A click without a drag still gives something to take hold of.
        const small = d && (d.grip === 'radial' || d.grip === 'linear') ? live.current.masks[d.id]?.parts.find((q) => q.id === d.part)?.shape : undefined;
        if (small && d!.grip === 'radial' && (small.rx as number) < .02 && (small.ry as number) < .02) setShape(d!, { ...small, rx: .22, ry: .22 }, false);
        if (small && d!.grip === 'linear' && Math.hypot((small.x1 as number) - (small.x0 as number), (small.y1 as number) - (small.y0 as number)) < .02) setShape(d!, { ...small, x1: small.x0, y1: (small.y0 as number) + .3 }, false);
        if (d?.grip === 'spot') setSpotting(null); if (d && d.grip !== 'pan') change(live.current, true); take(); };
    // The place under the pointer stays where it is; without one, the middle does.
    const mouse = useRef<[number, number] | null>(null);
    function zoomTo(want: number, at?: [number, number] | null) {
        const next = Math.min(Math.max(12, 1 / fit), Math.max(1, want)), now = view.current, k = next / now.zoom, r = stage.current?.getBoundingClientRect(), x = at && r ? at[0] - r.left - r.width / 2 : 0, y = at && r ? at[1] - r.top - r.height / 2 : 0;
        const pan = next === 1 ? [0, 0] : [x - (x - now.pan[0]) * k, y - (y - now.pan[1]) * k]; view.current = { zoom: next, pan }; setZoom(next); setPan(pan);
    }
    // The right button shows the photo without edits: while it is held, or until the next click.
    const compare = () => { const was = before, since = performance.now(); setBefore(true); const end = () => { removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true); setBefore(performance.now() - since < 250 ? !was : false); }; addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true); };
    // Two fingers zoom and move the picture; whatever the first one had started is taken back.
    const fingers = useRef(new Map<number, [number, number]>()), pinch = useRef<{ apart: number; mid: [number, number]; zoom: number; pan: number[] } | null>(null);
    const hand = () => { const [a, b] = [...fingers.current.values()]; return { apart: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number] }; };
    const pinchDown = (e: Pointer<HTMLElement>) => {
        if (e.button === 2 && e.pointerType !== 'touch') { if (ready) compare(); return; }
        if (e.pointerType !== 'touch') return; fingers.current.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.current.size !== 2) return;
        e.stopPropagation(); const d = drag.current; drag.current = null; if (d && d.grip !== 'pan') change(history.current.list[history.current.at], false);
        pinch.current = { ...hand(), zoom, pan: [...pan] };
    };
    const pinchMove = (e: Pointer<HTMLElement>) => {
        mouse.current = [e.clientX, e.clientY];
        if (!fingers.current.has(e.pointerId)) return; fingers.current.set(e.pointerId, [e.clientX, e.clientY]); const p = pinch.current; if (!p) return; e.stopPropagation(); if (fingers.current.size < 2) return;
        const now = hand(), next = Math.min(12, Math.max(1, p.zoom * now.apart / p.apart)), k = next / p.zoom, r = stage.current!.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        setZoom(next); setPan(next === 1 ? [0, 0] : [now.mid[0] - cx - (p.mid[0] - cx - p.pan[0]) * k, now.mid[1] - cy - (p.mid[1] - cy - p.pan[1]) * k]);
    };
    const pinchUp = (e: Pointer<HTMLElement>) => { if (!fingers.current.delete(e.pointerId)) return; if (pinch.current) e.stopPropagation(); if (!fingers.current.size) pinch.current = null; };
    const crop = get(recipe, 'geometry.crop') as number[];
    const moveCrop = (d: { from: [number, number]; start: number[]; grip: string }, p: [number, number]) => {
        let [x, y, w, h] = d.start; const dx = p[0] - d.from[0], dy = p[1] - d.from[1], g = d.grip.slice(5), clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
        if (g === 'move') { x = clamp(x + dx, 0, 1 - w); y = clamp(y + dy, 0, 1 - h); } else {
            const right = x + w, bottom = y + h; if (g.includes('w')) x = clamp(x + dx, 0, right - .03); if (g.includes('n')) y = clamp(y + dy, 0, bottom - .03);
            w = g.includes('e') ? clamp(w + dx, .03, 1 - x) : right - x; h = g.includes('s') ? clamp(h + dy, .03, 1 - y) : bottom - y;
            if (ratio !== null) { const want = (ratio || size[0] / size[1]) * ph / pw; if (w / h > want) { const n = h * want; if (g.includes('w')) x += w - n; w = n; } else { const n = w / want; if (g.includes('n')) y += h - n; h = n; } }
        }
        const next = set(live.current, { 'geometry.crop': [x, y, w, h] }); if (same(fitCrop(next, size[0], size[1]), next)) change(next, false);
    };
    const setRatioNow = (r: number | null) => { setRatio(r); if (r === null) return; const want = (r || size[0] / size[1]) * ph / pw, w = Math.min(1, want), h = w / want; change(fitCrop(set(live.current, { 'geometry.crop': [(1 - w) / 2, (1 - h) / 2, w, h] }), size[0], size[1])); };
    const geometry = (values: Settings, done: boolean) => change(fitCrop(set(live.current, { ...values, ...(done || !same(crop, [0, 0, 1, 1]) ? {} : { 'geometry.crop': [0, 0, 1, 1] }) }), size[0], size[1]), done);
    const turn = (by: number) => put({ 'geometry.turns': ((get(live.current, 'geometry.turns') as number) + by + 4) % 4, 'geometry.crop': [0, 0, 1, 1] });

    // ---- copy, paste, bulk
    /** Draws an edit without its crop and effects, small, to measure. */
    type See = (r: Recipe) => ImageData;
    const seeHere: See = (r) => bare0(r);
    let targets = photos.filter((p) => selected.has(p.id));
    const apply = async (work: (r: Recipe, see: See | null, kinds: Kinds | null, p: Photo, by: Renderer | null) => Recipe | Promise<Recipe>, done: string | ((n: number) => string), /** The photos themselves are needed, not only their edits. */ looking = false, /** And what they are of. */ lit = false) => {
        let r: Renderer | null = null;
        for (let i = 0; i < 300 && photo && !openReady.current; i++) await new Promise((r) => setTimeout(r, 50));
        await flush(); const all = targets.length ? targets : photo ? [photo] : []; let n = 0; const id = uid(), stop = { now: false }, touchedNow: Photo[] = [];
        if (all.length > 1) setJobs((j) => [...j, { id, text: t('Applying edits'), part: 0, stop: () => { stop.now = true; } }]);
        try { for (const p of all) {
            if (stop.now) break;
            const here = p.id === photo?.id, at = loading.current, kinds = here && lit ? await recogniseScene(p, () => renderer.current!.pixels(empty(), { max: 768 })) : null;
            // Another photo was opened while this one was looked at: its edit is not ours to change.
            if (here && at !== loading.current) { stop.now = true; break; }
            if (here) { const next = await work(live.current, seeHere, kinds, p, renderer.current); if (at !== loading.current) { stop.now = true; break; } change(next); } else {
                if (looking) { r ??= new Renderer(new OffscreenCanvas(1, 1)); r.load((await open(await host.bytes(p), p, false, r.maxSize)).source); } const by = r, seen = by && lit ? await recogniseScene(p, () => by.pixels(empty(), { max: 768 })) : null, next = await work((await host.loadEdit(p)) ?? empty(), by && ((x) => bare0(x, by, () => null)), seen, p, by); await host.saveEdit(p, next); setEdited((s) => { const e = new Set(s); if (isEdited(next)) e.add(p.id); else e.delete(p.id); return e; }); const url = await strip.draw(p, next); if (url) setThumbs((m) => ({ ...m, [p.id]: url })); }
            n++; if (p.id !== photo?.id) touchedNow.push(p); setJobs((j) => j.map((x) => (x.id === id ? { ...x, part: n / all.length, text: t('Applying edits, {n} of {all}', { n, all: all.length }) } : x)));
        } if (n) say(typeof done === 'string' ? t(done, { n }) : done(n)); } catch (e) { oops(e); } finally { r?.dispose(); setJobs((j) => j.filter((x) => x.id !== id)); }
        void finish(touchedNow);
    };
    const copied = useRef<string | null>(null);
    /** Light that suits each chosen photo, from what it is of and how it measures. Color and presence somebody has set stay theirs. */
    const lightUp = () => {
        let what: string | undefined; const many = targets.length > 1;
        void apply((r, see, kinds) => { if (!see) return r; const main = kinds && mostly(kinds); if (main) what = SCENE_NAMES[main]; return set(r, autoLight((s) => see(set(r, s)), kinds, (key) => !same(get(r, key), DEFAULTS[key]))); },
            (n) => (many ? t('Light set in {n} photos.', { n }) : what ? t('Light set for this scene: {scene}.', { scene: t(what) }) : t('Light set automatically.')), many, true);
    };
    const pasteNow = () => { if (!clip) { say(t('Copy edits from a photo first.')); return; } if (targets.length > 1) targets = targets.filter((p) => p.id !== copied.current); void apply((r) => paste(r, clip, uid), 'Edits pasted to {n} photos.'); };

    // ---- presets: a copied set of edits with a name
    useEffect(() => { host.presets().then(setOwn).catch(() => undefined); }, [host]);
    const fits = useRef(new Map<string, Settings>());
    /** The edit with a preset on it. Light found for the open photo is kept for the next preset, under `shelf`. */
    const wearing = (p: Preset, r: Recipe, see: See | null, deepHere: boolean, kinds: Kinds | null, shelf = '', newId = uid): Recipe => {
        const clip = LOOKS.includes(p) ? { ...p.clip, masks: p.clip.masks.map((m) => ({ ...m, name: t(m.name) })) } : p.clip, ground = wear(r, { groups: [], settings: {}, masks: [] }, {}, keep, newId);
        const key = shelf && shelf + JSON.stringify([ground, kinds]); let light: Settings | undefined;
        if (p.auto && see) { light = key ? fits.current.get(key) : undefined; if (!light) { light = autoLight((s) => see(set(ground, s)), kinds, (key) => !same(get(ground, key), DEFAULTS[key])); if (key) fits.current.set(key, light); } }
        return wear(r, clip, { light, effects: p.fit && see ? mood(p.fit, see(light ? set(ground, light) : ground), deepHere) : undefined }, keep, newId);
    };
    // The preset that was just used can be made weaker or stronger, until something else is changed.
    const [worn, setWorn] = useState<{ photo: string; name: string; from: Recipe; to: Recipe; amount: number } | null>(null), bareOf = (r: Recipe) => Object.fromEntries(Object.entries(r.settings).filter(([k]) => !BOUND.has(k)));
    const wornNow = worn && worn.photo === photo?.id && same(bareOf(recipe), bareOf(blend(worn.from, worn.to, worn.amount / 100))) ? worn : null;
    const wearMore = (amount: number, done: boolean) => {
        if (!wornNow) return; const { from, to } = wornNow, next = blend(from, to, amount / 100), now = live.current, bound = Object.fromEntries(Object.entries(now.settings).filter(([k]) => BOUND.has(k)));
        change({ ...now, settings: { ...bareOf(next), ...bound }, masks: Object.fromEntries(Object.entries(now.masks).map(([id, m]) => [id, to.masks[id] && !from.masks[id] ? { ...m, amount: Math.min(100, Math.round(to.masks[id].amount * amount / 100)) } : m])) }, done); setWorn({ ...wornNow, amount });
    };
    const usePreset = (p: Preset) => { peekAt(null); void apply((r, see, kinds) => {
        const deep = !!host.segment || p.fit === 'depth' || p.fit === 'mist', here = see === seeHere, next = wearing(p, r, see, deep, kinds, here ? 'open' : '');
        if (here && photo) setWorn({ photo: photo.id, name: own.includes(p) ? p.name : t(p.name), from: wearing({ ...p, fit: undefined, clip: { groups: [], settings: {}, masks: [] } }, r, see, deep, kinds, 'open'), to: next, amount: 100 }); return next;
    }, 'Preset used on {n} photos.', !!p.auto || !!p.fit, !!p.auto); };
    /** The same names every time, so that trying presets does not pile up textures. */
    const counted = () => { let n = 0; return () => 'peek' + n++; }, withDepth = (r: Recipe) => (photo && usesDepth(r) && bitmaps.current.has(DEPTH_MAP) ? withAi(r, new Set([DEPTH_MAP]), photo.version) : r);
    const peeking = useRef<ReturnType<typeof setTimeout>>(undefined), peekWith = (make: ((ids: () => string) => Recipe) | null) => { clearTimeout(peeking.current); if (!make || !openReady.current) { setPeek(null); return; } peeking.current = setTimeout(() => { if (openReady.current) setPeek(withDepth(make(counted()))); }, 140); },
        peekAt = (p: Preset | null) => peekWith(p && ((ids) => wearing(p, live.current, seeHere, true, kindsHere, 'open', ids)));
    // Previews come from a small copy of the open photo, one at a time, so the picture stays quick.
    const mini = useRef<{ r: Renderer; key: string } | null>(null), line = useRef<Promise<unknown>>(Promise.resolve()), wanted = useRef(''); useEffect(() => () => { mini.current?.r.dispose(); mini.current = null; }, []);
    const looksTurn = !ready || !photo ? '' : JSON.stringify([photo.id, photo.version, keep ? recipe : Object.entries(recipe.settings).filter(([k]) => /^(geometry|heal|lens)\./.test(k)), keep, [...known.current.keys()], bitmaps.current.has(DEPTH_MAP), kindsHere]); wanted.current = looksTurn;
    const drawLook = (p: Preset) => drawSmall(() => looksTurn && wanted.current === looksTurn, (by) => wearing(p, live.current, (r) => bare0(r, by), true, kindsHere, 'small', counted()));
    const framesTurn = tool !== 'frame' || !ready || !photo ? '' : JSON.stringify([photo.id, photo.version, Object.entries(recipe.settings).filter(([k]) => k !== 'retro.frame' && !k.startsWith('frame.')), recipe.masks, bitmaps.current.has(DEPTH_MAP)]), framed = useRef(''); framed.current = framesTurn;
    const drawFrame = (id: string) => drawSmall(() => framesTurn && framed.current === framesTurn, () => set(live.current, { 'retro.frame': id, 'frame.size': 100, 'frame.color': '' }));
    const drawSmall = (still: () => unknown, make: (by: Renderer) => Recipe): Promise<string | null> => {
        const key = (photo?.id ?? '') + photo?.version, one = line.current.then(async () => {
            await new Promise((r) => setTimeout(r, 0)); if (!still() || !renderer.current) return null;
            mini.current ??= { r: new Renderer(new OffscreenCanvas(1, 1)), key: '' }; const by = mini.current;
            if (by.key !== key) { const image = renderer.current.pixels(empty(), { max: 420 }); by.r.load({ width: image.width, height: image.height, image }); by.key = key; }
            const px = by.r.pixels(withDepth(make(by.r)), { max: 240, bitmaps: shapes }), c = new OffscreenCanvas(px.width, px.height); c.getContext('2d')!.putImageData(px, 0, 0);
            return URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: .82 }));
        }).catch(() => null); line.current = one; return one;
    };

    // ---- suggestions: a whole edit from what the photo is of and how it measures
    const [tip, setTip] = useState<{ key: string; page: number; facts: Facts; all: string[]; small: (string | null)[]; used?: string } | null>(null), studied = useRef(new Map<string, Facts>()), tipHere = photo && tip?.key === photoKey(photo) ? tip : null, tipTurn = useRef(0);
    const study = async (p: Photo, by: Renderer, kinds: Kinds | null, bare: See): Promise<Facts> => {
        const key = photoKey(p), had = studied.current.get(key); if (had) return had; let sky: number | undefined;
        if (host.segment) { const id = 'study' + key, stop = new AbortController(); setJobs((all) => [...all, { id, text: t('Looking at the photo'), part: .1, model: p.id === openId.current, stop: () => stop.abort() }]);
            try { const { data } = await search(host, by, 'surface', null, (part, text) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, part, text } : j))), stop.signal); let n = 0; for (let i = 0; i < data.length; i += 7) if (!data[i]) n++; sky = n / (data.length / 7); }
            catch { /* it goes without the sky */ } finally { setJobs((all) => all.filter((j) => j.id !== id)); } }
        const look = (s: Settings) => bare(set(empty(), s)), facts: Facts = { look, kinds, light: autoLight(look, kinds), noise: noiseOf(by.forModel()), sky, models: !!host.segment }; studied.current.set(key, facts); return facts;
    };
    const tipped = (r: Recipe, facts: Facts, style: string, newId = uid) => { const s = suggest(facts, style); return wear(r, { ...s.clip, masks: s.clip.masks.map((m) => ({ ...m, name: t(m.name) })) }, { light: s.light }, false, newId); };
    /** Six edits to choose from, drawn on the photo. Nothing is changed until one is chosen. */
    const showTips = async (page: number) => {
        const p = photo, by = renderer.current; if (!p || !by) return; const key = photoKey(p), turn = ++tipTurn.current, still = () => tipTurn.current === turn && openId.current === p.id;
        try {
            const kinds = await recogniseScene(p, () => by.pixels(empty(), { max: 768 })); if (!still()) return; const facts = await study(p, by, kinds, seeHere); if (!still()) return;
            const all = choices(facts, page); setPeek(null); setTip({ key, page, facts, all, small: [] });
            all.forEach((style, i) => void drawSmall(still, () => tipped(live.current, facts, style, counted())).then((url) => setTip((now) => { if (!still() || now?.key !== key || now.page !== page) return now; const small = [...now.small]; small[i] = url; return { ...now, small }; })));
        } catch (e) { oops(e); }
    };
    const useTip = (style: string) => { peekWith(null); const name = t(styleOf(style).name); void apply(async (r, see, kinds, p, by) => {
        if (!see || !by) return r; const facts = await study(p, by, kinds, see), next = tipped(r, facts, style);
        if (p.id === openId.current) { setWorn({ photo: p.id, name, from: wear(r, { groups: [], settings: {}, masks: [] }, { light: facts.light }, false), to: next, amount: 100 }); setTip((now) => now && { ...now, used: style }); }
        return next;
    }, () => name, true, true); };
    const tipBlock = () => {
        const page = tipHere?.page ?? -1, off = !ready || !!working, used = tipHere?.used && wornNow?.name === t(styleOf(tipHere.used).name) ? tipHere.used : null;
        return <section className="pe-tip">{!tipHere ? <button type="button" className="pe-tip__open" disabled={off} onClick={() => void showTips(0)}><i className="bx bxs-magic-wand" /><span>{t('AI suggestions')}</span></button>
            : <><header><i className="bx bxs-magic-wand" /><strong>{t('AI suggestions')}</strong>{T('bx-refresh', 'Other suggestions', () => void showTips(page + 1), false, off)}</header>
                <div className="pe-tip__all">{tipHere.all.map((style, i) => { const s = styleOf(style), name = t(s.name), url = tipHere.small[i]; return <button type="button" key={style} className={s.bold ? 'is-bold' : ''} disabled={off} aria-label={name} aria-pressed={used === style} onPointerEnter={() => peekWith((ids) => tipped(live.current, tipHere.facts, style, ids))} onPointerLeave={() => peekWith(null)} onClick={() => useTip(style)}>
                    <span className="pe-tip__photo">{url ? <img src={url} alt="" draggable={false} /> : <i className="pe-tip__wait" />}{used === style && <i className="bx bx-check" />}</span><span>{name}</span></button>; })}</div>
                {used && <Slider label={t('Strength')} min={0} max={130} base={100} value={wornNow!.amount} onChange={wearMore} />}</>}</section>;
    };
    // Read again first, so a preset made on another device meanwhile is not lost.
    const keepPresets = async (work: (all: Preset[]) => Preset[]) => { try { const next = work(await host.presets()); await host.savePresets(next); setOwn(next); } catch (e) { oops(e); } };

    // ---- saving the finished picture
    const save = async (as: SaveAs, quality: number, longest: number) => {
        if (!photo) return; const id = uid(), step = (part: number, text: string) => setJobs((j) => [...j.filter((x) => x.id !== id), { id, part, text, stop: () => undefined }]);
        setDialog(null); await flush(true); let big: Renderer | null = null;
        try {
            step(.1, t('Opening the original')); big = new Renderer(new OffscreenCanvas(1, 1)); const bytes = await host.bytes(photo), { source } = await open(bytes, photo, true, big.maxSize);
            step(.5, t('Developing')); big.load(source); let whole: Bitmap | null = null;
            // What is on screen was cleaned at the size it is edited in; the file deserves all of it.
            if (host.denoise && usesClean(live.current) && Math.max(source.width, source.height) > Math.max(...size) * 1.2) whole = { ...await search(host, big, 'clean', null, (v, text) => step(.2 + v * .55, text), new AbortController().signal), version: photo.version };
            const px = big.pixels(live.current, { bitmaps: (part) => (whole && part.id === CLEAN ? whole : shapes(part)), max: longest || undefined, paths: 96 }); step(.8, t('Saving'));
            const c = new OffscreenCanvas(px.width, px.height); c.getContext('2d')!.putImageData(px, 0, 0); let file = await c.convertToBlob({ type: as.type, quality }); if (as.type === 'image/jpeg') file = new Blob([withExif(new Uint8Array(await file.arrayBuffer()), exifOf(bytes)) as BlobPart], { type: as.type });
            await host.save(photo, file, as); say(t('Saved {name}.', { name: as.name }));
            // The edits are part of the file now; drawing them again would apply them twice.
            if (as.where === 'replace') { change(empty()); await flush(); bitmaps.current.clear(); setPhotos(await host.photos()); }
        } catch (e) { oops(e); } finally { big?.dispose(); setJobs((j) => j.filter((x) => x.id !== id)); }
    };

    const viewer = async () => { try { await host.asViewer!(); say(t('Pictures now open here.')); } catch (e) { oops(e); } };

    const sign: Sign | null = spotting ? ({ sun: 'light', cloud: 'middle', aim: 'light', focus: 'focus', effects: 'middle', blur: 'middle' } as const)[spotting] : placing ? (placing.kind in { object: 1, color: 1, linear: 1, radial: 1, brush: 1 } ? placing.kind as Sign : null) : tool === 'heal' ? 'heal' : tool === 'mask' && active?.parts.at(-1)?.kind === 'brush' ? 'brush' : null;

    // ---- keyboard, as in Lightroom
    const keys = useRef<(e: KeyboardEvent) => void>(undefined);
    keys.current = (e) => {
        if (dialog || (e.target instanceof HTMLInputElement && e.target.type !== 'range') || e.target instanceof HTMLSelectElement) return; const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
        const go = (by: number) => { const i = photos.findIndex((p) => p.id === current) + by; if (photos[i]) { setSelected(new Set([photos[i].id])); void choose(photos[i].id); } };
        const act: (() => void) | undefined = ctrl ? { o: host.open && (() => void openMore()), ',': () => setDialog('settings'), c: () => setDialog('copy'), v: pasteNow, z: () => step(e.shiftKey ? 1 : -1), y: () => step(1), a: () => setSelected(new Set(photos.map((p) => p.id))), s: () => setDialog('save'), e: () => setDialog('save') }[k]
            : { arrowright: () => go(1), arrowleft: () => go(-1), r: () => use(tool === 'crop' ? 'edit' : 'crop'), q: () => use('heal'), y: () => setSplit(!split), w: () => use('mask'), e: () => use('edit'), v: () => (only ? use('edit') : lookOnly()), f: fullScreen, o: () => setOverlay(!overlay), '\\': () => setBefore(!before), z: actual, '[': () => setBrush({ ...brush, size: Math.max(.01, brush.size * .85) }), ']': () => setBrush({ ...brush, size: Math.min(.6, brush.size * 1.18) }), g: () => use('fx'), d: () => use('3d'), t: () => use('frame'), p: () => use('presets'), escape: () => { if (full) fullScreen(); else if (placing) setPlacing(null); else if (spotting) setSpotting(null); else setTool('edit'); }, delete: () => { if (tool === 'mask' && mask) dropMask(mask); else if (tool === 'heal' && spots[spotNow]) { put({ 'heal.spots': spots.filter((_, i) => i !== spotNow) as unknown as Json }); setSpotNow(-1); } } }[k];
        if (act) { e.preventDefault(); setMenu(null); act(); }
    };
    useEffect(() => { const f = (e: KeyboardEvent) => keys.current?.(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
    const pick = (e: MouseEvent, p: Photo) => {
        if (e.ctrlKey || e.metaKey) { setSelected((s) => { const next = new Set(s); if (next.has(p.id) && next.size > 1) next.delete(p.id); else next.add(p.id); return next; }); return; }
        if (e.shiftKey && current) { const a = photos.findIndex((x) => x.id === current), b = photos.indexOf(p); setSelected(new Set(photos.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id))); return; }
        setSelected(new Set([p.id])); if (p.id !== current) void choose(p.id);
    };

    const use = (next: Tool) => { setSpotting(null); if (next !== 'mask') setPlacing(null); peekAt(null); setOnly(false); setPanel(true); setTool(next); }, lookOnly = () => { setOnly(true); setQuiet(true); setTool('edit'); setPlacing(null); setSpotting(null); };
    const fullScreen = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(oops);
    const actual = () => zoomTo(zoom === 1 ? 1 / fit : 1, mouse.current), near = (by: number) => { const p = photos[photos.findIndex((x) => x.id === current) + by]; if (p) { setSelected(new Set([p.id])); void choose(p.id); } }, index = photos.findIndex((p) => p.id === current);
    const openMore = (folder = false) => flush(true).then(() => host.open!(folder)).then(() => host.photos()).then((all) => { setPhotos(all); const next = all.find((p) => !photos.some((q) => q.id === p.id)); if (next) { setSelected(new Set([next.id])); void choose(next.id); } }).catch(oops);
    const folded = only && quiet ? '' : side, showSide = (next: Place) => { setQuiet(false); setSide(folded === next ? '' : next); };
    const S = (key: string, label: string, more: Partial<Parameters<typeof Slider>[0]> = {}) => <Slider key={key} label={t(label)} value={get(recipe, key) as number} base={DEFAULTS[key] as number} {...more} onChange={(v, done) => (/^(geometry|lens\.distortion)/.test(key) ? geometry({ [key]: v }, done) : put({ [key]: v }, done))} />;
    const touched = (...prefixes: string[]) => Object.keys(recipe.settings).some((k) => prefixes.some((p) => k.startsWith(p)));
    const reset = (...prefixes: string[]) => () => put(Object.fromEntries(Object.keys(recipe.settings).filter((k) => prefixes.some((p) => k.startsWith(p))).map((k) => [k, DEFAULTS[k]])));
    const T = (icon: string, label: string, act: () => void, on = false, off = false) => <button type="button" className={`pe-tool${on ? ' is-active' : ''}`} title={t(label)} aria-label={t(label)} aria-pressed={on} disabled={off} onClick={act}><i className={`bx ${icon}`} /></button>;
    const whole: Scope = { mask: false, get: (key) => get(recipe, key), put, touched, reset };
    const inMask = (m: Mask): Scope => {
        const now = () => live.current.masks[m.id]?.settings ?? {}, write = (settings: Settings, done = true) => { const at = live.current.masks[m.id]; if (at) putMask({ ...at, settings }, done); };
        const mine = (prefixes: string[]) => (k: string) => prefixes.some((p) => (/^(curve|mixer|grade)\./.test(p) ? k.startsWith(p) : k === bare(p)));
        const usual = (key: string): Json => (/^(curve|mixer|grade)\./.test(key) ? DEFAULTS[key] : 0);
        return { mask: true, get: (key) => m.settings[bare(key)] ?? usual(key),
            put: (values, done) => { const next = { ...now() }; for (const [key, v] of Object.entries(values)) { if (same(v, usual(key))) delete next[bare(key)]; else { next[bare(key)] = v; if (overlay) setOverlay(false); } } write(next, done); },
            touched: (...prefixes) => Object.keys(m.settings).some(mine(prefixes)), reset: (...prefixes) => () => { const is = mine(prefixes); write(Object.fromEntries(Object.entries(now()).filter(([k]) => !is(k)))); } };
    };
    /** Shown where a model is needed that only the program has. */
    const need = <span className="pe-need" title={t('Open the photo in PlainShow Photo on a computer to finish this.')}><i className="bx bx-desktop" />{t('Finished on a computer')}</span>;
    const sections = (x: Scope) => {
        const L = (key: string, label: string, more: Partial<Parameters<typeof Slider>[0]> = {}) => <Slider key={key} label={t(label)} value={x.get(key) as number} base={x.mask && !/^(curve|mixer|grade)\./.test(key) ? 0 : DEFAULTS[key] as number ?? 0} {...more} onChange={(v, done) => x.put({ [key]: v }, done)} />;
        const part = (name: string, keys: string[], body: ReactNode, open = false, extra?: ReactNode) => <Section key={name} title={t(name)} open={open} extra={extra} edited={x.touched(...keys)} onReset={x.reset(...keys)}>{body}</Section>;
        const light = ['light.exposure', 'light.contrast', 'light.highlights', 'light.shadows', 'light.whites', 'light.blacks'], both = x.mask ? {} : { min: 0 };
        const colors = x.mask ? ['wb.temp', 'wb.tint', 'presence.vibrance', 'presence.saturation', 'hue', 'tintHue', 'tintSat'] : ['wb.', 'profile', 'presence.vib', 'presence.sat'];
        const detail = x.mask ? ['detail.sharpen', 'lens.defringe'] : ['detail.sharpen', 'detail.radius', 'detail.masking'], noise = ['detail.noise', 'detail.colorNoise', ...(x.mask ? [] : ['detail.ai'])];
        const ai = !x.mask && usesClean(recipe), made = bitmaps.current.has(CLEAN);
        return <>
            {part('Light', light, <>{L('light.exposure', 'Exposure', { min: x.mask ? -4 : -5, max: x.mask ? 4 : 5, step: .05 })}{L('light.contrast', 'Contrast')}{L('light.highlights', 'Highlights')}{L('light.shadows', 'Shadows')}{L('light.whites', 'Whites')}{L('light.blacks', 'Blacks')}</>, true, !x.mask && T('bxs-magic-wand', 'Automatic light', lightUp))}
            {part('Color', colors, <>{!x.mask && <div className="pe-tabs">{['color', 'mono'].map((p) => <button type="button" key={p} aria-pressed={x.get('profile') === p} onClick={() => x.put({ profile: p })}>{p === 'color' ? t('Color') : t('Black and white')}</button>)}</div>}
                {L('wb.temp', 'Temperature', { track: 'linear-gradient(90deg,#4a7fdc,#8a8a86,#e3b53c)' })}{L('wb.tint', 'Tint', { track: 'linear-gradient(90deg,#58ab52,#8a8a86,#d054a8)' })}{x.mask && L('hue', 'Hue', { track: RAINBOW })}{L('presence.vibrance', 'Vibrance', { track: VIVID })}{L('presence.saturation', 'Saturation', { track: VIVID })}
                {x.mask && <><p className="pe-sub">{t('Color over the mask')}</p>{L('tintHue', 'Color', { min: 0, max: 360, track: WHEEL })}{L('tintSat', 'Strength', { min: 0, track: `linear-gradient(90deg,#8a8a86,hsl(${x.get('tintHue') as number} 75% 52%))` })}</>}</>, true)}
            {part('Presence', ['presence.texture', 'presence.clarity', 'presence.dehaze'], <>{L('presence.texture', 'Texture')}{L('presence.clarity', 'Clarity')}{L('presence.dehaze', 'Dehaze')}</>)}
            {part('Tone curve', ['curve.'], <><div className="pe-tabs">{['rgb', 'red', 'green', 'blue'].map((c) => <button type="button" key={c} aria-pressed={channel === c} onClick={() => setChannel(c)}>{c === 'rgb' ? 'RGB' : t(c[0].toUpperCase() + c.slice(1))}</button>)}</div><Curve points={x.get(`curve.${channel}`) as number[][]} color={channel === 'rgb' ? 'var(--ps-text)' : SWATCH[channel]} onChange={(p, done) => x.put({ [`curve.${channel}`]: p }, done)} /></>)}
            {part('Color mixer', ['mixer.'], <><div className="pe-swatches">{COLORS.map((c) => <button type="button" key={c} title={t(c[0].toUpperCase() + c.slice(1))} aria-label={t(c[0].toUpperCase() + c.slice(1))} aria-pressed={color === c} style={{ background: SWATCH[c] }} onClick={() => setColor(c)}>{x.touched(`mixer.${c}.`) && <span className="pe-dot" />}</button>)}</div>{L(`mixer.${color}.hue`, 'Hue', { track: mixTrack(color, 'hue') })}{L(`mixer.${color}.sat`, 'Saturation', { track: mixTrack(color, 'sat') })}{L(`mixer.${color}.lum`, 'Luminance', { track: mixTrack(color, 'lum') })}</>)}
            {part('Color grading', ['grade.'], <><div className="pe-wheels">{[['shadows', 'Shadows'], ['midtones', 'Midtones'], ['highlights', 'Highlights'], ['global', 'Global']].map(([k, name]) => <Wheel key={k} label={t(name)} hue={x.get(`grade.${k}.hue`) as number} sat={x.get(`grade.${k}.sat`) as number} onChange={(hue, sat, done) => x.put({ [`grade.${k}.hue`]: hue, [`grade.${k}.sat`]: sat }, done)} />)}</div>{L('grade.shadows.lum', 'Shadow light')}{L('grade.midtones.lum', 'Midtone light')}{L('grade.highlights.lum', 'Highlight light')}{L('grade.blending', 'Blending', { min: 0 })}{L('grade.balance', 'Balance')}</>)}
            {part('Denoise', noise, <>{!x.mask && (host.denoise || ai) && <><button type="button" className="ps-btn ps-btn--sm pe-ai" aria-pressed={ai} disabled={!host.denoise && !made} onClick={() => put(ai ? { 'detail.ai': 0 } : { 'detail.ai': 85, 'detail.noise': 0, 'detail.colorNoise': 0 })}><i className="bx bxs-magic-wand" />{t('Denoise with AI')}</button>
                {ai && L('detail.ai', 'AI strength', { min: 0 })}{ai && !made && !host.denoise && need}</>}{L('detail.noise', 'Noise reduction', both)}{L('detail.colorNoise', 'Color noise', both)}</>, !x.mask && ai)}
            {part('Detail', detail, <>{L('detail.sharpen', 'Sharpening', x.mask ? {} : { min: 0, max: 150 })}{!x.mask && <>{L('detail.radius', 'Radius', { min: .5, max: 3, step: .1 })}{L('detail.masking', 'Masking', { min: 0 })}</>}{x.mask && L('lens.defringe', 'Defringe')}</>)}
        </>;
    };
    // ---- the Effects tab
    const deep = !!host.segment || bitmaps.current.has(DEPTH_MAP), fxDepth = pendingAi(recipe, photo?.version ?? '').some((x) => x.kind === 'depth' || x.kind === 'surface'), depthMap = bitmaps.current.get(DEPTH_MAP);
    const focus = get(recipe, 'fx.focus') as number, focusNow = focus >= 0 ? focus : depthMap ? Math.round(autoFocus(depthMap) * 100) : 80;
    /** The whole frame, developed but without effects, small: what the automatic ones look at. */
    const bare0 = (r: Recipe = live.current, by = renderer.current!, parts: typeof shapes = shapes) => by.pixels({ ...r, settings: Object.fromEntries(Object.entries(r.settings).filter(([k]) => !/^(geometry|effects|blur|fx|retro)\./.test(k))) }, { max: 320, bitmaps: parts });
    const place = (what: Spotting, name: string) => <button type="button" className="ps-btn ps-btn--sm" aria-pressed={spotting === what} onClick={() => setSpotting(spotting === what ? null : what)}><i className="bx bx-target-lock" />{t(name)}</button>;
    const ends = (what: 'effects' | 'blur') => <>{S(what + '.shape', 'Shape')}<div className="pe-ends"><span>{t('Square')}</span><span>{t('Round')}</span></div><div className="pe-row">{place(what, 'Place')}<button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" disabled={same(get(recipe, what + '.center'), [.5, .5])} onClick={() => put({ [what + '.center']: [.5, .5] })}>{t('Center')}</button></div></>;
    const lights = lamps(recipe), lampHere = Math.min(lampAt, lights.length - 1), light = lights[lampHere] as Lamp | undefined; lampNow.current = Math.max(0, lampHere);
    const sky = clouds(recipe), cloudHere = Math.min(cloudAt, sky.length - 1), cloud = sky[cloudHere] as Cloud | undefined; cloudNow.current = Math.max(0, cloudHere);
    const addCloud = (from?: Cloud) => {
        if (sky.length >= MAX_CLOUDS) { say(t('A photo can have up to {n} clouds.', { n: MAX_CLOUDS })); return; }
        const last = from ?? sky.at(-1); put({ 'fx.clouds': [...sky, { deep: 12, size: 40, amount: 55, wide: 45, ...from, seed: Math.round(Math.random() * 1000) / 10, x: last ? (last.x > .6 ? last.x - .3 : last.x + .3) : .5, y: last?.y ?? .25 }] as unknown as Json }); pickCloud(sky.length);
    };
    const C = (key: 'amount' | 'size' | 'wide' | 'deep', label: string, base: number, more: Partial<Parameters<typeof Slider>[0]> = {}) => <Slider key={key} label={t(label)} min={0} base={base} value={cloud![key]} {...more} onChange={(v, done) => putCloud(cloudHere, { [key]: v }, done)} />;
    // ---- the world behind the lights, to look at
    const [mesh, setMesh] = useState<'' | 'lights' | 'focus' | 'mist' | 'clouds'>(''), hazy = (get(recipe, 'fx.mist') as number) > 0, soft = (get(recipe, 'fx.focusBlur') as number) > 0;
    const meshOn = !!mesh && tool === (mesh === 'focus' ? 'fx' : '3d') && ready && !before && !!depthMap && { lights: lights.length > 0, focus: soft, mist: hazy, clouds: sky.length > 0 }[mesh], surfaceMap = bitmaps.current.get('surface');
    const cube = (what: 'lights' | 'focus' | 'mist' | 'clouds') => depthMap && <button type="button" className="ps-btn ps-btn--sm" aria-pressed={mesh === what} title={t('See it in 3D')} aria-label={t('See it in 3D')} onClick={() => { setSpotting(null); setMesh(mesh === what ? '' : what); }}><i className="bx bx-cube" />3D</button>;
    const zone = (): Zone | undefined => { const n = (k: string) => (get(recipe, k) as number) / 100; if (mesh === 'focus') { const at = focusNow / 100, half = n('fx.focusRange') / 2; return { kind: 'sharp', at, from: Math.max(0, at - half - .02), to: Math.min(1, at + half + .02), strength: n('fx.focusBlur') }; } return mesh === 'mist' ? { kind: 'mist', at: 1 - n('fx.mistFrom'), from: 1 - n('fx.mistFrom'), to: 1.1, strength: n('fx.mist') } : undefined; };
    const shape3 = meshOn ? JSON.stringify([Object.entries(shown.settings).filter(([k]) => k.startsWith('geometry.') || k.startsWith('lens.dist') || k === 'retro.frame'), cw / ch]) : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const relief = useMemo(() => (meshOn ? world(depthMap!, surfaceMap ?? null, cw / ch, (u, v) => toSource(shown, size[0], size[1], u, v)) : null), [meshOn, depthMap, surfaceMap, shape3]);
    const standsAt = (l: Lamp) => (!covered(l) ? 99.5 : l.deep! < 0 ? stand(depthMap!, [l.x, l.y]) : l.deep!) / 100;
    const addLamp = (from?: Lamp) => {
        if (lights.length >= MAX_LAMPS) { say(t('A photo can have up to {n} lights.', { n: MAX_LAMPS })); return; }
        // The first one goes where the photo is brightest, the next ones beside the last.
        const last = from ?? lights.at(-1), [x, y] = last ? [last.x > .6 ? last.x - .2 : last.x + .2, last.y] : brightest(bare0());
        put(withLamps([...lights, { glow: 45, size: 35, hue: 33, sat: 50, rays: 0, length: 60, scene: 0, deep: AUTO, ...(deep ? { reflect: 40 } : {}), ...from, x, y }])); pickLamp(lights.length);
    };
    const B = (key: 'glow' | 'size' | 'rays' | 'length' | 'scene' | 'reflect' | 'wet' | 'hue' | 'sat' | 'beam', label: string, more: Partial<Parameters<typeof Slider>[0]> = {}) => <Slider key={key} label={t(label)} min={0} value={light![key] ?? 0} {...more} onChange={(v, done) => putLamp(lampHere, { [key]: v }, done)} />;
    const kindOf = (kind?: MaskKind) => MASKS.find((k) => k.kind === kind), copyMask = (m: Mask, invert: boolean) => {
        if (list.length >= MAX_MASKS) { say(t('A photo can have up to {n} masks.', { n: MAX_MASKS })); return; }
        const id = uid(), parts = m.parts.map((p) => { const next = { ...p, id: uid() }, found = bitmaps.current.get(p.id); if (found && isAi(p.kind) && photo) { bitmaps.current.set(next.id, found); void packMask(found).then((file) => host.saveMask(photo, next.id, file)).catch(oops); } return next; });
        // Inverting several parts together takes a part of its own: everything, with each part doing the opposite.
        const flipped: MaskPart[] = parts.length === 1 ? [{ ...parts[0], invert: !parts[0].invert }] : [{ id: uid(), kind: 'luminance', mode: 'add', shape: { min: 0, max: 1, soft: 1 } }, ...parts.map((p, i): MaskPart => (i === 0 || p.mode === 'add' ? { ...p, mode: 'subtract' } : p.mode === 'subtract' ? { ...p, mode: 'add' } : { ...p, mode: 'add', invert: !p.invert }))];
        putMask({ ...m, id, name: m.name + (invert ? ' ' + t('inverted') : ' 2'), order: list[list.length - 1].order + 1, parts: invert ? flipped : parts, settings: invert ? {} : { ...m.settings } }); setMask(id); setOverlay(invert);
    };
    const picture = { recipe: shown, size: size as [number, number], at: (e: { clientX: number; clientY: number }) => source(at(e)) as [number, number] }, brushing = tool === 'mask' && (placing ? placing.kind === 'brush' : active?.parts.at(-1)?.kind === 'brush');
    // ---- settings of the mask tools: the same before and after they are used
    const brushSettings = <><div className="pe-tabs">{[false, true].map((e) => <button type="button" key={String(e)} aria-pressed={brush.erase === e} onClick={() => setBrush({ ...brush, erase: e })}>{t(e ? 'Erase' : 'Paint')}</button>)}</div>
        <Slider label={t('Brush size')} min={1} max={60} base={12} value={Math.round(brush.size * 100)} onChange={(v, done) => { setSizing(!done); setBrush({ ...brush, size: v / 100 }); }} /><Slider label={t('Softness')} min={0} max={100} base={60} value={Math.round(brush.soft * 100)} onChange={(v, done) => { setSizing(!done); setBrush({ ...brush, soft: v / 100 }); }} /><Slider label={t('Strength')} min={5} max={100} base={100} value={Math.round(brush.strength * 100)} onChange={(v) => setBrush({ ...brush, strength: v / 100 })} /></>;
    const rangeSettings = (kind: MaskKind, s: Settings, change: (next: Settings, done: boolean) => void) => {
        const of = (k: string) => Math.round((s[k] as number ?? 0) * 100), P = (k: string, name: string) => <Slider label={t(name)} min={0} max={100} base={Math.round(((FIRST[kind]?.[k] as number | undefined) ?? .5) * 100)} value={of(k)} onChange={(v, done) => change({ ...s, [k]: v / 100 }, done)} />, R = (low: string, high: string, name: string, track: string) => <Range label={t(name)} low={of(low)} high={of(high)} track={track} onChange={(a, b, done) => change({ ...s, [low]: a / 100, [high]: b / 100 }, done)} />;
        if (kind === 'radial') return P('feather', 'Feather'); if (kind === 'luminance') return <>{R('min', 'max', 'Brightness', 'linear-gradient(90deg,#111,#eee)')}{P('soft', 'Softness')}</>;
        if (kind !== 'color') return null; if (s.hue === undefined) return P('range', 'Range');
        return <><Slider label={t('Hue')} min={0} max={360} value={s.hue as number} track={WHEEL} onChange={(v, done) => change({ ...s, hue: v }, done)} /><Slider label={t('Width')} min={5} max={360} base={50} value={s.width as number} onChange={(v, done) => change({ ...s, width: v }, done)} />{R('satFrom', 'satTo', 'Saturation', `linear-gradient(90deg,#8a8a86,hsl(${s.hue as number} 85% 50%))`)}{R('lumFrom', 'lumTo', 'Brightness', 'linear-gradient(90deg,#111,#eee)')}{P('soft', 'Softness')}</>;
    };
    const lay = (from: [number, number], to: [number, number]) => { const a = source(from), b = source(to); addPart('linear', placing!.mode, placing!.mask, { x0: a[0], y0: a[1], x1: b[0], y1: b[1] }); setPlacing(null); };
    const raw = photo && isRaw(photo.name, photo.mime), spots = get(recipe, 'heal.spots') as unknown as Spot[], waiting = photo && !host.segment ? pendingAi(recipe, photo.version).length : 0;

    const none = !photo || !ready, menus: Menu[] = [
        { name: 'File', items: [
            ...(host.open ? [{ icon: 'bx-image-add', name: 'Open photos', key: 'Ctrl O', act: () => void openMore() }, { icon: 'bx-folder-open', name: 'Open folder', act: () => void openMore(true) }] : []), ...(host.cloud ? [{ icon: 'bx-cloud', name: 'Photos in Cloud', act: () => void flush(true).then(() => host.cloud!()) }] : []), ...(host.open ? ['-' as const] : []),
            { icon: 'bx-export', name: 'Save as', key: 'Ctrl S', off: none, act: () => setDialog('save') }, ...(host.asViewer ? [{ icon: 'bx-images', name: 'Use as picture viewer', act: () => void viewer() }] : []), ...(host.settings ? ['-' as const, { icon: 'bx-cog', name: 'Settings', key: 'Ctrl ,', act: () => setDialog('settings') }] : []),
            ...(host.close ? ['-' as const, { icon: 'bx-left-arrow-alt', name: 'Back to Cloud', act: () => void flush().then(() => host.close!()) }] : [])] },
        { name: 'Edit', items: [{ icon: 'bx-undo', name: 'Undo', key: 'Ctrl Z', off: history.current.at === 0, act: () => step(-1) }, { icon: 'bx-redo', name: 'Redo', key: 'Ctrl Y', off: history.current.at >= history.current.list.length - 1, act: () => step(1) }, '-',
            { icon: 'bx-copy', name: 'Copy edits', key: 'Ctrl C', off: none, act: () => setDialog('copy') }, { icon: 'bx-paste', name: 'Paste edits', key: 'Ctrl V', off: !hasClip, act: pasteNow }, { icon: 'bx-bookmark-plus', name: 'Save as preset', off: !isEdited(recipe), act: () => setDialog('preset') }, { icon: 'bx-reset', name: 'Reset edits', off: none, act: () => setDialog('reset') }, '-',
            { icon: 'bx-select-multiple', name: 'Select all', key: 'Ctrl A', off: !photos.length, act: () => setSelected(new Set(photos.map((p) => p.id))) }] },
        { name: 'Photo', items: [{ icon: 'bx-slider', name: 'Light and color', key: 'E', off: none, act: () => use('edit') }, { icon: 'bx-collection', name: 'Presets', key: 'P', off: none, act: () => use('presets') }, { icon: 'bxs-magic-wand', name: 'Effects', key: 'G', off: none, act: () => use('fx') }, { icon: 'bx-photo-album', name: 'Frames', key: 'T', off: none, act: () => use('frame') }, { icon: 'bx-crop', name: 'Crop', key: 'R', off: none, act: () => use('crop') }, { icon: 'bx-band-aid', name: 'Healing', key: 'Q', off: none, act: () => use('heal') }, { icon: 'bx-shape-circle', name: 'Masking', key: 'W', off: none, act: () => use('mask') }, '-', ...(host.segment ? [{ icon: 'bx-refresh', name: 'Find AI masks and depth again', off: none || !aiParts(recipe).length && targets.length < 2, act: lookAgain }, '-' as const] : []),
            { icon: 'bx-rotate-left', name: 'Turn left', off: none, act: () => turn(-1) }, { icon: 'bx-rotate-right', name: 'Turn right', off: none, act: () => turn(1) }, '-', { icon: 'bx-chevron-left', name: 'Previous photo', off: index < 1, act: () => near(-1) }, { icon: 'bx-chevron-right', name: 'Next photo', off: index < 0 || index >= photos.length - 1, act: () => near(1) }] },
        { name: 'View', items: [{ icon: 'bx-columns', name: 'Before and after', key: '\\', off: none, on: before, act: () => setBefore(!before) }, { icon: 'bx-move-horizontal', name: 'Compare side by side', key: 'Y', off: none, on: split, act: () => setSplit(!split) }, { icon: 'bx-search', name: 'Actual size', key: 'Z', off: none, on: zoom > 1, act: actual }, { icon: 'bx-image', name: 'Only the picture', key: 'V', off: none, on: only, act: () => (only ? use('edit') : lookOnly()) }, { icon: 'bx-fullscreen', name: 'Full screen', key: 'F', on: full, act: fullScreen }, '-',
            ...(host.files ? [{ icon: 'bx-sidebar', name: 'File panel', on: !!folded, act: () => { if (folded) setSide(''); else showSide(host.online ? 'cloud' : 'local'); } }] : []), { icon: 'bx-dock-right', name: 'Edit panel', on: panel && !only, act: () => { if (only) use('edit'); else setPanel(!panel); } }, { icon: 'bx-dock-bottom', name: 'Filmstrip', on: filmstrip, act: () => setFilmstrip(!filmstrip) }] },
        { name: 'Help', items: [{ icon: 'bx-command', name: 'Keyboard shortcuts', act: () => setDialog('keys') }] }];

    return (
        <div className={`pe${full && only ? ' pe--full' : ''}`} style={{ '--side': sideWidth + 'px', '--panel': panelWidth + 'px' } as never} onClick={() => setMenu(null)}>
            <header className="pe-bar">
                <Menubar menus={menus} home={host.close && (() => void flush().then(() => host.close!()))} />
                <span className="pe-bar__name">{album && <span className="pe-bar__album">{album}</span>}<span>{photo?.name}</span>{raw && <b className="pe-raw">RAW</b>}</span>
                {photo && <SyncState state={saved} online={!!host.online} reached={reached} at={savedAt} />}
                {!only && photo && <><span className="pe-sep" />{T('bx-undo', 'Undo', () => step(-1), false, history.current.at === 0)}{T('bx-redo', 'Redo', () => step(1), false, history.current.at >= history.current.list.length - 1)}
                    <span className="pe-wide"><span className="pe-sep" />{T('bx-copy', 'Copy edits', () => setDialog('copy'), false, !ready)}{T('bx-paste', 'Paste edits', pasteNow, false, !hasClip)}{T('bx-reset', 'Reset', () => setDialog('reset'), false, !isEdited(recipe))}<span className="pe-sep" /></span>{T('bx-columns', 'Before and after', () => setBefore(!before), before)}</>}
                {photo && (only ? <button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={() => use('edit')}><i className="bx bx-pencil" /><span>{t('Edit')}</span></button> : <button type="button" className="ps-btn ps-btn--primary ps-btn--sm" disabled={!ready} onClick={() => setDialog('save')}><i className="bx bx-export" /><span>{t('Save as')}</span></button>)}
            </header>
            <div className="pe-body"><div className="pe-left"><div className="pe-view">
                {host.files && !(only && full) && <><nav className="pe-rail pe-rail--left" aria-label={t('File panel')}>{T('bx-folder', 'Folders on this computer', () => showSide('local'), folded === 'local')}{T('bx-cloud', 'Folders in Cloud', () => showSide('cloud'), folded === 'cloud')}</nav>
                    {folded && <><aside className="pe-files" aria-label={t('File panel')}><header><strong>{folded === 'local' ? t('This computer') : 'Cloud'}</strong>{folded === 'local' ? T('bx-folder-plus', 'Open folder', () => void openMore(true)) : host.cloud && T('bx-grid-alt', 'Photos in Cloud', () => void flush(true).then(() => host.cloud!()))}{T('bx-chevron-left', 'Hide', () => setSide(''))}</header><div className="pe-files__scroll"><FilePanel key={folded} files={host.files} place={folded} current={(folded === 'cloud') === !!host.online ? current : null} turn={ids} beside={photos.length > 0 && (folded === 'cloud') === !!host.online} onError={oops} /></div></aside><Grip side="left" width={sideWidth} usual={250} onWidth={setSideWidth} /></>}</>}
                <main className="pe-stage" ref={stage} onPointerDownCapture={pinchDown} onPointerMoveCapture={pinchMove} onPointerUpCapture={pinchUp} onPointerCancelCapture={pinchUp} onPointerLeave={() => { mouse.current = null; }} onContextMenu={(e) => e.preventDefault()} onWheel={(e) => { if (ready) zoomTo(view.current.zoom * Math.exp(-e.deltaY / 500), [e.clientX, e.clientY]); }}>
                    <div className={`pe-picture pe-picture--${calm ? 'edit' : tool}`} data-marked={red ? markedShare.current : undefined} style={{ width: cw, height: ch, transform: `translate(${pan[0]}px, ${pan[1]}px)`, visibility: ready ? 'visible' : 'hidden', cursor: sign ? pointer(sign) : undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setCursor(null)} onDoubleClick={(e) => { if (calm && !spotting) zoomTo(zoom === 1 ? Math.max(2, 1 / fit) : 1, [e.clientX, e.clientY]); }}>
                        <canvas ref={canvas} />
                        {split && ready && !before && !uncropped && <Compare turn={JSON.stringify([readyFor, unedited.settings, Math.round(Math.max(cw, ch) / 200)])} draw={() => renderer.current!.pixels(unedited, { max: Math.min(2600, Math.round(Math.max(cw, ch) * devicePixelRatio)) })} />}
                        {uncropped && <div className="pe-crop" style={{ left: `${crop[0] * 100}%`, top: `${crop[1] * 100}%`, width: `${crop[2] * 100}%`, height: `${crop[3] * 100}%` }}>{['move', 'nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'].map((g) => <i key={g} className={`pe-crop__${g}`} onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.parentElement!.parentElement!.setPointerCapture(e.pointerId); drag.current = { from: at(e), id: '', part: '', start: crop, grip: 'crop-' + g }; }} />)}</div>}
                        {relief && <Mesh key={mesh} world={relief} width={cw} height={ch} chosen={mesh === 'clouds' ? cloudHere : lampHere} plain={mesh === 'clouds'} colors={() => renderer.current!.pixels(mesh === 'lights' || mesh === 'clouds' ? shown : set(shown, { 'fx.focusBlur': 0, 'fx.mist': 0 }), { max: 720, bitmaps: shapes })} onChoose={mesh === 'clouds' ? pickCloud : pickLamp} onClose={() => setMesh('')}
                            zone={zone()} onZone={(at, done) => put(mesh === 'mist' ? { 'fx.mistFrom': Math.round((1 - at) * 100) } : { 'fx.focus': Math.round(at * 100) }, done)}
                            lights={mesh === 'clouds' ? sky.map((c) => { const [x, y] = fromSource(shown, size[0], size[1], c.x, c.y); return { at: [(x - .5) * cw / ch, y - .5, c.deep / 100], color: '#dfe6ee', off: !!c.off }; }) : mesh !== 'lights' ? [] : lights.map((l) => { const [x, y] = fromSource(shown, size[0], size[1], l.x, l.y); const to = l.aim && fromSource(shown, size[0], size[1], l.aim[0], l.aim[1]); return { at: [(x - .5) * cw / ch, y - .5, standsAt(l)], color: lightColor(l), off: !!l.off, ...(to ? { aim: [(to[0] - .5) * cw / ch, to[1] - .5, l.aim![2] / 100] as [number, number, number], opens: opens(l) } : {}) }; })}
                            onAgain={host.segment ? () => { bitmaps.current.delete(DEPTH_MAP); void measure(); } : undefined} onAim={([x, y, d], done) => { const [sx, sy] = source([x * ch / cw + .5, y + .5]); putLamp(lampHere, { aim: [sx, sy, Math.round(d * 200) / 2] }, done); }}
                            onLight={([x, y, d], deep, done) => { const [sx, sy] = source([x * ch / cw + .5, y + .5]); if (mesh === 'clouds') { putCloud(cloudHere, { x: sx, y: sy, ...(deep ? { deep: Math.round(Math.max(0, d) * 200) / 2 } : {}) }, done); return; } putLamp(lampHere, { x: Math.min(1, Math.max(0, sx)), y: Math.min(1, Math.max(0, sy)), ...(deep ? { deep: Math.round(d * 200) / 2 } : {}) }, done); }} />}
                        {ready && !before && tool === '3d' && !relief && sky.map((c, i) => { const [x, y] = fromSource(shown, size[0], size[1], c.x, c.y); return x > -.02 && x < 1.02 && y > -.02 && y < 1.02 && <button type="button" key={i} className={`pe-lamp pe-lamp--cloud${i === cloudHere ? ' is-active' : ''}${c.off ? ' is-off' : ''}`} aria-label={t('Drag the cloud')} title={t('Drag the cloud')} style={{ left: `${x * 100}%`, top: `${y * 100}%` }} onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); pickCloud(i); e.currentTarget.parentElement!.setPointerCapture(e.pointerId); drag.current = { from: at(e), id: 'cloud', part: '', start: [], grip: 'spot' }; }}><i className="bx bxs-cloud" /></button>; })}
                        {ready && !before && tool === '3d' && (!relief || mesh === 'lights') && lights.map((l, i) => { const [x, y] = fromSource(shown, size[0], size[1], l.x, l.y); return x > -.02 && x < 1.02 && y > -.02 && y < 1.02 && <button type="button" key={i} className={`pe-lamp${i === lampHere ? ' is-active' : ''}${l.off ? ' is-off' : ''}${covered(l) ? ' is-behind' : ''}`} aria-label={t('Drag the light')} title={t('Drag the light')} style={{ left: `${x * 100}%`, top: `${y * 100}%`, '--light': lightColor(l) } as never} onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); pickLamp(i); e.currentTarget.parentElement!.setPointerCapture(e.pointerId); drag.current = { from: at(e), id: 'sun', part: '', start: [], grip: 'spot' }; }} />; })}
                        {ready && !before && tool === '3d' && (!relief || mesh === 'lights') && light?.aim && (() => { const a = fromSource(shown, size[0], size[1], light.x, light.y), b = fromSource(shown, size[0], size[1], light.aim[0], light.aim[1]), ax = a[0] * cw, ay = a[1] * ch, bx = b[0] * cw, by = b[1] * ch, long = Math.hypot(bx - ax, by - ay) || 1, wide = Math.min(long * Math.tan(Math.min(1.3, opens(light))), Math.max(cw, ch)), nx = -(by - ay) / long * wide, ny = (bx - ax) / long * wide;
                            return <><svg className="pe-aim" width={cw} height={ch} style={{ '--light': lightColor(light) } as never}><path d={`M${bx + nx} ${by + ny}L${ax} ${ay}L${bx - nx} ${by - ny}`} /><line x1={ax} y1={ay} x2={bx} y2={by} /></svg><button type="button" className="pe-lamp pe-lamp--aim" aria-label={t('Drag to turn the light')} title={t('Drag to turn the light')} style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, '--light': lightColor(light) } as never} onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); e.currentTarget.parentElement!.setPointerCapture(e.pointerId); drag.current = { from: at(e), id: 'aim', part: '', start: [], grip: 'spot' }; }} /></>; })()}
                        {ready && !before && tool === 'mask' && active && !placing && <Shapes parts={active.parts} picture={picture} onShape={(part, shape, done) => {
                            if (part.kind !== 'object' || !done) { setShape({ id: active.id, part: part.id }, shape, done); return; }
                            // Another object is a new search, under a new name so undo finds the old one.
                            const m = live.current.masks[active.id]; if (m) putMask({ ...m, parts: m.parts.map((p) => (p.id === part.id ? { id: uid(), kind: p.kind, mode: p.mode, invert: p.invert, shape } : p)) }); }} />}
                        {ready && !before && tool === 'heal' && <Spots spots={spots} chosen={spotNow} picture={picture} onChoose={(i) => { setSpotNow(i); setHeal({ r: spots[i].r, clone: !!spots[i].clone }); }} onSpots={(all, done) => put({ 'heal.spots': all as unknown as Json }, done)} />}
                        {ready && !before && (cursor || sizing) && (brushing || tool === 'heal') && (() => { const d = (tool === 'heal' ? heal.r * 2 : brush.size) * size[1] * scale, [x, y] = sizing || !cursor ? [.5, .5] : cursor, inner = brushing ? d * (1 - brush.soft) : 0; return <span className="pe-brush" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: d, height: d }}>{inner > 4 && <i style={{ width: inner, height: inner }} />}</span>; })()}
                    </div>
                    {!ready && !error && photo && <div className="pe-loading"><span className="ps-loader" /><span>{raw ? t('Developing RAW') : t('Opening')}</span></div>}
                    {!photo && !error && <div className="pe-start"><i className="bx bx-images" /><h1>{t('Open a photo')}</h1>{host.open && <div className="pe-start__acts"><button type="button" className="ps-btn ps-btn--primary" onClick={() => void openMore()}><i className="bx bx-image-add" />{t('Open photos')}</button><button type="button" className="ps-btn" onClick={() => void openMore(true)}><i className="bx bx-folder-open" />{t('Open folder')}</button>{host.cloud && <button type="button" className="ps-btn" onClick={host.cloud}><i className="bx bx-cloud" />{t('Photos in Cloud')}</button>}</div>}</div>}
                    {only && photo && <div className="pe-look" onPointerDown={(e) => e.stopPropagation()}>{T('bx-chevron-left', 'Previous photo', () => near(-1), false, index < 1)}<span>{index + 1} / {photos.length}</span>{T('bx-chevron-right', 'Next photo', () => near(1), false, index >= photos.length - 1)}<span className="pe-sep" />{T('bx-zoom-out', 'Zoom out', () => zoomTo(zoom / 1.4), false, zoom <= 1)}{T('bx-zoom-in', 'Zoom in', () => zoomTo(zoom * 1.4))}<span className="pe-sep" />{T(full ? 'bx-exit-fullscreen' : 'bx-fullscreen', 'Full screen', fullScreen, full)}</div>}
                    {error && <div className="pe-error" role="alert"><i className="bx bx-error-circle" /><span>{error}</span><button type="button" className="pe-tool" aria-label={t('Close')} onClick={() => setError('')}><i className="bx bx-x" /></button></div>}
                    {(() => { const hint = placing ? { linear: 'Drag across the photo', radial: 'Drag out from the middle', color: 'Click a color', object: 'Click the object' }[placing.kind as string] : spotting && { sun: 'Click where the light is', cloud: 'Click where the cloud should be.', aim: 'Click where the light is', focus: 'Click what should be sharp', effects: 'Click the middle', blur: 'Click the middle' }[spotting]; return hint && !working && <div className="pe-hint">{t(hint)}</div>; })()}{before && <div className="pe-hint">{t('Before')}</div>}
                    {working && <div className="pe-work" role="status" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}><div className="pe-work__card pe-job"><span className="ps-loader" /><strong>{working.text}</strong><progress value={working.part} max={1} /><footer><b>{Math.round(working.part * 100)}%</b><button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => { working.stop(); setJobs((all) => all.filter((j) => j !== working)); }}>{t('Cancel')}</button></footer></div></div>}
                </main>
                </div>
            {photos.length > (only ? 1 : 0) && filmstrip && !(only && full) && <div className="pe-strip" role="listbox" aria-multiselectable aria-label={t('Photos')}>{photos.map((p) => <button type="button" role="option" key={p.id} aria-selected={selected.has(p.id)} className={`pe-thumb${p.id === current ? ' is-current' : ''}`} title={p.name} onClick={(e) => pick(e, p)} onContextMenu={(e) => { e.preventDefault(); if (!selected.has(p.id)) setSelected(new Set([p.id])); setMenu({ x: Math.min(e.clientX, innerWidth - 220), y: Math.max(8, e.clientY - 210) }); }}>{thumbs[p.id] ? <img src={thumbs[p.id]} alt={p.name} draggable={false} /> : <i className="bx bx-image" />}{isRaw(p.name, p.mime) && <b className="pe-raw">RAW</b>}{edited.has(p.id) && <i className="bx bx-slider pe-thumb__edited" title={t('Edited')} />}</button>)}</div>}
            <footer className="pe-status">
                {jobs.filter((j) => !j.model).map((j) => <span key={j.id} className="pe-job"><span>{j.text}</span><progress value={j.part} max={1} /><b>{Math.round(j.part * 100)}%</b><button type="button" aria-label={t('Stop')} onClick={j.stop}><i className="bx bx-x" /></button></span>)}{note && <span>{note}</span>}
                <span className="pe-status__right">{selected.size > 1 ? t('{n} of {all} selected', { n: selected.size, all: photos.length }) : t('{n} photos', { n: photos.length })}</span>{ready && <span>{Math.round(scale * 100)}%</span>}</footer>
                </div>
                {!only && panel && photo && <><Grip side="right" width={panelWidth} usual={300} onWidth={setPanelWidth} /><aside className={`pe-panel${working ? ' is-waiting' : ''}`} aria-label={t('Edits')}>
                    <Histogram data={histogram} />
                    <p className="pe-meta">{info ? [info.camera, info.focal ? `${Math.round(info.focal)} mm` : '', info.aperture ? `f/${info.aperture.toFixed(1)}` : '', info.shutter ? (info.shutter < 1 ? `1/${Math.round(1 / info.shutter)}` : info.shutter) + ' s' : '', info.iso ? `ISO ${info.iso}` : ''].filter(Boolean).join(', ') : ready ? `${size[0]} x ${size[1]}` : ' '}</p>
                    <div className="pe-panel__scroll" inert={!ready}>
                        {tool === 'edit' && <>
                            {tipBlock()}{sections(whole)}
                            <Section title={t('Lens')} edited={touched('lens.')} onReset={reset('lens.')}>{S('lens.distortion', 'Distortion')}{S('lens.vignette', 'Vignetting')}{S('lens.defringe', 'Defringe', { min: 0 })}</Section>
                            <Section title={t('Vignette')} edited={touched(...VIGNETTE)} onReset={reset(...VIGNETTE)}>{S('effects.vignette', 'Strength')}{S('effects.midpoint', 'Midpoint', { min: 0 })}{S('effects.feather', 'Feather', { min: 0 })}{ends('effects')}</Section>
                            <Section title={t('Blur vignette')} edited={touched('blur.')} onReset={reset('blur.')}><div className="pe-tabs">{BLURS.map((b) => <button type="button" key={b} aria-pressed={get(recipe, 'blur.type') === b} onClick={() => put({ 'blur.type': b })}>{t(BLUR_NAMES[b])}</button>)}</div>{S('blur.amount', 'Strength', { min: 0 })}{get(recipe, 'blur.type') === 'motion' && S('blur.angle', 'Direction', { min: -90, max: 90 })}{S('blur.midpoint', 'Midpoint', { min: 0 })}{S('blur.feather', 'Feather', { min: 0 })}{ends('blur')}</Section>
                            <Section title={t('Grain')} edited={touched('effects.grain')} onReset={reset('effects.grain')}>{S('effects.grain', 'Strength', { min: 0 })}{S('effects.grainSize', 'Grain size', { min: 0 })}</Section>
                        </>}
                        {tool === 'presets' && <PresetsPanel worn={wornNow} onStrength={wearMore} mine={own} keep={keep} program={!!host.segment} canSave={isEdited(recipe)} turn={looksTurn} draw={drawLook} onKeep={setKeep} onPeek={peekAt} onUse={usePreset} onSave={() => setDialog('preset')} onMine={(work) => void keepPresets(work)} />}
                        {tool === 'frame' && <FramesPanel now={get(recipe, 'retro.frame') as string} width={get(recipe, 'frame.size') as number} paint={get(recipe, 'frame.color') as string} turn={framesTurn} draw={drawFrame} onPeek={(id) => peekWith(id === null ? null : () => set(live.current, { 'retro.frame': id }))}
                            onUse={(id) => { peekWith(null); put({ 'retro.frame': id, 'frame.color': '' }); }} onWidth={(v, done) => put({ 'frame.size': v }, done)} onPaint={(v, done) => put({ 'frame.color': v }, done)} />}
                        {tool === 'fx' && <>
                            {touched('fx.') && <Section title={t('All effects')} open edited onReset={reset('fx.')}>{S('fx.amount', 'Strength', { min: 0 })}</Section>}{!deep && fxDepth && need}
                            <Section title={t('Bloom')} open edited={touched('fx.bloom', 'fx.halation')} onReset={reset('fx.bloom', 'fx.halation')}>{S('fx.bloom', 'Strength', { min: 0 })}{S('fx.bloomFrom', 'Only brighter than', { min: 0 })}{S('fx.bloomSize', 'Size', { min: 0 })}{S('fx.bloomWarm', 'Warmth', { track: WARM })}{S('fx.halation', 'Red film glow', { min: 0 })}</Section>
                            <Section title={t('Stars and streaks')} edited={touched('fx.stars')} onReset={reset('fx.stars')}><div className="pe-tabs">{([[1, 'Streak'], [2, 'Four points'], [3, 'Six points'], [4, 'Eight points']] as const).map(([n, name]) => <button type="button" key={n} aria-pressed={get(recipe, 'fx.starsPoints') === n} onClick={() => put({ 'fx.starsPoints': n })}>{t(name)}</button>)}</div>{S('fx.stars', 'Strength', { min: 0 })}{S('fx.starsLength', 'Length', { min: 0 })}{S('fx.starsAngle', 'Angle', { min: -90, max: 90 })}</Section>
                            <Section title={t('Dream glow')} edited={touched('fx.dream')} onReset={reset('fx.dream')}>{S('fx.dream', 'Strength', { min: 0 })}{S('fx.dreamSize', 'Softness', { min: 0 })}</Section>
                            {deep && <><Section title={t('Depth blur')} edited={touched('fx.focus')} onReset={reset('fx.focus')}>{S('fx.focusBlur', 'Strength', { min: 0 })}{(get(recipe, 'fx.focusBlur') as number) > 0 && <><div className="pe-row">{place('focus', 'Place')}<button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" disabled={get(recipe, 'fx.focus') === -1} onClick={() => put({ 'fx.focus': -1 })}>{t('Automatic')}</button>{cube('focus')}</div>
                                <Slider label={t('Sharp at')} min={0} max={100} base={focusNow} value={focusNow} onChange={(v, done) => put({ 'fx.focus': v }, done)} />{S('fx.focusRange', 'Sharp depth', { min: 0 })}</>}</Section></>}
                            <Section title={t('Light leak')} edited={touched('fx.leak')} onReset={reset('fx.leak')}>{S('fx.leak', 'Strength', { min: 0 })}{S('fx.leakAngle', 'Side', { min: 0, max: 360 })}{S('fx.leakHue', 'Color', { min: 0, max: 360, track: WHEEL })}</Section>
                            <Section title={t('Retro')} edited={touched(...AGED)} onReset={reset(...AGED)}>{S('retro.dust', 'Dust and scratches', { min: 0 })}{S('retro.shift', 'Color shift', { min: 0 })}{S('retro.lines', 'Scan lines', { min: 0 })}</Section>
                        </>}
                        {tool === '3d' && <>{!deep && fxDepth && need}
                            <Section title={t('Light sources')} open edited={lights.length > 0} onReset={() => put(withLamps([]))}>
                                {lights.length > 0 && <ul className="pe-masks pe-lamps">{lights.map((l, i) => <li key={i} className={i === lampHere ? 'is-active' : ''}><button type="button" onClick={() => pickLamp(i)}><span className="pe-lamps__color" style={{ background: lightColor(l) }} />{t('Light {n}', { n: i + 1 })}</button>{T(l.off ? 'bx-hide' : 'bx-show', 'Show light', () => putLamp(i, { off: !l.off }))}{T('bx-duplicate', 'Duplicate light', () => addLamp(l))}{T('bx-trash', 'Delete light', () => { put(withLamps(lights.filter((_, k) => k !== i))); pickLamp(Math.max(0, i - 1)); })}</li>)}</ul>}
                                <button type="button" className="ps-btn ps-btn--sm" disabled={!ready} onClick={() => addLamp()}><i className="bx bx-plus" />{t('Add a light')}</button>
                                {light && <><div className="pe-row">{place('sun', 'Place')}<button type="button" className="ps-btn ps-btn--sm" title={t('Put it where the photo is brightest')} onClick={() => { const [x, y] = brightest(bare0()); putLamp(lampHere, { x, y }); }}><i className="bx bx-search-alt" />{t('Find')}</button>{cube('lights')}</div>
                                    {depthMap && (() => { const own = Math.round(stand(depthMap, [light.x, light.y]) * 2) / 2; return <Slider label={t('Depth')} min={0} max={100} step={.5} base={own} value={!covered(light) ? 100 : light.deep! < 0 ? own : light.deep!} track="linear-gradient(90deg,#33465c,#8a8a86,#f3e3c0)" onChange={(v, done) => putLamp(lampHere, { deep: done && v === own ? AUTO : v }, done)} />; })()}
                                    {depthMap && <div className="pe-tabs">{([['bx-sun', 'All around'], ['bxs-navigation', 'One way']] as const).map(([icon, name], one) => <button type="button" key={name} aria-pressed={!!light.aim === !!one} onClick={() => { const x = Math.min(.95, Math.max(.05, light.x + (light.x > .5 ? -.15 : .15))), y = Math.min(.95, light.y + .28); putLamp(lampHere, one ? { aim: light.aim ?? [x, y, closeAt([x, y])], rays: light.rays || 45 } : { aim: undefined }); }}><i className={`bx ${icon}`} />{t(name)}</button>)}</div>}{light.aim && B('beam', 'Beam width', { base: 35, value: light.beam ?? 35 })}
                                    {B('glow', 'Glow')}{B('size', 'Size')}{B('rays', 'Light rays')}{light.rays > 0 && B('length', 'Ray length')}{deep && <>{B('scene', 'Light on the scene')}{B('reflect', 'Reflections')}{(light.reflect ?? 0) > 0 && B('wet', 'Wet ground', { base: 50, value: light.wet ?? 50 })}</>}
                                    <hr /><div className="pe-swatches">{LIGHTS.map(([name, hue, sat]) => <button type="button" key={name} title={t(name)} aria-label={t(name)} aria-pressed={light.hue === hue && light.sat === sat} style={{ background: lightColor({ hue, sat }) }} onClick={() => putLamp(lampHere, { hue, sat })} />)}</div>
                                    {B('hue', 'Hue', { max: 360, track: WHEEL })}{B('sat', 'Color strength', { track: `linear-gradient(90deg,#fff,hsl(${light.hue} 100% 55%))` })}</>}</Section>
                            {deep && <><Section title={t('Fog')} open edited={touched('fx.mist')} onReset={reset('fx.mist')}>{S('fx.mist', 'Density', { min: 0 })}{hazy && <>{depthMap && <div className="pe-row">{cube('mist')}</div>}{S('fx.mistFrom', 'Starts at', { min: 0 })}<Slider label={t('Height')} min={0} max={100} base={65} value={100 - (get(recipe, 'fx.mistLow') as number)} onChange={(v, done) => put({ 'fx.mistLow': 100 - v }, done)} />{S('fx.mistVary', 'Variation', { min: 0 })}{S('fx.mistWarm', 'Warmth', { track: WARM })}</>}</Section>
                            <Section title={t('Clouds')} open edited={sky.length > 0} onReset={() => put({ 'fx.clouds': [] })}>
                                {sky.length > 0 && <ul className="pe-masks pe-lamps">{sky.map((c, i) => <li key={i} className={i === cloudHere ? 'is-active' : ''}><button type="button" onClick={() => pickCloud(i)}><i className="bx bxs-cloud" />{t('Cloud {n}', { n: i + 1 })}</button>{T(c.off ? 'bx-hide' : 'bx-show', 'Show cloud', () => putCloud(i, { off: !c.off }))}{T('bx-duplicate', 'Duplicate cloud', () => addCloud(c))}{T('bx-trash', 'Delete cloud', () => { put({ 'fx.clouds': sky.filter((_, k) => k !== i) as unknown as Json }); pickCloud(Math.max(0, i - 1)); })}</li>)}</ul>}
                                <button type="button" className="ps-btn ps-btn--sm" disabled={!ready} onClick={() => addCloud()}><i className="bx bx-plus" />{t('Add a cloud')}</button>
                                {cloud && <><div className="pe-row">{place('cloud', 'Place')}<button type="button" className="ps-btn ps-btn--sm" title={t('Another shape')} aria-label={t('Another shape')} onClick={() => putCloud(cloudHere, { seed: Math.round(Math.random() * 1000) / 10 })}><i className="bx bx-dice-5" /></button>{cube('clouds')}</div>
                                    {C('amount', 'Density', 55)}{C('size', 'Size', 40)}{C('wide', 'Width', 45)}{C('deep', 'Depth', 12, { step: .5, track: 'linear-gradient(90deg,#33465c,#8a8a86,#f3e3c0)' })}</>}</Section></>}
                        </>}
                        {tool === 'crop' && <Section title={t('Crop and geometry')} open edited={touched('geometry.')} onReset={reset('geometry.')}>
                            <div className="pe-tabs pe-tabs--wrap">{RATIOS.map(([name, r]) => <button type="button" key={name} aria-pressed={ratio === r} onClick={() => setRatioNow(r)}>{t(name)}</button>)}</div>
                            <div className="pe-row">{T('bx-rotate-left', 'Turn left', () => turn(-1))}{T('bx-rotate-right', 'Turn right', () => turn(1))}{T('bx-reflect-vertical', 'Flip horizontally', () => put({ 'geometry.flipX': !get(recipe, 'geometry.flipX') }))}{T('bx-reflect-horizontal', 'Flip vertically', () => put({ 'geometry.flipY': !get(recipe, 'geometry.flipY') }))}</div>
                            {S('geometry.angle', 'Straighten', { min: -45, max: 45, step: .1 })}{S('geometry.vertical', 'Vertical')}{S('geometry.horizontal', 'Horizontal')}</Section>}
                        {tool === 'heal' && <Section title={t('Healing')} open edited={touched('heal.')} onReset={reset('heal.')}><div className="pe-tabs">{[false, true].map((c) => <button type="button" key={String(c)} aria-pressed={heal.clone === c} onClick={() => { setHeal({ ...heal, clone: c }); if (spots[spotNow]) put({ 'heal.spots': spots.map((x, i) => (i === spotNow ? { ...x, clone: c } : x)) as unknown as Json }); }}>{c ? t('Clone') : t('Heal')}</button>)}</div><Slider label={t('Size')} min={.5} max={20} step={.5} base={3} value={heal.r * 100} onChange={(v, done) => { setSizing(!done && !spots[spotNow]); setHeal({ ...heal, r: v / 100 }); if (spots[spotNow]) put({ 'heal.spots': spots.map((x, i) => (i === spotNow ? { ...x, r: v / 100 } : x)) as unknown as Json }, done); }} />{spots.length > 0 && <><button type="button" className="ps-btn ps-btn--ghost ps-btn--sm" onClick={() => { const at = spots[spotNow] ? spotNow : spots.length - 1; setSpotNow(-1); put({ 'heal.spots': spots.filter((_, i) => i !== at) as unknown as Json }); }}>{t(spots[spotNow] ? 'Remove this spot' : 'Remove last spot')}</button></>}</Section>}
                        {tool === 'mask' && <>
                            <Section title={t('New mask')} open><div className="pe-kinds">{MASKS.filter((m) => host.segment || !isAi(m.kind)).map((m) => <button type="button" key={m.kind} aria-pressed={placing?.kind === m.kind && !placing.mask} onClick={() => begin(m.kind)}><i className={`bx ${m.icon}`} />{t(m.name)}</button>)}</div>{waiting > 0 && need}</Section>
                            {placing && !placing.part && <Section key={'new' + placing.kind} title={t(kindOf(placing.kind)!.name)} open>
                                {placing.kind === 'brush' ? brushSettings : rangeSettings(placing.kind, placing.shape, draft)}
                                {placing.kind === 'linear' && <div className="pe-tabs">{([['Top', [.5, 0], [.5, .55]], ['Bottom', [.5, 1], [.5, .45]], ['Left', [0, .5], [.55, .5]], ['Right', [1, .5], [.45, .5]]] as [string, [number, number], [number, number]][]).map(([name, a, b]) => <button type="button" key={name} onClick={() => lay(a, b)}>{t(name)}</button>)}</div>}
                                {placing.kind === 'radial' && <button type="button" className="ps-btn ps-btn--sm" onClick={() => { const c = source([.5, .5]); addPart('radial', placing.mode, placing.mask, { ...placing.shape, x: c[0], y: c[1], rx: .3, ry: .3 }); setPlacing(null); }}><i className="bx bx-plus" />{t('Place in the middle')}</button>}
                                {(placing.kind === 'color' || placing.kind === 'luminance') && <div className="pe-row"><button type="button" className="ps-btn ps-btn--primary ps-btn--sm" onClick={() => { addPart(placing.kind, placing.mode, placing.mask, placing.shape); setPlacing(null); }}><i className="bx bx-plus" />{t(placing.mask ? 'Use this range' : 'Create mask')}</button></div>}</Section>}
                            {list.length > 0 && <Section title={t('Masks')} open><ul className="pe-masks">{list.map((m) => <li key={m.id} className={m.id === mask ? 'is-active' : ''}>{naming === m.id ? <input className="ps-input" autoFocus maxLength={60} defaultValue={m.name} aria-label={t('Name')} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const name = e.target.value.trim(); setNaming(null); if (name && name !== m.name) putMask({ ...live.current.masks[m.id], name }); }} /> : <button type="button" title={t('Double-click to rename')} onClick={() => setMask(m.id === mask ? null : m.id)} onDoubleClick={() => { setMask(m.id); setNaming(m.id); }}><i className={`bx ${kindOf(m.parts[0]?.kind)?.icon ?? 'bx-shape-circle'}`} />{m.name}{Object.keys(m.settings).length > 0 && <span className="pe-dot" />}{m.parts.some((p) => jobs.some((j) => j.id === p.id)) && <span className="ps-loader pe-spin" />}</button>}{T(m.visible ? 'bx-show' : 'bx-hide', 'Show mask', () => putMask({ ...m, visible: !m.visible }))}{T('bx-trash', 'Delete mask', () => dropMask(m.id))}</li>)}</ul></Section>}
                            {active && <>
                                <Section key={active.id} title={active.name} open>
                                    <div className="pe-row">{T('bx-show-alt', 'Show overlay', () => setOverlay(!overlay), overlay)}{T('bx-duplicate', 'Duplicate mask', () => copyMask(active, false))}{T('bx-adjust', 'Duplicate and invert', () => copyMask(active, true))}{T('bx-reset', 'Reset', () => putMask({ ...active, settings: {} }), false, !Object.keys(active.settings).length)}</div>
                                    <Slider label={t('Amount')} min={0} max={100} base={100} value={active.amount} onChange={(v, done) => putMask({ ...active, amount: v }, done)} />
                                    {active.parts.some((p) => isAi(p.kind)) && <><p className="pe-sub">{t('Not quite right?')}</p><div className="pe-fix">{host.segment && <button type="button" className="ps-btn ps-btn--sm" disabled={active.parts.some((p) => jobs.some((j) => j.id === p.id))} onClick={() => void again(active.parts.find((p) => isAi(p.kind))!)}><i className="bx bx-refresh" />{t('Find it again')}</button>}
                                        {host.segment && <button type="button" className="ps-btn ps-btn--sm" onClick={() => begin('object', 'add', active.id)}><i className="bx bx-plus-circle" />{t('Click to add')}</button>}{host.segment && <button type="button" className="ps-btn ps-btn--sm" onClick={() => begin('object', 'subtract', active.id)}><i className="bx bx-minus-circle" />{t('Click to remove')}</button>}
                                        <button type="button" className="ps-btn ps-btn--sm" onClick={() => begin('brush', 'add', active.id)}><i className="bx bx-brush" />{t('Paint more')}</button><button type="button" className="ps-btn ps-btn--sm" onClick={() => begin('brush', 'subtract', active.id)}><i className="bx bx-eraser" />{t('Paint away')}</button></div></>}
                                    {active.parts.at(-1)?.kind === 'brush' && brushSettings}
                                </Section>
                                <Section title={t('Area')} open>
                                    <ul className="pe-parts">{active.parts.map((p, i) => { const edit = (next: Partial<MaskPart>) => putMask({ ...active, parts: active.parts.map((q) => (q.id === p.id ? { ...q, ...next } : q)) }); return <li key={p.id}><i className={`bx ${kindOf(p.kind)?.icon}`} /><span>{t(kindOf(p.kind)?.name ?? '')}</span>{i > 0 && <select value={p.mode} aria-label={t('How it joins')} onChange={(e) => edit({ mode: e.target.value as MaskPart['mode'] })}><option value="add">{t('Add')}</option><option value="subtract">{t('Subtract')}</option><option value="intersect">{t('Intersect')}</option></select>}{host.segment && isAi(p.kind) && T('bx-refresh', 'Find it again in another way', () => void again(p), false, jobs.some((j) => j.id === p.id))}{T('bx-adjust', 'Invert', () => edit({ invert: !p.invert }), !!p.invert)}{active.parts.length > 1 && i > 0 && T('bx-x', 'Remove', () => putMask({ ...active, parts: active.parts.filter((q) => q.id !== p.id) }))}</li>; })}</ul>
                                    <div className="pe-row">{(['add', 'subtract', 'intersect'] as const).map((mode) => <select key={mode} value="" aria-label={t({ add: 'Add', subtract: 'Subtract', intersect: 'Intersect' }[mode])} onChange={(e) => begin(e.target.value as MaskKind, mode, active.id)}><option value="">{t({ add: 'Add', subtract: 'Subtract', intersect: 'Intersect' }[mode])}</option>{MASKS.filter((m) => host.segment || !isAi(m.kind)).map((m) => <option key={m.kind} value={m.kind}>{t(m.name)}</option>)}</select>)}</div>
                                    {active.parts.map((p) => <div key={p.id}>{rangeSettings(p.kind, p.shape, (next, done) => setShape({ id: active.id, part: p.id }, next, done))}{p.kind === 'color' && <button type="button" className="ps-btn ps-btn--sm" aria-pressed={placing?.part === p.id} onClick={() => setPlacing(placing?.part === p.id ? null : { kind: 'color', mode: p.mode, mask: active.id, shape: p.shape, part: p.id })}><i className="bx bx-target-lock" />{t('Pick another color')}</button>}</div>)}
                                    {active.parts.filter((p) => p.kind === 'radial').map((p) => <Slider key={p.id + 'angle'} label={t('Angle')} min={-90} max={90} value={Math.round(((p.shape.angle as number) ?? 0) * 180 / Math.PI)} onChange={(v, done) => setShape({ id: active.id, part: p.id }, { ...p.shape, angle: v * Math.PI / 180 }, done)} />)}
                                </Section>
                                {sections(inMask(active))}
                            </>}
                        </>}
                    </div>
                </aside></>}
                {!only && photo && <nav className="pe-rail" aria-label={t('Tools')}>{T('bx-slider', 'Edit (E)', () => use('edit'), tool === 'edit')}{T('bx-collection', 'Presets (P)', () => use('presets'), tool === 'presets')}{T('bxs-magic-wand', 'Effects (G)', () => use('fx'), tool === 'fx')}{T('bx-cube', '3D (D)', () => use('3d'), tool === '3d')}{T('bx-photo-album', 'Frames (T)', () => use('frame'), tool === 'frame')}{T('bx-crop', 'Crop (R)', () => use('crop'), tool === 'crop')}{T('bx-band-aid', 'Healing (Q)', () => use('heal'), tool === 'heal')}{T('bx-shape-circle', 'Masking (W)', () => use('mask'), tool === 'mask')}</nav>}
            </div>
            {menu && <div className="pe-menu" role="menu" style={{ left: menu.x, top: menu.y }}>{([['bx-pencil', 'Edit', () => { const first = targets[0]; if (first) void choose(first.id); setTool('edit'); }], ['bx-copy', 'Copy edits', () => { const first = targets[0]; if (first) void choose(first.id).then(() => setDialog('copy')); }], ['bx-paste', 'Paste edits', pasteNow], ['bx-select-multiple', 'Select all', () => setSelected(new Set(photos.map((p) => p.id)))], ['bx-reset', 'Reset', () => setDialog('reset')], ...(host.asViewer ? [['bx-images', 'Use as picture viewer', () => void viewer()] as const] : [])] as const).map(([icon, name, act]) => <button type="button" role="menuitem" key={name} onClick={act}><i className={`bx ${icon}`} />{t(name)}</button>)}</div>}
            {dialog === 'copy' && <CopyDialog recipe={recipe} onClose={() => setDialog(null)} onCopy={(groups) => { setClip(copy(live.current, groups)); copied.current = photo?.id ?? null; setHasClip(true); setDialog(null); say(t('Edits copied.')); }} />}
            {dialog === 'keys' && <Shortcuts onClose={() => setDialog(null)} />}
            {dialog === 'settings' && <SettingsDialog host={host} looking={looking} setLooking={setLooking} onViewer={host.asViewer && (() => { setDialog(null); void viewer(); })} onClose={() => setDialog(null)} onError={oops} />}
            {dialog === 'preset' && <CopyDialog mine={own} recipe={recipe} onClose={() => setDialog(null)} onCopy={(groups, about) => { const clip = copy(live.current, groups); setDialog(null); use('presets'); void keepPresets((all) => [...all, { id: uid(), clip, ...about }]); }} />}
            {dialog === 'save' && photo && <SaveDialog photo={photo} places={host.places} online={host.online} onClose={() => setDialog(null)} onSave={save} />}
            {dialog === 'reset' && <Dialog title={t('Reset edits')} onClose={() => setDialog(null)} footer={<><button type="button" className="ps-btn ps-btn--ghost" onClick={() => setDialog(null)}>{t('Cancel')}</button><button type="button" className="ps-btn ps-btn--danger" onClick={() => { setDialog(null); void apply(() => empty(), 'Edits removed from {n} photos.'); }}>{t('Reset')}</button></>}><p>{t('Remove every edit from {n} photos? The originals are not touched.', { n: Math.max(1, targets.length) })}</p></Dialog>}
        </div>
    );
}

/** What to take along: for copying, and with `mine` for a new preset beside those. */
function CopyDialog({ recipe, mine, onClose, onCopy }: { recipe: Recipe; mine?: Preset[]; onClose: () => void; onCopy: (groups: GroupId[], about: { name: string; category?: string; auto?: boolean }) => void }) {
    const named = !!mine;
    const used = GROUPS.filter((g) => { const c = copy(recipe, [g.id]); return Object.keys(c.settings).length || c.masks.length; }).map((g) => g.id);
    const [on, setOn] = useState<GroupId[]>(GROUPS.filter((g) => g.on && (!named || used.includes(g.id))).map((g) => g.id)), [about, setAbout] = useState<{ name: string; category?: string; auto?: boolean }>({ name: '' }), name = about.name;
    return <Dialog title={named ? t('Save as preset') : t('Copy edits')} onClose={onClose} footer={<><button type="button" className="ps-btn ps-btn--ghost" onClick={onClose}>{t('Cancel')}</button><button type="button" className="ps-btn ps-btn--primary" disabled={!on.length || (named && !name.trim())} onClick={() => onCopy(on, { ...about, name: name.trim() })}>{named ? t('Save') : t('Copy')}</button></>}>
        {mine && <PresetFields value={about} mine={mine} onChange={setAbout} />}
        <div className="pe-tabs"><button type="button" onClick={() => setOn(GROUPS.map((g) => g.id))}>{t('All')}</button><button type="button" onClick={() => setOn(used)}>{t('Changed')}</button><button type="button" onClick={() => setOn([])}>{t('None')}</button></div>
        <div className="pe-checks">{GROUPS.map((g) => <label key={g.id}><input type="checkbox" checked={on.includes(g.id)} onChange={(e) => setOn(e.target.checked ? [...on, g.id] : on.filter((x) => x !== g.id))} /><span>{t(GROUP_NAMES[g.id])}</span>{used.includes(g.id) && <span className="pe-dot" title={t('Edited')} />}</label>)}</div></Dialog>;
}

function SaveDialog({ photo, places, online, onClose, onSave }: { photo: Photo; places: SaveAs['where'][]; online?: boolean; onClose: () => void; onSave: (as: SaveAs, quality: number, longest: number) => void }) {
    const raw = isRaw(photo.name, photo.mime), stem = photo.name.replace(/\.[^.]+$/, ''), can = places.filter((p) => p !== 'replace' || (!raw && /^image\/(jpeg|png|webp)$/.test(photo.mime)));
    const [where, setWhere] = useState(can[0]), [type, setType] = useState<SaveAs['type']>('image/jpeg'), [quality, setQuality] = useState(92), [size, setSize] = useState(0), [name, setName] = useState(stem + '-edited');
    const kind = where === 'replace' ? photo.mime as SaveAs['type'] : type, ending = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[kind];
    return <Dialog title={t('Save as')} onClose={onClose} footer={<><button type="button" className="ps-btn ps-btn--ghost" onClick={onClose}>{t('Cancel')}</button><button type="button" className={`ps-btn ${where === 'replace' ? 'ps-btn--danger' : 'ps-btn--primary'}`} disabled={!name.trim()} onClick={() => onSave({ where, type: kind, name: where === 'replace' ? photo.name : name.trim() + ending }, quality / 100, where === 'replace' ? 0 : size)}>{where === 'replace' ? t('Replace original') : t('Save')}</button></>}>
        <div className="pe-tabs">{can.map((p) => <button type="button" key={p} aria-pressed={where === p} onClick={() => setWhere(p)}>{t({ copy: 'On this computer', cloud: 'In Cloud', replace: 'Replace original' }[p])}</button>)}</div>
        {where === 'replace' ? <p>{t(online ? 'The edits become part of {name} and cannot be changed afterwards. Cloud keeps the original under Versions.' : 'The edits become part of {name} and cannot be changed afterwards. The original goes to the trash.', { name: photo.name })}</p> : <><label className="pe-field"><span>{t('Name')}</span><input className="ps-input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="pe-field"><span>{t('Format')}</span><select className="ps-select" value={type} onChange={(e) => setType(e.target.value as SaveAs['type'])}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
            <label className="pe-field"><span>{t('Longest side')}</span><select className="ps-select" value={size} onChange={(e) => setSize(Number(e.target.value))}><option value={0}>{t('Full size')}</option>{[4096, 2560, 1920, 1080].map((n) => <option key={n} value={n}>{n} px</option>)}</select></label></>}
        {kind !== 'image/png' && <Slider label={t('Quality')} min={40} max={100} base={92} value={quality} onChange={setQuality} />}</Dialog>;
}
