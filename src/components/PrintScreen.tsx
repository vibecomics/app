import { useRef } from 'react';
import type { ComicProject } from '../types/comic';
import { expectedImageCount } from '../utils/expectedImages';
import PrintView from './PrintView';
import { useImagesReady } from './useImagesReady';

interface Props {
  project: ComicProject;
  onClose: () => void;
}

/**
 * The whole project, paginated at real size, for the browser's own print-to-PDF: "Print…" calls
 * window.print(); the user picks "Save as PDF" (or a real printer) in the OS dialog. The Print
 * button stays disabled until every page's images have loaded, so printing never starts on a
 * half-blank document.
 */
export default function PrintScreen({ project, onClose }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { ready, loaded, total } = useImagesReady(containerRef, expectedImageCount(project), [
    project.id,
  ]);

  return (
    <div className="print-screen position-fixed top-0 bottom-0 start-0 end-0 d-flex flex-column bg-body">
      <div className="d-flex justify-content-between align-items-center p-3 border-bottom bg-body-tertiary d-print-none">
        <span>Print — {project.title}</span>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!ready}
            onClick={() => window.print()}
          >
            {ready ? 'Print…' : `Loading images (${loaded}/${total})…`}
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
