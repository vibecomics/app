/**
 * The standalone CBZ-export script, `vibecomics-to-cbz.mjs`:
 *
 *   node vibecomics-to-cbz.mjs [--project <name>] [options]
 *
 * Builds a CBZ (a zip of page JPEGs an e-reader/comic reader opens, plus ComicInfo.xml) from a
 * VibeComics project. Uses the exact same storage as the rest of the comic — see
 * openProjectSession.ts — and renders pages in real Chrome exactly like `vibecomics print` does
 * for a PDF — see renderPages.ts — so this script carries no rendering or storage logic of its
 * own; it only packages what those produce into a CBZ (buildCbz.ts, shared with the browser's own
 * "Export to CBZ" button). A separate program from vibecomics.mjs only because it is slower and
 * more occasional than most commands (it renders every page); there is no other reason it could
 * not be a command of the main CLI.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildCbz } from '../utils/cbz/buildCbz';
import { errorMessage } from '../utils/errors';
import { UsageError, parseArgv } from './args';
import { openProjectSession } from './openProjectSession';
import { renderPages } from './renderPages';
import type { PrintAssets } from './print';

export interface CbzIo {
  env: Record<string, string | undefined>;
  cwd: string;
  fetch?: typeof fetch;
  /** The print page's bundle, built into this script the same way as into vibecomics.mjs. */
  printAssets: PrintAssets;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export const CBZ_HELP = `vibecomics-to-cbz: build a CBZ (comic book archive) from a VibeComics project.

Usage
  node vibecomics-to-cbz.mjs [--project <name>] [options]

Storage
  Uses the same login/connection vibecomics.mjs already has saved (run "vibecomics auth login"
  or "vibecomics storage connect <connectionString>", and "vibecomics storage openProject <name>",
  with the main CLI first) — nothing is configured separately here.
  --project <name>  Open this project instead of whichever one is already open. Or set
                     VIBECOMICS_PROJECT.

Options
  --out <file>      Where to write. Default: "<Title>.cbz" in the current folder.
  --width <px>      Page width in pixels; height follows the project's own page ratio. Default 1600.
  --quality <0-100> JPEG quality. Default 85.
  --chrome <path>   The Chrome or Chromium to use (or set VIBECOMICS_CHROME). Needed on this
                     machine, the same as "vibecomics print".
  --help            This text.

What it does
  Renders each page in real Chrome exactly like "vibecomics print" does for its PDF — the panel
  image (if visible) or its visible layers, then bubbles on top, pixel for pixel what the editor
  and the web app's own "Export to CBZ" button show — and writes one JPEG per page (plus
  ComicInfo.xml) into a zip instead of one PDF.`;

interface Args {
  help: boolean;
  project?: string;
  out?: string;
  width: number;
  quality: number;
  chrome?: string;
}

function parseArguments(argv: string[], env: CbzIo['env']): Args {
  const { positional, flags } = parseArgv(argv);
  if (positional.length)
    throw new UsageError(`Unexpected argument "${positional[0]}". See --help.`);
  const known = ['out', 'width', 'quality', 'project', 'chrome', 'help'];
  for (const name of flags.keys()) {
    if (!known.includes(name)) throw new UsageError(`Unknown option --${name}. See --help.`);
  }
  const text = (name: string, fallback?: string): string | undefined => {
    const value = flags.get(name);
    if (value === true) throw new UsageError(`--${name} needs a value.`);
    return value ?? fallback;
  };
  const width = Number(text('width', '1600'));
  if (!Number.isFinite(width) || width <= 0)
    throw new UsageError('--width must be a positive number.');
  const quality = Number(text('quality', '85'));
  if (!Number.isFinite(quality) || quality < 1 || quality > 100) {
    throw new UsageError('--quality must be between 1 and 100.');
  }
  return {
    help: flags.has('help'),
    project: text('project', env.VIBECOMICS_PROJECT),
    out: text('out'),
    width,
    quality,
    chrome: text('chrome', env.VIBECOMICS_CHROME),
  };
}

const slug = (title: string) => title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'comic';

/** Run the script; resolves to the process exit code. */
export async function runCbz(argv: string[], io: CbzIo): Promise<number> {
  let finish: (() => Promise<void>) | undefined;
  try {
    const args = parseArguments(argv, io.env);
    if (args.help) {
      io.stdout(`${CBZ_HELP}\n`);
      return 0;
    }

    const session = await openProjectSession(io, args.project);
    finish = session.finish;
    const { project } = session;

    io.stdout(`${project.title}: ${project.pages.length} pages.\n`);
    const pages = await renderPages(
      project,
      { chrome: args.chrome, width: args.width, quality: args.quality },
      io.printAssets,
      session.download,
      (i, total, title) => io.stdout(`  page ${i}/${total}${title ? ` - ${title}` : ''}\n`)
    );

    const outPath = path.resolve(io.cwd, args.out ?? `${slug(project.title || 'comic')}.cbz`);
    const zip = buildCbz(project.title, pages, (data) => zlib.deflateRawSync(Buffer.from(data)));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, zip);
    io.stdout(
      `Wrote ${outPath} (${(zip.length / 1048576).toFixed(1)} MB, ${pages.length} pages)\n`
    );
    return 0;
  } catch (e) {
    io.stderr(`error: ${errorMessage(e)}\n`);
    return e instanceof UsageError ? 2 : 1;
  } finally {
    await finish?.();
  }
}
