/**
 * Stands in for storage/activeBackend.ts in the render page's bundle (see
 * scripts/build/build-cli.mjs): the page has no storage connection of its own, so
 * it asks the CLI's local server for each image.
 */
declare global {
  interface Window {
    renderFailures: string[];
  }
}

window.renderFailures = [];

export const getCurrentFolderId = (): string => 'render';

export async function downloadFile(_folderId: string, fileName: string): Promise<Blob> {
  const response = await fetch(`/media?file=${encodeURIComponent(fileName)}`);
  if (!response.ok) {
    const reason = `${fileName}: ${await response.text()}`;
    window.renderFailures.push(reason);
    throw new Error(reason);
  }
  return response.blob();
}
