/**
 * The tiny local HTTP server that serves the print page's bundle (print.js/print.css, built by
 * scripts/build/print-assets.mjs) and the project's images to a headless Chrome. Shared by
 * `vibecomics print` (print.ts, which asks Chrome to print the served page to a PDF) and
 * `vibecomics-to-cbz` / `vibecomics-to-epub` (renderPages.ts, which screenshots each page of the
 * same served page instead).
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { errorMessage } from '../utils/errors';
import type { PrintAssets } from './print';

export async function servePrintPage(
  assets: PrintAssets,
  readMedia: (fileName: string) => Promise<{ mimeType: string; bytes: Buffer }>
) {
  const html =
    '<!doctype html><html data-bs-theme="light"><head><meta charset="utf-8">' +
    '<link rel="stylesheet" href="/print.css">' +
    '<style>body{margin:0}</style>' +
    '</head><body><div id="root"></div><script src="/print.js"></script></body></html>';
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const reply = (status: number, type: string, body: string | Buffer) => {
      response.writeHead(status, { 'content-type': type });
      response.end(body);
    };
    if (url.pathname === '/') return reply(200, 'text/html', html);
    if (url.pathname === '/print.js') return reply(200, 'text/javascript', assets.js);
    if (url.pathname === '/print.css') return reply(200, 'text/css', assets.css);
    if (url.pathname !== '/media') return reply(404, 'text/plain', 'Not found');
    readMedia(url.searchParams.get('file') ?? '').then(
      ({ mimeType, bytes }) => reply(200, mimeType, bytes),
      (e) => reply(500, 'text/plain', errorMessage(e))
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
