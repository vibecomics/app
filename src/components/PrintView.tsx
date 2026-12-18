import { rectOf } from '../state/layout';
import type { ComicProject } from '../types/comic';
import PanelView from './PanelView';
import { ProjectContext } from './ProjectContext';

interface Props {
  project: ComicProject;
}

/**
 * Every page of the project, each at its real physical size, one per printed sheet: what the
 * browser's own print-to-PDF turns into the comic's PDF (see ExportScreen). The CLI's `print`
 * command renders this exact component in headless Chrome and asks Chrome to print it, so this is
 * the only place page-to-PDF layout lives. Panel content (layers, bubbles, text-fit) is drawn by
 * the same PanelView the editor and the preview screen use; only the page/panel scaffolding here
 * is print-specific, since a printed page is always its exact size, never fit-to-viewport.
 */
export default function PrintView({ project }: Props) {
  const { widthIn, heightIn } = project.metadata.pageSize;
  return (
    <ProjectContext.Provider value={project}>
      {/* @page can't read a CSS custom property, so the size is written out as a literal. */}
      <style>{`@page { size: ${widthIn}in ${heightIn}in; margin: 0; }`}</style>
      <div className="print-view">
        {project.pages.map((page) => (
          <div
            key={page.id}
            className="print-page"
            style={{ width: `${widthIn}in`, height: `${heightIn}in` }}
          >
            {page.panels.map((panel) => {
              const r = rectOf(panel);
              return (
                // .page-panel is the editor's own class (position + the cqw gutter the panel
                // border scales with); .print-page below plays .page-sheet's role of giving cqw a
                // size to be relative to, so the two share this rule unchanged.
                <div
                  key={panel.id}
                  className="page-panel"
                  style={{
                    left: `${r.x}%`,
                    top: `${r.y}%`,
                    width: `${r.width}%`,
                    height: `${r.height}%`,
                  }}
                >
                  <PanelView panel={panel} />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </ProjectContext.Provider>
  );
}
