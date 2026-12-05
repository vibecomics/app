import type { ComicProject } from '../types/comic';

/**
 * How many <img> elements the whole project shows once every image has arrived: one per visible
 * panel image, or one per visible, image-bearing layer otherwise. A layer or panel image whose
 * `mediaId` no longer names a registered MediaItem never renders an <img> at all, so it is not
 * counted either. Shared by the print renderer (src/render/print.tsx, which waits for exactly
 * this many images before Chrome is asked to print) and the browser's useImagesReady (which
 * cannot infer the total from the DOM, since LayerBox/PanelView render no <img> at all until each
 * image's blob URL has resolved).
 */
export function expectedImageCount(project: ComicProject): number {
  const has = (id: string | undefined) => project.metadata.media.some((m) => m.id === id);
  return project.pages.reduce(
    (total, page) =>
      total +
      page.panels.reduce((pageTotal, panel) => {
        if (panel.image?.visible) return pageTotal + (has(panel.image.mediaId) ? 1 : 0);
        return pageTotal + panel.layers.filter((l) => l.visible && has(l.mediaId)).length;
      }, 0),
    0
  );
}
