// The cutscene when a bounty begins, inside the catnip folder (media/catnip.js starts it):
//
//   two black boxes grow from the centre until the screen is black   (wipe in)
//   the character's light-on clip, once, fading in from the black    (light_on)
//   their idle loop, with a terminal box typing Cat Bot's line       (idle)
//   a click: the folder-up clip, once                                (folder_up)
//   two black boxes close in from the top and bottom to the centre   (wipe out)
//   the black fades away on the bounty board                         (fade)
//
// The clips are 498x498 GIFs from cat_mafia_three_clips (src/gifs.ts mafiaScene). light_on ends on
// the frame idle and folder_up start on, so each swap is invisible. Like panel.js, every clip is
// loaded and decoded before it is wanted and assigned under a fresh URL, so it starts from frame 1.
//
// window.catScene = { play(cutscene, onBlack, onDone), cancel(), active() }. `onBlack` runs when the
// screen is fully black (the folder underneath changes there); `onDone` when the black has faded.
(function () {
  const $ = (id) => document.getElementById(id);
  const scene = $('cnScene');
  const gif = $('cnSceneGif');
  const say = $('cnSay');
  const sayName = $('cnSayName');
  const sayOut = $('cnSayOut');
  const sayText = sayOut.parentElement;
  const sayHint = $('cnSayHint');
  const wipe = $('cnWipe');

  const WIPE_MS = 300; // each wipe and the fade (cn-wipe-* in catnip.css)
  const POP_MS = 180; // the box popping up (cn-say-pop)
  const EARLY = 30; // a clip swap lands this much before the end: the next clip starts on the same frame
  const LOAD_MS = 3000; // a clip that won't load must not stall the cutscene
  const CHAR_MS = 18; // typewriter speed, as in the minigame terminal
  const MAX_TYPE_MS = 2500;

  let gen = 0; // bumped by every play and cancel: timers of an older run do nothing
  let stage = 'off'; // off | in | light | idle | up | out
  let timers = [];
  let typing = null; // { target, timer, i, per }
  let seq = 0;
  let urls = null;
  let finish = null; // onDone of the run in progress
  let folderUpMs = 0; // how long the folder-up clip plays

  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const wipeMs = () => (reduced() ? 0 : WIPE_MS);

  /** Discord text -> what the box's font can show. */
  const clean = (s) =>
    String(s == null ? '' : s)
      .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
      .replace(/\*\*/g, '')
      .trim();

  function later(g, ms, fn) {
    const t = setTimeout(() => {
      timers = timers.filter((x) => x !== t);
      if (g === gen) {
        fn();
      }
    }, Math.max(0, ms));
    timers.push(t);
  }

  /** Loads and decodes `src` under a fresh URL (so it plays from its first frame); resolves to the URL. */
  function load(src) {
    const url = `${src}?t=${Date.now()}-${++seq}`;
    return new Promise((resolve) => {
      const img = new Image();
      const done = () => resolve(url);
      setTimeout(done, LOAD_MS);
      img.addEventListener('error', done);
      img.src = url;
      img.decode().then(done, done);
    });
  }

  function endTyping() {
    if (!typing) {
      return false;
    }
    const t = typing;
    typing = null;
    clearInterval(t.timer);
    sayOut.textContent = t.target;
    sayText.scrollTop = 0;
    sayHint.textContent = 'CLICK TO CONTINUE';
    return true;
  }

  function typeLine(text) {
    endTyping();
    sayHint.textContent = '';
    if (reduced()) {
      sayOut.textContent = text;
      sayHint.textContent = 'CLICK TO CONTINUE';
      return;
    }
    const t = { target: text, i: 0, per: Math.max(1, Math.ceil(text.length / (MAX_TYPE_MS / CHAR_MS))) };
    sayOut.textContent = '';
    t.timer = setInterval(() => {
      t.i = Math.min(text.length, t.i + t.per);
      sayOut.textContent = text.slice(0, t.i);
      sayText.scrollTop = sayText.scrollHeight;
      if (t.i >= text.length) {
        endTyping();
      }
    }, CHAR_MS);
    typing = t;
  }

  function clearAll() {
    gen++;
    timers.forEach(clearTimeout);
    timers = [];
    endTyping();
    stage = 'off';
    urls = null;
    scene.hidden = true;
    gif.removeAttribute('src');
    say.hidden = true;
    say.classList.remove('opening');
    sayOut.textContent = '';
    sayHint.textContent = '';
    wipe.hidden = true;
    wipe.className = 'cn-wipe';
  }

  /** Stops the cutscene where it is (the folder was closed, or opened afresh). */
  function cancel() {
    if (stage !== 'off') {
      clearAll();
    }
    finish = null;
  }

  function play(cutscene, onBlack, onDone) {
    clearAll();
    const g = gen;
    const c = cutscene && cutscene.scene;
    if (!c) {
      onBlack();
      onDone();
      return;
    }
    finish = onDone;
    folderUpMs = Number(c.folderUpMs) || 0;
    stage = 'in';
    wipe.hidden = false;
    wipe.className = 'cn-wipe in';
    const clips = Promise.all([load(c.lightOn), load(c.idle), load(c.folderUp)]);
    const wiped = new Promise((resolve) => later(g, wipeMs(), resolve));
    Promise.all([clips, wiped]).then(([[lightOn, idle, folderUp]]) => {
      if (g !== gen) {
        return;
      }
      urls = { lightOn, idle, folderUp };
      // Black now: the folder underneath changes (the bounty sheet comes up), the scene is put in
      // place and the black fades into the clip.
      onBlack();
      scene.hidden = false;
      gif.src = urls.lightOn;
      stage = 'light';
      wipe.className = 'cn-wipe fade';
      later(g, wipeMs(), () => {
        wipe.hidden = true;
        wipe.className = 'cn-wipe';
      });
      later(g, c.lightOnMs - EARLY, () => showIdle(g, cutscene));
    });
  }

  function showIdle(g, cutscene) {
    stage = 'idle';
    gif.src = urls.idle; // loops by itself
    sayName.textContent = clean(cutscene.name).toUpperCase();
    sayName.hidden = !sayName.textContent;
    say.hidden = false;
    say.classList.remove('opening');
    if (!reduced()) {
      void say.offsetWidth; // restart the pop
      say.classList.add('opening');
      later(g, POP_MS, () => say.classList.remove('opening'));
    }
    typeLine(clean(cutscene.line) || '...');
    say.focus({ preventScroll: true });
  }

  /** A click (or Enter / Space): the rest of the line at once, then on to the folder-up clip. */
  function advance() {
    if (stage !== 'idle') {
      return;
    }
    if (endTyping()) {
      return;
    }
    const g = gen;
    stage = 'up';
    say.hidden = true;
    say.classList.remove('opening');
    gif.src = urls.folderUp;
    later(g, folderUpMs, () => wipeOut(g));
  }

  function wipeOut(g) {
    stage = 'out';
    wipe.hidden = false;
    wipe.className = 'cn-wipe out';
    later(g, wipeMs(), () => {
      // Black: the clip goes, and the black fades off the bounty sheet.
      scene.hidden = true;
      gif.removeAttribute('src');
      wipe.className = 'cn-wipe fade';
      later(g, wipeMs(), () => {
        const done = finish;
        clearAll();
        finish = null;
        if (done) {
          done();
        }
      });
    });
  }

  scene.addEventListener('click', advance);
  window.addEventListener(
    'keydown',
    (e) => {
      if (stage === 'off' || e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        advance();
      }
    },
    true
  );

  window.catScene = { play, cancel, active: () => stage !== 'off' };
})();
