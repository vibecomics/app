/**
 * The page `vibecomics print` loads into headless Chrome: the whole project, drawn by the same
 * PrintView the browser's own Print screen uses. Once every image has arrived, the CLI (src/cli/
 * print.ts) asks Chrome itself to print this page to PDF (CDP's Page.printToPDF) — there is no
 * screenshot step here, just getting the page ready for Chrome's own print pipeline. Bundled by
 * scripts/build/print-assets.mjs, not part of the web app.
 */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import 'bootstrap/dist/css/bootstrap.min.css';
import '../App.css';
import PrintView from '../components/PrintView';
import type { ComicProject } from '../types/comic';
import { expectedImageCount } from '../utils/expectedImages';

declare global {
  interface Window {
    renderPrintView(project: ComicProject): Promise<void>;
  }
}

const IMAGE_TIMEOUT_MS = 60_000;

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
    if (Date.now() > deadline) throw new Error("Timed out waiting for the project's images.");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const root = createRoot(document.getElementById('root')!);

window.renderPrintView = async (project) => {
  flushSync(() => root.render(<PrintView project={project} />));
  await waitForImages(expectedImageCount(project));
  await document.fonts.ready;
  // Sizes are observed, then bubble text is fitted: give both a few frames to settle before Chrome
  // is asked to print whatever is currently on screen.
  for (let i = 0; i < 4; i++) await nextFrame();
};
