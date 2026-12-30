import type { Preset } from './presets.ts';
import type { AiKind, Recipe } from '../core/recipe.ts';
import type { Kinds } from '../core/scene.ts';
import type { Shape } from '../core/render.ts';

export type Photo = { id: string; name: string; mime: string; /** Changes when the original changes. */ version: string };
export type SaveState = 'saved' | 'queued';
export type Bitmap = Shape;
export type SaveAs = { name: string; type: 'image/jpeg' | 'image/png' | 'image/webp'; where: 'copy' | 'replace' | 'cloud' };

export type Place = 'local' | 'cloud';
/** A line in the file panel. */
export type Leaf = { id: string; name: string; kind: 'folder' | 'photo'; icon?: string; /** Starts unfolded. */ open?: boolean; /** Holds folders or albums, never photos of its own. */ group?: boolean; /** The photo's id in its host. */ photo?: string };
/** The file panel: only the program has one. */
export interface Files {
    ready(place: Place): boolean;
    roots(place: Place): Promise<Leaf[]>;
    inside(leaf: Leaf): Promise<Leaf[]>;
    /** Shows a photo with its folder, or everything in a folder. `beside` adds it to what is open. */
    open(leaf: Leaf, beside: boolean): Promise<void>;
    signIn(): void;
}

/** Where photos live. The program (local files) and Cloud each supply one; the editor knows nothing else. */
export interface Host {
    title: string;
    photos(): Promise<Photo[]>;
    bytes(photo: Photo): Promise<Uint8Array>;
    loadEdit(photo: Photo): Promise<Recipe | null>;
    /** 'queued' means kept here and sent once the connection is back. */
    saveEdit(photo: Photo, recipe: Recipe): Promise<SaveState>;
    /** Finished AI masks, kept as pictures beside the edit so other devices can show them. */
    loadMask(photo: Photo, part: string): Promise<Blob | null>;
    saveMask(photo: Photo, part: string, file: Blob): Promise<void>;
    /** The finished look in two sizes, for galleries. Only where someone else shows the photos. */
    savePreview?(photo: Photo, large: Blob, small: Blob): Promise<void>;
    /** Edits arriving from other devices, and how many of ours still wait to be sent. */
    watch?(ids: string[], arrived: (id: string, before: Recipe, after: Recipe) => void, waiting: (n: number, reached: boolean) => void): () => void;
    /** A small unedited copy for the filmstrip, where fetching whole files would be slow. */
    small?(photo: Photo): Promise<Blob>;
    /** Keeps a small copy the page had to make itself, for the next time. */
    keepSmall?(photo: Photo, file: Blob): Promise<void>;
    save(photo: Photo, file: Blob, as: SaveAs): Promise<void>;
    /** The person's own presets, the same for every photo here. */
    presets(): Promise<Preset[]>;
    savePresets(all: Preset[]): Promise<void>;
    places: SaveAs['where'][];
    open?(folder?: boolean): Promise<void>;
    files?: Files;
    /** How the program looks; in Cloud that is decided for all of PlainShow. An empty `lang` follows the computer. */
    settings?: { theme: string; accent: string; lang: string; set(values: { theme?: string; accent?: string; lang?: string }): Promise<void> };
    account?: { name: string; signedIn: boolean; change(): Promise<void> };
    version?: string;
    /** Opens pictures from the whole computer here from now on. */
    asViewer?(): Promise<void>;
    /** Goes to the photos in Cloud. */
    cloud?(): void;
    /** Photos are in Cloud, which keeps earlier versions of a file. */
    online?: boolean;
    close?(): void;
    /** Finds a subject, sky and so on in the picture, or how far away everything is. Missing where no models can run. */
    segment?(kind: AiKind, image: ImageBitmap, point: [number, number] | null, progress: (part: number, text: string) => void, signal: AbortSignal, /** Counts up when another answer is wanted. */ way?: number): Promise<Omit<Bitmap, 'version'>>;
    /** Recognises what the photo is of, for the automatic light. Missing where no models can run. */
    denoise?(picture: { data: Uint8Array; width: number; height: number }, progress: (part: number, text: string) => void, signal: AbortSignal): Promise<Uint8Array>;
    /** How wet the ground looks, 0 to 1. */
    wet?(image: ImageBitmap, signal: AbortSignal): Promise<number>;
    scene?(image: ImageBitmap, progress: (part: number, text: string) => void, signal: AbortSignal): Promise<Kinds>;
}
