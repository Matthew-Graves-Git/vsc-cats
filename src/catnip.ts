/**
 * Cat Bot's /catnip (Cat Mafia), as far as the cat window needs it: what a scraped catnip message
 * says (CatnipView, from src/discordBrowser.ts), the quest the extension keeps tracking on its own
 * (Quest), and what the page draws (BoardData for the bounty list, MenuPage for the mafia folder).
 *
 * The rules mirror Cat Bot's own (milenakos/cat-bot main.py): `_bounty_matches` for progress, the
 * `cattypes` order for "or rarer", and `gen_main` / `view_perks` / `perk_screen` for the messages.
 * No vscode import: test-window.js loads this file too.
 */

/** Cat Bot's cat types, rarest last (dicts.json `type_dict`). "or rarer" compares positions in it. */
export const CAT_TYPES = [
  'Fine', 'Nice', 'Good', 'Rare', 'Wild', 'Gremlin', 'Epic', 'Sus', 'Brave', 'Rickroll', 'Reverse',
  'Superior', 'Trash', 'Legendary', 'Mythic', '8bit', 'Corrupt', 'Professor', 'Divine', 'Real',
  'Ultimate', 'eGirl',
];

/** The cat types' pictures on catbot.wiki/cat-types: Discord emoji, by id. */
const CAT_ICONS: Record<string, string> = {
  Fine: '1253369190312706208',
  Nice: '1253369188043587594',
  Good: '1253369185422282863',
  Rare: '1253369888869974036',
  Wild: '1253369172847755284',
  Gremlin: '1253369170121199677',
  Epic: '1253369167881441338',
  Sus: '1253369181018263714',
  Brave: '1253369177411026964',
  Rickroll: '1253369165348081844',
  Reverse: '1253369161766277250',
  Superior: '1253369159228719135',
  Trash: '1253369886550524055',
  Legendary: '1253369884189003826',
  Mythic: '1253369163196661862',
  '8bit': '1253369157525966909',
  Corrupt: '1253369155835396136',
  Professor: '1253369153373343788',
  Divine: '1253369151083249664',
  Real: '1253369148529049735',
  Ultimate: '1253369146624966718',
  eGirl: '1253369144636870796',
};

/** The wiki's picture of a cat type (a CAT_TYPES spelling), or undefined. */
const catIcon = (type: string): string | undefined =>
  CAT_ICONS[type] ? `https://cdn.discordapp.com/emojis/${CAT_ICONS[type]}.png?raw=true` : undefined;

/** Cat Bot's perk rarities, in order (their emoji are :common: ... :legendary:). */
export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/** Where Cat Bot's pictures live when the message didn't show us (its thumbnails come from here). */
const ASSETS = 'https://raw.githubusercontent.com/milenakos/cat-bot/main/assets/images/';

// ---------- the scrape (filled in by catnipScrape in src/discordBrowser.ts) ----------

export type BlockKind = 'title' | 'quote' | 'press-begin' | 'level-bar' | 'bounties' | 'text';

export interface CatnipBlock {
  /** The block's text; emoji are written as their names (":uncommon:", "✅"). */
  text: string;
  kind: BlockKind;
  /** A heading (# or ##). */
  heading?: boolean;
  /** The block's underlined text: a perk's name in "Your Perks". */
  name?: string;
  /** The block's emoji names, in order. */
  emojis: string[];
  /** Which Components V2 section it is in (perk choices pair text and Select this way), or -1. */
  section: number;
}

export interface CatnipButtonInfo {
  /** Position among the message's buttons (labels repeat: the perk screen has three "Select"). */
  index: number;
  label: string;
  disabled: boolean;
  section: number;
}

export interface ScrapedBounty {
  text: string;
  done: boolean;
  bonus: boolean;
}

/** One catnip message from Cat Bot as the observer saw it. */
export interface CatnipView {
  title: string;
  /** From "Mafia - Capo (Level 4)". */
  level?: number;
  rank?: string;
  /** The level's character (from "**Jeremy**: *quote*") and its picture. */
  character?: string;
  quote?: string;
  image?: string;
  blocks: CatnipBlock[];
  bounties: ScrapedBounty[];
  /** "Levels down <t:...:R> (3h total)". `at`: the exact time, when Discord's page gave it away. */
  timer?: { at?: number; text?: string; totalHours?: number };
  buttons: CatnipButtonInfo[];
  /** A select menu (the perk reroll's "Select a perk to replace"), which the window can't drive. */
  hasSelect: boolean;
}

export type ViewKind = 'mafia' | 'perks' | 'perkChoice' | 'select' | 'note';

export function classify(view: CatnipView): ViewKind {
  if (view.level !== undefined) {
    return 'mafia';
  }
  if (/^\s*your perks\s*$/i.test(view.title)) {
    return 'perks';
  }
  if (view.hasSelect) {
    return 'select';
  }
  if (/select one of these perks/i.test(view.title)) {
    return 'perkChoice';
  }
  return 'note';
}

// ---------- the quest ----------

export interface Bounty {
  /** "Catch X cats" / "Catch X Gremlin cats" / "Catch X Superior or rarer cats". */
  kind: 'any' | 'type' | 'rarer';
  type?: string;
  total: number;
  done: number;
  /** The optional reroll bounty (levels 7+). */
  bonus: boolean;
}

export interface Quest {
  level: number;
  rank: string;
  character?: string;
  /** The character's picture (Cat Bot's mafia/<Name>.png). */
  image?: string;
  /** When Cat Bot levels the user down (ms since the epoch). */
  endsAt: number;
  bounties: Bounty[];
  /** What Pay Up takes ("**Pay Up!** 3 Rickroll"), when Cat Bot's message showed it. */
  cost?: { type: string; amount: number };
}

/** Emoji names (":gremlincat_p:") and pictographs, which the pixel font can't draw anyway. */
const stripEmoji = (s: string): string =>
  s
    .replace(/:[\w~-]+:/g, ' ')
    .replace(/\p{Extended_Pictographic}|️|‍/gu, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();

/** "8bit" for "8-bit"; the CAT_TYPES spelling of a type name, or undefined. */
export function catType(name: string | undefined): string | undefined {
  const key = (name ?? '').replace(/\s*\bcats?$/i, '').replace(/[^0-9a-z]/gi, '').toLowerCase();
  return CAT_TYPES.find((t) => t.toLowerCase() === key);
}

/**
 * One bounty line ("✅ Catch 0 more :superiorcat_p: Superior or rarer cats"). Cat Bot shows the
 * total while nothing is caught and "N more" after that; a quest first seen mid-way only knows
 * what is left, so it counts from there.
 */
export function parseBounty(text: string, done: boolean, bonus = false): Bounty | undefined {
  return readBounty(text, done, bonus)?.bounty;
}

/** parseBounty, and whether the number was what is left ("Catch 3 more ..."), not the total. */
function readBounty(text: string, done: boolean, bonus: boolean): { bounty: Bounty; more: boolean } | undefined {
  const m = /Catch\s+(\d+)\s+(more\s+)?(?:(.+?)\s+)?(or rarer\s+)?cats?\b/i.exec(stripEmoji(text));
  if (!m) {
    return undefined;
  }
  const n = Number(m[1]);
  const type = m[3]?.trim();
  const b: Bounty = {
    kind: type ? (m[4] ? 'rarer' : 'type') : 'any',
    type: type || undefined,
    total: Math.max(n, 1),
    done: 0,
    bonus,
  };
  if (done) {
    b.done = b.total;
  }
  return { bounty: b, more: !!m[2] };
}

const sameBounty = (a: Bounty, b: Bounty): boolean =>
  a.kind === b.kind && a.bonus === b.bonus && (a.type ?? '').toLowerCase() === (b.type ?? '').toLowerCase();

/**
 * Cat Bot's bounty lines against the quest as we last knew it (`prev`, same level): "N more" is what
 * is left, so the total stays the one first seen and done is total - N.
 */
function mergeBounties(read: { bounty: Bounty; more: boolean }[], prev?: Quest, level?: number): Bounty[] {
  const pool = prev && prev.level === level ? [...prev.bounties] : [];
  return read.map(({ bounty: b, more }) => {
    const i = pool.findIndex((p) => sameBounty(p, b));
    const p = i >= 0 ? pool.splice(i, 1)[0] : undefined;
    if (!p) {
      return b;
    }
    if (b.done >= b.total) {
      return { ...b, total: p.total, done: p.total }; // ✅
    }
    if (more) {
      const total = Math.max(p.total, b.total);
      return { ...b, total, done: total - b.total };
    }
    return b; // "Catch N": nothing caught yet
  });
}

/** "**Pay Up!** 3 :rickrollcat: Rickroll after completing your bounties" -> 3 Rickroll. */
export function parseCost(view: CatnipView): Quest['cost'] {
  const text = view.blocks.map((b) => b.text).join('\n');
  const m = /Pay Up!?\**\s*([\d,]+)\s+(?::[\w~-]+:\s*)*([0-9A-Za-z-]+)/i.exec(text);
  if (!m) {
    return undefined;
  }
  const amount = Number(m[1].replace(/,/g, ''));
  return amount > 0 ? { type: catType(m[2]) ?? m[2], amount } : undefined;
}

/** Discord's relative time ("in 22 minutes", "in an hour", "in a few seconds") -> ms from now. */
export function parseRelative(text: string | undefined): number | undefined {
  const m = /\bin\s+(a few|an?|\d+)\s+(second|minute|hour|day|month)s?\b/i.exec(text ?? '');
  if (!m) {
    return undefined;
  }
  const n = /^a few$/i.test(m[1]) ? 5 : /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
  const unit = { second: 1e3, minute: 60e3, hour: 3600e3, day: 86400e3, month: 30 * 86400e3 }[m[2].toLowerCase() as 'second'];
  return n * unit;
}

/**
 * The quest in an active Mafia view, or undefined (no bounties: the begin screen). `begunAt`: when
 * the user pressed Begin Bounties, which with "(3h total)" pins the end down better than "in 3 hours".
 * `prev`: the stored quest, whose totals are kept when Cat Bot only says how many are left.
 */
export function questFromView(view: CatnipView, now: number, begunAt?: number, prev?: Quest): Quest | undefined {
  const read = view.bounties
    .map((b) => readBounty(b.text, b.done, b.bonus))
    .filter((b): b is { bounty: Bounty; more: boolean } => !!b);
  const bounties = mergeBounties(read, prev, view.level);
  if (!bounties.length || view.level === undefined) {
    return undefined;
  }
  const t = view.timer;
  const hours = t?.totalHours;
  let endsAt = t?.at;
  if (!endsAt && begunAt && hours && now - begunAt < 60_000) {
    endsAt = begunAt + hours * 3600e3;
  }
  if (!endsAt) {
    const rel = parseRelative(t?.text);
    endsAt = now + (rel ?? (hours ? hours * 3600e3 : 3600e3));
  }
  return {
    level: view.level,
    rank: view.rank ?? '',
    character: view.character,
    image: view.image,
    endsAt,
    bounties,
    cost: parseCost(view) ?? (prev && prev.level === view.level ? prev.cost : undefined),
  };
}

export const isActive = (q: Quest | undefined, now: number): q is Quest => !!q && now < q.endsAt;

/**
 * Which mafia cutscene clips a character has (cat_mafia_three_clips/<key>_01_light_on.gif): the
 * picture's file name lowercased ("LucianJr.png" -> "lucianjr"), else the name's letters and digits.
 */
export function mafiaKey(image?: string, character?: string): string | undefined {
  const fromImage = /\/mafia\/([^/?#]+?)\.png(?:[?#]|$)/i.exec(image ?? '')?.[1];
  const key = (fromImage ?? character ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase();
  return key || undefined;
}

/** Every main bounty is done (the reroll bounty is optional, as in Cat Bot). */
export const allDone = (q: Quest): boolean => q.bounties.filter((b) => !b.bonus).every((b) => b.done >= b.total);

/** Cat Bot's `_bounty_matches`. */
function matches(b: Bounty, caught: string | undefined): boolean {
  if (b.kind === 'any') {
    return true;
  }
  const want = catType(b.type);
  if (!caught || !want) {
    return false;
  }
  return b.kind === 'type' ? caught === want : CAT_TYPES.indexOf(caught) >= CAT_TYPES.indexOf(want);
}

/** The user caught one cat of `typeText` ("Gremlin cat"): +1 on every open bounty it counts for. */
export function addCatch(q: Quest, typeText: string | undefined): boolean {
  const caught = catType(typeText);
  let changed = false;
  for (const b of q.bounties) {
    if (b.done < b.total && matches(b, caught)) {
      b.done++;
      changed = true;
    }
  }
  return changed;
}

/** Cat Bot said a bounty is complete ("✅ Catch 4 Gremlin cats"): mark the matching one done. */
export function markDone(q: Quest, title: string): boolean {
  const t = parseBounty(title, true);
  if (!t) {
    return false;
  }
  const same = (b: Bounty) => b.kind === t.kind && (b.type ?? '').toLowerCase() === (t.type ?? '').toLowerCase();
  const open = q.bounties.filter((b) => same(b) && b.done < b.total);
  const b = open.find((x) => x.total === t.total) ?? open[0];
  if (!b) {
    return false;
  }
  b.done = b.total;
  return true;
}

// ---------- what the page draws ----------

/** One bounty's tile on the bounty sheet. */
export interface BountyLine {
  /** The cat it wants (the wiki's picture of the type), or the level's member when it names no type. */
  image?: string;
  /** Cat Bot's spawn picture of the type (or the member's picture), if `image` won't load. */
  fallback?: string;
  /** "ANY CAT", "GREMLIN", "SUPERIOR+". */
  label: string;
  done: number;
  total: number;
  finished: boolean;
  bonus: boolean;
}

export interface BoardData {
  /** Who the quest is for: the member sheet shows it without asking Cat Bot. */
  sign: { level: number; rank: string; character?: string; image?: string; endsAt: number };
  bounties: BountyLine[];
  /** 0-100: the main bounties' catches so far, out of all they need (the bonus one is optional). */
  progress: number;
  payUp: boolean;
  /** What Pay Up takes, for the bounty sheet's tab: the cat's picture and how many. */
  cost?: { amount: number; label: string; image?: string; fallback?: string };
}

/** Cat Bot's picture of a cat type, next to the mafia picture we were shown. */
function spawnImage(q: Quest, type: string): string {
  const base = /^(https:\/\/[^?#]*\/assets\/images\/)mafia\/[^/?#]+$/.exec(q.image ?? '')?.[1] ?? ASSETS;
  return `${base}spawn/${type.toLowerCase()}_cat.webp`;
}

export function boardData(q: Quest): BoardData {
  const main = q.bounties.filter((b) => !b.bonus);
  const need = main.reduce((n, b) => n + b.total, 0);
  const got = main.reduce((n, b) => n + Math.min(b.done, b.total), 0);
  return {
    sign: { level: q.level, rank: q.rank, character: q.character, image: q.image, endsAt: q.endsAt },
    bounties: q.bounties.map((b) => {
      const type = catType(b.type);
      const typed = !!type && b.kind !== 'any';
      // "Any cat" is shown as the eGirl cat; a type we don't know falls back to the level's member.
      const shown = b.kind === 'any' ? 'eGirl' : typed ? type : undefined;
      return {
        image: shown ? catIcon(shown) ?? spawnImage(q, shown) : q.image,
        fallback: shown ? spawnImage(q, shown) : q.image,
        label: b.kind === 'any' ? 'ANY CAT' : `${(type ?? b.type ?? '').toUpperCase()}${b.kind === 'rarer' ? '+' : ''}`,
        done: Math.min(b.done, b.total),
        total: b.total,
        finished: b.done >= b.total,
        bonus: b.bonus,
      };
    }),
    progress: need ? Math.round((100 * got) / need) : 0,
    payUp: allDone(q),
    cost: q.cost && {
      amount: q.cost.amount,
      label: q.cost.type,
      image: CAT_TYPES.includes(q.cost.type) ? catIcon(q.cost.type) ?? spawnImage(q, q.cost.type) : undefined,
      fallback: CAT_TYPES.includes(q.cost.type) ? spawnImage(q, q.cost.type) : undefined,
    },
  };
}

export interface PerkLine {
  name: string;
  /** One rarity per stacked copy of the perk ("uncommon", "uncommon", "common"). */
  rarities: string[];
  desc: string;
}

export interface MenuPage {
  /** The message's li id: its buttons are pressed through it. */
  id: string;
  kind: ViewKind;
  /** The folder's tab: the level's character, their picture and the line Cat Bot shows for them. */
  tab: { name?: string; image?: string; quote?: string };
  cover: { rank?: string; level?: number };
  /** A heading on the papers ("YOUR PERKS"); none on the main Mafia page. */
  heading?: string;
  lines: string[];
  perks?: PerkLine[];
  /** The perk choice: one card per perk, each with its Select button. */
  cards?: { heading: string; rarities: string[]; desc: string; button?: { index: number; label: string } }[];
  buttons: { index: number; label: string }[];
  /** A page on top of the Mafia page (perks, a note): BACK returns to it. */
  back: boolean;
  /** A step the window can't do (a select menu). */
  discordOnly: boolean;
}

/** The user's perks as last seen (Cat Bot's "Your Perks"), kept so the perks sheet needn't ask again. */
export interface PerksData {
  perks: PerkLine[];
  /** Cat Bot's text when it listed no perks ("You have no perks"). */
  lines: string[];
  /** When Cat Bot showed them (ms since the epoch). */
  savedAt: number;
}

/**
 * Buttons that open things the window doesn't show, or shows elsewhere: View Perks is the folder's
 * own perks sheet.
 */
const SKIP_BUTTONS = /^(help|level breakdown|view perks)$/i;

/** Cat Bot's View Perks button in a Mafia view. */
export const isViewPerks = (label: string): boolean => /^\s*view perks\s*$/i.test(label);

/** Cat Bot's Pay Up! button in a Mafia view. */
export const isPayUp = (label: string): boolean => /^\s*pay up!?\s*$/i.test(label);

/** Kept as Pay Up is pressed: who was paid and what it took, for the pay-up cutscene (to come). */
export interface PayUpScene {
  name?: string;
  image?: string;
  quote?: string;
  level?: number;
  rank?: string;
  cost?: Quest['cost'];
  /** When Pay Up was pressed (ms since the epoch). */
  at: number;
}

const rarityOf = (emojis: string[]): string[] =>
  emojis.map((e) => e.replace(/^:|:$/g, '').toLowerCase()).filter((e) => RARITIES.includes(e));

/** ":woodenpack:" -> "Wooden pack". */
const packName = (emojis: string[]): string | undefined => {
  const p = emojis.map((e) => /^:(\w+?)_?pack:$/i.exec(e)?.[1]).find(Boolean);
  return p ? `${p.charAt(0).toUpperCase()}${p.slice(1).toLowerCase()} pack` : undefined;
};

/** The perks in a "Your Perks" message. */
function perkLines(blocks: CatnipBlock[]): PerkLine[] {
  const perks: PerkLine[] = [];
  for (const b of blocks) {
    if (b.kind === 'title') {
      continue;
    }
    const lines = b.text.split('\n');
    if (/^\s*pack catcher\s*$/i.test(stripEmoji(lines[0] ?? ''))) {
      // "__Pack Catcher__" then "{rarities} **1.4%** chance for {pack}" per pack.
      for (const line of lines.slice(1)) {
        const emojis = line.match(/:[\w~-]+:/g) ?? [];
        perks.push({
          name: packName(emojis) ?? 'Pack Catcher',
          rarities: rarityOf(emojis),
          desc: stripEmoji(line).replace(/\s*\bchance for\s*$/i, ' chance'),
        });
      }
      continue;
    }
    const rarities = rarityOf(b.emojis);
    if (!rarities.length && !b.name) {
      continue;
    }
    const name = b.name || stripEmoji(lines[0] ?? '');
    const rest = stripEmoji(b.text);
    const desc = rest.startsWith(name) ? rest.slice(name.length).trim() : stripEmoji(lines.slice(1).join('\n'));
    perks.push({ name, rarities, desc });
  }
  return perks;
}

/**
 * What the mafia folder shows for a catnip message. `last`: the latest Mafia page, whose character
 * and rank stay on the tab and cover while a perk page or a note is open.
 */
export function menuPage(id: string, view: CatnipView, kind: ViewKind, last?: MenuPage): MenuPage {
  const page: MenuPage = {
    id,
    kind,
    tab:
      view.character || view.image
        ? { name: view.character, image: view.image, quote: view.quote ?? (view.character === last?.tab.name ? last?.tab.quote : undefined) }
        : last?.tab ?? {},
    cover: view.level !== undefined ? { rank: view.rank, level: view.level } : last?.cover ?? {},
    lines: [],
    buttons: view.buttons
      .filter((b) => !b.disabled && !SKIP_BUTTONS.test(b.label))
      .map((b) => ({ index: b.index, label: b.label })),
    back: kind === 'perks' || kind === 'note',
    discordOnly: kind === 'select',
  };
  const text = (b: CatnipBlock) => stripEmoji(b.text);
  switch (kind) {
    case 'mafia':
      // None of Cat Bot's text: the member sheet is the member, level and timer (the bounties
      // are on their own sheet).
      break;
    case 'perks': {
      const p = perksData(view, 0);
      page.heading = 'YOUR PERKS';
      page.perks = p.perks;
      page.lines = p.lines;
      break;
    }
    case 'perkChoice': {
      page.heading = 'PICK A PERK';
      const sections = [...new Set(view.blocks.filter((b) => b.section >= 0).map((b) => b.section))];
      page.cards = sections.map((s) => {
        const blocks = view.blocks.filter((b) => b.section === s);
        const head = blocks.find((b) => b.heading) ?? blocks[0];
        const button = view.buttons.find((b) => b.section === s && !b.disabled);
        return {
          heading: head ? text(head) : '',
          rarities: head ? rarityOf(head.emojis) : [],
          desc: blocks.filter((b) => b !== head).map(text).join('\n'),
          button: button && { index: button.index, label: button.label },
        };
      });
      const inCards = new Set(page.cards.map((c) => c.button?.index));
      page.buttons = page.buttons.filter((b) => !inCards.has(b.index));
      page.lines = view.blocks.filter((b) => b.section < 0 && b.kind !== 'title').map(text).filter(Boolean);
      break;
    }
    case 'select':
    case 'note':
      page.heading = view.title ? stripEmoji(view.title).toUpperCase() : undefined;
      page.lines = view.blocks.filter((b) => b.kind !== 'title').map(text).filter(Boolean);
      break;
  }
  return page;
}

/** A perk-choice card as the perk it adds: "Lucky Catcher (Uncommon)" is "Lucky Catcher". */
export function perkFromChoice(card: NonNullable<MenuPage['cards']>[number]): PerkLine {
  const name = card.heading.replace(new RegExp(`\\s*\\((${RARITIES.join('|')})\\)\\s*$`, 'i'), '').trim();
  return { name: name || card.heading, rarities: card.rarities.slice(), desc: card.desc };
}

/**
 * The kept perks with `perk` picked, as Cat Bot will list them: a perk already held gets the new
 * rarity on its stack (rarest first, as Cat Bot shows them); its text stays until Cat Bot's own
 * View Perks replaces the list. A new one goes at the end.
 */
export function addPerk(data: PerksData | null, perk: PerkLine, now: number): PerksData {
  const perks = (data?.perks ?? []).map((p) => ({ ...p, rarities: p.rarities.slice() }));
  const key = perk.name.trim().toLowerCase();
  const held = perks.find((p) => p.name.trim().toLowerCase() === key);
  if (held) {
    held.rarities.push(...perk.rarities);
    held.rarities.sort((a, b) => RARITIES.indexOf(b) - RARITIES.indexOf(a));
  } else {
    perks.push({ ...perk, rarities: perk.rarities.slice() });
  }
  return { perks, lines: [], savedAt: now };
}

/** The perks in a "Your Perks" view, for the perks sheet (and to keep). */
export function perksData(view: CatnipView, now: number): PerksData {
  const perks = perkLines(view.blocks);
  return {
    perks,
    lines: perks.length ? [] : view.blocks.filter((b) => b.kind !== 'title').map((b) => stripEmoji(b.text)).filter(Boolean),
    savedAt: now,
  };
}
