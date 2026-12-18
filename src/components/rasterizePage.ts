/**
 * Rasterizes an already-rendered `.print-page` element (see PrintView.tsx) into a JPEG, for the
 * browser's own "Download CBZ/EPUB" (ExportScreen.tsx, via exportCbz.ts). A page here can't spawn
 * its own browser to screenshot itself — the Node CBZ/EPUB scripts do exactly that with headless
 * Chrome (see renderPages.ts) — so instead this serializes the live DOM into an SVG
 * `<foreignObject>`, with every same-origin stylesheet rule inlined and every `<img>` turned into
 * a data: URI first (an `<img>` loading an SVG won't reliably fetch other resources itself, blob:
 * URLs included), then loads that whole SVG as an `<img>` and draws it to a canvas. This
 * rasterizes the exact markup `window.print()` turns into the PDF, so there is no second,
 * approximate renderer to keep in sync with PanelView/BubbleView.
 */

let cachedCss: string | null = null;

function collectStylesheetCss(): string {
  if (cachedCss !== null) return cachedCss;
  const parts: string[] = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) parts.push(rule.cssText);
    } catch {
      // A cross-origin stylesheet's rules aren't readable from script (CORS). This app serves its
      // own CSS same-origin, so only an unrelated, uninvolved sheet could ever hit this.
    }
  }
  return (cachedCss = parts.join('\n'));
}

async function blobUrlToDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'));
    reader.readAsDataURL(blob);
  });
}

/** Replaces every `<img src="blob:...">` under `root` with the image's data: URI, in place. */
async function inlineBlobImages(root: HTMLElement): Promise<void> {
  const images = [...root.querySelectorAll('img')].filter((img) => img.src.startsWith('blob:'));
  await Promise.all(
    images.map(async (img) => {
      img.src = await blobUrlToDataUrl(img.src);
    })
  );
}

export interface RasterizedPage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** Draws `pageEl` to a JPEG `outputWidth` pixels wide (height follows its own aspect ratio). */
export async function rasterizePrintPage(
  pageEl: HTMLElement,
  outputWidth: number,
  quality = 0.85
): Promise<RasterizedPage> {
  const rect = pageEl.getBoundingClientRect();
  const clone = pageEl.cloneNode(true) as HTMLElement;
  await inlineBlobImages(clone);
  // The whole data: URI below is parsed as XML (it's an image/svg+xml document), unlike the page
  // itself — outerHTML's void elements (a bare <img>, unclosed) are valid HTML but not valid XML,
  // so the clone goes through XMLSerializer instead. The CSS similarly goes in a CDATA section, so
  // a stray "<" or "&" in it (selectors, content strings) can't break the document either.
  const markup = new XMLSerializer().serializeToString(clone);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${rect.width}" height="${rect.height}">` +
    `<foreignObject width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${rect.width}px;height:${rect.height}px;">` +
    `<style><![CDATA[${collectStylesheetCss()}]]></style>${markup}</div>` +
    `</foreignObject></svg>`;

  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();

  const outputHeight = Math.round(outputWidth * (rect.height / rect.width));
  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw to a canvas.');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, outputWidth, outputHeight);
  ctx.drawImage(img, 0, 0, outputWidth, outputHeight);

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not encode the page as a JPEG.'))),
      'image/jpeg',
      quality
    )
  );
  return {
    jpeg: new Uint8Array(await blob.arrayBuffer()),
    width: outputWidth,
    height: outputHeight,
  };
}
