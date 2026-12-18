import type { ComicProject } from '../types/comic';
import { buildCbz } from '../utils/cbz/buildCbz';
import type { RenderedPage } from '../utils/cbz/buildCbz';
import { buildEpub } from '../utils/cbz/buildEpub';
import { rasterizePrintPage } from './rasterizePage';

/**
 * The web app's own "Download CBZ" / "Download EPUB" (ExportScreen.tsx): a browser-only
 * counterpart of the Node scripts (src/cli/cbzMain.ts, epubMain.ts), which render each page in
 * real Chrome and screenshot it. A page here can't spawn its own browser, so it rasterizes the
 * same already-rendered `.print-page` elements instead (see rasterizePage.ts) — not a second,
 * approximate renderer — then hands the resulting JPEGs to the exact same packaging code the Node
 * scripts use (buildCbz.ts, buildEpub.ts), so the two outputs always agree on everything but the
 * pixels. Rendering (this module's slow part) is split from packaging (near-instant) so
 * ExportScreen can rasterize once and download both formats from the same pages.
 */

const OUTPUT_WIDTH = 1600;
const JPEG_QUALITY = 0.85;

/** Rasterizes `pageEls` (each project's page, in order, already rendered by PrintView). */
export async function renderProjectPages(
  project: ComicProject,
  pageEls: HTMLElement[]
): Promise<RenderedPage[]> {
  const pages: RenderedPage[] = [];
  for (let i = 0; i < pageEls.length; i++) {
    const { jpeg, width, height } = await rasterizePrintPage(
      pageEls[i],
      OUTPUT_WIDTH,
      JPEG_QUALITY
    );
    pages.push({ title: project.pages[i]?.title, width, height, jpeg });
  }
  return pages;
}

const slug = (title: string) => title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'comic';

function saveFile(data: Uint8Array, fileName: string, mimeType: string): void {
  const blob = new Blob([data as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Downloads already-rendered pages (see renderProjectPages) as a CBZ. */
export function saveProjectAsCbz(project: ComicProject, pages: RenderedPage[]): void {
  saveFile(
    buildCbz(project.title, pages),
    `${slug(project.title)}.cbz`,
    'application/vnd.comicbook+zip'
  );
}

/** Downloads already-rendered pages as a fixed-layout EPUB (with Kindle Panel View regions — see
 * buildEpub.ts). */
export function saveProjectAsEpub(project: ComicProject, pages: RenderedPage[]): void {
  saveFile(buildEpub(project, pages), `${slug(project.title)}.epub`, 'application/epub+zip');
}
