// Catnip inside the cat window: an open kraft folder on a wood board. The folder's back half fills
// the window (the front half runs off screen past the spine), and in it are three sheets of paper:
//   member   - the level's member (big picture), rank and time left; Cat Bot's replies and
//              buttons under it (BEGIN BOUNTIES, a perk choice, a note, an error)
//   bounties - a tile per bounty (its cat, done/total)
//   perks    - the perks as Cat Bot last showed them
// Each sheet has an index tab along the folder's top edge: the member's shows the level, the
// bounties' the cat Pay Up takes (and, on its own sheet once every bounty is done, pays up), the
// perks' is a refresh arrow (on its own sheet it refreshes the member, the bounties and the perks).
// A tab, a swipe, a sideways trackpad scroll or the arrow keys flip the top sheet; the folder itself
// stays put.
//
// When bounties begin, a board message may carry a cutscene (media/catnipScene.js) that plays over
// the folder before the board shows.
//
// Driven by { type: 'catnip', msg } panel messages (CatnipPanelMessage in src/catWindow.ts; the data
// comes from src/catnip.ts, so nothing here knows Cat Bot's rules). Talks back with catnipButton /
// catnipPayUp / catnipPerks / catnipOpen / catnipClose. The perks are kept by the extension: the
// perks sheet asks for them once per open when it has none, and again only when its tab refreshes.
(function () {
  const host = window.catYoink;
  const $ = (id) => document.getElementById(id);
  const root = $('catnip');
  const spread = $('cnSpread');
  const sheets = {
    member: $('cnMember'),
    bounties: $('cnBountySheet'),
    perks: $('cnPerks'),
  };
  const ORDER = ['member', 'bounties', 'perks'];
  // The rank, level and time are on more than one sheet: these fill every copy.
  const all = (cls) => Array.from(root.querySelectorAll(cls));
  const rankEls = all('.cn-rank');
  const levelEls = all('.cn-level');
  const timeEls = all('.cn-time');
  const setText = (els, text) => els.forEach((e) => (e.textContent = text));
  const memberPic = $('cnMemberPic');
  const memberName = $('cnMemberName');
  const memberTitle = $('cnMemberTitle');
  const msgEl = $('cnMsg');
  const memberButtons = $('cnMemberButtons');
  const tilesEl = $('cnTiles');
  const emptyEl = $('cnEmpty');
  const perkList = $('cnPerkList');
  const tabs = { member: $('cnTabMember'), bounties: $('cnTabBounty'), perks: $('cnTabPerks') };
  const tabPic = $('cnTabPic');
  const tabBadge = $('cnTabBadge');
  const term = $('term'); // the minigame terminal: while it is up, the arrow keys are its own

  const FLIP_MS = 240; // both halves of the flip (cn-fold-out, then cn-fold-in, in catnip.css)
  const SWIPE_START_PX = 8; // a drag this far sideways (and mostly sideways) is a swipe
  const SWIPE_MIN_PX = 40; // ...and this far (or 15% of the folder) flips the sheet
  const WHEEL_FLIP = 60; // sideways scroll that flips the sheet
  const WHEEL_QUIET_MS = 300; // one trackpad swipe flips once: no more until the scroll stops

  let current = 'member'; // the sheet on top
  let flipping = false;
  let flipTimer = null;
  let board = null; // the quest's board (BoardData), or null with no quest on
  let mafia = null; // the latest Mafia page (MenuPage): BACK returns to it
  let page = null; // the MenuPage on the member sheet
  let perks; // PerksData as last sent (null: none kept; undefined: not heard yet)
  let perksAsked = false; // the perks sheet asked for them since the paw was pressed
  let endsAt = 0;
  let tickTimer = null;
  let costKey = ''; // the pictures on the bounty tab now

  const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Upper case without accents: the pixel font has no "Ó" (El Patrón). */
  const caps = (s) =>
    String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase();

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) {
      e.className = cls;
    }
    if (text != null) {
      e.textContent = text;
    }
    return e;
  }

  function button(label, onClick, variant) {
    const b = el('button', 'cn-btn' + (variant ? ' ' + variant : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function dots() {
    const d = el('span', 'dots');
    d.append(el('i', null, '.'), el('i', null, '.'), el('i', null, '.'));
    return d;
  }

  /** An <img> that tries `src`, then `fallback`, then gives up quietly. */
  function picture(src, fallback) {
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    let triedFallback = false;
    img.addEventListener('error', () => {
      if (!triedFallback && fallback && fallback !== src) {
        triedFallback = true;
        img.src = fallback;
      } else {
        img.hidden = true;
      }
    });
    if (src || fallback) {
      img.src = src || fallback;
    } else {
      img.hidden = true;
    }
    return img;
  }

  // ---- open / close (pops out of the paw's corner) ----

  const isClosed = () => root.hidden || root.classList.contains('closing');

  function animate(cls) {
    root.classList.remove('opening', 'closing');
    void root.offsetWidth; // restart the animation
    root.classList.add(cls);
  }

  /** The paw was pressed: Cat Bot's menu and the board come afresh (the kept perks stay). */
  function freshOpen() {
    window.catScene.cancel();
    endFlip();
    page = null;
    mafia = null;
    perksAsked = false;
    setChoosing(false);
    msgEl.textContent = '';
    memberButtons.textContent = '';
    board = null;
    renderBounties();
    renderMember();
    renderPerks();
    syncTick();
    root.hidden = false;
    animate('opening');
  }

  function close(tellHost) {
    window.catScene.cancel();
    stopTick();
    endFlip();
    if (tellHost) {
      host.send({ type: 'catnipClose' });
    }
    if (!root.hidden) {
      animate('closing');
    }
  }

  root.addEventListener('animationend', (e) => {
    if (e.target !== root) {
      return; // a flip
    }
    if (root.classList.contains('closing')) {
      root.hidden = true;
    }
    root.classList.remove('opening', 'closing');
  });

  $('cnClose').addEventListener('click', () => close(true));

  // ---- the flip ----

  /** Puts sheet `which` on top (and raises its tab); the others are hidden and out of the tab order. */
  function place(which) {
    current = which;
    for (const name of ORDER) {
      const on = name === which;
      const s = sheets[name];
      s.classList.toggle('on', on);
      s.setAttribute('aria-hidden', String(!on));
      s.inert = !on;
      tabs[name].classList.toggle('on', on);
      if (on) {
        tabs[name].setAttribute('aria-current', 'page');
      } else {
        tabs[name].removeAttribute('aria-current');
      }
    }
    if (which === 'perks') {
      onPerksShown();
    }
  }

  function endFlip() {
    clearTimeout(flipTimer);
    flipTimer = null;
    flipping = false;
    for (const name of ORDER) {
      sheets[name].classList.remove('fold-out', 'fold-in', 'back');
    }
  }

  spread.addEventListener('animationend', (e) => {
    if (e.animationName === 'cn-fold-in') {
      endFlip();
    }
  });

  /** Flips to sheet `which`: the top sheet lifts about the spine, then the other one lands. */
  function turnTo(which, animated = true) {
    if (flipping) {
      if (which === current) {
        return; // already flipping there
      }
      endFlip();
      animated = false;
    }
    if (which === current) {
      return;
    }
    const motion = animated && !reducedMotion() && !isClosed();
    const from = sheets[current];
    const to = sheets[which];
    const back = ORDER.indexOf(which) < ORDER.indexOf(current);
    place(which);
    if (!motion) {
      return;
    }
    flipping = true;
    from.classList.toggle('back', back);
    to.classList.toggle('back', back);
    from.classList.add('fold-out');
    to.classList.add('fold-in');
    flipTimer = setTimeout(endFlip, FLIP_MS + 160); // in case animationend never comes
  }

  /** The user flipped `step` sheets (+1 on, -1 back). */
  function userStep(step) {
    if (isClosed() || window.catScene.active()) {
      return;
    }
    const next = ORDER[ORDER.indexOf(current) + step];
    if (next) {
      turnTo(next);
    }
  }

  // Pointer (mouse, pen, touch). A drag that is mostly sideways is a swipe (towards the left: the
  // next sheet); anything else is left alone, so the sheets still scroll and their text can still be
  // selected. The folder is .no-drag, so in the frameless window a swipe doesn't move the window.
  let drag = null; // { id, x, y, swiping }

  const scrollers = () => [msgEl, perkList];

  spread.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || flipping || !e.target.closest('.cn-folder') || e.target.closest('button')) {
      return; // the wood round the folder moves the frameless window instead
    }
    if (scrollers().includes(e.target) && e.offsetX >= e.target.clientWidth) {
      return; // a sheet's scrollbar
    }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, swiping: false };
  });

  spread.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) {
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.swiping) {
      if (Math.abs(dx) < SWIPE_START_PX || Math.abs(dx) < 1.5 * Math.abs(dy)) {
        if (Math.abs(dy) > SWIPE_START_PX) {
          drag = null; // up or down: scrolling, or selecting text
        }
        return;
      }
      drag.swiping = true;
      try {
        spread.setPointerCapture(e.pointerId); // the release still reaches us off the folder
      } catch {
        // the pointer is already gone
      }
    }
    e.preventDefault();
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) {
      sel.removeAllRanges(); // the press began a selection; a swipe isn't one
    }
    if (Math.abs(dx) >= Math.max(SWIPE_MIN_PX, 0.15 * spread.clientWidth)) {
      drag = null;
      userStep(dx < 0 ? 1 : -1);
    }
  });

  const dropDrag = (e) => {
    if (drag && e.pointerId === drag.id) {
      drag = null;
    }
  };
  spread.addEventListener('pointerup', dropDrag);
  spread.addEventListener('pointercancel', dropDrag);

  // Trackpad: a sideways two-finger swipe (or Shift + wheel). Fingers to the left scroll right,
  // towards the next sheet.
  let wheelSum = 0;
  let wheelLocked = false;
  let wheelQuiet = null;
  spread.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) {
        return; // up or down: the sheet's text scrolls
      }
      e.preventDefault();
      clearTimeout(wheelQuiet);
      wheelQuiet = setTimeout(() => {
        wheelSum = 0;
        wheelLocked = false;
      }, WHEEL_QUIET_MS);
      if (wheelLocked || flipping) {
        return;
      }
      wheelSum += e.deltaX;
      if (Math.abs(wheelSum) >= WHEEL_FLIP) {
        wheelLocked = true;
        userStep(wheelSum > 0 ? 1 : -1);
      }
    },
    { passive: false }
  );

  window.addEventListener('keydown', (e) => {
    if (isClosed() || (term && !term.hidden) || e.altKey || e.ctrlKey || e.metaKey) {
      return;
    }
    if (e.target && e.target.closest && e.target.closest('textarea, input')) {
      return;
    }
    if (e.key === 'ArrowRight') {
      userStep(1);
    } else if (e.key === 'ArrowLeft') {
      userStep(-1);
    } else {
      return;
    }
    e.preventDefault();
  });

  /**
   * A tab was pressed: its sheet comes up. Pressed again on its own sheet, the bounty tab pays up
   * (once every main bounty is done) and the perks tab refreshes; the member's does nothing.
   */
  function onTab(which) {
    if (isClosed() || window.catScene.active()) {
      return;
    }
    if (which !== current || flipping) {
      turnTo(which);
    } else if (which === 'bounties') {
      if (board && board.payUp) {
        host.send({ type: 'catnipPayUp' });
      }
    } else if (which === 'perks') {
      refresh();
    }
  }
  ORDER.forEach((name) => tabs[name].addEventListener('click', () => onTab(name)));

  // ---- countdown (on the member and bounty sheets) ----

  function stopTick() {
    clearInterval(tickTimer);
    tickTimer = null;
  }

  function renderTime() {
    const left = Math.max(0, Math.floor((endsAt - Date.now()) / 1000));
    const h = Math.floor(left / 3600);
    const m = Math.floor((left % 3600) / 60);
    const s = left % 60;
    setText(timeEls, `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} LEFT`);
    if (left <= 0) {
      stopTick();
    }
  }

  /** Runs the countdown while the folder is open and a quest is on. */
  function syncTick() {
    if (!board || isClosed()) {
      stopTick();
      if (!board) {
        setText(timeEls, '');
      }
      return;
    }
    if (tickTimer && endsAt === board.sign.endsAt) {
      return;
    }
    endsAt = board.sign.endsAt;
    stopTick();
    renderTime();
    if (endsAt > Date.now()) {
      tickTimer = setInterval(renderTime, 1000);
    }
  }

  // ---- sheet 1: the member ----

  /**
   * The perk choice takes the whole paper (no member picture, rank or time): the three cards share
   * its height. Anything else is the member again.
   */
  function setChoosing(on) {
    sheets.member.classList.toggle('choosing', on);
    memberTitle.textContent = on ? 'PICK A PERK' : 'MAFIA';
  }

  /** Picture, name, rank and level: from Cat Bot's menu if it came, else from the stored quest. */
  function renderMember() {
    const t = (page && page.tab) || {};
    const c = (page && page.cover) || {};
    const s = board ? board.sign : {};
    const name = t.name || s.character;
    const image = t.image || s.image;
    const rank = c.rank || s.rank;
    const level = c.level != null ? c.level : s.level;
    memberPic.parentElement.hidden = !image;
    if (image && memberPic.getAttribute('src') !== image) {
      memberPic.src = image;
    }
    memberName.textContent = caps(name);
    setText(rankEls, caps(rank));
    setText(levelEls, level != null ? String(level) : '?');
    tabs.member.setAttribute('aria-label', level != null ? `Mafia member, level ${level}` : 'Mafia member');
  }

  function pips(rarities) {
    const row = el('span', 'cn-pips');
    (rarities || []).forEach((r) => row.append(el('i', 'cn-pip ' + r)));
    return row;
  }

  function perkCard(name, rarities, desc) {
    const card = el('div', 'cn-perk');
    const top = el('div', 'cn-perk-top');
    if (rarities && rarities.length) {
      top.append(pips(rarities));
    }
    top.append(el('span', 'cn-perk-name', name));
    card.append(top);
    if (desc) {
      card.append(el('p', 'cn-perk-desc', desc));
    }
    return card;
  }

  /** Presses one of Cat Bot's buttons; the member sheet waits for its answer. */
  function press(pageId, b) {
    memberButtons.querySelectorAll('button').forEach((x) => (x.disabled = true));
    msgEl.querySelectorAll('button').forEach((x) => (x.disabled = true));
    host.send({ type: 'catnipButton', id: pageId, index: b.index, label: b.label });
  }

  /** A "waiting on Cat Bot" line at the end of `into`, unless one is there already. */
  function busyLine(into, text) {
    if (!into.querySelector('.cn-busy')) {
      const p = el('p', 'cn-line cn-busy', text || 'Asking Cat Bot');
      p.append(dots());
      into.append(p);
      into.scrollTop = into.scrollHeight;
    }
  }

  function memberBusy(text) {
    memberButtons.querySelectorAll('button').forEach((x) => (x.disabled = true));
    busyLine(msgEl, text);
  }

  /** What went wrong, in red under the member; TRY AGAIN asks Cat Bot afresh. */
  function memberError(text) {
    setChoosing(false);
    msgEl.textContent = '';
    msgEl.append(el('p', 'cn-line cn-note', text));
    memberButtons.textContent = '';
    memberButtons.append(button('TRY AGAIN', () => host.send({ type: 'catnipOpen', refresh: true })));
    if (mafia) {
      memberButtons.append(button('BACK', () => renderMenu(mafia), 'alt'));
    }
  }

  /** Cat Bot's menu (the Mafia page, a perk choice, a note) under the member. */
  function renderMenu(p) {
    page = p;
    if (p.kind === 'mafia') {
      mafia = p;
    }
    renderMember();

    const choosing = p.kind === 'perkChoice';
    setChoosing(choosing);
    msgEl.textContent = '';
    if (p.heading && !choosing) { // the choice's heading is the sheet's title
      msgEl.append(el('h2', 'cn-paper-head', p.heading));
    }
    (p.lines || []).forEach((l) => msgEl.append(el('p', 'cn-line', l)));
    (p.cards || []).forEach((c) => {
      const card = perkCard(c.heading, c.rarities, c.desc);
      card.classList.add('choice');
      if (c.button) {
        card.append(button('SELECT', () => press(p.id, c.button)));
      }
      msgEl.append(card);
    });
    if (p.discordOnly) {
      msgEl.append(el('p', 'cn-line cn-note', 'Finish this step in Discord.'));
    }
    msgEl.scrollTop = 0;

    memberButtons.textContent = '';
    (p.buttons || []).forEach((b, i) => {
      const variant = /^\s*begin\b/i.test(b.label) ? 'white' : i ? 'alt' : '';
      memberButtons.append(button(caps(b.label), () => press(p.id, b), variant));
    });
    if (p.back && mafia && mafia !== p) {
      memberButtons.append(button('BACK', () => renderMenu(mafia), 'alt'));
    }
  }

  // ---- sheet 2: the bounties ----

  /** Keeps the quest's board and redraws what shows it. */
  function setBoard(data) {
    const next = data || null;
    const changed = JSON.stringify(next) !== JSON.stringify(board);
    board = next;
    if (changed) {
      renderBounties();
    }
    renderMember();
    syncTick();
  }

  /** The bounty tab: the cat Pay Up takes with "3x" over its corner; lit once every bounty is done. */
  function renderCostTab() {
    const cost = board && board.cost;
    tabs.bounties.classList.toggle('ready', !!(board && board.payUp));
    const what = cost ? `pay up ${cost.amount} ${cost.label} ${cost.amount === 1 ? 'cat' : 'cats'}` : '';
    tabs.bounties.setAttribute('aria-label', cost ? `Bounties, ${what}` : 'Bounties');
    tabs.bounties.title = cost ? what.charAt(0).toUpperCase() + what.slice(1) : 'Bounties';
    tabBadge.hidden = !cost;
    const key = cost ? `${cost.image || ''}|${cost.fallback || ''}` : '';
    if (cost) {
      tabBadge.textContent = `${cost.amount}x`;
    }
    if (key === costKey) {
      return; // the same picture: a catch shouldn't redraw it
    }
    costKey = key;
    tabPic.textContent = '';
    if (cost && (cost.image || cost.fallback)) {
      tabPic.append(picture(cost.image, cost.fallback));
    } else {
      tabPic.append(el('span', 'cn-tab-q', '?'));
    }
  }

  /** A row per bounty (a photo of its cat; done/total, the type under it); or NO BOUNTIES. */
  function renderBounties() {
    tilesEl.textContent = '';
    emptyEl.hidden = !!board;
    tilesEl.hidden = !board;
    renderCostTab();
    if (!board) {
      delete tilesEl.dataset.count;
      return;
    }
    tilesEl.dataset.count = String(board.bounties.length);
    board.bounties.forEach((b) => {
      const tile = el('div', 'cn-tile' + (b.finished ? ' done' : ''));
      const frame = el('div', 'cn-tile-pic');
      frame.append(picture(b.image, b.fallback));
      tile.append(frame);
      const text = el('div', 'cn-tile-text');
      const count = el('div', 'cn-tile-count', `${b.done}/${b.total}`);
      if (b.bonus) {
        count.append(el('span', 'cn-tile-tag', 'BONUS'));
      }
      text.append(count);
      text.append(el('div', 'cn-tile-label', b.label));
      tile.append(text);
      tilesEl.append(tile);
    });
  }

  // ---- sheet 3: the perks ----

  function renderPerks() {
    perkList.textContent = '';
    tabs.perks.classList.remove('busy');
    if (!perks) {
      if (perks === null) {
        perkList.append(el('p', 'cn-line', 'No perks kept yet.'));
      }
      return;
    }
    perks.perks.forEach((k) => perkList.append(perkCard(k.name, k.rarities, k.desc)));
    perks.lines.forEach((l) => perkList.append(el('p', 'cn-line', l)));
  }

  function perksBusy(text) {
    tabs.perks.classList.add('busy');
    busyLine(perkList, text);
  }

  function perksError(text) {
    renderPerks();
    perkList.append(el('p', 'cn-line cn-note', text));
    perkList.scrollTop = perkList.scrollHeight;
  }

  /** The perks sheet came up: with none kept, they are asked for. */
  function onPerksShown() {
    if (perks == null && !perksAsked && !isClosed()) {
      perksAsked = true;
      perksBusy();
      host.send({ type: 'catnipPerks', refresh: false });
    }
  }

  /** The perks tab, pressed on the perks sheet: everything is asked for afresh (not while it is). */
  function refresh() {
    if (tabs.perks.classList.contains('busy')) {
      return;
    }
    perksAsked = true;
    perksBusy();
    host.send({ type: 'catnipPerks', refresh: true });
  }

  // ---- messages from the extension ----

  function handle(msg) {
    if (!msg) {
      return;
    }
    if (msg.type === 'board' && msg.update) {
      setBoard(msg.board); // new numbers from a catch
      return;
    }
    if (msg.type === 'perks') {
      // Never opens the folder: kept for when the perks sheet comes up.
      perks = msg.data || null;
      renderPerks();
      if (msg.show && !isClosed()) {
        turnTo('perks');
      }
      return;
    }
    if (msg.type === 'refresh') {
      // REFRESH: the member and bounty sheets are redrawn where they are; no flip.
      if (!isClosed()) {
        const picked = page && page.kind === 'perkChoice'; // a perk was just chosen
        setBoard(msg.board);
        if (msg.page) {
          renderMenu(msg.page);
        }
        if (picked && msg.page && msg.page.kind !== 'perkChoice') {
          turnTo('member'); // the pick lands on the mafia sheet, wherever the user had flipped to
        }
      }
      return;
    }
    const opened = isClosed();
    if (opened) {
      freshOpen();
    }
    // Just opened: straight to the right sheet. Already open: flip to it.
    const animated = !opened;
    switch (msg.type) {
      case 'loading':
        if (msg.sheet === 'perks') {
          perksBusy(msg.text);
        } else {
          memberBusy(msg.text);
          turnTo('member', animated);
        }
        break;
      case 'error':
        if (msg.sheet === 'perks') {
          perksError(msg.text || 'Something went wrong.');
        } else {
          memberError(msg.text || 'Something went wrong.');
          turnTo('member', animated);
        }
        break;
      case 'menu':
        setBoard(msg.board); // none: no quest on, so the bounty sheet says NO BOUNTIES
        renderMenu(msg.page);
        turnTo('member', animated);
        break;
      case 'board': {
        // After Begin Bounties: the Mafia page as it is with the quest on.
        const showBoard = (flip) => {
          setBoard(msg.board);
          if (msg.page) {
            renderMenu(msg.page);
          }
          turnTo('bounties', flip);
        };
        if (msg.cutscene) {
          // The character's cutscene first; the board is put in place while the screen is black.
          window.catScene.play(msg.cutscene, () => showBoard(false), () => {});
        } else {
          showBoard(animated);
        }
        break;
      }
    }
  }

  place(current);
  window.catCatnip = { handle };
})();
