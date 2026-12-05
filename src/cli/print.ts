/**
 * `vibecomics print`: writes a PDF of the whole project exactly as the browser's own Print screen
 * would. The app's own PrintView (src/render/print.tsx) runs in a headless Chrome, served with
 * the project's images from a local server, and Chrome prints itself to PDF (CDP's
 * Page.printToPDF) — there is no screenshot step, no page geometry, and no PDF-building code
 * here: Chrome paginates from the page's own @page CSS and hands back a finished file.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { ComicProject } from '../types/comic';
import { errorMessage } from '../utils/errors';
import { UsageError } from './args';
import { findChrome, openChromePage } from './chrome';

/** The print page's script and styles, bundled into the CLI at build time. */
export interface PrintAssets {
  js: string;
  css: string;
}

export interface PrintOptions {
  outFile: string;
  chrome?: string;
}

export const PRINT_HELP = `vibecomics print [--out <file>] [--chrome <path>]
  Write a PDF of the open project exactly as the browser's own Print screen would: every
  page at its real size, panels and bubbles composited, paginated by Chrome itself.
  --out <file>    Where to write. Default: ./comic.pdf
  --chrome <path> The Chrome or Chromium to use (or set VIBECOMICS_CHROME). Needed on
                  this machine; fonts also come from this machine.`;

export function parsePrintOptions(
  positional: string[],
  flags: Map<string, string | true>,
  cwd: string,
  env: Record<string, string | undefined>
): PrintOptions {
  const known = ['out', 'chrome', 'project'];
  for (const name of flags.keys()) {
    if (!known.includes(name)) throw new UsageError(`Unknown option --${name}.\n${PRINT_HELP}`);
  }
  if (positional.length) throw new UsageError(`Usage:\n${PRINT_HELP}`);
  const text = (name: string) => {
    const value = flags.get(name);
    if (value === true) throw new UsageError(`--${name} needs a value.`);
    return value;
  };
  return {
    outFile: path.resolve(cwd, text('out') ?? 'comic.pdf'),
    chrome: text('chrome') ?? env.VIBECOMICS_CHROME,
  };
}

async function serve(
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

/** Prints the open project to a PDF file; returns the path written. */
export async function printProject(
  project: ComicProject,
  options: PrintOptions,
  assets: PrintAssets,
  download: (mediaId: string) => Promise<{ mimeType: string; dataUrl: string }>
): Promise<string> {
  const executable = findChrome(options.chrome);
  fs.mkdirSync(path.dirname(options.outFile), { recursive: true });

  const server = await serve(assets, async (fileName) => {
    const item = project.metadata.media.find((m) => m.fileName === fileName);
    if (!item) throw new Error('Not an image of this project.');
    const { mimeType, dataUrl } = await download(item.id);
    return { mimeType, bytes: Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64') };
  });
  try {
    const chrome = await openChromePage(executable);
    try {
      await chrome.send('Page.enable');
      await chrome.send('Page.navigate', { url: server.url });
      await chrome.evaluate(
        `new Promise((resolve) => { const wait = () => location.href === ${JSON.stringify(server.url)} && window.renderPrintView ? resolve() : setTimeout(wait, 50); wait(); })`
      );
      await chrome.evaluate(`window.renderPrintView(${JSON.stringify(project)})`);

      // marginTop/Bottom/Left/Right are set explicitly, not left to printToPDF's own default
      // margins, since @page { margin: 0 } alone is not reliably enough to get a true full-bleed
      // page out of every Chrome version.
      const { data } = await chrome.send<{ data: string }>('Page.printToPDF', {
        printBackground: true,
        preferCSSPageSize: true,
        marginTop: 0,
        marginBottom: 0,
        marginLeft: 0,
        marginRight: 0,
      });
      fs.writeFileSync(options.outFile, Buffer.from(data, 'base64'));
      return options.outFile;
    } finally {
      await chrome.close();
    }
  } finally {
    server.close();
  }
}
