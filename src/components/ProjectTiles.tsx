import { useEffect, useState } from 'react';
import { cb } from '../ai/actions';
import type { DeviceCodeInfo } from '../drive/driveClient';
import type { ProjectGroup, RemoteProject } from '../storage/connections';
import { listProjectGroups } from '../storage/connections';
import { GearIcon } from './Icons';
import IconButton from './IconButton';
import ImportProjectModal from './ImportProjectModal';
import NewProjectModal from './NewProjectModal';
import { openSettings } from './openSettings';
import Spinner from './Spinner';
import { useStorageConnections } from './useStorageConnections';
import { useBusy } from './useBusy';

/**
 * The app's project list: one card per distinct project across every connected storage location
 * (see listProjectGroups for how "distinct" is decided), plus a dashed tile that creates a new
 * one (disabled, with no storage connected yet — the first-run pitch and prompt live on the
 * standalone landing page outside the app, not here).
 */
export default function ProjectTiles({
  projects,
  deviceCode,
}: {
  projects: RemoteProject[];
  deviceCode: DeviceCodeInfo | null;
}) {
  const [showNewModal, setShowNewModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [groups, setGroups] = useState<ProjectGroup[]>([]);
  const opening = useBusy();
  const { connections } = useStorageConnections(projects, deviceCode);

  const liveCount = connections.filter((c) => c.connected).length;

  useEffect(() => {
    let current = true;
    void listProjectGroups(projects).then((g) => {
      if (current) setGroups(g);
    });
    return () => {
      current = false;
    };
  }, [projects]);

  // A name shared by more than one card (same title, different project): each of those cards
  // shows its id, so the two can be told apart.
  const nameCounts = new Map<string, number>();
  for (const g of groups) nameCounts.set(g.name, (nameCounts.get(g.name) ?? 0) + 1);

  function open(folderId: string) {
    setOpeningId(folderId);
    void opening.run(() => cb().storage.openProject(folderId));
  }

  return (
    <div className="min-vh-100 bg-body-tertiary">
      <div className="container py-4">
        <div className="d-flex align-items-center gap-3 mb-4">
          <img src="//vibecomics.github.io/logo.png" alt="" width={40} height={40} />
          <h1 className="h4 mb-0 flex-grow-1">VibeComics</h1>
          <IconButton label="Settings" title="Settings" onClick={openSettings}>
            <GearIcon />
          </IconButton>
        </div>
        {liveCount === 0 && (
          <div className="alert alert-warning d-flex align-items-center justify-content-between gap-3 mb-4">
            <span>No storage is connected, so there is nowhere to create or import a project.</span>
            <button type="button" className="btn btn-warning flex-shrink-0" onClick={openSettings}>
              Set up storage
            </button>
          </div>
        )}
        {groups.length > 0 && (
          <div className="row g-3 mb-3">
            {groups.map((group) => {
              const ambiguous = (nameCounts.get(group.name) ?? 0) > 1;
              return (
                <div
                  className="col-12 col-sm-6 col-md-4"
                  key={`${group.name}:${group.uuid ?? group.locations.map((l) => l.folderId).join(',')}`}
                >
                  <div className="card h-100 shadow-sm">
                    <div className="card-body d-flex flex-column">
                      <h2 className="card-title h6 text-truncate mb-1">{group.name}</h2>
                      {ambiguous && (
                        <div
                          className="text-body-secondary small text-truncate mb-2"
                          title={group.uuid}
                        >
                          {group.uuid ? `ID: ${group.uuid}` : 'ID unknown'}
                        </div>
                      )}
                      <div className="d-flex flex-column gap-2 mt-auto">
                        {group.locations.map((loc) => (
                          <div
                            key={loc.connectionId}
                            className="d-flex align-items-center justify-content-between gap-2"
                          >
                            <span className="badge text-bg-secondary text-truncate">
                              {loc.connectionLabel}
                            </span>
                            <button
                              className="btn btn-primary btn-sm flex-shrink-0"
                              disabled={opening.busy}
                              onClick={() => open(loc.folderId)}
                            >
                              {opening.busy && openingId === loc.folderId && <Spinner />}
                              Open
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="row g-3">
          <div className="col-12 col-sm-6 col-md-4">
            <button
              className="card h-100 w-100 shadow-sm border-2 text-center p-4"
              style={{ borderStyle: 'dashed', minHeight: 120 }}
              disabled={liveCount === 0}
              title={liveCount === 0 ? 'Connect a storage location in Settings first.' : undefined}
              onClick={() => setShowNewModal(true)}
            >
              <span className="h1 mb-1">+</span>
              <span className="fw-semibold">New project</span>
            </button>
          </div>
          <div className="col-12 col-sm-6 col-md-4">
            <button
              className="card h-100 w-100 shadow-sm border-2 text-center p-4"
              style={{ borderStyle: 'dashed', minHeight: 120 }}
              disabled={liveCount === 0}
              title={liveCount === 0 ? 'Connect a storage location in Settings first.' : undefined}
              onClick={() => setShowImportModal(true)}
            >
              <span className="h1 mb-1">&#8593;</span>
              <span className="fw-semibold">Import project</span>
            </button>
          </div>
        </div>
      </div>
      {showNewModal && (
        <NewProjectModal connections={connections} onClose={() => setShowNewModal(false)} />
      )}
      {showImportModal && (
        <ImportProjectModal
          connections={connections}
          projects={projects}
          onClose={() => setShowImportModal(false)}
        />
      )}
    </div>
  );
}
