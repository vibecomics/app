/**
 * The page `vibecomics render` loads into headless Chrome: one comic page drawn by
 * the same PageSheet the preview screen uses, so a screenshot of it matches the
 * preview. Bundled by scripts/build/build-cli.mjs, not part of the web app.
 */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import 'bootstrap/dist/css/bootstrap.min.css';
import '../App.css';
import PageSheet from '../components/PageSheet';
import { ProjectContext } from '../components/ProjectContext';
import type { ComicPage, ComicProject } from '../types/comic';

/** A rectangle in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderedPage {
  page: Box;
  /** One box per panel, in the page's panel order (the panel with its border, without the gutter). */
  panels: Box[];
}

declare global {
  interface Window {
    renderPage(project: ComicProject, pageIndex: number, width: number): Promise<RenderedPage>;
  }
}

const IMAGE_TIMEOUT_MS = 60_000;

/** How many <img> elements the page shows once every image has arrived. */
function expectedImages(project: ComicProject, page: ComicPage): number {
  const has = (id: string | undefined) => project.metadata.media.some((m) => m.id === id);
  return page.panels.reduce((total, panel) => {
    if (panel.image?.visible) return total + (has(panel.image.mediaId) ? 1 : 0);
    return total + panel.layers.filter((l) => l.visible && has(l.mediaId)).length;
  }, 0);
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function waitForImages(count: number): Promise<void> {
  const deadline = Date.now() + IMAGE_TIMEOUT_MS;
  for (;;) {
    if (window.renderFailures.length) throw new Error(window.renderFailures.join('; '));
    const images = [...document.images];
    if (images.length >= count && images.every((image) => image.complete)) {
      await Promise.all(images.map((image) => image.decode()));
      return;
    }
    if (Date.now() > deadline) throw new Error('Timed out waiting for the page images.');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const boxOf = (element: Element): Box => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

const root = createRoot(document.getElementById('root')!);

window.renderPage = async (project, pageIndex, width) => {
  const page = project.pages[pageIndex];
  const { widthIn, heightIn } = project.metadata.pageSize;
  const height = (width * heightIn) / widthIn;
  flushSync(() =>
    root.render(
      <ProjectContext.Provider value={project}>
        <div key={page.id} className="d-flex flex-column" style={{ width, height }}>
          <PageSheet page={page} pageSize={project.metadata.pageSize} />
        </div>
      </ProjectContext.Provider>
    )
  );
  await waitForImages(expectedImages(project, page));
  await document.fonts.ready;
  // Sizes are observed, then bubble text is fitted: give both a few frames to settle.
  for (let i = 0; i < 4; i++) await nextFrame();

  const sheet = document.querySelector('.page-sheet')!;
  const canvases = [...sheet.querySelectorAll('.panel-canvas')];
  return { page: boxOf(sheet), panels: canvases.map(boxOf) };
};
