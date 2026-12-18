/**
 * Renders every page of a project to a JPEG — the same compositing `vibecomics print` uses for a
 * PDF (print.tsx, in the same headless Chrome), one screenshot per page instead of one combined
 * PDF. Shared by the CBZ and EPUB export scripts (cbzMain.ts, epubMain.ts), so neither
 * reimplements panel/layer/bubble compositing: real Chrome does it, exactly as the editor and
 * the web app's own "Export to CBZ/EPUB" buttons show it (those run the same component directly
 * in the browser instead of in a spawned Chrome; see src/components/exportCbz.ts).
 */
import type { ComicProject } from '../types/comic';
import { findChrome, openChromePage } from './chrome';
import type { PrintAssets } from './print';
import { servePrintPage } from './renderServer';

export interface RenderPagesOptions {
  chrome?: string;
  /** Output width of a page, in pixels; height follows the project's own page ratio. */
  width: number;
  /** JPEG quality, 1-100. */
  quality: number;
}

export interface RenderedPage {
  title?: string;
  width: number;
  height: number;
  jpeg: Buffer;
}

const CSS_PX_PER_IN = 96;

/** Renders every page of `project`, in page order, calling `onPage` after each one. */
export async function renderPages(
  project: ComicProject,
  options: RenderPagesOptions,
  assets: PrintAssets,
  download: (mediaId: string) => Promise<{ mimeType: string; dataUrl: string }>,
  onPage?: (index: number, total: number, title?: string) => void
): Promise<RenderedPage[]> {
  const executable = findChrome(options.chrome);
  const server = await servePrintPage(assets, async (fileName) => {
    const item = project.metadata.media.find((m) => m.fileName === fileName);
    if (!item) throw new Error('Not an image of this project.');
    const { mimeType, dataUrl } = await download(item.id);
    return { mimeType, bytes: Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64') };
  });
  try {
    const chrome = await openChromePage(executable);
    try {
      await chrome.send('Page.enable');
      await chrome.send('Page.navigate', { url: server.url });
      await chrome.evaluate(
        `new Promise((resolve) => { const wait = () => location.href === ${JSON.stringify(server.url)} && window.renderPrintView ? resolve() : setTimeout(wait, 50); wait(); })`
      );
      await chrome.evaluate(`window.renderPrintView(${JSON.stringify(project)})`);
      // Images load over the server above after renderPrintView mounts; wait for every <img> the
      // page ends up with before screenshotting any of it.
      await chrome.evaluate(
        `new Promise((resolve) => { const check = () => [...document.images].every((i) => i.complete) ? resolve() : setTimeout(check, 50); check(); })`
      );

      const { widthIn, heightIn } = project.metadata.pageSize;
      const scale = options.width / (widthIn * CSS_PX_PER_IN);
      const height = Math.round(options.width * (heightIn / widthIn));
      const pages: RenderedPage[] = [];
      for (let i = 0; i < project.pages.length; i++) {
        const rect = await chrome.evaluate<{ x: number; y: number; width: number; height: number }>(
          `(() => { const r = document.querySelectorAll('.print-page')[${i}].getBoundingClientRect(); ` +
            `return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height }; })()`
        );
        const { data } = await chrome.send<{ data: string }>('Page.captureScreenshot', {
          format: 'jpeg',
          quality: options.quality,
          clip: { ...rect, scale },
          captureBeyondViewport: true,
        });
        pages.push({
          title: project.pages[i].title,
          width: options.width,
          height,
          jpeg: Buffer.from(data, 'base64'),
        });
        onPage?.(i + 1, project.pages.length, project.pages[i].title);
      }
      return pages;
    } finally {
      await chrome.close();
    }
  } finally {
    server.close();
  }
}
