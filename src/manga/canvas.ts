import { type MangaOrientation, MANGA_TABLE } from './table';
import { type MangaCustomLayout } from './layoutTypes';

/** 从画布宽高判断方向;缺尺寸时按竖屏处理(与插件 size 兜底一致)。 */
export function orientationOf(width?: number, height?: number): MangaOrientation {
  if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) {
    return width > height ? 'landscape' : 'portrait';
  }
  return 'portrait';
}

export function canvasOf(orientation: MangaOrientation): { width: number; height: number } {
  return MANGA_TABLE.canvases[orientation];
}

/** 内置版式 id 列表(按内置顺序)。 */
export function builtinIds(orientation: MangaOrientation): string[] {
  return Object.keys(MANGA_TABLE.layouts[orientation] ?? {});
}

export function layoutCanvas(entry: MangaCustomLayout | undefined, orientation: MangaOrientation): { width: number; height: number } {
  if (!entry?.[orientation]?.length || !entry.canvas) return canvasOf(orientation);
  const { width, height } = entry.canvas;
  return entry.portrait?.length && entry.landscape?.length && orientationOf(width, height) !== orientation
    ? { width: height, height: width } : { width, height };
}
