import { useRef, useState } from 'react';
import type { ComicProject } from '../types/comic';
import type { RenderedPage } from '../utils/cbz/buildCbz';
import { errorMessage } from '../utils/errors';
import { expectedImageCount } from '../utils/expectedImages';
import { renderProjectPages, saveProjectAsCbz, saveProjectAsEpub } from './exportCbz';
import PrintView from './PrintView';
import { useImagesReady } from './useImagesReady';

interface Props {
  project: ComicProject;
  onClose: () => void;
}

type Download = 'cbz' | 'epub';

/**
 * The whole project, paginated at real size: one screen for every way to get the comic out of the
 * browser. "Print…" calls the browser's own window.print() (the user picks "Save as PDF", or a
 * real printer, in the OS dialog); "Download CBZ…"/"Download EPUB…" rasterize these exact same
 * rendered pages (see exportCbz.ts) rather than re-rendering them a second, different way. All
 * three stay disabled until every page's images have loaded, so none of them can start on a
 * half-blank document. The two downloads share one render: the first click rasterizes every
 * page (renderProjectPages, the slow step); the second format, whichever it is, reuses that
 * instead of rendering all over again.
 */
export default function ExportScreen({ project, onClose }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { ready, loaded, total } = useImagesReady(containerRef, expectedImageCount(project), [
    project.id,
  ]);
  const [busy, setBusy] = useState<Download | null>(null);
  const [error, setError] = useState<string | null>(null);
  const renderedRef = useRef<RenderedPage[] | null>(null);

  async function download(format: Download) {
    if (!containerRef.current) return;
    setBusy(format);
    setError(null);
    try {
      let pages = renderedRef.current;
      if (!pages) {
        const pageEls = [...containerRef.current.querySelectorAll<HTMLElement>('.print-page')];
        pages = await renderProjectPages(project, pageEls);
        renderedRef.current = pages;
      }
      if (format === 'cbz') saveProjectAsCbz(project, pages);
      else saveProjectAsEpub(project, pages);
    } catch (e) {
      setError(`Could not export: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="print-screen position-fixed top-0 bottom-0 start-0 end-0 d-flex flex-column bg-body">
      <div className="d-flex justify-content-between align-items-center p-3 border-bottom bg-body-tertiary d-print-none">
        <span>Export — {project.title}</span>
        <div className="d-flex gap-2 align-items-center">
          {error && <span className="text-danger small">{error}</span>}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!ready}
            onClick={() => window.print()}
          >
            {ready ? 'Print…' : `Loading images (${loaded}/${total})…`}
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            disabled={!ready || busy !== null}
            onClick={() => void download('cbz')}
          >
            {busy === 'cbz' ? 'Rendering…' : 'Download CBZ'}
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            disabled={!ready || busy !== null}
            onClick={() => void download('epub')}
          >
            {busy === 'epub' ? 'Rendering…' : 'Download EPUB'}
          </button>
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <div
        ref={containerRef}
        className="print-screen-body flex-grow-1 overflow-auto"
        style={{ minHeight: 0 }}
      >
        <PrintView project={project} />
      </div>
    </div>
  );
}
