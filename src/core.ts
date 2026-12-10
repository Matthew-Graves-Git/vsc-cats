// The Cat Yoink extension itself. Loaded (and hot-reloaded) by extension.ts.
import * as vscode from 'vscode';
import * as path from 'path';
import { appendLog, BrowserStatus, DiscordBrowser, DiscordEvent, MinigameForm } from './discordBrowser';
import {
  CatnipCutscene,
  CatnipPageMessage,
  CatWindow,
  minimizeWithSetting,
  removeOldWindowFiles,
  TerminalMessage,
  VIEW_TYPE,
} from './catWindow';
import {
  addCatch,
  addPerk,
  allDone,
  boardData,
  CatnipView,
  classify,
  isActive,
  mafiaKey,
  markDone,
  isPayUp,
  isViewPerks,
  MenuPage,
  menuPage,
  parseCost,
  PayUpScene,
  perkFromChoice,
  PerksData,
  perksData,
  Quest,
  questFromView,
} from './catnip';
import {
  TEST_BEGIN_VIEW,
  TEST_NO_PERKS_VIEW,
  TEST_NOTE_VIEW,
  TEST_PERK_CHOICE_VIEW,
  TEST_PERKS_VIEW,
  testQuest as makeTestQuest,
} from './testCatnip';
import { mafiaFiles, mafiaScene, RainCat, rainCats, rainScene, rainSet, RainScene, sceneFiles, SurfSet, surfSet } from './gifs';
import { GifSync } from './gifSync';
import { parseCatch, parseLateCatchers, sameName, spawnCaption, spawnTitle, spawnType, spawnWord } from './catText';
import { OwnerLock } from './lock';
import { adoptOldData, adoptOldProfile, offerMove, oldBuildInstalled } from './migrate';
import { TEST_ROUNDS, testResultText } from './testRounds';
import { checkForUpdates } from './updateCheck';

const CHANNEL_RE = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/(\d+|@me)\/\d+\/?$/;
const CONFIRM_TIMEOUT_MS = 30_000;
const RESET_DELAY_MS = 3_500;
/** Cat Bot posts the late-catcher list when its 5 s window closes; allow some slack. */
const LATE_WAIT_MS = 8_000;
/** A bonus message this soon after our catch is ours to play. */
const BONUS_AFTER_CATCH_MS = 120_000;
const RESULT_WAIT_MS = 15_000;
/**
 * A cat rain with no new cat for this long is over, even if we missed Cat Bot's "cat rain has
 * ended" (rain cats come 1-2 s after each catch, so this only fires when something went wrong).
 */
const RAIN_IDLE_MS = 5 * 60_000;
/** Discord's epoch (2015-01-01): message ids (snowflakes) count their milliseconds from it. */
const DISCORD_EPOCH_MS = 1420070400000n;
const BROWSER_LOG = 'browser.log';
const RAIN_START_DEFAULT = 'cat rain was started|started a short rain|\\brain will start\\b|\\brain extended\\b';
const RAIN_END_DEFAULT = 'cat rain has ended';

interface ActiveCat {
  id: string;
  yoinked: boolean;
  resolved: boolean;
  /** e.g. "Fine cat", from the spawn message. */
  type?: string;
  timer?: NodeJS.Timeout;
  /** Someone else was first; waiting for Cat Bot's late-catcher list. */
  late?: { who: string; type: string; timer: NodeJS.Timeout };
}

interface Bonus {
  /** The bonus message's li id, or 'test' for the test command. */
  id: string;
  stage: 'offer' | 'question' | 'submitted';
  timer?: NodeJS.Timeout;
  test?: { form: MinigameForm; answer: string };
}

let ctx: vscode.ExtensionContext;
let statusItem: vscode.StatusBarItem;
let panel: CatWindow;
let lock: OwnerLock;
let browser: DiscordBrowser | undefined;
let active: ActiveCat | undefined;
let idleTimer: NodeJS.Timeout | undefined;
let lastCatch: { at: number; type: string } | undefined;
let bonus: Bonus | undefined;
let testRound = 0;
/** A cat rain is on (and its GIFs are installed). */
let raining = false;
let rainTimer: NodeJS.Timeout | undefined;
/** Cancels the running Test Rain, if any. */
let stopTestRain: (() => void) | undefined;
/** The downloaded surf and rain GIFs (src/gifSync.ts). */
let gifSync: GifSync;
let gifStatus: vscode.Disposable | undefined;
/** A rain started before its storm clips were downloaded; they are on their way. */
let sceneWait = false;

// ---- catnip (src/catnip.ts) ----
/** The quest, in globalState: every VS Code window sees it, and it outlives restarts. */
const QUEST_KEY = 'catnipQuest';
/** The perks as Cat Bot last showed them (PerksData), so the perks sheet needn't run /catnip. */
const PERKS_KEY = 'catnipPerks';
/** Cat Bot's Mafia menu as last seen with no quest on, so the paw needn't run /catnip every time. */
const MENU_KEY = 'catnipMenu';
/** A kept menu older than this is asked for again. */
const MENU_MAX_AGE_MS = 24 * 3600e3;
/** How long to wait for Cat Bot's answer to /catnip or one of its buttons. */
const CATNIP_REPLY_MS = 15_000;
/** A View Perks button this recent is pressed as it is; an older one gets a fresh /catnip first. */
const PERKS_BUTTON_MS = 5 * 60_000;
/**
 * Why /catnip was run: 'open' (the paw, no quest) and 'begin' (a Begin button) show a running
 * quest on the bounty sheet and store it; 'payUp' (PAY UP) shows Cat Bot's menu on the member
 * sheet and leaves the stored progress alone; 'perks' (the perks sheet's fetch) presses View Perks
 * on the menu that comes back, and only the perks sheet shows anything; 'refresh' (REFRESH) does
 * both: the menu and quest are updated in place (no sheet flips), then View Perks is pressed.
 * 'paid': Cat Bot's Pay Up! was pressed (by 'payUp', on the menu that came back); its answer is on its way.
 * 'picked': one of the perk choice's Select buttons was pressed (the perks are already updated here);
 * Cat Bot's answer is refreshed into the folder, and its View Perks corrects the perks.
 */
let catnipMode: 'open' | 'begin' | 'payUp' | 'paid' | 'picked' | 'perks' | 'refresh' = 'open';
/** The perk choice on the folder now: its cards say which perk a Select button picks. */
let perkChoice: MenuPage | undefined;
/** The kept perks as they were before a pick added to them, to put back if the pick didn't take. */
let perksBeforePick: { data: PerksData | null } | undefined;
/**
 * Who was paid and what it took, as Pay Up was pressed: kept for the pay-up cutscene (to come).
 * Only the next pay-up overwrites it.
 */
let catnipPaidFrom: PayUpScene | undefined;
/** A button label (Begin Bounties) pressed on a kept menu whose message was gone: pressed on the fresh menu. */
let pendingButton: string | undefined;
/** The latest Mafia view's View Perks button, and when it was seen. */
let perksButton: { id: string; index: number; label: string; at: number } | undefined;
/** Test Catnip's perks (never stored). */
let testPerks: PerksData | null = null;
/** Which catnip screen the window shows ('none': closed). Notes never cover the board. */
let catnipScreen: 'none' | 'loading' | 'board' | 'folder' = 'none';
/** The latest Mafia page: its character and rank stay on the folder under perk pages and notes. */
let lastMafia: MenuPage | undefined;
/** When the user pressed Begin Bounties: with "(3h total)", when the quest ends. */
let catnipBegunAt: number | undefined;
/** The begin screen's character (name, picture, quote) as Begin Bounties was pressed: the cutscene's. */
let catnipBegunFrom: MenuPage['tab'] | undefined;
/** The longest the board waits for the cutscene's clips to download before it shows without them. */
const CUTSCENE_WAIT_MS = 2_500;
let catnipTimer: NodeJS.Timeout | undefined;
/** A Test Catnip screen is up: nothing reaches Discord or the stored quest until the paw is used. */
let catnipTest = false;
/** Test Catnip's quest (never stored), when its screen has one. */
let testQuest: Quest | undefined;

const cfg = () => vscode.workspace.getConfiguration('catYoink');

export function activate(context: vscode.ExtensionContext) {
  ctx = context;
  // The old 0.x build (local.cat-yoink) registers the same commands; it keeps running, and this
  // build stays idle, until the user moves over (src/migrate.ts). deactivate() copes with that.
  if (oldBuildInstalled(context)) {
    offerMove(context);
    return;
  }
  adoptOldData(context); // before anything below reads the storage folder
  removeOldWindowFiles(context.globalStorageUri.fsPath); // the Electron window of earlier versions
  lock = new OwnerLock(context.globalStorageUri.fsPath);
  gifSync = new GifSync(context.globalStorageUri.fsPath);
  panel = new CatWindow(context.extensionUri, vscode.Uri.file(gifSync.dir), context.globalStorageUri.fsPath);
  panel.setCount(context.globalState.get<number>('catCount', 0));
  panel.onYoink = () => void yoink();
  panel.onTerminal = (m) => void onTerminalMessage(m);
  panel.onCatnip = (m) => void onCatnipMessage(m);
  gifSync.onProgress = (done, total) => {
    gifStatus?.dispose();
    gifStatus =
      done < total ? vscode.window.setStatusBarMessage(`$(cloud-download) Cat Yoink: downloading cat GIFs ${done}/${total}`) : undefined;
  };
  // VS Code restores the cat window after a restart, in the window and place the user left it.
  // Only the window that watches shows cats: another VS Code window that is watching keeps it.
  context.subscriptions.push(
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: async (p) => (!browser && lock.isHeldByOther() ? p.dispose() : panel.adopt(p)),
    })
  );

  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = 'catYoink.menu';
  setStatus('Off');
  statusItem.show();

  const reg = (id: string, fn: (...a: any[]) => any) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  reg('catYoink.setChannel', setChannel);
  reg('catYoink.start', () => startWatching());
  reg('catYoink.stop', () => stopWatching());
  reg('catYoink.login', () => startWatching(true));
  reg('catYoink.showPanel', () => {
    if (!browser && lock.isHeldByOther()) {
      void vscode.window.showInformationMessage('Cat Yoink is running in another VS Code window.');
      return;
    }
    panel.show();
  });
  reg('catYoink.resetCount', () => {
    ctx.globalState.update('catCount', 0);
    panel.setCount(0);
  });
  reg('catYoink.testTerminal', testTerminal);
  reg('catYoink.testRain', testRain);
  reg('catYoink.testCatnip', testCatnip);
  reg('catYoink.menu', menu);
  reg('catYoink.checkUpdates', () => checkForUpdates(ctx, true));

  context.subscriptions.push(
    statusItem,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('catYoink.channelUrl') && browser) {
        void startWatching();
      }
      if (e.affectsConfiguration('catYoink.minimizeWithVSCode')) {
        panel.setMinimizeWith(minimizeWithSetting());
      }
    }),
    // The frameless window follows the VS Code window that is in front when this one gets focus.
    vscode.window.onDidChangeWindowState((s) => {
      if (s.focused) {
        panel.claimOwner();
      }
    })
  );

  // Opens the Cat Yoink window and starts watching every time VS Code starts.
  if (cfg().get<boolean>('autoStart', true) && cfg().get<string>('channelUrl')) {
    void startWatching();
  }
  void checkForUpdates(context, false); // at most once a day
}

/**
 * Stops the browser; resolves once it is gone. The cat window is closed only for a hot reload (the
 * new build opens its own): when VS Code shuts down it stays, so VS Code restores it next time.
 */
export async function deactivate(reloading = false): Promise<void> {
  clearBonus();
  clearTimeout(catnipTimer);
  stopTestRain?.();
  gifSync?.dispose();
  gifStatus?.dispose();
  if (reloading) {
    panel?.dispose();
  }
  await serial(() => shutdown());
}

// ---------- commands ----------

async function setChannel() {
  const url = await vscode.window.showInputBox({
    title: 'Cat Yoink: Discord channel link',
    prompt: 'Paste the channel link (right-click the channel in Discord > Copy Link).',
    placeHolder: 'https://discord.com/channels/123456789/987654321',
    value: cfg().get<string>('channelUrl', ''),
    ignoreFocusOut: true,
    validateInput: (v) =>
      CHANNEL_RE.test(v.trim()) ? undefined : 'Expected https://discord.com/channels/<server>/<channel>',
  });
  if (!url) {
    return;
  }
  // A running browser is restarted on the new link by the settings listener (activate()).
  const listenerRestarts = !!browser && url.trim() !== cfg().get<string>('channelUrl', '').trim();
  await cfg().update('channelUrl', url.trim(), vscode.ConfigurationTarget.Global);
  if (!listenerRestarts) {
    await startWatching();
  }
}

type MenuItem = vscode.QuickPickItem & { run?: () => unknown };

/** Where a toggle writes: the workspace if it overrides the setting there (else the toggle would do nothing), otherwise user settings. */
function settingTarget(key: string): vscode.ConfigurationTarget {
  return cfg().inspect(key)?.workspaceValue !== undefined
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
}

async function menu() {
  const running = !!browser;
  const autoStart = cfg().get<boolean>('autoStart', true);
  const minimizeWith = minimizeWithSetting();
  const cmd = (label: string, id: string): MenuItem => ({ label, run: () => vscode.commands.executeCommand(id) });
  const items: MenuItem[] = [
    running ? cmd('Stop watching', 'catYoink.stop') : cmd('Start watching', 'catYoink.start'),
    cmd('Log in to Discord (show browser)', 'catYoink.login'),
    cmd('Show panel', 'catYoink.showPanel'),
    cmd('Set channel link', 'catYoink.setChannel'),
    cmd('Check for updates', 'catYoink.checkUpdates'),
    { label: 'Options', kind: vscode.QuickPickItemKind.Separator },
    {
      label: `$(${autoStart ? 'check' : 'circle-large-outline'}) Start with VS Code`,
      description: autoStart ? 'On' : 'Off',
      detail: 'Open Cat Yoink and start watching every time VS Code starts',
      run: async () => {
        await cfg().update('autoStart', !autoStart, settingTarget('autoStart'));
        vscode.window.setStatusBarMessage(`$(cat-yoink-cat) Cat Yoink: start with VS Code ${autoStart ? 'off' : 'on'}`, 3000);
      },
    },
  ];
  // Only the frameless window (Windows) can follow VS Code's minimize.
  if (process.platform === 'win32') {
    items.push({
      label: `$(${minimizeWith ? 'check' : 'circle-large-outline'}) Minimize with VS Code`,
      description: minimizeWith ? 'On' : 'Off',
      detail: 'Hide the cat window while VS Code is minimized; it comes back with VS Code',
      // onDidChangeConfiguration passes it on to the window.
      run: async () => {
        await cfg().update('minimizeWithVSCode', !minimizeWith, settingTarget('minimizeWithVSCode'));
        vscode.window.setStatusBarMessage(
          `$(cat-yoink-cat) Cat Yoink: minimize with VS Code ${minimizeWith ? 'off' : 'on'}`,
          3000
        );
      },
    });
  }
  const pick = await vscode.window.showQuickPick(items, { title: 'Cat Yoink' });
  await pick?.run?.();
}

// ---------- watching ----------

async function startWatching(forceLogin = false) {
  const channelUrl = (cfg().get<string>('channelUrl') ?? '').trim();
  if (!CHANNEL_RE.test(channelUrl)) {
    const choice = await vscode.window.showWarningMessage(
      'Cat Yoink needs a Discord channel link first.',
      'Set Channel'
    );
    if (choice) {
      await setChannel();
    }
    return;
  }
  const started = await serial(() => replaceBrowser(channelUrl, forceLogin));
  await started?.done;
}

/**
 * Browser swaps (start, restart, stop) run one at a time. Two at once, e.g. Set Channel saving the
 * link (which fires the settings listener) and then starting itself, would each launch a browser
 * on the same profile: the second hands off to the first one's Edge and quits, which puppeteer
 * reports as "Couldn't start msedge.exe for Discord."
 */
let swaps: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = swaps.then(fn);
  swaps = next.catch(() => {});
  return next;
}

/** Stops the current browser and starts a new one. `done` settles once the new one is watching (or failed). */
async function replaceBrowser(channelUrl: string, forceLogin: boolean): Promise<{ done: Promise<void> } | undefined> {
  await shutdown(false);

  if (!lock.acquire()) {
    setStatus('Watching in another window');
    return undefined;
  }
  await adoptOldProfile(ctx);
  // Only the watching window shows cats, so only it prefetches the GIFs (other windows would
  // download the same 183 MB in parallel). ensure() starts it too, e.g. for Test Cat Rain.
  void gifSync.start();

  const c = cfg();
  const storage = ctx.globalStorageUri.fsPath;
  const b = new DiscordBrowser({
    profileDir: path.join(storage, 'browser-profile'),
    channelUrl,
    browserPath: c.get<string>('browserPath', ''),
    botName: c.get<string>('botName', 'Cat Bot'),
    triggerText: c.get<string>('triggerText', 'appeared!'),
    caughtText: c.get<string>('caughtText', '\\bc[a-z]*ught'),
    replyText: c.get<string>('replyText', 'cat'),
    rainStartText: c.get<string>('rainStartText', RAIN_START_DEFAULT),
    rainEndText: c.get<string>('rainEndText', RAIN_END_DEFAULT),
    dumpDir: path.join(storage, 'minigame-dumps'),
    logFile: path.join(storage, BROWSER_LOG),
  });
  b.onEvent = (e) => void onDiscordEvent(e);
  b.onStatus = (s, d) => onBrowserStatus(b, s, d);
  browser = b;

  // Nyan right away, while Discord loads. A cat that is already out surfs in once it is found.
  panel.show();
  panel.idle();
  // Not awaited here: the next swap may stop this one mid-launch (stop() waits for the launch).
  return { done: b.start(forceLogin) };
}

async function stopWatching() {
  await serial(() => shutdown(true));
  panel.idle(); // so "Show panel" later opens on Nyan, not on the last cat
  panel.hide();
}

async function shutdown(updateStatus = true) {
  clearTimers();
  active = undefined;
  endRain();
  const b = browser;
  browser = undefined;
  if (b) {
    b.onStatus = () => {};
    await b.stop();
  }
  lock?.release();
  if (updateStatus && statusItem) {
    setStatus('Off');
  }
}

function onBrowserStatus(b: DiscordBrowser, s: BrowserStatus, detail?: string) {
  if (b !== browser) {
    return;
  }
  switch (s) {
    case 'starting':
      setStatus('Starting…');
      break;
    case 'watching':
      setStatus('Watching');
      break;
    case 'login':
      setStatus('Login needed');
      if (detail) {
        void vscode.window
          .showWarningMessage('Discord session expired.', 'Log in')
          .then((c) => c && b.relogin());
      } else {
        void vscode.window.showInformationMessage(
          'Cat Yoink: log in to Discord in the browser window. It will hide itself afterwards.'
        );
      }
      break;
    case 'error':
      setStatus('Error');
      void vscode.window.showErrorMessage(`Cat Yoink: ${detail ?? 'unknown error'}`);
      break;
    case 'stopped':
      break;
  }
}

function setStatus(text: string) {
  statusItem.text = `$(cat-yoink-cat) ${text}`;
  statusItem.tooltip = 'Cat Yoink — click for menu';
}

// ---------- who is "me" ----------

/**
 * Cat Bot names catchers by Discord username; we also know the display name from our own
 * messages. Either one counts.
 */
function isMe(name: string | undefined): boolean {
  return (
    sameName(name, ctx.globalState.get<string>('username')) ||
    sameName(name, ctx.globalState.get<string>('displayName'))
  );
}

// ---------- cat flow ----------

async function onDiscordEvent(e: DiscordEvent) {
  if (e.kind === 'spawn' || (e.kind === 'rainStart' && !raining)) {
    stopTestRain?.(); // the real channel wins
  }
  switch (e.kind) {
    case 'spawn':
      return onSpawn(e);
    case 'caught':
      return onCaught(e.text, e.firstAuthor);
    case 'lateCatchers':
      return onLateCatchers(e.text);
    case 'spawnGone':
      if (active && active.id === e.id && !active.yoinked && !active.resolved) {
        resolveTooSlow(`The ${active.type ?? 'cat'} got away.`);
      }
      return;
    case 'ownMessage':
      await ctx.globalState.update('displayName', e.author);
      return;
    case 'bonus':
      return onBonus(e.id, e.text, e.mentionsMe);
    case 'bonusGone':
      if (bonus && bonus.id === e.id && bonus.stage === 'offer') {
        clearBonus();
        panel.terminal({ type: 'expired' });
      }
      return;
    case 'minigameResult':
      return onMinigameResult(e);
    case 'rainStart':
      return startRain(!!e.existing);
    case 'rainEnd':
      return endRain();
    case 'catnipView':
      return onCatnipView(e.id, e.view);
    case 'bountyDone':
      return onBountyDone(e.title);
  }
}

// ---------- cat rain ----------

/** Cat Bot started (or extended) a cat rain. `existing`: it was already raining when we attached. */
function startRain(existing: boolean) {
  armRainTimer();
  gifSync.boostRain();
  if (raining) {
    return;
  }
  const scene = sceneNow();
  if (!scene) {
    // Not downloaded yet: rain looks like any other time until the storm clips arrive.
    if (!sceneWait) {
      sceneWait = true;
      void gifSync.ensure(sceneFiles()).then(() => {
        sceneWait = false;
        const late = sceneNow();
        if (late && rainTimer && !raining) {
          raining = true;
          panel.rain(late, existing);
        }
      });
    }
    return;
  }
  raining = true;
  panel.rain(scene, existing);
}

function endRain() {
  clearTimeout(rainTimer);
  rainTimer = undefined;
  if (raining) {
    raining = false;
    panel.rain(undefined);
  }
}

function armRainTimer() {
  clearTimeout(rainTimer);
  rainTimer = setTimeout(endRain, RAIN_IDLE_MS);
}

async function onSpawn(e: Extract<DiscordEvent, { kind: 'spawn' }>) {
  clearTimers();
  const trigger = cfg().get<string>('triggerText', 'appeared!');
  const caption = spawnCaption(e.text, trigger);
  const type = spawnType(caption, trigger);
  active = { id: e.id, yoinked: false, resolved: false, type };
  if (raining) {
    armRainTimer();
  }
  const word = spawnWord(caption, trigger);
  const surf = surfNow(word);
  const rain = rainNow(word);
  // A cat that was already out when watching started comes in like any other: Nyan is on screen.
  panel.spawn(e.id, spawnTitle(type), surf, rain);
  fetchLateGifs(e.id, word, surf, rain);
  if (!e.existing) {
    logSpawnDelay(e.id); // after the window was told, so the log never holds the cat up
  }
}

/**
 * Notes in browser.log how long after Discord created the spawn message we saw it. `liId` ends in
 * the message's id, a snowflake that starts with its creation time. Only as exact as this PC's clock.
 */
function logSpawnDelay(liId: string) {
  const messageId = liId.split('-').pop() ?? '';
  if (!/^\d+$/.test(messageId)) {
    return;
  }
  const created = Number((BigInt(messageId) >> 22n) + DISCORD_EPOCH_MS);
  appendLog(
    path.join(ctx.globalStorageUri.fsPath, BROWSER_LOG),
    `spawn seen ${Date.now() - created} ms after Discord's timestamp`
  );
}

// ---------- GIFs ----------

const surfNow = (word: string | undefined): SurfSet | undefined => surfSet(ctx.extensionPath, word, gifSync.dir);
const rainNow = (word: string | undefined): RainCat | undefined => rainSet(ctx.extensionPath, word, gifSync.dir);
const sceneNow = (): RainScene | undefined => rainScene(ctx.extensionPath, gifSync.dir);

/**
 * The spawned cat's clips for now (surf, or rain during a rain) aren't downloaded yet: fetch them
 * first, and if the cat is still out when they arrive, the window animates it in at the next loop.
 */
function fetchLateGifs(id: string, word: string | undefined, surf: SurfSet | undefined, rain: RainCat | undefined) {
  if (!word || (raining ? rain : surf)) {
    return;
  }
  void gifSync.ensureCat(raining ? 'rain' : 'surf', word).then((fetched) => {
    if (!fetched || active?.id !== id || active.resolved) {
      return;
    }
    const s = surf ?? surfNow(word);
    const r = rain ?? rainNow(word);
    if (s !== surf || r !== rain) {
      panel.gifs(id, s, r);
    }
  });
}

function countCatch(type: string) {
  const count = ctx.globalState.get<number>('catCount', 0) + 1;
  void ctx.globalState.update('catCount', count);
  panel.setCount(count);
  lastCatch = { at: Date.now(), type };
  bountyCatch(type);
}

function onCaught(text: string, firstAuthor: string | undefined) {
  if (!active || active.resolved || active.late) {
    return;
  }
  const c = parseCatch(text, cfg().get<string>('caughtText', '\\bc[a-z]*ught'));
  const type = c.type ?? active.type ?? 'cat';
  const who = c.who ?? 'Someone';
  if (!active.yoinked) {
    if (isMe(c.who)) {
      bountyCatch(type); // typed "cat" in Discord itself: still counts for the catnip bounties
    }
    resolveTooSlow(`${who} caught the ${type}.`);
    return;
  }
  clearTimeout(active.timer);

  // We clicked Yoink: is the catcher us?
  const displayName = ctx.globalState.get<string>('displayName') ?? '';
  let mine = isMe(c.who) || (!c.who && !!displayName && text.toLowerCase().includes(displayName.toLowerCase()));
  if (!mine && c.who && sameName(firstAuthor, displayName)) {
    // Our "cat" was the first one Cat Bot saw, so the name it printed is our username.
    mine = true;
    void ctx.globalState.update('username', c.who.replace(/\\_/g, '_'));
  }
  if (mine) {
    active.resolved = true;
    countCatch(type);
    panel.result(`${type} Yoinked!`, true);
    scheduleIdle();
    return;
  }

  // Someone else was first. We may still be a late catcher (+1); Cat Bot lists those when its
  // catch window closes.
  const a = active;
  panel.status(`${who} was first... checking late catch`);
  a.late = { who, type, timer: setTimeout(() => finishLate(a, false), LATE_WAIT_MS) };
}

function onLateCatchers(text: string) {
  if (active?.late && !active.resolved) {
    finishLate(active, parseLateCatchers(text).some(isMe));
  }
}

function finishLate(a: ActiveCat, listed: boolean) {
  if (active !== a || !a.late || a.resolved) {
    return;
  }
  clearTimeout(a.late.timer);
  a.resolved = true;
  const { who, type } = a.late;
  if (listed) {
    countCatch(type);
    panel.result(`Late catch! +1 ${type}`, true);
  } else {
    panel.result(`Too slow! ${who} caught the ${type}.`, false);
  }
  scheduleIdle();
}

function resolveTooSlow(text: string) {
  if (!active) {
    return;
  }
  active.resolved = true;
  panel.tooSlow(text);
  scheduleIdle(5000);
}

async function yoink() {
  const a = active;
  if (!a || a.yoinked || a.resolved || !browser) {
    return;
  }
  a.yoinked = true;
  try {
    await browser.sendReply();
  } catch (err: any) {
    a.resolved = true;
    panel.result(`Couldn't send: ${err?.message ?? err}`, false);
    scheduleIdle(5000);
    return;
  }
  // Wait for Cat Bot's confirmation; give up after a while.
  a.timer = setTimeout(() => {
    if (active === a && !a.resolved && !a.late) {
      a.resolved = true;
      panel.result('Sent! No confirmation from Cat Bot, so it was not counted.', false);
      scheduleIdle();
    }
  }, CONFIRM_TIMEOUT_MS);
}

function scheduleIdle(ms = RESET_DELAY_MS) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    active = undefined;
    panel.idle();
  }, ms);
}

function clearTimers() {
  clearTimeout(idleTimer);
  if (active?.timer) {
    clearTimeout(active.timer);
  }
  if (active?.late) {
    clearTimeout(active.late.timer);
  }
}

// ---------- bonus minigame ----------

/** "BONUS FINE CAT!\nAnyone who cought…\n@me @them" -> without the ping line and markdown. */
function cleanBonusText(text: string): string {
  return text
    .split('\n')
    .map((l) => l.replace(/\*\*/g, '').trim())
    .filter((l) => l && !l.startsWith('@') && !l.startsWith('-#')) // the ping line ("@Matt G @bob")
    .join('\n');
}

function onBonus(id: string, text: string, mentionsMe: boolean) {
  const recentCatch = !!lastCatch && Date.now() - lastCatch.at < BONUS_AFTER_CATCH_MS;
  if (!mentionsMe && !recentCatch) {
    return; // only for cats the user caught
  }
  clearBonus();
  bonus = { id, stage: 'offer' };
  panel.terminal({ type: 'offer', text: cleanBonusText(text) });
}

/**
 * Cat Bot's answer to a submission. A loss is ephemeral, so ours. A win is public and doesn't ping
 * the winner, so it is ours if it names us; until we have learned our name, the first win after we
 * submitted is taken to be ours.
 */
async function onMinigameResult(e: Extract<DiscordEvent, { kind: 'minigameResult' }>) {
  if (!bonus || bonus.stage === 'offer') {
    return;
  }
  let learned: string | undefined;
  if (e.win && !e.mentionsMe && !e.mentions?.some(isMe)) {
    const nameKnown = !!(ctx.globalState.get<string>('username') || ctx.globalState.get<string>('displayName'));
    if (nameKnown || bonus.stage !== 'submitted') {
      return; // somebody else's: keep waiting for ours
    }
    learned = e.mentions?.[0];
  }
  clearBonus();
  panel.terminal({ type: 'result', text: e.text, win: e.win });
  if (learned) {
    await ctx.globalState.update('displayName', learned);
  }
}

function clearBonus() {
  if (bonus?.timer) {
    clearTimeout(bonus.timer);
  }
  bonus = undefined;
}

/** After Go/submit, Cat Bot should answer with a message; don't wait forever. */
function waitForResult(b: Bonus) {
  clearTimeout(b.timer);
  b.timer = setTimeout(() => {
    if (bonus === b) {
      clearBonus();
      panel.terminal({ type: 'result', text: 'No reply from Cat Bot.', win: false });
    }
  }, RESULT_WAIT_MS);
}

async function onTerminalMessage(m: { type: string; answer?: unknown }) {
  const b = bonus;
  switch (m.type) {
    case 'mgGo': {
      if (!b || b.stage !== 'offer') {
        panel.terminal({ type: 'result', text: 'That minigame is gone.', win: false });
        return;
      }
      b.stage = 'question';
      if (b.test) {
        panel.terminal({ type: 'question', form: b.test.form });
        return;
      }
      if (!browser) {
        clearBonus();
        panel.terminal({ type: 'result', text: 'Not connected to Discord.', win: false });
        return;
      }
      try {
        const form = await browser.pressBonusGo(b.id);
        if (bonus !== b) {
          return;
        }
        if (form) {
          panel.terminal({ type: 'question', form });
        } else {
          b.stage = 'submitted'; // Cat Bot replied with a message instead of a question
          waitForResult(b);
        }
      } catch (err: any) {
        if (bonus === b) {
          clearBonus();
          panel.terminal({ type: 'result', text: `ERROR: ${err?.message ?? err}`, win: false });
        }
      }
      return;
    }
    case 'mgAnswer': {
      if (!b || b.stage !== 'question') {
        return;
      }
      const answer = String(m.answer ?? '');
      if (b.test) {
        b.stage = 'submitted';
        panel.terminal({ type: 'submitted' });
        const result = testResultText(b.test, answer);
        setTimeout(() => {
          if (bonus === b) {
            clearBonus();
            panel.terminal({ type: 'result', ...result });
          }
        }, 900);
        return;
      }
      if (!browser) {
        return;
      }
      try {
        await browser.submitMinigame(answer);
        if (bonus === b) {
          b.stage = 'submitted';
          panel.terminal({ type: 'submitted' });
          waitForResult(b);
        }
      } catch (err: any) {
        if (bonus === b) {
          panel.terminal({ type: 'error', text: String(err?.message ?? err) }); // still answerable
        }
      }
      return;
    }
    case 'mgClose': {
      if (b && b.stage === 'question' && !b.test) {
        void browser?.cancelModal(); // don't leave the modal covering Discord's message box
      }
      clearBonus();
      return;
    }
  }
}

/** Runs the terminal popup with made-up questions, no Discord involved. */
function testTerminal() {
  const round = TEST_ROUNDS[testRound++ % TEST_ROUNDS.length];
  clearBonus();
  bonus = { id: 'test', stage: 'offer', test: round };
  panel.terminal({
    type: 'offer',
    text: `BONUS ${round.form.title.toUpperCase()} CAT! (test)\nAnyone who cought this cat can play a minigame and potentially get +3 more!`,
    test: true,
  } as TerminalMessage);
}

/**
 * Plays a short made-up cat rain in the window (no Discord involved): the storm starts, a few
 * random cats come and go, and the storm clears. Real Discord events cancel it.
 */
function testRain() {
  const scene = sceneNow();
  if (!scene) {
    gifSync.boostRain();
    void gifSync.ensure(sceneFiles());
    void vscode.window.showInformationMessage('Cat Yoink: the cat rain GIFs are still downloading; try again in a moment.');
    return;
  }
  if (raining || active) {
    void vscode.window.showInformationMessage('Cat Yoink: a real cat is out or a real rain is on; try again later.');
    return;
  }
  const names = [...rainCats(ctx.extensionPath, gifSync.dir).keys()].filter((w) => rainNow(w));
  if (!names.length) {
    gifSync.boostRain();
    void vscode.window.showInformationMessage('Cat Yoink: the rain cat GIFs are still downloading; try again in a moment.');
    return;
  }
  stopTestRain?.();
  const timers: NodeJS.Timeout[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  stopTestRain = () => {
    timers.forEach(clearTimeout);
    stopTestRain = undefined;
    panel.rain(undefined); // a real rain can't have started: it cancels the test first
    if (!active) {
      panel.idle(); // the test cat goes away; a real one is about to replace it otherwise
    }
  };

  const pick = () => names[Math.floor(Math.random() * names.length)];
  // Every clip is 2.5 s, so a cat needs ~9 s out to be seen looping between its enter and exit.
  // After each catch, the next cat comes 1.5 s later (a cat waiting as the exit ends walks straight
  // in), except once: a 7 s gap that leaves the empty storm on screen. That second cat is caught by
  // someone else, so its "Too slow!" stays readable over the storm.
  const gaps = [1_500, 7_000, 1_500];
  const stamp = Date.now();
  panel.rain(scene);
  let t = 1_000; // the first cat is waiting by the end of the rain start transition
  gaps.forEach((gap, i) => {
    const word = pick();
    const name = word.charAt(0).toUpperCase() + word.slice(1);
    later(t, () =>
      panel.spawn(`test-rain-${stamp}-${i}`, spawnTitle(`${name} cat`), surfNow(word), rainNow(word))
    );
    t += 9_000;
    later(t, () =>
      i === 1
        ? panel.tooSlow(`Someone caught the ${name} cat. (test)`)
        : panel.result(`${name} cat Yoinked! (test)`, true)
    );
    t += gap;
  });
  later(t, () => {
    panel.rain(undefined);
    panel.idle();
    stopTestRain = undefined;
  });
}

// ---------- catnip: the mafia folder (member, bounties, perks) ----------
//
// The paw (top-left of the cat window) shows the stored quest on the folder without asking
// Discord. With no quest running it runs /catnip and shows Cat Bot's menu on the member sheet;
// Begin Bounties there starts a quest, which is stored and from then on tracked from the user's
// catches (src/catnip.ts mirrors Cat Bot's rules). The perks are kept from the last time Cat Bot
// showed them; the perks sheet only asks again when there are none or the user refreshes.

const storedQuest = (): Quest | undefined => ctx.globalState.get<Quest>(QUEST_KEY);
const saveQuest = (q: Quest | undefined): Thenable<void> => ctx.globalState.update(QUEST_KEY, q);
const storedPerks = (): PerksData | null => ctx.globalState.get<PerksData>(PERKS_KEY) ?? null;
const storedMenu = (): { page: MenuPage; at: number } | undefined => ctx.globalState.get(MENU_KEY);
const saveMenu = (page: MenuPage | undefined): Thenable<void> =>
  ctx.globalState.update(MENU_KEY, page && { page, at: Date.now() });

function onCatnipMessage(m: CatnipPageMessage) {
  switch (m.type) {
    case 'catnipOpen':
      return catnipOpen(m.refresh === true);
    case 'catnipPayUp':
      if (catnipTest) {
        // Test screens never reach Discord: Pay Up as Cat Bot answers it (the perk pick of the
        // new level), with the scene data kept as the real flow keeps it.
        const q = testQuest;
        catnipPaidFrom = {
          name: lastMafia?.tab.name ?? q?.character,
          image: lastMafia?.tab.image ?? q?.image,
          quote: lastMafia?.tab.quote,
          level: q?.level ?? lastMafia?.cover.level,
          rank: q?.rank ?? lastMafia?.cover.rank,
          cost: q?.cost,
          at: Date.now(),
        };
        testQuest = undefined;
        return showFolder(menuPage('test-page', TEST_PERK_CHOICE_VIEW, 'perkChoice', lastMafia));
      }
      return runCatnip('payUp');
    case 'catnipPerks':
      return catnipPerks(m.refresh === true);
    case 'catnipButton':
      return catnipButton(m.id ?? '', m.index ?? -1, m.label ?? '');
    case 'catnipClose':
      catnipScreen = 'none';
      clearTimeout(catnipTimer);
      return;
  }
}

/**
 * The paw: the running quest's board, or Cat Bot's menu when none is running. The menu is the kept
 * one if it is under a day old; /catnip is only run when there is none, it is older, or `refresh`.
 */
async function catnipOpen(refresh = false) {
  catnipTest = false;
  testQuest = undefined;
  catnipMode = 'open';
  pendingButton = undefined;
  panel.catnipPerks(storedPerks()); // the user's own (a Test Catnip screen may have shown others)
  const q = storedQuest();
  if (isActive(q, Date.now())) {
    showBoard(q);
    return;
  }
  if (q) {
    await saveQuest(undefined); // its time ran out
    await saveMenu(undefined); // and the level-down changes the menu
  }
  const menu = refresh ? undefined : storedMenu();
  if (menu && Date.now() - menu.at < MENU_MAX_AGE_MS) {
    lastMafia = menu.page;
    showFolder(menu.page); // no round trip to Discord
    return;
  }
  await runCatnip('open');
}

/**
 * The perks sheet: the kept perks, or (none kept, or `refresh`) Cat Bot's: its View Perks button,
 * pressed as it is if the menu was seen just now, else on a fresh /catnip (onCatnipView).
 */
async function catnipPerks(refresh: boolean) {
  if (catnipTest) {
    if (refresh) {
      testPerks = testPerks ?? perksData(TEST_PERKS_VIEW, Date.now());
      testPerks = { ...testPerks, savedAt: Date.now() };
    }
    panel.catnipPerks(testPerks);
    return;
  }
  const kept = storedPerks();
  if (kept && !refresh) {
    panel.catnipPerks(kept);
    return;
  }
  if (refresh) {
    await runCatnip('refresh'); // everything afresh: the menu, the quest, then the perks
    return;
  }
  const b = perksButton;
  if (b && Date.now() - b.at < PERKS_BUTTON_MS && browser) {
    catnipMode = 'perks';
    catnipLoading();
    try {
      await browser.pressCatnipButton(b.id, b.index, b.label);
    } catch (err: any) {
      catnipError(String(err?.message ?? err));
    }
    return;
  }
  await runCatnip('perks');
}

async function runCatnip(mode: typeof catnipMode) {
  catnipMode = mode;
  catnipBegunAt = undefined;
  catnipBegunFrom = undefined;
  if (!browser) {
    catnipError('Not connected to Discord.');
    return;
  }
  catnipLoading();
  try {
    await browser.runCatnip();
  } catch (err: any) {
    catnipError(String(err?.message ?? err));
  }
}

/** A folder button: presses Cat Bot's button; the answer comes back as a catnipView. */
async function catnipButton(id: string, index: number, label: string) {
  // A perk choice's Select: the picked perk joins the kept perks at once (Cat Bot's own list
  // corrects it afterwards, in onCatnipView).
  const card = perkChoice?.id === id ? perkChoice.cards?.find((c) => c.button?.index === index) : undefined;
  if (id.startsWith('test-')) {
    if (card) {
      testPerks = addPerk(testPerks, perkFromChoice(card), Date.now());
      panel.catnipPerks(testPerks);
      showFolder(lastMafia ?? menuPage('test-menu', TEST_BEGIN_VIEW, 'mafia'));
      return;
    }
    showFolder(
      menuPage(
        'test-note',
        { ...TEST_NOTE_VIEW, blocks: [{ text: `(test) This would press Cat Bot's "${label}".`, kind: 'text', emojis: [], section: -1 }] },
        'note',
        lastMafia
      )
    );
    return;
  }
  if (!browser) {
    catnipError('Not connected to Discord.');
    return;
  }
  if (/^begin\b/i.test(label)) {
    catnipMode = 'begin';
    catnipBegunAt = Date.now();
    catnipBegunFrom = lastMafia?.tab;
  }
  if (card) {
    perksBeforePick = { data: storedPerks() };
    keepPerks(addPerk(perksBeforePick.data, perkFromChoice(card), Date.now()));
    catnipMode = 'picked';
  }
  catnipLoading();
  try {
    await browser.pressCatnipButton(id, index, label);
  } catch (err: any) {
    if (card) {
      undoPerkPick(); // the press never got there: Cat Bot never gave the perk
    }
    if (id === lastMafia?.id && catnipScreen === 'loading') {
      // The kept Mafia menu's message is gone (Discord reloaded, or its buttons timed out): ask
      // Cat Bot for a fresh one and press the same button there (onCatnipView).
      pendingButton = label; // before asking: the reply may beat the await
      await runCatnip(/^begin\b/i.test(label) ? 'begin' : 'open');
      return;
    }
    catnipError(String(err?.message ?? err));
  }
}

/** Keeps `data` as the user's perks and shows it on the perks sheet. */
function keepPerks(data: PerksData | null) {
  void ctx.globalState.update(PERKS_KEY, data ?? undefined);
  panel.catnipPerks(data);
}

/** The perk pick didn't take: the perks go back to what they were. */
function undoPerkPick() {
  if (perksBeforePick) {
    keepPerks(perksBeforePick.data);
    perksBeforePick = undefined;
  }
  if (catnipMode === 'picked') {
    catnipMode = 'open';
  }
}

function onCatnipView(id: string, view: CatnipView) {
  if (catnipMode === 'picked') {
    // Cat Bot's answer to a perk's Select. A mafia menu is the usual one: it is refreshed into the
    // folder, and View Perks gives the exact perks. Another choice or select menu means the pick
    // didn't happen yet (a perk to replace): the perks go back. Anything else ("You got ..."):
    // everything is asked for afresh.
    const next = classify(view);
    if (next === 'select' || next === 'perkChoice') {
      undoPerkPick();
    } else {
      perksBeforePick = undefined; // the pick took
      if (next === 'mafia') {
        catnipMode = 'refresh';
      } else if (next === 'perks') {
        catnipMode = 'open';
      } else {
        catnipMode = 'open';
        void runCatnip('refresh');
        return;
      }
    }
  }
  if (catnipMode === 'paid') {
    // Cat Bot's answer to Pay Up!: the quest is over unless it says the cats weren't there.
    // TODO pay-up cutscene: play catnipPaidFrom here before showing the answer.
    catnipMode = 'open';
    const text = view.blocks.map((b) => b.text).join(' ');
    if (!/not enough cats|don't have enough/i.test(text)) {
      void saveQuest(undefined); // the paw must not bring the old board back
    }
    void saveMenu(undefined); // the menu from before the pay-up is out of date
  }
  const kind = classify(view);
  if (kind === 'perks') {
    // Kept whoever asked (the perks sheet, or the user in Discord); only the perks sheet shows it.
    const data = perksData(view, Date.now());
    void ctx.globalState.update(PERKS_KEY, data);
    panel.catnipPerks(data);
    if (catnipMode === 'perks' || catnipMode === 'refresh') {
      catnipDone();
    }
    return;
  }
  if (kind === 'mafia') {
    const pb = view.buttons.find((b) => !b.disabled && isViewPerks(b.label));
    perksButton = pb ? { id, index: pb.index, label: pb.label, at: Date.now() } : undefined;
    lastMafia = menuPage(id, view, kind, lastMafia);
    if (pendingButton) {
      // A button pressed on a kept menu that had expired: pressed on this fresh one instead.
      const want = pendingButton.trim();
      pendingButton = undefined;
      const b = view.buttons.find((x) => !x.disabled && x.label.trim() === want);
      if (b && browser) {
        if (/^begin\b/i.test(want)) {
          catnipBegunAt = Date.now();
          catnipBegunFrom = lastMafia.tab;
        }
        catnipLoading();
        browser.pressCatnipButton(id, b.index, b.label).catch((err: any) => catnipError(String(err?.message ?? err)));
        return;
      }
      // not on the fresh menu (its state moved on): the fresh menu is shown below
    }
    if (catnipMode === 'perks') {
      // The perks sheet's fetch: on to View Perks; the quest and member sheet stay as they are.
      if (!pb || !browser) {
        catnipError("Cat Bot's menu has no View Perks button.");
        return;
      }
      catnipLoading();
      browser.pressCatnipButton(id, pb.index, pb.label).catch((err: any) => catnipError(String(err?.message ?? err)));
      return;
    }
    const q = questFromView(view, Date.now(), catnipBegunAt, storedQuest());
    if (catnipMode === 'payUp') {
      // PAY UP: Cat Bot's own Pay Up! is pressed for the user, after keeping what the pay-up
      // cutscene will need.
      const pay = view.buttons.find((b) => isPayUp(b.label));
      if (pay && !pay.disabled && browser) {
        catnipPaidFrom = {
          name: lastMafia.tab.name,
          image: lastMafia.tab.image,
          quote: lastMafia.tab.quote,
          level: lastMafia.cover.level,
          rank: lastMafia.cover.rank,
          cost: q?.cost ?? parseCost(view) ?? storedQuest()?.cost,
          at: Date.now(),
        };
        catnipMode = 'paid';
        catnipLoading();
        browser.pressCatnipButton(id, pay.index, pay.label).catch((err: any) => catnipError(String(err?.message ?? err)));
        return;
      }
      // Pay Up! is greyed out: Cat Bot says a bounty is still open, whatever we counted. Its
      // ticks win, and the board comes back without the lit tab.
      catnipMode = 'open';
      if (q) {
        void saveQuest(q);
        void saveMenu(undefined);
        if (catnipScreen !== 'none') {
          showBoard(q, lastMafia);
        }
        return;
      }
      // no bounties in the view: handled like any menu below
    }
    if (catnipMode === 'refresh') {
      // REFRESH: the quest and member sheet are brought up to date where they are, then the perks.
      // The quest is kept even when every bounty is done, so PAY UP shows as ready.
      if (!q) {
        if (storedQuest()) {
          void saveQuest(undefined);
        }
        void saveMenu(lastMafia);
      } else {
        void saveQuest(q);
        void saveMenu(undefined);
      }
      if (catnipScreen === 'none') {
        catnipMode = 'open'; // closed meanwhile
        return;
      }
      const active = storedQuest();
      panel.catnip({ type: 'refresh', page: lastMafia, board: isActive(active, Date.now()) ? boardData(active) : undefined });
      if (!pb || !browser) {
        catnipError("Cat Bot's menu has no View Perks button.");
        return;
      }
      catnipLoading();
      browser.pressCatnipButton(id, pb.index, pb.label).catch((err: any) => catnipError(String(err?.message ?? err)));
      return;
    }
    if (!q) {
      if (storedQuest()) {
        void saveQuest(undefined); // no bounties: that quest is over (paid up or levelled down)
      }
      void saveMenu(lastMafia); // kept: the paw shows it for a day without asking Cat Bot
    } else if ((catnipMode === 'open' || catnipMode === 'begin') && !allDone(q)) {
      void saveQuest(q);
      void saveMenu(undefined); // a menu from before the quest no longer matches
      const begun = catnipMode === 'begin';
      catnipMode = 'open';
      if (catnipScreen !== 'none') {
        if (begun && browser) {
          void showBoardAfterCutscene(q, lastMafia, catnipBegunFrom);
        } else {
          showBoard(q, lastMafia); // the flap gets the mafia page as it is now the quest is on
        }
      }
      return;
    }
    if (catnipScreen !== 'none') {
      showFolder(lastMafia);
    }
    return;
  }
  if (catnipScreen === 'none' || catnipScreen === 'board') {
    return; // closed, or a note ("Bounties started!") arriving after the board came up
  }
  if (kind === 'note' && catnipMode === 'begin' && /bounties started/i.test(view.blocks.map((b) => b.text).join(' '))) {
    return; // the Begin Anyway prompt saying it worked; the board follows
  }
  showFolder(menuPage(id, view, kind, lastMafia));
}

/** The user caught a cat of `type` ("Gremlin cat"): progress on the stored quest. */
function bountyCatch(type: string) {
  const q = storedQuest();
  if (!isActive(q, Date.now()) || !addCatch(q, type)) {
    return;
  }
  void saveQuest(q);
  if (!catnipTest) {
    panel.catnipUpdate(boardData(q));
  }
}

/** Cat Bot's "✅ Catch 4 Gremlin cats" ping: that bounty is done, whatever we counted. */
function onBountyDone(title: string) {
  const q = storedQuest();
  if (!isActive(q, Date.now()) || !markDone(q, title)) {
    return;
  }
  void saveQuest(q);
  if (!catnipTest) {
    panel.catnipUpdate(boardData(q));
  }
}

function showBoard(q: Quest, page?: MenuPage, cutscene?: CatnipCutscene) {
  clearTimeout(catnipTimer);
  catnipScreen = 'board';
  panel.catnip({ type: 'board', board: boardData(q), page, cutscene });
}

/**
 * The cutscene of quest `q`'s character, or undefined (no clips for them, or they didn't download
 * in time). `from`: the begin screen's character, for the quote when the new page has none.
 */
async function cutsceneFor(q: Quest, page?: MenuPage, from?: MenuPage['tab']): Promise<CatnipCutscene | undefined> {
  const key = mafiaKey(q.image ?? page?.tab.image ?? from?.image, q.character ?? page?.tab.name ?? from?.name);
  if (!key) {
    return undefined;
  }
  let timer: NodeJS.Timeout | undefined;
  const wait = new Promise<void>((resolve) => (timer = setTimeout(resolve, CUTSCENE_WAIT_MS)));
  await Promise.race([gifSync.ensure(mafiaFiles(key)), wait]);
  clearTimeout(timer);
  const scene = mafiaScene(gifSync.dir, key);
  if (!scene) {
    return undefined;
  }
  return {
    scene,
    name: q.character ?? page?.tab.name ?? from?.name,
    line: page?.tab.quote ?? from?.quote,
  };
}

/**
 * Bounties just began: the board comes up behind the character's cutscene. The clips are fetched
 * first if they aren't cached yet; if they can't be had, the board shows as it always did.
 */
async function showBoardAfterCutscene(q: Quest, page?: MenuPage, from?: MenuPage['tab']) {
  clearTimeout(catnipTimer); // Cat Bot has answered
  catnipScreen = 'loading'; // still waiting: a close or another screen in the meantime wins
  let cutscene: CatnipCutscene | undefined;
  try {
    cutscene = await cutsceneFor(q, page, from);
  } catch {
    cutscene = undefined;
  }
  if (catnipScreen !== 'loading') {
    return; // the folder was closed (or another screen came up) while the clips downloaded
  }
  showBoard(q, page, cutscene);
}

function showFolder(page: MenuPage) {
  clearTimeout(catnipTimer);
  catnipScreen = 'folder';
  perkChoice = page.kind === 'perkChoice' ? page : undefined;
  const q = catnipTest ? testQuest : storedQuest();
  panel.catnip({ type: 'menu', page, board: isActive(q, Date.now()) ? boardData(q) : undefined });
}

/** The perks sheet's fetch is on: its wait and errors show there, not on the member sheet. */
const perksSheet = (): { sheet?: 'perks' } =>
  catnipMode === 'perks' || catnipMode === 'refresh' ? { sheet: 'perks' } : {};

/**
 * The member sheet as it was before the perks sheet's fetch: the board (a quest is on, so notes
 * stay off it) or Cat Bot's menu.
 */
function catnipDone() {
  clearTimeout(catnipTimer);
  catnipMode = 'open';
  if (catnipScreen !== 'none') {
    catnipScreen = isActive(storedQuest(), Date.now()) ? 'board' : 'folder';
  }
}

/** Waiting for Cat Bot; gives up after CATNIP_REPLY_MS. */
function catnipLoading() {
  catnipScreen = 'loading';
  panel.catnip({ type: 'loading', ...perksSheet() });
  clearTimeout(catnipTimer);
  catnipTimer = setTimeout(() => {
    if (catnipScreen === 'loading') {
      catnipError('No reply from Cat Bot.');
    }
  }, CATNIP_REPLY_MS);
}

function catnipError(text: string) {
  if (catnipMode === 'picked') {
    // No answer to the pick (it may still have gone through): the perks stay as they are.
    catnipMode = 'open';
    perksBeforePick = undefined;
  }
  const where = perksSheet();
  clearTimeout(catnipTimer);
  catnipScreen = 'folder'; // a note-like screen: a late answer may still replace it
  if (where.sheet) {
    catnipDone();
  }
  panel.catnip({ type: 'error', text, ...where });
}

/** Shows the catnip screens with made-up data (no Discord; nothing is stored). */
async function testCatnip() {
  type Item = vscode.QuickPickItem & { run: () => void };
  const board = (done: boolean) => () => {
    testQuest = makeTestQuest(Date.now(), done);
    showBoard(testQuest);
  };
  const folder = (view: CatnipView, kind: Parameters<typeof menuPage>[2]) => () => {
    testQuest = undefined; // no quest on: the bounty sheet says NO BOUNTIES
    lastMafia = menuPage('test-menu', TEST_BEGIN_VIEW, 'mafia');
    showFolder(kind === 'mafia' ? lastMafia : menuPage('test-page', view, kind, lastMafia));
  };
  // Begin Bounties as Cat Bot answers it: Jeremy's cutscene, then the board.
  const cutscene = () => {
    lastMafia = menuPage('test-menu', TEST_BEGIN_VIEW, 'mafia');
    testQuest = {
      ...makeTestQuest(Date.now()),
      level: 4,
      rank: 'Capo',
      character: TEST_BEGIN_VIEW.character,
      image: TEST_BEGIN_VIEW.image,
    };
    void showBoardAfterCutscene(testQuest, lastMafia, lastMafia.tab);
  };
  const perks = (view: CatnipView) => () => {
    testQuest = makeTestQuest(Date.now());
    testPerks = perksData(view, Date.now() - 12 * 60_000);
    showBoard(testQuest);
    showPerks = true;
  };
  let showPerks = false;
  const items: Item[] = [
    { label: 'Bounty board', detail: 'Level 10: progress, a finished (ticked) bounty, a bonus bounty; swipe for the member and perks', run: board(false) },
    { label: 'Bounty board: all done', detail: 'Every main bounty finished, and PAY UP', run: board(true) },
    { label: 'Begin screen', detail: "The member sheet for Cat Bot's begin screen (Capo, Jeremy)", run: folder(TEST_BEGIN_VIEW, 'mafia') },
    { label: 'Begin cutscene', detail: "Jeremy's cutscene (light on, idle and his line, folder up), then the bounty board", run: cutscene },
    { label: 'Your perks', detail: 'The perks sheet: stacked rarities and pack perks', run: perks(TEST_PERKS_VIEW) },
    { label: 'Your perks: none', run: perks(TEST_NO_PERKS_VIEW) },
    { label: 'Perk choice', detail: 'Three perks, each with SELECT', run: folder(TEST_PERK_CHOICE_VIEW, 'perkChoice') },
    { label: 'Note', detail: "One of Cat Bot's short replies", run: folder(TEST_NOTE_VIEW, 'note') },
  ];
  const pick = await vscode.window.showQuickPick(items, { title: 'Cat Yoink: Test Catnip' });
  if (pick) {
    catnipTest = true;
    catnipMode = 'open';
    clearTimeout(catnipTimer);
    testPerks = perksData(TEST_PERKS_VIEW, Date.now() - 12 * 60_000); // the perks items replace it
    pick.run();
    panel.catnipPerks(testPerks, showPerks); // the test's perks, not the user's, on the perks sheet
  }
}
