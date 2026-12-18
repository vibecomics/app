import { escXml } from './xml';
import { buildZip } from './zip';
import type { ZipEntry } from './zip';

/** One already-rendered page: a JPEG of the whole page at `width` × `height` pixels. Produced
 * either by real Chrome (src/cli/renderPages.ts) or a browser canvas (src/components/exportCbz.ts)
 * — everything downstream (this file, buildEpub.ts) is platform-agnostic and shared by both. */
export interface RenderedPage {
  title?: string;
  width: number;
  height: number;
  jpeg: Uint8Array;
}

/**
 * Packages already-rendered page JPEGs into a CBZ (a zip of page images an e-reader/comic reader
 * opens, plus ComicInfo.xml), in page order. Shared by the Node CBZ script (src/cli/cbzMain.ts)
 * and the browser's in-app "Export to CBZ" (src/components/exportCbz.ts). `deflate`, if given,
 * compresses each page (Node passes zlib's deflateRawSync); the browser has no synchronous
 * compressor and leaves entries stored — either way the result is a standard, valid zip.
 */
export function buildCbz(
  title: string,
  pages: RenderedPage[],
  deflate?: (data: Uint8Array) => Uint8Array
): Uint8Array {
  const pad = String(pages.length).length;
  const entries: ZipEntry[] = pages.map((p, i) => ({
    name: `page-${String(i + 1).padStart(Math.max(3, pad), '0')}.jpg`,
    data: p.jpeg,
  }));
  entries.push({
    name: 'ComicInfo.xml',
    data: new TextEncoder().encode(
      `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo><Title>${escXml(title)}</Title><PageCount>${pages.length}</PageCount></ComicInfo>\n`
    ),
  });
  return buildZip(entries, deflate);
}
