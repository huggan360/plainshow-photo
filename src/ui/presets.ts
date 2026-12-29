import type { Clip, GroupId, Settings } from '../core/recipe.ts';

export type Preset = { id: string; name: string; clip: Clip };

const LOOK: GroupId[] = ['profile', 'presence', 'curve', 'mixer', 'grading', 'effects'];
const look = (id: string, name: string, settings: Settings, more: GroupId[] = []): Preset => ({ id, name, clip: { groups: [...LOOK, ...more], settings, masks: [] } });

/** Looks everyone starts with. They leave exposure and white balance as the person set them. */
export const LOOKS: Preset[] = [
    look('vivid', 'Vivid', { 'presence.vibrance': 35, 'presence.clarity': 12, 'presence.saturation': 6, 'curve.rgb': [[0, 0], [.25, .21], [.75, .8], [1, 1]] }),
    look('soft', 'Soft', { 'presence.texture': -12, 'presence.clarity': -14, 'presence.vibrance': 8, 'curve.rgb': [[0, .05], [.3, .33], [.75, .78], [1, .98]] }),
    look('film', 'Warm film', { 'presence.saturation': -8, 'curve.rgb': [[0, .06], [.25, .23], [.75, .77], [1, .96]], 'grade.shadows.hue': 190, 'grade.shadows.sat': 12, 'grade.highlights.hue': 42, 'grade.highlights.sat': 16, 'effects.grain': 18 }),
    look('cold', 'Cold', { 'presence.saturation': -14, 'presence.clarity': 10, 'grade.shadows.hue': 215, 'grade.shadows.sat': 16, 'grade.highlights.hue': 205, 'grade.highlights.sat': 7 }),
    look('mono', 'Black and white', { profile: 'mono', 'presence.clarity': 8, 'curve.rgb': [[0, 0], [.25, .2], [.75, .81], [1, 1]] }),
    look('noir', 'Dark black and white', { profile: 'mono', 'presence.clarity': 22, 'curve.rgb': [[0, 0], [.3, .17], [.7, .76], [1, 1]], 'effects.vignette': -28, 'effects.grain': 22 }),
];
