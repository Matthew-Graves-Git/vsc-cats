/**
 * Made-up catnip screens for "Cat Yoink: Test Catnip" and npm run test-window: no Discord involved.
 * The views are what src/discordBrowser.ts scrapes from Cat Bot's real messages (the begin screen
 * and "Your Perks" are copied from real ones), so they go through the same src/catnip.ts code.
 */
import type { CatnipBlock, CatnipView, Quest } from './catnip';

const MAFIA = 'https://raw.githubusercontent.com/milenakos/cat-bot/main/assets/images/mafia/';

const block = (text: string, kind: CatnipBlock['kind'] = 'text', more: Partial<CatnipBlock> = {}): CatnipBlock => ({
  text,
  kind,
  emojis: (text.match(/:[\w~-]+:|✅|⬛/g) ?? []).slice(),
  section: -1,
  ...more,
});

/** Level 10: a bounty of each kind, one finished, and a reroll bounty for an unknown cat type. */
export function testQuest(now: number, allDone = false): Quest {
  return {
    level: 10,
    rank: 'El Patrón',
    character: 'Whiskers',
    image: `${MAFIA}WhiskersII.png`,
    endsAt: now + (2 * 3600 + 41 * 60 + 7) * 1000,
    cost: { type: 'Rickroll', amount: 3 },
    bounties: [
      { kind: 'any', total: 12, done: allDone ? 12 : 7, bonus: false },
      { kind: 'type', type: 'Gremlin', total: 4, done: allDone ? 4 : 1, bonus: false },
      { kind: 'rarer', type: 'Superior', total: 3, done: 3, bonus: false },
      // Not a Cat Bot type: listed by the name it was given.
      { kind: 'type', type: 'Mystery', total: 2, done: 0, bonus: true },
    ],
  };
}

/** The begin screen (copied from Cat Bot's real reply at Capo, level 4). */
export const TEST_BEGIN_VIEW: CatnipView = {
  title: 'Mafia - Capo (Level 4)',
  level: 4,
  rank: 'Capo',
  character: 'Jeremy',
  quote: 'THERE IS JUST A SINGLE RULE JEREMY IS REALLY COOL!!!!!!!',
  image: `${MAFIA}Jeremy.png`,
  blocks: [
    block('Mafia - Capo (Level 4)', 'title', { heading: true, section: 0 }),
    block('Jeremy: THERE IS JUST A SINGLE RULE JEREMY IS REALLY COOL!!!!!!!', 'quote', { section: 0 }),
    block('Press Begin Bounties to view your bounties and cost!', 'press-begin', { section: 0 }),
    block('The timer for leveling up will not start until you begin your bounties.'),
    block('Perks expire in an hour'),
    block('Level 4 - New Bounty\n4 ⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛ 5', 'level-bar'),
  ],
  bounties: [],
  buttons: [
    { index: 0, label: 'Begin Bounties', disabled: false, section: -1 },
    { index: 1, label: 'View Perks', disabled: false, section: -1 },
    { index: 2, label: 'Help', disabled: false, section: -1 },
  ],
  hasSelect: false,
};

/** "Your Perks" (the Rainy Catcher block is copied from a real one), with packs added. */
export const TEST_PERKS_VIEW: CatnipView = {
  title: 'Your Perks',
  blocks: [
    block('Your Perks', 'title', { heading: true }),
    block(':uncommon::uncommon::common: Rainy Catcher\nWhile not in Cat Rain, 1.33% chance of starting one with 10 cats.', 'text', {
      name: 'Rainy Catcher',
    }),
    block(':rare: Lucky Catcher\n12.5% chance of doubling cats on catch.', 'text', { name: 'Lucky Catcher' }),
    block('Pack Catcher\n:common::rare: 4.9% chance for :woodenpack:\n:uncommon: 1.5% chance for :stonepack:', 'text', {
      name: 'Pack Catcher',
    }),
  ],
  bounties: [],
  buttons: [{ index: 0, label: 'Level Breakdown', disabled: false, section: -1 }],
  hasSelect: false,
};

export const TEST_NO_PERKS_VIEW: CatnipView = {
  title: 'Your Perks',
  blocks: [block('Your Perks', 'title', { heading: true }), block('You have no perks!')],
  bounties: [],
  buttons: [],
  hasSelect: false,
};

/** Cat Bot's perk screen: three perks, each with its own "Select". */
export const TEST_PERK_CHOICE_VIEW: CatnipView = {
  title: 'Select one of these perks!',
  blocks: [
    block('Select one of these perks!', 'title', { heading: true }),
    block(':epic: Time Manipulator (Epic)', 'text', { heading: true, section: 0 }),
    block('5% chance of adding 5 minutes to catnip timer on catch.', 'text', { section: 0 }),
    block(':uncommon: Lucky Catcher (Uncommon)', 'text', { heading: true, section: 1 }),
    block('7.5% chance of doubling cats on catch.', 'text', { section: 1 }),
    block(':legendary: Speedrunner (Legendary)', 'text', { heading: true, section: 2 }),
    block('The first 60 cats caught each level always double.', 'text', { section: 2 }),
  ],
  bounties: [],
  buttons: [0, 1, 2].map((i) => ({ index: i, label: 'Select', disabled: false, section: i })),
  hasSelect: false,
};

/** One of Cat Bot's short replies. */
export const TEST_NOTE_VIEW: CatnipView = {
  title: '',
  blocks: [block("You don't have enough cats to pay up!\nYou need 3 more Rickroll cats.")],
  bounties: [],
  buttons: [],
  hasSelect: false,
};
