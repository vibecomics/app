/**
 * Just enough of the Chrome DevTools Protocol to drive a headless Chrome that is
 * already installed, over --remote-debugging-pipe: no packages, no network port.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';

const CANDIDATES: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
};

export function findChrome(explicit: string | undefined): string {
  if (explicit) return explicit;
  const found = CANDIDATES[process.platform]?.find((file) => fs.existsSync(file));
  if (found) return found;
  throw new Error(
    'Rendering needs Chrome or Chromium. Install it, or point --chrome <path> or VIBECOMICS_CHROME at it.'
  );
}

export interface ChromePage {
  send<T = unknown>(method: string, params?: object): Promise<T>;
  /** Evaluate an expression (a promise is awaited) and return its JSON value. */
  evaluate<T>(expression: string): Promise<T>;
  close(): Promise<void>;
}

interface Reply {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

export async function openChromePage(executable: string): Promise<ChromePage> {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vibecomics-chrome-'));
  const child = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-pipe',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      // A root user (the usual case in a container) cannot start Chrome's sandbox.
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] }
  );
  const input = child.stdio[3] as Writable;
  const output = child.stdio[4] as Readable;

  const pending = new Map<number, (reply: Reply) => void>();
  let lastId = 0;
  let gone: string | undefined;
  const fail = (reason: string) => {
    gone ??= reason;
    for (const settle of pending.values()) settle({ error: { message: gone } });
    pending.clear();
  };
  const exited = new Promise<void>((resolve) => {
    child.on('exit', () => {
      fail('Chrome exited unexpectedly.');
      resolve();
    });
    child.on('error', (e) => {
      fail(`Could not start Chrome: ${e.message}`);
      resolve();
    });
  });
  input.on('error', () => fail('Chrome closed its connection.'));

  let buffered: Buffer[] = [];
  output.on('data', (chunk: Buffer) => {
    let rest = chunk;
    for (let end = rest.indexOf(0); end >= 0; end = rest.indexOf(0)) {
      buffered.push(rest.subarray(0, end));
      const reply = JSON.parse(Buffer.concat(buffered).toString('utf8')) as Reply;
      buffered = [];
      rest = rest.subarray(end + 1);
      if (reply.id !== undefined) {
        pending.get(reply.id)?.(reply);
        pending.delete(reply.id);
      }
    }
    if (rest.length) buffered.push(rest);
  });

  function call<T>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    return new Promise((resolve, reject) => {
      if (gone) return reject(new Error(gone));
      const id = ++lastId;
      pending.set(id, (reply) =>
        reply.error
          ? reject(new Error(`${method}: ${reply.error.message}`))
          : resolve(reply.result as T)
      );
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  const close = async () => {
    if (!gone) await call('Browser.close').catch(() => child.kill());
    await exited;
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };

  try {
    const { targetId } = await call<{ targetId: string }>('Target.createTarget', {
      url: 'about:blank',
    });
    const { sessionId } = await call<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const send = <T>(method: string, params?: object) => call<T>(method, params, sessionId);
    return {
      send,
      async evaluate<T>(expression: string) {
        const { result, exceptionDetails } = await send<{
          result: { value: T };
          exceptionDetails?: { text: string; exception?: { description?: string } };
        }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) {
          throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        }
        return result.value;
      },
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
