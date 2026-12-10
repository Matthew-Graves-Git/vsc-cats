// A copy of Cat Yoink installed from a .vsix (GitHub Releases) is not updated by VS Code. Once a
// day this asks GitHub for the latest release and, if it is newer than this build, offers to
// download its .vsix and install it. Nothing is downloaded until the user presses Update.
import * as fs from 'fs';
import * as path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import * as vscode from 'vscode';

const LATEST_URL = 'https://api.github.com/repos/Matthew-Graves-Git/vsc-cats/releases/latest';
const RELEASES_PAGE = 'https://github.com/Matthew-Graves-Git/vsc-cats/releases/latest';
const DOWNLOADS = 'https://github.com/Matthew-Graves-Git/vsc-cats/releases/download/';
const HEADERS = { 'User-Agent': 'cat-yoink', Accept: 'application/vnd.github+json' };
const DAY_MS = 24 * 60 * 60_000;
const TIMEOUT_MS = 15_000;

/** Positive if version `a` is newer than `b` ("v1.2.3" and "1.2.3" alike; a "-beta" suffix is ignored). */
export function compareVersions(a: string, b: string): number {
  const nums = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const x = nums(a);
  const y = nums(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) {
      return d;
    }
  }
  return 0;
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
}

/**
 * The release's .vsix for this machine: the universal cat-yoink-<version>.vsix the release workflow
 * builds, else one built for this platform, else a .vsix that names no platform. Only files of this
 * repository's releases count.
 */
export function pickAsset(
  assets: unknown,
  version: string,
  platform: string = process.platform,
  arch: string = process.arch
): ReleaseAsset | undefined {
  const vsix = (Array.isArray(assets) ? assets : [])
    .map((a) => ({ name: String(a?.name ?? ''), url: String(a?.browser_download_url ?? ''), size: Number(a?.size) || 0 }))
    .filter((a) => /^[\w.+-]+\.vsix$/i.test(a.name) && a.url.startsWith(DOWNLOADS));
  return (
    vsix.find((a) => a.name === `cat-yoink-${version}.vsix`) ??
    vsix.find((a) => a.name.includes(`-${platform}-${arch}-`)) ??
    vsix.find((a) => !/-(win32|linux|darwin|alpine)-/i.test(a.name))
  );
}

/** Downloads `asset` to `file`, reporting progress. Throws if it is cancelled or arrives incomplete. */
async function download(
  asset: ReleaseAsset,
  file: string,
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  cancel: vscode.CancellationToken
): Promise<void> {
  const abort = new AbortController();
  const sub = cancel.onCancellationRequested(() => abort.abort());
  try {
    const res = await fetch(asset.url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: abort.signal });
    if (!res.ok || !res.body) {
      throw new Error(`GitHub answered HTTP ${res.status}`);
    }
    const total = asset.size || Number(res.headers.get('content-length')) || 0;
    let got = 0;
    let shown = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        got += chunk.length;
        const percent = total ? Math.floor((100 * got) / total) : 0;
        if (percent > shown) {
          progress.report({ message: `${percent}%`, increment: percent - shown });
          shown = percent;
        }
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as any), count, fs.createWriteStream(file), { signal: abort.signal });
    if (asset.size && got !== asset.size) {
      throw new Error(`the download is incomplete (${got} of ${asset.size} bytes)`);
    }
  } finally {
    sub.dispose();
  }
}

/** Downloads the release's .vsix, installs it over this copy and offers to reload the window. */
async function installUpdate(ctx: vscode.ExtensionContext, asset: ReleaseAsset, version: string, page: string) {
  const dir = path.join(ctx.globalStorageUri.fsPath, 'updates');
  const file = path.join(dir, asset.name);
  const clear = () => fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  let cancelled = false;
  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Downloading Cat Yoink ${version}`, cancellable: true },
      async (progress, cancel) => {
        await clear(); // anything left from an earlier try
        await fs.promises.mkdir(dir, { recursive: true });
        try {
          await download(asset, file, progress, cancel);
        } catch (err) {
          cancelled = cancel.isCancellationRequested;
          throw err;
        }
        progress.report({ message: 'installing…' });
        await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
      }
    );
  } catch (err: any) {
    await clear();
    if (!cancelled) {
      const choice = await vscode.window.showErrorMessage(
        `Cat Yoink couldn't update: ${err?.message ?? err}. You can download the .vsix and install it yourself.`,
        'Download'
      );
      if (choice === 'Download') {
        void vscode.env.openExternal(vscode.Uri.parse(page));
      }
    }
    return;
  }
  await clear();
  const choice = await vscode.window.showInformationMessage(
    `Cat Yoink ${version} installed. Reload the window to use it.`,
    'Reload Window'
  );
  if (choice === 'Reload Window') {
    void vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

/**
 * `manual` (the Check for Updates command): ignores the once-a-day limit, the setting and "Skip
 * This Version", and always says what it found. Otherwise it stays quiet unless there is an update.
 */
export async function checkForUpdates(ctx: vscode.ExtensionContext, manual: boolean): Promise<void> {
  if (!manual) {
    if (!vscode.workspace.getConfiguration('catYoink').get<boolean>('checkForUpdates', true)) {
      return;
    }
    if (Date.now() - ctx.globalState.get<number>('updateCheckedAt', 0) < DAY_MS) {
      return;
    }
  }
  const say = (text: string) => {
    if (manual) {
      void vscode.window.showInformationMessage(`Cat Yoink: ${text}`);
    }
  };

  let release: { tag_name?: unknown; html_url?: unknown; assets?: unknown };
  try {
    const res = await fetch(LATEST_URL, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
    await ctx.globalState.update('updateCheckedAt', Date.now()); // GitHub answered: not again today
    if (!res.ok) {
      // 404: no release yet (or the repo isn't public).
      say(res.status === 404 ? 'no release found on GitHub yet.' : `GitHub answered HTTP ${res.status}; try again later.`);
      return;
    }
    release = (await res.json()) as typeof release;
  } catch {
    say("couldn't reach GitHub to check for updates.");
    return; // offline: tried again at the next start
  }

  const current = String(ctx.extension.packageJSON.version ?? '0.0.0');
  const latest = typeof release.tag_name === 'string' ? release.tag_name.trim().replace(/^v/i, '') : '';
  if (!latest || compareVersions(latest, current) <= 0) {
    say(`you have the latest version (${current}).`);
    return;
  }
  if (!manual && ctx.globalState.get<string>('updateSkipped') === latest) {
    return;
  }
  const page =
    typeof release.html_url === 'string' && release.html_url.startsWith('https://github.com/')
      ? release.html_url
      : RELEASES_PAGE;
  const asset = pickAsset(release.assets, latest);
  const first = asset ? 'Update' : 'Download';
  const choice = await vscode.window.showInformationMessage(
    `Cat Yoink ${latest} is available (you have ${current}).`,
    first,
    ...(asset ? ['Release Notes'] : []),
    ...(manual ? [] : ['Skip This Version'])
  );
  if (asset && choice === 'Update') {
    await installUpdate(ctx, asset, latest, page);
  } else if (choice === 'Download' || choice === 'Release Notes') {
    void vscode.env.openExternal(vscode.Uri.parse(page));
  } else if (choice === 'Skip This Version') {
    void ctx.globalState.update('updateSkipped', latest);
  }
}
