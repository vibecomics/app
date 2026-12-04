/**
 * `vibecomics render`: writes PNGs of pages and panels exactly as the preview
 * screen draws them. The app's own components (src/render/page.tsx) run in a
 * headless Chrome, served with the project's images from a local server.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Box, RenderedPage } from '../render/page';
import type { ComicProject } from '../types/comic';
import { errorMessage } from '../utils/errors';
import { UsageError } from './args';
import { findChrome, openChromePage } from './chrome';
import { withDpi } from './pngDpi';

/** The render page's script and styles, bundled into the CLI at build time. */
export interface RenderAssets {
  js: string;
  css: string;
}

export type RenderTarget = 'all' | 'pages' | 'panels';

export interface RenderOptions {
  target: RenderTarget;
  /** 0-based; every page when left out. */
  pageIndex?: number;
  outDir: string;
  /** The page's width in CSS pixels: what it is laid out at. */
  width: number;
  /** Image pixels per CSS pixel. */
  scale: number;
  chrome?: string;
}

export const RENDER_HELP = `vibecomics render [all|pages|panels] [--page <index>] [--out <dir>] [--width <px>] [--scale <n>]
  Write PNG images of the open project exactly as the preview screen draws it:
  layers (or the shown panel image) and bubbles, composited.
    all     every panel and every page (the default)
    pages   page-000.png, page-001.png, ...
    panels  page-000-panel-01.png, ...  (each panel with its border)
  Panels and pages are at the same scale, and each PNG records the pixels per inch of
  the comic's page size, so the page images can be stitched into a PDF at that size.
  --page <index>  Only this page (0-based, as in "page select").
  --out <dir>     Where to write. Default: ./render
  --width <px>    The width the page is laid out at, as if the preview showed it that
                  wide. Default 800. It changes how borders and text sit on the page.
  --scale <n>     Image pixels per layout pixel, for resolution only. Default 3, so
                  pages are 2400 px wide.
  --chrome <path> The Chrome or Chromium to use (or set VIBECOMICS_CHROME). Needed on
                  this machine; fonts also come from this machine.`;

const TARGETS: RenderTarget[] = ['all', 'pages', 'panels'];

export function parseRenderOptions(
  positional: string[],
  flags: Map<string, string | true>,
  cwd: string,
  env: Record<string, string | undefined>
): RenderOptions {
  const known = ['page', 'out', 'width', 'scale', 'chrome', 'project'];
  for (const name of flags.keys()) {
    if (!known.includes(name)) throw new UsageError(`Unknown option --${name}.\n${RENDER_HELP}`);
  }
  const [target = 'all', ...extra] = positional;
  if (extra.length || !TARGETS.includes(target as RenderTarget)) {
    throw new UsageError(`Usage:\n${RENDER_HELP}`);
  }
  const text = (name: string) => {
    const value = flags.get(name);
    if (value === true) throw new UsageError(`--${name} needs a value.`);
    return value;
  };
  const number = (name: string, fallback: number, min: number, max: number) => {
    const value = text(name);
    if (value === undefined) return fallback;
    const n = Number(value);
    if (!(n >= min && n <= max)) throw new UsageError(`--${name} must be from ${min} to ${max}.`);
    return n;
  };
  const page = text('page');
  if (page !== undefined && !/^\d+$/.test(page)) {
    throw new UsageError('--page must be a 0-based page index.');
  }
  return {
    target: target as RenderTarget,
    pageIndex: page === undefined ? undefined : Number(page),
    outDir: path.resolve(cwd, text('out') ?? 'render'),
    width: Math.round(number('width', 800, 200, 4000)),
    scale: number('scale', 3, 0.25, 8),
    chrome: text('chrome') ?? env.VIBECOMICS_CHROME,
  };
}

async function serve(
  assets: RenderAssets,
  readMedia: (fileName: string) => Promise<{ mimeType: string; bytes: Buffer }>
) {
  const html =
    '<!doctype html><html data-bs-theme="light"><head><meta charset="utf-8">' +
    '<link rel="stylesheet" href="/page.css">' +
    // Only the sheet itself: no preview padding around it and no drop shadow.
    '<style>body{margin:0}.page-area{padding:0}.page-sheet{box-shadow:none;transition:none}</style>' +
    '</head><body><div id="root"></div><script src="/page.js"></script></body></html>';
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const reply = (status: number, type: string, body: string | Buffer) => {
      response.writeHead(status, { 'content-type': type });
      response.end(body);
    };
    if (url.pathname === '/') return reply(200, 'text/html', html);
    if (url.pathname === '/page.js') return reply(200, 'text/javascript', assets.js);
    if (url.pathname === '/page.css') return reply(200, 'text/css', assets.css);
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

/** Render the chosen pages and panels to PNG files; returns the paths written. */
export async function renderProject(
  project: ComicProject,
  options: RenderOptions,
  assets: RenderAssets,
  download: (mediaId: string) => Promise<{ mimeType: string; dataUrl: string }>,
  progress: (line: string) => void
): Promise<string[]> {
  const { target, pageIndex, outDir, width, scale } = options;
  if (pageIndex !== undefined && pageIndex >= project.pages.length) {
    throw new UsageError(`No page ${pageIndex}: the project has ${project.pages.length}.`);
  }
  const indexes = pageIndex === undefined ? project.pages.map((_, i) => i) : [pageIndex];
  const executable = findChrome(options.chrome);
  fs.mkdirSync(outDir, { recursive: true });

  const server = await serve(assets, async (fileName) => {
    const item = project.metadata.media.find((m) => m.fileName === fileName);
    if (!item) throw new Error('Not an image of this project.');
    const { mimeType, dataUrl } = await download(item.id);
    return { mimeType, bytes: Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64') };
  });
  try {
    const chrome = await openChromePage(executable);
    try {
      const { widthIn, heightIn } = project.metadata.pageSize;
      await chrome.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: Math.ceil((width * heightIn) / widthIn),
        deviceScaleFactor: scale,
        mobile: false,
      });
      await chrome.send('Page.enable');
      await chrome.send('Page.navigate', { url: server.url });
      await chrome.evaluate(
        `new Promise((resolve) => { const wait = () => location.href === ${JSON.stringify(server.url)} && window.renderPage ? resolve() : setTimeout(wait, 50); wait(); })`
      );

      const written: string[] = [];
      const shoot = async (box: Box, name: string) => {
        const { data } = await chrome.send<{ data: string }>('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { ...box, scale: 1 },
        });
        const file = path.join(outDir, name);
        // Pixels per inch of the comic's real page size, so a PDF made from these comes out that size.
        fs.writeFileSync(file, withDpi(Buffer.from(data, 'base64'), (width * scale) / widthIn));
        written.push(file);
        progress(file);
      };
      for (const i of indexes) {
        const rendered = await chrome.evaluate<RenderedPage>(
          `window.renderPage(${JSON.stringify(project)}, ${i}, ${width})`
        );
        const name = `page-${String(i).padStart(3, '0')}`;
        if (target !== 'pages') {
          for (const [p, box] of rendered.panels.entries()) {
            await shoot(box, `${name}-panel-${String(p + 1).padStart(2, '0')}.png`);
          }
        }
        if (target !== 'panels') await shoot(rendered.page, `${name}.png`);
      }
      return written;
    } finally {
      await chrome.close();
    }
  } finally {
    server.close();
  }
}
