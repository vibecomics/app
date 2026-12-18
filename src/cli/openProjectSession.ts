/**
 * Opens the project these export scripts (cbzMain.ts, epubMain.ts) work on, using the exact same
 * storage the rest of the comic uses: the login and connections `vibecomics.mjs` itself already
 * keeps in its state file (state.ts — Google Drive's token, or a connected S3 bucket's
 * endpoint/bucket), and whichever project is already open there. Neither script takes a storage
 * connection string or a local folder of its own — if the main CLI (or the app) can already open
 * the project, so can these, with no new login step.
 */
import { createComicBuilder } from '../ai/actions';
import { getGoogleDeviceClientId, getGoogleDeviceClientSecret } from '../config';
import type { ComicProject } from '../types/comic';
import { createNodeSession } from './nodeSession';
import { StateStore, stateDir } from './state';

export interface ProjectSessionIo {
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

const LOGIN_HINT =
  'No project is open. Run "vibecomics storage listProjects" and "vibecomics storage openProject <name>" ' +
  '(after "vibecomics auth login" or "vibecomics storage connect <connectionString>") with the main CLI first, ' +
  'or pass --project <name> to this script to open one directly.';

/** Opens `projectName`, or whichever project is already open in the shared state file when it is
 * left out. Returns it plus a way to download one of its images and a `finish` to call when done. */
export async function openProjectSession(io: ProjectSessionIo, projectName?: string) {
  const clientId = getGoogleDeviceClientId();
  const clientSecret = getGoogleDeviceClientSecret();
  const session = createNodeSession({
    store: new StateStore(stateDir(io.env)),
    fetch: io.fetch,
    deviceClient: clientId && clientSecret ? { clientId, clientSecret } : null,
  });
  const api = createComicBuilder(session.deps);
  await session.prepare(projectName === undefined);
  if (projectName) {
    const opened = await api.storage.openProject(projectName);
    if (!opened.ok) throw new Error(opened.error);
  }
  const project = session.deps.getProject();
  if (!project) throw new Error(LOGIN_HINT);

  return {
    project: project as ComicProject,
    download: (mediaId: string) => api.media.download(mediaId),
    finish: () => session.finish(),
  };
}
