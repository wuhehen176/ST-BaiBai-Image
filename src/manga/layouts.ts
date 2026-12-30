/** Stable public entry point. Internal modules import their dependencies directly. */
export type { FrameBox, MangaLayoutDef, MangaOrientation, MangaPanel, ManualContent } from './table';

export { type MangaSettings, type FrameGuideOptions, type MangaCustomLayout, type ResolvedLayout } from './layoutTypes';
export { slotType, isFullPagePanel } from './geometry';
export { mangaDefaults, normalizeCooldownRounds, withBottomTextSlots, parseCustomLayout, normalizeCanvas, validQuad, normalizeManga } from './normalize';
export { orientationOf, canvasOf, builtinIds, layoutCanvas } from './canvas';
export { resizeMangaPanels, resizeMangaCanvases, orderMangaLayouts, resolveLayouts, resolveLayout, planningLayouts } from './resolve';
export { applyMangaFrames } from './compiler';
export { panelLayerGuides, bleedFor } from './frameGuides';
export { mangaGridRegions, resolveMangaGridRegion } from './grid';
export { mangaPanelReadingOrder, buildMangaCatalog } from './catalog';
export { buildMangaSpec } from './spec';
