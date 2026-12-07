import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { cb } from '../ai/actions';
import type { ImportBundle, ImportProgressEvent } from '../ai/deps';
import type { StorageConnectionInfo } from '../storage/connections';
import type { ProjectFolder } from '../storage/types';
import { errorMessage } from '../utils/errors';
import { readFileAsDataUrl } from '../utils/files';
import Modal from './Modal';

const FORM_ID = 'import-project-form';

/** The file's path inside the picked top-level folder, or '' for a file in a nested subfolder. */
function topLevelName(file: File): string {
  const parts = file.webkitRelativePath.split('/');
  return parts.length === 2 ? parts[1] : '';
}

/** Read a picked folder (a flat list of files, same shape the CLI reads from disk) into an
 * ImportBundle: project.json's text plus every other file as a data: URL under its own name. */
async function readFolder(files: File[]): Promise<ImportBundle> {
  const entries = files.map((file) => ({ file, name: topLevelName(file) })).filter((e) => e.name);
  const projectEntry = entries.find((e) => e.name === 'project.json');
  if (!projectEntry) throw new Error('This folder has no project.json.');
  const projectJson = await projectEntry.file.text();
  const mediaFiles = entries.filter((e) => e.name !== 'project.json');
  const bundleFiles = await Promise.all(
    mediaFiles.map(async ({ file, name }) => ({
      fileName: name,
      dataUrl: await readFileAsDataUrl(file),
      mimeType: file.type || undefined,
    }))
  );
  return { projectJson, files: bundleFiles };
}

export default function ImportProjectModal({
  connections,
  projects,
  onClose,
}: {
  connections: StorageConnectionInfo[];
  projects: ProjectFolder[];
  onClose: () => void;
}) {
  const live = connections.filter((c) => c.connected);
  const defaultConnectionId = live.find((c) => c.kind === 's3')?.id ?? live[0]?.id ?? '';
  const [connectionId, setConnectionId] = useState(defaultConnectionId);
  const [bundle, setBundle] = useState<ImportBundle | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [imageCount, setImageCount] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgressEvent | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  // The name is the folder's own project.json title, not something typed here — nothing else to
  // import it under.
  const trimmedName = (title ?? '').trim();
  const conflict = projects.some(
    (p) => (p.connectionId ?? '') === connectionId && p.name === trimmedName
  );

  // Closing (the × , the backdrop, or Cancel) during an import signals it to stop: it checks
  // between files, so whatever already uploaded stays, but nothing further happens and the result
  // is never opened — safe to close right away instead of waiting for it to notice.
  function cancelAndClose() {
    controllerRef.current?.abort();
    onClose();
  }

  function startOver() {
    setBundle(null);
    setTitle(null);
    setPageCount(null);
    setImageCount(null);
    setError('');
  }

  async function pickFolder(event: ChangeEvent<HTMLInputElement>) {
    // Snapshotted into a plain array before the input is cleared below: current Chrome keeps
    // `.files` live, so resetting `.value` empties this same FileList out from under us too.
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (files.length === 0) return;
    setError('');
    setBundle(null);
    setTitle(null);
    setPageCount(null);
    setImageCount(null);
    setReading(true);
    try {
      const read = await readFolder(files);
      setBundle(read);
      if (typeof read.projectJson === 'string') {
        try {
          const parsed = JSON.parse(read.projectJson) as {
            title?: string;
            pages?: unknown[];
            metadata?: { media?: unknown[] };
          };
          if (parsed.title) setTitle(parsed.title);
          if (Array.isArray(parsed.pages)) setPageCount(parsed.pages.length);
          if (Array.isArray(parsed.metadata?.media)) setImageCount(parsed.metadata.media.length);
        } catch {
          // project.json's own validation happens server-side; a bad parse here just skips the summary.
        }
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setReading(false);
    }
  }

  async function doImport(event: FormEvent) {
    event.preventDefault();
    if (!trimmedName || !bundle || importing) return;
    setImporting(true);
    setError('');
    setProgress({ message: 'Starting...', done: 0, total: bundle.files.length });
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      // On success the app switches to the editor and this modal unmounts (the import's
      // findings, if any, are reported as a status toast instead — see storage.importProject).
      const result = await cb().storage.importProject(
        trimmedName,
        bundle,
        connectionId,
        conflict,
        setProgress,
        controller.signal
      );
      if (!result.ok) {
        setError(result.error ?? 'Could not import this project.');
        setImporting(false);
        setProgress(null);
      }
    } catch (e) {
      setError(errorMessage(e));
      setImporting(false);
      setProgress(null);
    }
  }

  return (
    <Modal
      title="Import project"
      label="Import project"
      onClose={cancelAndClose}
      footer={
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={cancelAndClose}>
            Cancel
          </button>
          <button
            type="submit"
            form={FORM_ID}
            className="btn btn-primary"
            disabled={!trimmedName || !bundle || importing}
          >
            {importing && (
              <span
                className="spinner-border spinner-border-sm me-2"
                role="status"
                aria-hidden="true"
              />
            )}
            {importing ? 'Importing...' : 'Import'}
          </button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={(e) => void doImport(e)}>
        <p className="text-body-secondary small">
          Pick a folder with project.json and its referenced files (a project's folder, as
          exported).
        </p>
        <input
          ref={(el) => {
            fileInput.current = el;
            if (el) el.webkitdirectory = true;
          }}
          type="file"
          multiple
          className="d-none"
          onChange={(e) => void pickFolder(e)}
        />
        <button
          type="button"
          className="btn btn-outline-secondary"
          disabled={reading || importing}
          onClick={() => (bundle ? startOver() : fileInput.current?.click())}
        >
          {bundle ? 'Start over' : reading ? 'Reading folder...' : 'Choose folder...'}
        </button>
        {bundle && (
          <div className="mt-3">
            <div className="fw-semibold">{title || '(project.json has no title)'}</div>
            <div className="text-body-secondary small">
              {pageCount !== null && imageCount !== null
                ? `${pageCount} page${pageCount === 1 ? '' : 's'}, ${imageCount} image${imageCount === 1 ? '' : 's'}`
                : `${bundle.files.length + 1} file(s) read`}
            </div>
          </div>
        )}
        {importing && progress && (
          <div className="mt-3">
            <div className="small text-body-secondary mb-1 text-truncate">{progress.message}</div>
            <div className="progress" style={{ height: 6 }}>
              <div
                className="progress-bar"
                role="progressbar"
                style={{
                  width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 100}%`,
                }}
                aria-valuenow={progress.done}
                aria-valuemin={0}
                aria-valuemax={progress.total || 1}
              />
            </div>
          </div>
        )}
        {conflict && (
          <div className="alert alert-danger py-2 small mt-3 mb-0">
            A project named "{trimmedName}" already exists there. Continuing will overwrite it.
          </div>
        )}
        {live.length > 1 && (
          <div className="d-flex align-items-center gap-2 mt-3">
            <label className="form-label mb-0" htmlFor="import-project-connection">
              Store in
            </label>
            <select
              id="import-project-connection"
              className="form-select w-auto"
              value={connectionId}
              disabled={importing}
              onChange={(e) => setConnectionId(e.target.value)}
            >
              {live.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}
      </form>
    </Modal>
  );
}
