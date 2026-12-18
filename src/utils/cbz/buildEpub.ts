import type { ComicPage, ComicProject } from '../../types/comic';
import { escXml as esc } from './xml';
import type { RenderedPage } from './buildCbz';
import { buildZip } from './zip';
import type { ZipEntry } from './zip';

const pageFile = (i: number) => String(i + 1).padStart(4, '0');

function pageXhtml(index: number, page: ComicPage, rendered: RenderedPage): string {
  const title = esc(page.title || `Page ${index + 1}`);
  const imgId = `pageimg-${pageFile(index)}`;
  // Amazon's Kindle "Panel View": tapping a panel zooms to just that panel, in panel order. Needs
  // no extra image per panel — each region just names the page image and its own box (in page
  // percentages, exactly panel.x/y/width/height) as the area to zoom to.
  const regions = page.panels
    .map(
      (panel, i) =>
        `    <div class="panel-region app-amzn-magnify" ` +
        `style="position:absolute;left:${panel.x}%;top:${panel.y}%;width:${panel.width}%;height:${panel.height}%;" ` +
        `data-app-amzn-magnify='{"targetId":"${imgId}","ordinal":${i + 1}}'></div>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
  <meta charset="utf-8"/>
  <title>${title}</title>
  <meta name="viewport" content="width=${rendered.width}, height=${rendered.height}"/>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #fff; }
    .page { position: relative; width: 100%; height: 100%; }
    .page img { width: 100%; height: 100%; display: block; }
    .panel-region { background: transparent; }
  </style>
</head>
<body>
  <div class="page">
    <img src="../images/page-${pageFile(index)}.jpg" alt="${title}" id="${imgId}"/>
${regions}
  </div>
</body>
</html>`;
}

function navXhtml(project: ComicProject): string {
  const items = project.pages
    .map(
      (p, i) =>
        `      <li><a href="text/page-${pageFile(i)}.xhtml">${esc(p.title || `Page ${i + 1}`)}</a></li>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><meta charset="utf-8"/><title>${esc(project.title)}</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>${esc(project.title)}</h1>
    <ol>
${items}
    </ol>
  </nav>
</body>
</html>`;
}

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

function contentOpf(project: ComicProject, pages: RenderedPage[]): string {
  const manifest = pages
    .map((_, i) => {
      const n = pageFile(i);
      return (
        `    <item id="page${n}" href="text/page-${n}.xhtml" media-type="application/xhtml+xml"/>\n` +
        `    <item id="image${n}" href="images/page-${n}.jpg" media-type="image/jpeg"${
          i === 0 ? ' properties="cover-image"' : ''
        }/>`
      );
    })
    .join('\n');
  const spine = pages.map((_, i) => `    <itemref idref="page${pageFile(i)}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">vibecomics:${esc(project.id)}</dc:identifier>
    <dc:title>${esc(project.title)}</dc:title>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:spread">none</meta>
    <meta property="rendition:orientation">portrait</meta>
    <meta name="cover" content="image0001"/>
    <meta name="fixed-layout" content="true"/>
    <meta name="book-type" content="comic"/>
    <meta name="zero-gutter" content="true"/>
    <meta name="zero-margin" content="true"/>
    <meta name="orientation-lock" content="none"/>
    <meta name="original-resolution" content="${pages[0]?.width ?? 0}x${pages[0]?.height ?? 0}"/>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${manifest}
  </manifest>
  <spine page-progression-direction="ltr">
${spine}
  </spine>
  <guide>
    <reference type="cover" title="Cover" href="text/page-0001.xhtml"/>
  </guide>
</package>`;
}

/**
 * Packages already-rendered page JPEGs (see RenderedPage) into a fixed-layout EPUB 3 — one page
 * per screen, like a print comic — with Amazon's Kindle Panel View regions written into every
 * page (the only EPUB this app writes; see pageXhtml's doc comment for what that is). Shared by
 * the Node EPUB script (src/cli/epubMain.ts) and the browser's in-app "Export to EPUB"
 * (src/components/exportCbz.ts). Every entry is stored uncompressed (never deflated): the OCF
 * "mimetype" entry must be, and storing the rest too keeps this one code path identical on Node
 * and in the browser.
 */
export function buildEpub(project: ComicProject, pages: RenderedPage[]): Uint8Array {
  const entries: ZipEntry[] = [
    { name: 'mimetype', data: new TextEncoder().encode('application/epub+zip') },
    { name: 'META-INF/container.xml', data: new TextEncoder().encode(CONTAINER_XML) },
    { name: 'OEBPS/content.opf', data: new TextEncoder().encode(contentOpf(project, pages)) },
    { name: 'OEBPS/nav.xhtml', data: new TextEncoder().encode(navXhtml(project)) },
  ];
  pages.forEach((rendered, i) => {
    const n = pageFile(i);
    entries.push({
      name: `OEBPS/text/page-${n}.xhtml`,
      data: new TextEncoder().encode(pageXhtml(i, project.pages[i], rendered)),
    });
    entries.push({ name: `OEBPS/images/page-${n}.jpg`, data: rendered.jpeg });
  });
  return buildZip(entries);
}
