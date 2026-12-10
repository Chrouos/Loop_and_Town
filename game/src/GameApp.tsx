import { presentation } from './presentation.config';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createAudioEngine, type AudioEngine, type SfxOpts } from './audio/engine';
import { VIBRATIONS, type SfxId, type SpatialPos, type VibrationId } from './audio/catalog';
import { ATTRIBUTION_CREDITS } from './audio/credits';
import { sampleUrl } from './audio/samples';
import { parseSoundSources, type SoundSource } from './audio/sourceList';
import { Director, toChineseNumber } from './engine/director';
import { DEFAULT_SETTINGS, FONT_SIZES, MEMORY_CAPACITY, SAVE_KEY, freshSave, loadSave, setAsideNewerSave, writeSave, type FontSize, type GameSave, type Memory, type SaveProblem } from './engine/save';
import { TEXT_CPS_MAX, TEXT_CPS_MIN, type TextSpeed } from './engine/text';
import { loadGameScript } from './script/load';
import { CHAPTER_NUMERALS } from './script/types';
import { arrowsBetween, CONTROL, inertProps, RECALL_KEYS, Stage, unstop, useModal } from './ui/Stage';
import { COVER, coverState } from './ui/cover';
import { placeOf } from './ui/geometry';
import './ui/game.css';

type Screen = 'title' | 'calibrate' | 'play';
const VOLUME_CONTROLS = [['volume', '總音量'], ['ambience', '環境音'], ['sfx', '音效'], ['voice', '讀屏']] as const;
type VolumeKey = (typeof VOLUME_CONTROLS)[number][0];
const CURSOR_REST_MS = 3000;
const HINT_KEY = 'listening-town-cue-hint';
const TITLE_FADE_MS = 900;
/**
 * The title surfacing, in the clock shop: one clock, then two, four, eight, sixteen, each somewhere else in the room
 * on its own beat; they stop, a strike (TITLE_DING), and a drop falls and 灰潮鎮 spreads out like ink in water.
 */
/** Where each clock hangs: scattered over the room (x right, y back, -1..1), not on the eight directions or a ring.
 *  The first is plainly off to the left, so the one clock alone already has a place. */
const TITLE_CLOCKS: { x: number; y: number; pos: SpatialPos; angle: number; radius: number }[] = (() => {
  let seed = 11;
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const spots: [number, number][] = [[-0.62, 0.08]];
  while (spots.length < 16) {
    const spot: [number, number] = [next() * 0.92, next() * 0.86];
    // Not on top of the middle (where the name comes up), nor right beside another clock.
    if (Math.hypot(spot[0], spot[1]) < 0.28 || spots.some(([x, y]) => Math.hypot(x - spot[0], y - spot[1]) < 0.3)) continue;
    spots.push(spot);
  }
  return spots.map(([x, y]) => {
    const far = Math.min(1, Math.hypot(x, y));
    return { x, y, pos: { dir: 'front', dist: far < 0.5 ? 'near' : far < 0.8 ? 'mid' : 'far' }, angle: (Math.atan2(x, -y) * 180) / Math.PI, radius: 1 + far * 5 };
  });
})();
const TITLE_BEAT = 800;
/** Beat on which clock `n` starts: so 1, 2, 4, 8 and 16 are going on beats 0 to 4. */
const clockJoins = (n: number) => (n === 0 ? 0 : Math.floor(Math.log2(n)) + 1);
/** The clocks all stop on the sixth beat; a second of nothing, then the strike, and from it a point in the middle
 *  stretches out both ways into a line, the water's surface, where the drop lands. */
const TITLE_HUSH = TITLE_BEAT * 5;
const TITLE_DING = TITLE_HUSH + 1000;
const TITLE_LINE_MS = 1800;
/** Then the tide: the line rises over where the name is, then ebbs (back a little, then all the way), and 退潮以後 is
 *  left dry above it; below the waterline it is still under water. */
const TITLE_TIDE_AT = TITLE_DING + 1500;
const TITLE_TIDE_MS = 4200;
/** Then 第七封信 and its braille under it, read by a fingertip left to right, one character at a time. */
const TITLE_LETTER_AT = TITLE_TIDE_AT + TITLE_TIDE_MS - 400;
const TITLE_READ_AT = TITLE_LETTER_AT + 500;
const TITLE_READ_CHAR_MS = 600;
/** Under the braille, once read through: how she reads it now (COVER). */
const TITLE_LINE_AT = TITLE_READ_AT + 4 * TITLE_READ_CHAR_MS;
const TITLE_MENU_AT = TITLE_LINE_AT + 1600;
/** The title waits this long at most for its recordings, then goes on with whatever has come. */
const TITLE_PRELOAD_MS = 2500;
/** Every tick before the strike: each clock a little fast or slow, and somewhere else inside the beat. */
const TITLE_TICKS: { at: number; clock: number; tock: boolean }[] = TITLE_CLOCKS.flatMap((_, clock) => {
  const period = TITLE_BEAT * (1 + (((clock * 7) % 9) - 4) * 0.025);
  const phase = clock === 0 ? 0 : ((clock * 0.618) % 1) * TITLE_BEAT;
  const ticks = [];
  for (let at = 150 + clockJoins(clock) * TITLE_BEAT + phase, n = 0; at < TITLE_HUSH - 60; at += period, n++) ticks.push({ at: Math.round(at), clock, tock: n % 2 === 1 });
  return ticks;
});
const TITLE_SOUNDS: SfxId[] = ['clock_tick', 'clock_ding', 'wave', 'braille_read'];
/** The letter, 不要回來, in Taiwanese braille: initial, rime, tone a character (要 has no initial), as dot numbers. */
const LETTER_BRAILLE: { char: string; cells: number[][] }[] = [
  { char: '不', cells: [[1, 3, 5], [3, 4], [5]] }, // ㄅ ㄨ ˋ
  { char: '要', cells: [[2, 4, 6], [5]] }, // ㄧㄠ ˋ
  { char: '回', cells: [[1, 2, 3, 5], [1, 2, 4, 6], [2]] }, // ㄏ ㄨㄟ ˊ
  { char: '來', cells: [[1, 4], [2, 4, 5, 6], [2]] }, // ㄌ ㄞ ˊ
];
/** Where the fingertip is, character by character: on the paper in front of her, an arm's length off, moving a little
 *  to the right with each one (degrees from straight ahead), never round past her ears. */
const READ_ANGLES = [-21, -7, 7, 21];
/** Each character its own stroke: a different take, a touch faster or slower. */
const READ_RATES = [1, 0.94, 1.05, 0.97];
// The mouse cursor hides over the stage after this long without moving, during play.
const CURSOR_IDLE_MS = 3000;

function reducedMotion(): boolean {
  try { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false; } catch { return false; }
}

type WakeLockLike = { release: () => Promise<void>; released?: boolean };
type WakeLockNavigator = Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockLike> } };

/** Keeps the screen awake while she is listening; unsupported or refused simply does nothing. */
async function requestWakeLock(): Promise<WakeLockLike | null> {
  try { return (await (navigator as WakeLockNavigator).wakeLock?.request('screen')) ?? null; } catch { return null; }
}

function params() {
  const search = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const speed = Number(search.get('fast'));
  const tension = Number(search.get('tension'));
  return {
    speed: Number.isFinite(speed) ? Math.min(100, Math.max(1, speed)) : 1,
    chapter: search.get('chapter'),
    // ?scene=c1_1752 starts at one scene (with earlier chapters' knowledge unless ?know=0); ?flags=a,b sets loop flags.
    scene: search.get('scene'),
    flags: (search.get('flags') ?? '').split(',').map((flag) => flag.trim()).filter(Boolean),
    know: search.get('know') !== '0',
    reset: search.has('reset'),
    mute: search.has('mute'),
    // ?dev lists every chapter in the chapter list, not only the ones this save has reached.
    dev: search.has('dev'),
    debug: search.has('debug'),
    // ?tension=70 starts her that wound up (testing the hidden tension bands).
    tension: search.has('tension') && Number.isFinite(tension) ? tension : null,
  };
}

function vibrate(id: VibrationId) {
  try { navigator.vibrate?.([...VIBRATIONS[id]]); } catch { /* unsupported */ }
}

const typography = presentation.typography;
const typographyStyle = {
  '--serif': `"${typography.story.fontFamily}", "Noto Serif TC", "Songti TC", PMingLiU, serif`,
  '--screen': `"${typography.phoneFace}", "${typography.story.fontFamily}", monospace`,
  '--mono': `"${typography.stampFace}", "${typography.story.fontFamily}", sans-serif`,
  '--furniture': `"${typography.interfaceFace}", "${typography.story.fontFamily}", serif`,
  '--line': `clamp(${typography.story.fontSize.minRem}rem, ${typography.story.fontSize.vw}vw, ${typography.story.fontSize.maxRem}rem)`,
  '--narration-scale': typography.narrationScale,
  '--story-line-height': typography.story.lineHeight,
  '--phone-size': `${typography.phoneSizeRem}rem`,
  '--phone-size-max': `${typography.phoneMaxPx}px`,
  '--small-screen-scale': typography.smallScreenScale,
} as CSSProperties;

function DeveloperPanel({ director }: { director: Director }) {
  const { textSpeed, pace, pacedSpeed, heartAsked, heartTarget } = director.debugState;
  const { sceneId, phase, center, heart, tension } = director.view;
  const speedLabel = (speed: number | 'instant') => speed === 'instant' ? '即時' : `${speed} 字/秒`;
  const heartLevel = heartAsked === heartTarget ? heartTarget : `${heartAsked} → ${heartTarget}`;
  return (
    <aside className="lt-dev-panel" aria-label="開發者數據面板">
      <strong>開發者數據</strong>
      <dl>
        <dt>場景</dt><dd>{sceneId ?? '—'} · {phase}</dd>
        <dt>設定字速</dt><dd>{speedLabel(textSpeed)}</dd>
        <dt>劇本 pace</dt><dd>{pace > 0 ? '+' : ''}{pace} 字/秒</dd>
        <dt>套用 pace 後</dt><dd>{speedLabel(pacedSpeed)}</dd>
        <dt>這句展開耗時</dt><dd>{center ? `${Math.round(center.revealMs)} ms` : '—'}</dd>
        <dt>緊張</dt><dd>{director.tension}/100 · 第 {tension} 段</dd>
        <dt>心跳（劇本 → 目標）</dt><dd>{heartLevel}</dd>
        <dt>心跳間隔</dt>
        <dd>{heart ? `${Math.round(heart.ms)} ms · ${Math.round(60_000 / heart.ms)} BPM` : '—'}</dd>
      </dl>
    </aside>
  );
}

export function GameApp({ storage = safeStorage(), fontsReady }: { storage?: Storage; fontsReady?: Promise<unknown> }) {
  const options = useMemo(params, []);
  const report = useMemo(() => loadGameScript(), []);
  const startScene = options.scene && report.script.scenes.has(options.scene) ? options.scene : null;
  const startChapter = options.chapter && report.script.order.includes(options.chapter) ? options.chapter : null;
  const playtest = options.dev || options.scene !== null || options.chapter !== null || options.tension !== null;
  const hintStorage = playtest ? undefined : storage;
  const audio = useMemo<AudioEngine>(() => createAudioEngine(), []);
  const director = useMemo(() => {
    if (options.reset && !playtest) { try { storage?.removeItem(SAVE_KEY); } catch { /* nothing to clear */ } }
    const loaded = loadSave(options.reset && playtest ? undefined : storage, { readOnly: playtest });
    const save = startScene || startChapter ? freshSave({ ...loaded.save, endings: [] }) : loaded.save;
    const created = new Director(report.script, save, {
      audio, vibrate, persist: (next: GameSave) => playtest || writeSave(storage, next), wallNow: () => Date.now(),
    }, { speed: options.speed, saveProblem: playtest ? null : loaded.problem });
    if (options.tension !== null) created.setTension(options.tension);
    return created;
  }, [audio, options, playtest, report, startChapter, startScene, storage]);
  useSyncExternalStore(director.subscribe, director.getVersion);
  const view = director.view;
  const fontStyle = { ...typographyStyle, '--text-scale': FONT_SIZES[director.settings.fontSize].scale } as CSSProperties;

  const [screen, setScreen] = useState<Screen>('title');
  // The two corner buttons open two different things: what she carries, and the game's own menu.
  const [overlay, setOverlay] = useState<'memory' | 'menu' | 'calib' | null>(null);
  const menu = overlay !== null;
  const menuOpen = useRef(menu);
  const hiddenAt = useRef<number | null>(null);
  // Which page of the menu is open.
  const [menuTab, setMenuTab] = useState<MenuTab>('settings');
  const previousVolumes = useRef<Partial<Record<VolumeKey, number>>>({});
  const openMenu = useCallback((tab: MenuTab = 'settings') => {
    setMenuTab(tab);
    setOverlay('menu');
  }, []);
  const [note, setNote] = useState<CornerNote | null>(null);
  const [pulse, setPulse] = useState(0);
  const [cueHint, setCueHint] = useState(() => { try { return hintStorage?.getItem(HINT_KEY) !== 'done'; } catch { return true; } });

  // Expose a small automation surface for headless verification.
  useEffect(() => { (window as unknown as { __game: unknown }).__game = { director, audio, setScreen }; }, [audio, director]);

  // Clock.
  useEffect(() => {
    if (screen !== 'play') return;
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      director.tick(now - last);
      last = now;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [director, screen]);

  // Leaving the page pauses the scene; a real-time wait keeps counting.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (!menuOpen.current) hiddenAt.current ??= Date.now();
        director.setPaused(true, menuOpen.current);
        director.stopFastForward();
        audio.suspend();
      } else {
        audio.resume();
        if (hiddenAt.current !== null) director.catchUpWait(Date.now() - hiddenAt.current);
        hiddenAt.current = null;
        director.setPaused(menuOpen.current, menuOpen.current);
      }
    };
    if (document.hidden) onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [audio, director]);

  useEffect(() => {
    menuOpen.current = menu;
    if (document.hidden) {
      if (menu) hiddenAt.current = null;
      else hiddenAt.current ??= Date.now();
    }
    director.setPaused(menu || document.hidden, menu);
    if (menu) director.stopFastForward();
  }, [director, menu]);

  // On the black screen a mouse cursor left resting is the one thing in sight: it goes after 3 s still.
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (screen !== 'play') { setCalm(false); return; }
    let timer = window.setTimeout(() => setCalm(true), CURSOR_REST_MS);
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      setCalm(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setCalm(true), CURSOR_REST_MS);
    };
    window.addEventListener('pointermove', move);
    return () => { window.clearTimeout(timer); window.removeEventListener('pointermove', move); };
  }, [screen]);

  // The screen stays awake while she listens (the browser drops the lock when the page hides: asked again on
  // return), and lets go back on the title.
  const awake = screen !== 'title';
  useEffect(() => {
    if (!awake) return;
    let lock: WakeLockLike | null = null;
    let alive = true;
    const take = () => {
      if (lock && !lock.released) return;
      void requestWakeLock().then((got) => {
        if (!alive) { void got?.release().catch(() => undefined); return; }
        lock = got;
      });
    };
    const onVisibility = () => { if (!document.hidden) take(); };
    take();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisibility);
      void lock?.release().catch(() => undefined);
      lock = null;
    };
  }, [awake]);

  // During play the mouse cursor hides after a while without moving, and comes back on the next move.
  const [cursorIdle, setCursorIdle] = useState(false);
  useEffect(() => {
    if (screen !== 'play') { setCursorIdle(false); return; }
    let timer = window.setTimeout(() => setCursorIdle(true), CURSOR_IDLE_MS);
    const onMove = () => {
      setCursorIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setCursorIdle(true), CURSOR_IDLE_MS);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('mousemove', onMove);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('mousemove', onMove);
    };
  }, [screen]);

  // 聲音測試 from the menu: the same check of the headphones, then back to the menu where it was asked for.
  const [retest, setRetest] = useState(false);

  const titlePreload = useCallback((ids: readonly SfxId[]) => audio.preload?.(ids) ?? Promise.resolve(), [audio]);
  const returnToTitle = useCallback(() => {
    audio.hush?.();
    audio.silence(500);
    audio.setAttention(0);
    audio.setDaze(0);
    audio.setNoise(1);
    setOverlay(null);
    setScreen('title');
  }, [audio]);

  const applySettings = useCallback(() => {
    const settings = director.settings;
    audio.setEnabled(settings.audio && !options.mute);
    audio.setVolume(settings.volume);
    audio.setAmbienceVolume(settings.ambience);
    audio.setSfxVolume(settings.sfx);
    audio.setVoiceVolume(settings.voice);
  }, [audio, director, options.mute]);

  // A held Enter on the title repeats: one start only.
  const starting = useRef(false);
  // The title dissolves (TITLE_FADE_MS) in silence while the audio unlocks (its drops already fell as it surfaced); the unlock itself is called at once, inside the gesture.
  const [leaving, setLeaving] = useState(false);
  // After an ending the title asks which way back: the final morning keeps everything, the first 10/3 forgets it all.
  const begin = useCallback(async (after?: 'final' | 'over') => {
    if (starting.current) return;
    starting.current = true;
    const startedAt = performance.now();
    const unlocked = audio.unlock();
    setLeaving(true);
    try {
      await unlocked;
      applySettings();
      const rest = TITLE_FADE_MS - (performance.now() - startedAt);
      const fade = rest > 0 && !reducedMotion() ? new Promise((resolve) => window.setTimeout(resolve, rest)) : undefined;
      await Promise.all([fade, fontsReady]);
    } finally { starting.current = false; setLeaving(false); }
    applySettings();
    if (startScene && director.jumpToScene(startScene, options.know, options.flags)) { setScreen('play'); return; }
    if (startChapter) { setScreen('play'); director.jumpToChapter(startChapter, options.know); return; }
    if (director.save.finished && after !== 'over') { setScreen('play'); director.selectChapter('final'); return; }
    if (director.save.finished) director.newGame();
    if (!director.save.calibrated && options.speed === 1) { setScreen('calibrate'); return; }
    setScreen('play');
    director.start();
  }, [applySettings, audio, director, fontsReady, options, startChapter, startScene]);

  // The memory button: at a question she may say one of them; any other time it just shows what she carries.
  const openMemory = useCallback(() => {
    if (director.canRemember()) { director.remember(); return; }
    setOverlay('memory');
  }, [director]);

  // Two corner notes, each shown once ever: where the menu is (right after the first tap), and where a kept line went.
  const showNote = useCallback((which: CornerNote) => {
    if (director.taught(which)) return;
    director.markTaught(which);
    setNote(which);
  }, [director]);
  const tapTaught = director.taught('tap');
  // The menu note waits for the first place card (the train), so the letter's opening is not broken by it.
  const [placeShown, setPlaceShown] = useState(false);
  const placeCard = view.phase === 'card' && Boolean(view.card?.place);
  useEffect(() => { if (placeCard) setPlaceShown(true); }, [placeCard]);
  useEffect(() => {
    if (screen !== 'play' || !tapTaught || !placeShown || director.taught('menu')) return;
    const timer = window.setTimeout(() => showNote('menu'), 1800);
    return () => window.clearTimeout(timer);
  }, [director, placeShown, screen, showNote, tapTaught]);
  useEffect(() => { if (screen === 'play' && view.memoryCount > 0) showNote('stored'); }, [screen, showNote, view.memoryCount]);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 7500);
    return () => window.clearTimeout(timer);
  }, [note]);

  const finishCalibration = useCallback(() => {
    director.setCalibrated();
    setScreen('play');
    director.start();
  }, [director]);

  // Fast-forward past what she has heard before (F held, a two-finger tap, the 快轉聽過的話 button). It says so
  // when there is nothing heard ahead to go past.
  const fastForward = useCallback(() => {
    if (!director.fastForward()) setKeptNote('這裡還沒聽過，不能快轉');
  }, [director]);
  // A two-finger tap is the fast-forward, not a tap: its fingers neither hurry the line nor stop the fast-forward.
  const twoFinger = useRef(false);
  const heldPointers = useRef(new Set<number>());
  useEffect(() => {
    if (screen !== 'play') return;
    const touches = new Set<number>();
    const down = (event: PointerEvent) => {
      heldPointers.current.delete(event.pointerId);
      if (event.target instanceof Element && event.target.closest('.lt-hold-pad')) heldPointers.current.add(event.pointerId);
      if (event.pointerType === 'touch') touches.add(event.pointerId);
      if (touches.size === 2 && !twoFinger.current) { twoFinger.current = true; fastForward(); return; }
      if (!twoFinger.current) director.stopFastForward();
    };
    const up = (event: PointerEvent) => {
      touches.delete(event.pointerId);
      if (heldPointers.current.has(event.pointerId)) window.setTimeout(() => heldPointers.current.delete(event.pointerId), 0);
      // Cleared after this release has been handled (the stage's own pointerup runs after this capture listener).
      if (touches.size === 0 && twoFinger.current) window.setTimeout(() => { twoFinger.current = false; }, 0);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      heldPointers.current.clear();
    };
  }, [director, fastForward, screen]);

  // Keep what she is hearing without a long press (K, a held Space, the 記住這句 button), and say how it went.
  const [keptNote, setKeptNote] = useState('');
  const keepLine = useCallback(() => {
    const kept = director.capture();
    if (kept) setPulse((value) => value + 1);
    // A full memory asks which line to let go instead (KeepPrompt).
    if (!director.view.keep) setKeptNote(kept ? '記下來了' : '這句記不住');
  }, [director]);
  useEffect(() => {
    if (!keptNote) return;
    const timer = window.setTimeout(() => setKeptNote(''), 2500);
    return () => window.clearTimeout(timer);
  }, [keptNote]);

  // The control the pointer last pressed. A button focused by a click is not where the keyboard is: Space and
  // Enter there still hurry the story instead of pressing it again.
  const pointerOn = useRef<Element | null>(null);
  useEffect(() => {
    const press = (event: PointerEvent) => { pointerOn.current = event.target instanceof Element ? event.target.closest(CONTROL) : null; };
    const focus = (event: FocusEvent) => { if (event.target !== pointerOn.current) pointerOn.current = null; };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('focusin', focus, true);
    return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('focusin', focus, true); };
  }, []);

  // Space/Enter hurries, holding Space (or K) keeps the line, digits choose, M opens memories, and F fast-forwards.
  // Esc closes the top dialog or opens the menu. Space/Enter on a focused control activates it.
  useEffect(() => {
    if (screen !== 'play') return;
    let holdTimer: number | null = null;
    let spaceTaken = false;
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (event.repeat && /^(Escape|[mM0-9])$/.test(event.key)) return;
      if (event.key === 'f' || event.key === 'F') {
        if (!event.repeat && !overlay && !view.keep && !view.recall) fastForward();
        return;
      }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) director.stopFastForward();
      // The sound test run again from the menu owns the keys (its Esc goes back to the menu).
      if (overlay === 'calib') return;
      if (view.recall) {
        if (event.key === 'Escape') { director.recallPick(null); return; }
        const index = event.key.length === 1 ? RECALL_KEYS.indexOf(event.key) : -1;
        const memory = view.recall.memories[index];
        if (memory) director.recallPick(memory.key);
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      const onControl = Boolean(target?.matches(CONTROL)) && target !== pointerOn.current;
      if (event.key === 'Escape') {
        if (overlay) setOverlay(null);
        else if (view.keep) director.skipKeep();
        else openMenu();
        return;
      }
      if (view.keep) return;
      if (event.key === 'm' || event.key === 'M') {
        if (overlay === 'memory') setOverlay(null);
        else if (!overlay) openMemory();
        return;
      }
      if (menu) return;
      if (/^[1-9]$/.test(event.key) && view.choice) {
        const option = view.choice.options[Number(event.key) - 1];
        if (option) director.choose(option.index);
        return;
      }
      // Arrows step into the answers from wherever focus is (inside the list they move between them).
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && view.choice && !target?.closest('.lt-choices')) {
        const answers = [...document.querySelectorAll<HTMLButtonElement>('.lt-choices:not(.gone) .lt-choice:not(:disabled)')];
        const to = event.key === 'ArrowDown' ? answers[0] : answers[answers.length - 1];
        if (to) { event.preventDefault(); to.focus(); }
        return;
      }
      if (event.key === 'k' || event.key === 'K') {
        if (!event.repeat) keepLine();
        return;
      }
      if (event.key === ' ') {
        if (onControl) return;
        event.preventDefault();
        spaceTaken = true;
        if (!event.repeat) holdTimer = window.setTimeout(() => { holdTimer = null; keepLine(); }, 600);
        return;
      }
      if (event.key === 'Enter') {
        if (onControl) return;
        event.preventDefault();
        director.hurry();
      }
    };
    const up = (event: KeyboardEvent) => {
      // F held is the fast-forward: letting go ends it.
      if (event.key === 'f' || event.key === 'F') { director.stopFastForward(); return; }
      if (event.key !== ' ') return;
      if (holdTimer !== null) { window.clearTimeout(holdTimer); holdTimer = null; director.hurry(); }
      // The press was the stage's: the button the pointer left focused must not fire on release.
      if (spaceTaken) { event.preventDefault(); spaceTaken = false; }
    };
    const blur = () => {
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      holdTimer = null;
      spaceTaken = false;
      director.stopFastForward();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [director, fastForward, keepLine, menu, menuTab, openMemory, openMenu, overlay, screen, view.choice, view.keep, view.recall]);

  if (report.errors.length) {
    // The raw list is for whoever writes the script; a player gets one plain sentence.
    if (!import.meta.env.DEV) return <ScriptBroken errors={report.errors} />;
    return (
      <div className="lt-overlay" style={{ ...typographyStyle, alignItems: 'flex-start', fontFamily: 'var(--mono)', fontSize: 12, lineHeight: 1.8 }}>
        <div>劇本有錯誤：</div>
        {report.errors.slice(0, 80).map((error) => <div key={error}>{error}</div>)}
      </div>
    );
  }

  const menuDialogs = (
    <>
      {overlay === 'menu' && (
        <Menu
          director={director}
          previousVolumes={previousVolumes.current}
          tab={menuTab}
          onTab={setMenuTab}
          onClose={() => setOverlay(null)}
          onTitle={returnToTitle}
          onSettings={applySettings}
          onCalibrate={() => setOverlay('calib')}
          titleSettings={screen === 'title'}
          dev={options.dev}
        />
      )}
      {overlay === 'calib' && <div className="lt-recalib"><Calibration audio={audio} again onDone={() => setOverlay('menu')} /></div>}
    </>
  );

  if (screen === 'title') {
    return (
      <div className="lt-app" style={fontStyle}>
        <div {...inertProps(menu)}>
          <Title
            save={director.save}
            leaving={leaving}
            awake={audio.ready}
            onWake={() => { void audio.unlock().then(applySettings); }}
            sound={(id, pos, opts) => audio.play(id, pos, opts)}
            preload={titlePreload}
            onStart={() => { void begin(); }}
            onStartOver={() => { void begin('over'); }}
            onSettings={() => openMenu()}
            onExit={() => { audio.hush?.(); audio.silence(200); }}
          />
        </div>
        {menuDialogs}
        {view.saveProblem && (
          <SaveNotice
            behind={menu}
            problem={view.saveProblem}
            onDismiss={() => director.dismissSaveProblem()}
            onStartOver={() => {
              if (!setAsideNewerSave(storage)) return false;
              director.startOverHere();
              return true;
            }}
          />
        )}
      </div>
    );
  }
  if (screen === 'calibrate') return <div className="lt-app" style={fontStyle}><Calibration audio={audio} onDone={finishCalibration} /></div>;
  if (view.phase === 'ending') return <div className="lt-app" style={fontStyle}><Ending which={view.ending ?? 'c'} onBack={returnToTitle} /></div>;

  // Every question lights the memory button the same way, wanted or not, so its lighting up gives nothing away.
  const answering = Boolean(view.choice) && view.focus === 'main' && !view.recall;
  const teachRecall = answering && Boolean(view.choice?.teach);
  // Anything modal open (the menu, her memories, which line to drop, saying a memory): the rest cannot be reached.
  const behind = menu || Boolean(view.keep || view.recall);

  return (
    <div
      className={`lt-app${calm && !menu ? ' calm' : ''}`}
      style={fontStyle}
      onPointerUp={(event) => {
        if (heldPointers.current.delete(event.pointerId) || behind || twoFinger.current || event.button !== 0) return;
        const target = event.target as HTMLElement;
        if (target.closest('button') || target.closest('.lt-interact') || director.view.interact) return;
        director.hurry();
      }}
    >
      <Stage
        director={director}
        view={view}
        onCapture={() => setPulse((value) => value + 1)}
        onHold={(pointerId) => {
          heldPointers.current.add(pointerId);
          return !twoFinger.current;
        }}
        firstCueHint={cueHint}
        onCueHintShown={() => { setCueHint(false); try { hintStorage?.setItem(HINT_KEY, 'done'); } catch { /* ignore */ } }}
        hintStorage={hintStorage}
        blocked={menu}
        onKeep={keepLine}
        onFastForward={fastForward}
      />
      <div className="lt-sr" aria-live="polite">{keptNote}</div>
      <button
        type="button"
        key={pulse}
        className={`lt-mem-btn${view.memoryCount ? ' has' : ''}${pulse ? ' pulse' : ''}${answering ? ' ready' : ''}${teachRecall || note === 'stored' ? ' teach' : ''}`}
        aria-label={answering ? '從記憶裡挑一句說出口' : '記憶'}
        aria-keyshortcuts="M"
        {...inertProps(behind)}
        onClick={(event) => { event.stopPropagation(); openMemory(); }}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3.5H4.5v8" /><path d="M13 16.5h2.5v-8" /></svg>
      </button>
      {teachRecall ? (
        <div className="lt-mem-teach" role="status">
          重要的都在這裡<br />覺得很重要，就說出去<br />但不一定適合
        </div>
      ) : note && (
        <div key={note} className={`lt-mem-teach note-${note}`} role="status">
          {note === 'stored'
            ? <>剛剛那句記下來了<br />點一下在這裡看</>
            : <>右下角的小圓點是選單<br />章節、音量、字體大小都在裡面</>}
        </div>
      )}
      <button
        type="button"
        className={`lt-corner${note === 'menu' ? ' teach' : ''}`}
        aria-label="選單"
        aria-keyshortcuts="Escape"
        {...inertProps(behind)}
        onClick={(event) => { event.stopPropagation(); openMenu(); }}
      >
        <span className="lt-corner-dot" />
      </button>
      {!menu && options.debug && <DeveloperPanel director={director} />}
      {!menu && options.dev && !options.debug && <div className="lt-dev-tension" aria-hidden="true">緊張 {director.tension}</div>}
      {/* A save that stops landing mid-play is said once (the newer-build case was already said on the title). */}
      {view.saveProblem === 'failed' && <SaveNotice problem="failed" onDismiss={() => director.dismissSaveProblem()} behind={behind} />}
      {view.keep && <KeepPrompt director={director} memory={view.keep} behind={menu} />}
      {overlay === 'memory' && <MemoryPanel director={director} onClose={() => setOverlay(null)} />}
      {menuDialogs}
    </div>
  );
}

/** Fullscreen is offered only where the browser has it (not iPhone Safari). */
function fullscreenAvailable(): boolean {
  return typeof document !== 'undefined' && Boolean(document.fullscreenEnabled) && typeof document.documentElement.requestFullscreen === 'function';
}

function setFullscreen(on: boolean): void {
  const request = on ? document.documentElement.requestFullscreen?.() : document.fullscreenElement ? document.exitFullscreen?.() : undefined;
  void request?.catch(() => undefined);
}

function ScriptBroken({ errors }: { errors: readonly string[] }) {
  useEffect(() => { console.error('script errors:', errors); }, [errors]);
  return <div className="lt-overlay" role="alert"><div className="lt-script-broken">這一天沒辦法開始。請重新整理，或稍後再來。</div></div>;
}

function safeStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}

// ───────────────────────── title ─────────────────────────

type TitleProps = {
  save: GameSave;
  leaving: boolean;
  /** Sound may already play (back from the story); otherwise the first tap wakes it and the title comes after. */
  awake: boolean;
  onWake: () => void;
  sound: (id: SfxId, pos: SpatialPos, opts?: SfxOpts) => void;
  preload: (ids: readonly SfxId[]) => Promise<void>;
  onStart: () => void;
  onStartOver: () => void;
  onSettings: () => void;
  onExit: () => void;
};

/** Before the first tap, every time the page opens: how to listen, what might be hard to take, and that it reads itself. */
const NOTICE = [
  '這是一個建議用聽的遊戲，請戴上耳機。',
  '遊戲裡有突然的大聲響、很淡的閃光和畫面晃動，也有人受傷、死亡的情節。對光或聲音比較敏感的話，可以在右下角的選單關掉「畫面晃動與閃光」，或把音量調小。',
  '對話預設自動進行，不需額外點擊，除了互動外，建議以此遊戲遊玩方式體驗最佳。',
];

/** Words that have come apart: three bands of the same text, the middle and bottom ones pushed off line (game.css);
 *  only the first is read out. Still, never moving: nothing on the title flickers. */
function Shards({ text, broken }: { text: string; broken: boolean }) {
  if (!broken) return <>{text}</>;
  return (
    <span className="lt-shards">
      <span className="lt-shard">{text}</span>
      <span className="lt-shard" aria-hidden="true">{text}</span>
      <span className="lt-shard" aria-hidden="true">{text}</span>
    </span>
  );
}

/**
 * The water's edge, one irregular wave (three sines over WAVE_EM, so it tiles), drawn three ways in em units of the
 * name: the waterline across the screen, and the masks that keep the name dry above it and under water below it.
 * The name's line box is NAME_LINE_EM tall; the masks are 3 of those tall so the edge (up to ±0.24em) can travel
 * past either end.
 */
const WAVE_EM = 6;
const NAME_LINE_EM = 1.4;
const waveAt = (x: number) => {
  const t = (2 * Math.PI * x) / WAVE_EM;
  return 0.13 * Math.sin(t + 0.4) + 0.06 * Math.sin(2 * t + 1.9) + 0.035 * Math.sin(3 * t + 4.1) + 0.015 * Math.sin(5 * t + 2.6);
};
const WAVE_XS = Array.from({ length: 49 }, (_, i) => (i * WAVE_EM) / 48);
const edgeAt = (base: number) => WAVE_XS.map((x) => `${x.toFixed(3)},${(base + waveAt(x)).toFixed(3)}`);
const svgUrl = (viewH: number, body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${WAVE_EM} ${viewH}' preserveAspectRatio='none'>${body}</svg>`)}")`;
const TITLE_WAVES = {
  '--wave-line': svgUrl(0.8, `<polyline points='${edgeAt(0.4).join(' ')}' fill='none' stroke='rgba(236,230,218,0.5)' stroke-width='1.2' vector-effect='non-scaling-stroke'/>`),
  // Dry: everything above an edge 2 line-heights down. Wet: everything below an edge 1 line-height down.
  '--wave-dry': svgUrl(NAME_LINE_EM * 3, `<polygon points='0,0 ${WAVE_EM},0 ${edgeAt(NAME_LINE_EM * 2).reverse().join(' ')}' fill='black'/>`),
  '--wave-wet': svgUrl(NAME_LINE_EM * 3, `<polygon points='0,${NAME_LINE_EM * 3} ${WAVE_EM},${NAME_LINE_EM * 3} ${edgeAt(NAME_LINE_EM).reverse().join(' ')}' fill='black'/>`),
} as CSSProperties;

/** The title's beats for game.css, so the drawing keeps time with the sound. */
const TITLE_TIMING = {
  ...TITLE_WAVES,
  '--title-ding': `${TITLE_DING}ms`,
  '--title-line-ms': `${TITLE_LINE_MS}ms`,
  '--title-tide': `${TITLE_TIDE_AT}ms`,
  '--title-tide-ms': `${TITLE_TIDE_MS}ms`,
  '--title-line-life': `${TITLE_TIDE_AT - TITLE_DING + TITLE_TIDE_MS + 300}ms`,
  '--title-letter': `${TITLE_LETTER_AT}ms`,
  '--title-line': `${TITLE_LINE_AT}ms`,
} as CSSProperties;

function Title({ save, leaving, awake, onWake, sound, preload, onStart, onStartOver, onSettings, onExit }: TitleProps) {
  const inProgress = save.started && !save.finished;
  // Browsers keep sound shut until a tap, and the title is made of sound: before one, the notice asks for it.
  const [page, setPage] = useState<'notice' | 'intro' | 'main' | 'replay'>(awake ? 'intro' : 'notice');
  // The clocks keep time with each other, so they wait (briefly) until their recordings are all at hand.
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (page !== 'intro') return;
    let alive = true;
    const timer = window.setTimeout(() => { if (alive) setGo(true); }, TITLE_PRELOAD_MS);
    void preload(TITLE_SOUNDS).then(() => { if (alive) setGo(true); });
    return () => { alive = false; window.clearTimeout(timer); };
  }, [page, preload]);
  // Held in a ref: the parent passes a fresh callback each render, which must not restart the clocks.
  const soundRef = useRef(sound);
  soundRef.current = sound;
  useEffect(() => {
    if (!go || page !== 'intro') return;
    const sound = soundRef.current;
    const at = (ms: number, play: () => void) => window.setTimeout(play, ms);
    const timers = TITLE_TICKS.map((tick) => {
      const clock = TITLE_CLOCKS[tick.clock];
      return at(tick.at, () => sound('clock_tick', clock.pos, { gain: 0.5, angle: clock.angle, radius: clock.radius }));
    });
    timers.push(at(TITLE_DING, () => sound('clock_ding', { dir: 'front', dist: 'near' }, { gain: 1 })));
    // The tide comes in over the name, and a smaller wave as it ebbs and comes back once.
    timers.push(at(TITLE_TIDE_AT, () => sound('wave', { dir: 'front', dist: 'mid' }, { gain: 0.7, rate: 0.9 })));
    timers.push(at(TITLE_TIDE_AT + TITLE_TIDE_MS * 0.5, () => sound('wave', { dir: 'front', dist: 'far' }, { gain: 0.4, rate: 0.85 })));
    LETTER_BRAILLE.forEach((_, index) => timers.push(at(TITLE_READ_AT + index * TITLE_READ_CHAR_MS, () => (
      sound('braille_read', { dir: 'front', dist: 'near' }, { gain: 0.5, angle: READ_ANGLES[index], radius: 1.6, variant: index, rate: READ_RATES[index] })
    ))));
    timers.push(at(TITLE_MENU_AT, () => setPage('main')));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [go, page]);
  const wake = () => { onWake(); setPage('intro'); };
  // Enter on the intro reveals the menu. Only a fresh press on a menu action activates it.
  const ref = useRef<HTMLDivElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { ((page === 'intro' || page === 'notice') ? ref.current : firstChoice.current)?.focus({ preventScroll: true }); }, [page]);
  useEffect(() => { if (confirm) confirmButton.current?.focus({ preventScroll: true }); }, [confirm]);
  // Where she is: the name and the line under the braille take its look (COVER).
  const state = coverState(save);
  const look = COVER[state];
  const cover = (
    <>
      <svg className="lt-ink-defs" aria-hidden="true" focusable="false">
        <filter id="lt-ink" x="-20%" y="-40%" width="140%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.025" numOctaves="3" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="14" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {page === 'intro' && go && TITLE_TICKS.map((tick) => {
        const clock = TITLE_CLOCKS[tick.clock];
        const at = { left: `calc(50% + ${clock.x.toFixed(3)} * min(46vw, 620px))`, top: `calc(50% + ${clock.y.toFixed(3)} * min(44vh, 420px))` };
        return <span key={`${tick.clock}-${tick.at}`} className={`lt-title-tick dist-${clock.pos.dist}`} style={{ ...at, animationDelay: `${tick.at}ms` }} aria-hidden="true">{tick.tock ? '答' : '滴'}</span>;
      })}
      <div className="lt-title-ink">
        <span className="lt-title-line" aria-hidden="true" />
        <div className="lt-title-name">
          <span className="lt-tide">
            <span className="lt-tide-dry"><Shards text="退潮以後" broken={look.name === 'cracked' || look.name === 'shattered'} /></span>
            <span className="lt-tide-wet" aria-hidden="true"><Shards text="退潮以後" broken={look.name === 'cracked' || look.name === 'shattered'} /></span>
          </span>
        </div>
      </div>
      <div className="lt-letter" aria-hidden="true">
        {LETTER_BRAILLE.map((letter, index) => (
          <div key={letter.char} className="lt-letter-cells" style={{ '--at': `${TITLE_READ_AT + index * TITLE_READ_CHAR_MS}ms` } as CSSProperties}>
            {letter.cells.map((dots, cell) => (
              <span key={cell} className="lt-braille">
                {[1, 2, 3, 4, 5, 6].map((dot) => <i key={dot} className={dots.includes(dot) ? 'up' : undefined} />)}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="lt-letter-line"><Shards text={look.line} broken={look.look === 'broken' || look.look === 'shattered'} /></div>
    </>
  );
  if (page === 'notice') {
    return (
      <div
        ref={ref}
        className="lt-title gate"
        role="button"
        tabIndex={0}
        aria-keyshortcuts="Enter Space"
        onClick={wake}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          if (!event.repeat) wake();
        }}
      >
        <div className="lt-notice">
          {NOTICE.map((line) => <p key={line}>{line}</p>)}
        </div>
        <div className="lt-title-hint">點一下繼續</div>
      </div>
    );
  }
  const endings = save.endings.length ? `抵達過的結局 ${save.endings.map((e) => e.toUpperCase()).sort().join(' ')}` : '';
  const intro = page === 'intro';
  return (
    <div
      ref={ref}
      className={`lt-title lt-main-menu cover-${state}${intro && go ? ' go' : ''}${intro ? '' : ' settled'}${leaving ? ' leaving' : ''}`}
      style={TITLE_TIMING}
      role={intro ? 'button' : undefined}
      tabIndex={intro ? 0 : undefined}
      aria-label={intro ? '跳過開場' : undefined}
      onClick={intro ? () => setPage('main') : undefined}
      onKeyDown={intro ? (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) setPage('main');
      } : undefined}
    >
      <header className="lt-menu-cover">{cover}</header>
      <div className="lt-title-actions" aria-hidden={intro || undefined} {...inertProps(intro)}>
        <div className="lt-title-choices" role="group" aria-label="主選單" onKeyDown={(event) => {
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
          arrowsBetween(event, 'button');
        }}>
          {page !== 'replay' ? <>
            <button ref={firstChoice} type="button" className="lt-opt" disabled={leaving} onClick={() => save.finished ? setPage('replay') : onStart()}>
              {inProgress ? '繼續遊戲' : '遊戲開始'}
            </button>
            <div className="lt-menu-secondary" onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const buttons = event.currentTarget.querySelectorAll('button');
              (event.target === buttons[0] ? buttons[1] : buttons[0]).focus();
            }}>
              <button type="button" className="lt-opt" disabled={leaving} onClick={onSettings}>設定</button>
              <button type="button" className="lt-opt" disabled={leaving} onClick={() => { onExit(); setGo(false); setPage('notice'); }}>結束</button>
            </div>
          </> : <>
            <button ref={firstChoice} type="button" className="lt-opt" disabled={leaving} onClick={onStart}>回到最終章的早上</button>
            {confirm
              ? <button ref={confirmButton} type="button" className="lt-opt lt-danger" disabled={leaving} onClick={onStartOver}>確定，全部忘記</button>
              : <button type="button" className="lt-opt" onClick={() => setConfirm(true)}>從第一個十月三日重新開始</button>}
            <button type="button" className="lt-opt" disabled={leaving} onClick={() => { setConfirm(false); setPage('main'); }}>返回</button>
          </>}
        </div>
        {endings && <div className="lt-title-meta">{endings}</div>}
      </div>
    </div>
  );
}

/** Why progress is not (or was not) kept: one plain sentence, said once, and what can be done about it. */
const SAVE_NOTICE: Record<SaveProblem, string> = {
  newer: '這份存檔來自比較新的版本，這次的進度不會存。',
  corrupt: '存檔讀不出來，只好從頭開始。讀不出來的那份另外留著。',
  restored: '存檔讀不出來，換回了上一次的備份，最近的一點進度可能不見了。',
  failed: '進度存不下來，可能是瀏覽器的空間滿了，或是開著無痕視窗。',
};

function SaveNotice({ problem, onDismiss, onStartOver, behind = false }: { problem: SaveProblem; onDismiss: () => void; onStartOver?: () => boolean; behind?: boolean }) {
  const [backupFailed, setBackupFailed] = useState(false);
  // Lost or unsaved progress interrupts (alert); a backup that loaded fine is only news (status).
  return (
    <div className={`lt-save-note problem-${problem}`} role={problem === 'restored' ? 'status' : 'alert'} onPointerUp={(event) => event.stopPropagation()} {...inertProps(behind)}>
      <p className="lt-save-text">{SAVE_NOTICE[problem]}</p>
      {backupFailed && problem === 'newer' && <p className="lt-save-text" role="status">備份失敗，原本的存檔還在。請稍後再試。</p>}
      <div className="lt-save-actions">
        {problem === 'newer' && onStartOver && <button type="button" className="lt-opt" onClick={(event) => { event.stopPropagation(); setBackupFailed(!onStartOver()); }}>用這一版重新開始</button>}
        <button type="button" className="lt-opt" onClick={(event) => { event.stopPropagation(); onDismiss(); }}>知道了</button>
      </div>
    </div>
  );
}

// ───────────────────────── calibration ─────────────────────────

const CALIBRATION_PROMPT = '先確認一下聲音的方向';
const CALIBRATION: { at: number; text?: string; cue?: { dir: 'left' | 'right' | 'back' | 'front'; text: string } }[] = [
  { at: 400, text: CALIBRATION_PROMPT },
  { at: 2600, text: '左邊', cue: { dir: 'left', text: '叩' } },
  { at: 4800, text: '右邊', cue: { dir: 'right', text: '叩' } },
  { at: 7000, text: '如果左右反了，耳機可能戴反了' },
  { at: 9600, text: '後面', cue: { dir: 'back', text: '叩' } },
  { at: 11800, text: '前後分不太出來也沒關係' },
  { at: 14400, text: '慢慢聽就會熟悉了' },
  { at: 17000 },
];

/** `again`: run from the menu over a paused scene, whose ambience stays as it is. */
function Calibration({ audio, onDone, again = false }: { audio: AudioEngine; onDone: () => void; again?: boolean }) {
  const [running, setRunning] = useState(again);
  const [step, setStep] = useState(-1);
  const done = useRef(false);
  // Held in a ref: a caller passing a fresh callback each render must not restart the test's timers.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const finish = useCallback(() => { if (!done.current) { done.current = true; onDoneRef.current(); } }, []);
  useEffect(() => {
    if (!running) return;
    if (!again) audio.setAmbience(['room_tone'], 1500);
    let next = 0;
    let elapsed = 0;
    let visibleSince: number | null = null;
    let timer: number | undefined;
    const pause = () => {
      window.clearTimeout(timer);
      if (visibleSince !== null) elapsed += Date.now() - visibleSince;
      visibleSince = null;
    };
    const schedule = () => {
      if (visibleSince === null) return;
      const entry = CALIBRATION[next];
      const remaining = entry.at - elapsed - (Date.now() - visibleSince);
      timer = window.setTimeout(() => {
        if (document.hidden) { pause(); return; }
        const index = next++;
        if (next === CALIBRATION.length) { finish(); return; }
        setStep(index);
        if (entry.cue) audio.play('cane_tap', { dir: entry.cue.dir, dist: 'mid' }, { gain: 1 });
        schedule();
      }, Math.max(0, remaining));
    };
    const onVisibility = () => {
      if (document.hidden) pause();
      else if (!done.current && visibleSince === null) {
        visibleSince = Date.now();
        schedule();
      }
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      pause();
    };
  }, [again, audio, finish, running]);
  // Focus the stage so a key held from the title cannot activate a choice.
  const ref = useRef<HTMLDivElement>(null);
  const testButton = useRef<HTMLButtonElement>(null);
  const skipButton = useRef<HTMLButtonElement>(null);
  useModal(ref, undefined, again);
  useEffect(() => { if (!again) ref.current?.focus({ preventScroll: true }); }, [again, running]);
  const chooseDirection = (event: ReactKeyboardEvent) => {
    if (running || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    (event.key === 'ArrowLeft' ? testButton : skipButton).current?.focus();
  };
  useEffect(() => {
    const down = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.repeat) finish(); };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [finish]);
  const entry = step >= 0 ? CALIBRATION[step] : undefined;
  const text = running ? entry?.text : CALIBRATION_PROMPT;
  const place = entry?.cue ? placeOf({ dir: entry.cue.dir, dist: 'mid' }) : null;
  return (
    <div ref={ref} className="lt-stage lt-calib" onKeyDown={chooseDirection} tabIndex={-1} role={again ? 'dialog' : 'region'} aria-modal={again || undefined} aria-label="聲音測試">
      {place && entry?.cue && <><div key={`r${step}`} className="lt-ripple" style={{ left: place.left, top: place.top }} /><span key={`c${step}`} className="lt-p kind-sfx dist-mid" style={{ left: place.left, top: place.top }} aria-hidden="true">{entry.cue.text}</span></>}
      <div className="lt-center">
        <div aria-live="polite">
          {text && <div key={step} className="lt-line kind-narr revealed"><p className="lt-text"><span className="lt-phrase">{text}</span></p></div>}
        </div>
        <div className="lt-calib-actions">
          {!running && <button ref={testButton} type="button" className="lt-opt" onClick={() => setRunning(true)}>測試</button>}
          <button ref={skipButton} type="button" className="lt-opt" aria-keyshortcuts="Escape" onClick={finish}>跳過</button>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── memory layer ─────────────────────────

// Before the first midnight reset, nothing in the UI may hint that the day repeats.
function memoryMeta(memory: Memory, looped: boolean): string {
  return [looped ? `第${toChineseNumber(memory.loop)}次` : '', memory.clock, memory.place, memory.label].filter(Boolean).join(' · ');
}

type CornerNote = 'stored' | 'menu';

/** What she carries: opened from the 「」 button, on its own, never mixed into the menu. */
function MemoryPanel({ director, onClose }: { director: Director; onClose: () => void }) {
  const save = director.save;
  const box = useRef<HTMLDivElement>(null);
  // Focus lands on the heading, not on the first 放下, so opening it can never drop a line by accident.
  useModal(box, '#lt-memory-head');
  return (
    <div ref={box} className="lt-overlay" role="dialog" aria-modal="true" aria-labelledby="lt-memory-head" tabIndex={-1} onPointerUp={(event) => event.stopPropagation()}>
      <div className="lt-overlay-head" id="lt-memory-head" role="heading" aria-level={2} tabIndex={-1}>記憶</div>
      <div className="lt-panel">
        <div className="lt-count">{save.memories.length} ／ {MEMORY_CAPACITY}</div>
        {save.memories.length === 0 && <div className="lt-empty">還沒有記住任何一句<br />如果想要，長按一句話<br />以後或許用得上</div>}
        {[...save.memories].reverse().map((memory) => (
          <div className="lt-mem" key={memory.key}>
            <div className="lt-mem-body">
              <div className={`lt-mem-text kind-${memory.kind}`} id={`lt-mem-${memory.key}`}>{unstop(memory.kind === 'me' ? `「${memory.text}」` : memory.text)}</div>
              <div className="lt-mem-meta">{memoryMeta(memory, save.loop > 1)}</div>
            </div>
            <button type="button" className="lt-mem-drop" id={`lt-drop-${memory.key}`} aria-labelledby={`lt-drop-${memory.key} lt-mem-${memory.key}`} onClick={() => director.releaseMemory(memory.key)}>放下</button>
          </div>
        ))}
      </div>
      <button type="button" className="lt-close" onClick={onClose}>返回</button>
    </div>
  );
}

type MenuTab = 'chapters' | 'settings' | 'refs';
const MENU_TABS: [MenuTab, string][] = [['chapters', '章節'], ['settings', '設定'], ['refs', '參考資料']];

/** The game's own menu, from the small dot: chapters, settings, credits. */
function Menu({ director, previousVolumes, tab, onTab: setTab, onClose, onTitle, onSettings, onCalibrate, dev, titleSettings }: { titleSettings: boolean; director: Director; previousVolumes: Partial<Record<VolumeKey, number>>; tab: MenuTab; onTab: (tab: MenuTab) => void; onClose: () => void; onTitle: () => void; onSettings: () => void; onCalibrate: () => void; dev: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, titleSettings ? undefined : '[role="tab"][aria-selected="true"]');
  const confirmButton = useRef<HTMLButtonElement>(null);
  // The button is swapped for its confirmation: focus follows, so it is not dropped onto the page.
  useEffect(() => { if (confirm) confirmButton.current?.focus(); }, [confirm]);
  const save = director.save;
  const settings = director.settings;
  const set = (patch: Partial<typeof settings>) => { director.updateSettings(patch); onSettings(); };
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const change = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  // Tabs: left and right arrows (Home, End) move between them and open the one they land on.
  const onTabKey = (event: ReactKeyboardEvent) => {
    const at = MENU_TABS.findIndex(([key]) => key === tab);
    const last = MENU_TABS.length - 1;
    const to = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setTab(MENU_TABS[to][0]);
    box.current?.querySelector<HTMLElement>(`#lt-tab-${MENU_TABS[to][0]}`)?.focus();
  };
  return (
    <div ref={box} className="lt-overlay" role="dialog" aria-modal="true" aria-label={titleSettings ? '設定' : '選單'} onKeyDown={(event) => { if (titleSettings && event.key === 'Escape' && !event.repeat) onClose(); }} tabIndex={-1} onPointerUp={(event) => event.stopPropagation()}>
      {titleSettings ? <h1 className="lt-settings-heading">設定</h1> : <div className="lt-tabs" role="tablist" aria-label="選單" onKeyDown={onTabKey}>
        {MENU_TABS.map(([key, name]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`lt-tab-${key}`}
            aria-selected={tab === key}
            aria-controls="lt-tabpanel"
            tabIndex={tab === key ? 0 : -1}
            className={`lt-tab${tab === key ? ' on' : ''}`}
            onClick={() => setTab(key)}
          >
            {name}
          </button>
        ))}
      </div>}
      <div className="lt-tabpanel" role={titleSettings ? undefined : 'tabpanel'} id="lt-tabpanel" aria-labelledby={titleSettings ? undefined : `lt-tab-${tab}`}>
        {tab === 'settings' && (
          <div className="lt-panel">
            <section className="lt-settings-section" aria-labelledby="lt-settings-volume">
              <h2 id="lt-settings-volume">音量</h2>
              <Toggle label="聲音" on={settings.audio} onChange={(audio) => set({ audio })} />
              {VOLUME_CONTROLS.map(([key, label]) => (
                <Slider
                  key={key}
                  label={label}
                  value={settings[key]}
                  restoreVolume={previousVolumes[key] ?? DEFAULT_SETTINGS[key]}
                  onChange={(next) => {
                    if (next === 0 && settings[key] > 0) previousVolumes[key] = settings[key];
                    set({ [key]: next });
                  }}
                />
              ))}
              <div className="lt-row"><span id="lt-calib-row">聲音測試</span><button type="button" className="lt-opt" aria-describedby="lt-calib-row" onClick={onCalibrate}>再聽一次</button></div>
            </section>
            <section className="lt-settings-section" aria-labelledby="lt-settings-display">
              <h2 id="lt-settings-display">顯示</h2>
              {fullscreenAvailable() && <Toggle label="全螢幕" on={full} onChange={setFullscreen} />}
              <Toggle label="畫面晃動與閃光" on={settings.motion} onChange={(motion) => set({ motion })} />
              <Toggle label="聲音來源" on={settings.soundLabels} onChange={(soundLabels) => set({ soundLabels })} />
              <Options
                label="字體大小"
                value={settings.fontSize}
                options={(Object.keys(FONT_SIZES) as FontSize[]).map((size) => [size, FONT_SIZES[size].label])}
                onChange={(fontSize) => set({ fontSize })}
              />
            </section>
            <section className="lt-settings-section" aria-labelledby="lt-settings-play">
              <h2 id="lt-settings-play">操作與閱讀</h2>
              <Toggle label="震動" on={settings.vibration} onChange={(vibration) => set({ vibration })} />
              <Toggle label="手機讀屏念出來" on={settings.reader} onChange={(reader) => set({ reader })} />
              <Toggle label="聽過的話自動放快" on={settings.fastHeard} onChange={(fastHeard) => set({ fastHeard })} />
              <Toggle label="選擇不倒數" on={settings.untimedChoices} onChange={(untimedChoices) => set({ untimedChoices })} />
              <TextSpeedSlider value={settings.textSpeed} onChange={(textSpeed) => set({ textSpeed })} />
              <Options label="自動閱讀" value={settings.autoAdvance ? 'auto' : 'manual'} options={[['auto', '自動'], ['manual', '手動']]} onChange={(mode) => set({ autoAdvance: mode === 'auto' })} />
            </section>
            {!titleSettings && <section className="lt-settings-section" aria-labelledby="lt-settings-progress">
              <h2 id="lt-settings-progress">遊戲進度</h2>
              <div className="lt-row"><span>回到標題</span><button type="button" className="lt-opt" aria-label="回到標題" onClick={onTitle}>回去</button></div>
              <div className="lt-row"><span>{save.loop > 1 ? '從第一個十月三日重新開始' : '從頭開始'}</span>
                {confirm
                  ? <button ref={confirmButton} type="button" className="lt-opt lt-danger" onClick={() => { setConfirm(false); director.forgetAll(); onTitle(); }}>確定，全部忘記</button>
                  : <button type="button" className="lt-opt" onClick={() => setConfirm(true)}>清除進度</button>}
              </div>
            </section>}
          </div>
        )}
        {tab === 'chapters' && <Chapters director={director} dev={dev} onPicked={onClose} />}
        {tab === 'refs' && <References />}
      </div>
      <button type="button" className="lt-close" onClick={onClose}>返回</button>
      <div className="lt-version">版本 {import.meta.env.VITE_BUILD_VERSION || presentation.version}</div>
    </div>
  );
}

// ───────────────────────── chapter list ─────────────────────────

function Chapters({ director, dev, onPicked }: { director: Director; dev: boolean; onPicked: () => void }) {
  const save = director.save;
  const list = director.chapterList;
  const target = director.progressChapter;
  const targetIndex = list.findIndex((chapter) => chapter.key === target);
  const numeral = (key: string) => CHAPTER_NUMERALS[key] ?? key;
  // Starting the day over asks twice; before the first midnight it is not offered at all, since nothing may yet hint
  // that the day comes back.
  const [confirm, setConfirm] = useState<string | null>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirm) confirmButton.current?.focus({ preventScroll: true }); }, [confirm]);
  const restart = (key: string) => key === target && !save.replay;
  const action = (key: string, index: number) => {
    if (key === target) return save.replay ? '現在回去' : confirm === key ? '確定，從早上重來' : '從早上重來';
    return index < targetIndex ? '回去這一天' : '跳過去';
  };
  const pick = (key: string) => {
    if (restart(key) && confirm !== key) { setConfirm(key); return; }
    setConfirm(null);
    director.selectChapter(key);
    onPicked();
  };
  return (
    <div className="lt-panel">
      {save.replay
        ? <div className="lt-empty">現在在{numeral(save.chapter)}，這一天過了午夜，會回到{numeral(target)}</div>
        : save.loop > 1 && <div className="lt-empty">我想<br />回到「{numeral(target)}」</div>}
      {list.map((chapter, index) => {
        const open = dev || save.reached.includes(chapter.key);
        const now = chapter.key === save.chapter;
        return (
          <div className="lt-row" key={chapter.key}>
            <span id={`lt-ch-${chapter.key}`}>{numeral(chapter.key)}　{open ? chapter.title : '……'}{now ? '　·　現在' : ''}</span>
            {open && !(restart(chapter.key) && save.loop === 1) && (
              <button ref={confirm === chapter.key ? confirmButton : undefined} type="button" className={`lt-opt${confirm === chapter.key ? ' lt-danger' : ''}`} id={`lt-ch-go-${chapter.key}`} aria-labelledby={`lt-ch-go-${chapter.key} lt-ch-${chapter.key}`} onClick={() => pick(chapter.key)}>
                {action(chapter.key, index)}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

const FONTS = [
  { name: '霞鶩文楷 TC', author: 'LXGW WenKai Project Authors', url: 'https://github.com/lxgw/LxgwWenkaiTC' },
  { name: '流行點陣體16 FashionBitmap16', author: '字言字型 Luke Liu', url: 'https://github.com/scott0107000/FashionBitmap16' },
  { name: '源雲明體 GenWanMin2 TW', author: 'ButTaiwan', url: 'https://github.com/ButTaiwan/genwan-font' },
  { name: '思源黑體 Noto Sans CJK TC', author: 'Adobe / Google', url: 'https://github.com/notofonts/noto-cjk' },
];

const WRITING = [
  { name: 'speak-human-tw', author: 'Raymondhou0917', url: 'https://github.com/Raymondhou0917/speak-human-tw', note: '去掉 AI 腔，用台灣的說法' },
  { name: 'i-have-adhd-zh-tw', author: 'panda850819', url: 'https://github.com/panda850819/i-have-adhd-zh-tw', note: '先講重點，句子短而完整' },
];

// CREDITS.md is fetched once per session, the first time the tab opens.
let soundSources: Promise<SoundSource[]> | undefined;
function loadSoundSources(): Promise<SoundSource[]> {
  soundSources ??= fetch(sampleUrl('CREDITS.md'))
    .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.text(); })
    .then(parseSoundSources)
    .catch((error: unknown) => { soundSources = undefined; throw error; });
  return soundSources;
}

function References() {
  const [sources, setSources] = useState<SoundSource[] | 'loading' | 'failed'>('loading');
  useEffect(() => {
    let live = true;
    loadSoundSources().then((list) => { if (live) setSources(list); }, () => { if (live) setSources('failed'); });
    return () => { live = false; };
  }, []);
  const link = (url: string, text: string) => <a href={url} target="_blank" rel="noreferrer">{text}</a>;
  const sourceGroup = (kind: SoundSource['kind'], head: string) => Array.isArray(sources) && (
    <details className="lt-credits">
      <summary className="lt-credits-head">{head}</summary>
      <div className="lt-credits-body">
        {sources.filter((source) => source.kind === kind).map((source) => (
          <div className="lt-credit" key={source.url}>
            <span className="lt-credit-use">{source.uses.join('、')}</span>
            {link(source.url, source.title)}
            <span> — {source.author}{source.license === 'CC0' ? '' : `，${source.license}`}</span>
          </div>
        ))}
      </div>
    </details>
  );
  return (
    <div className="lt-panel">
      <details className="lt-credits">
        <summary className="lt-credits-head">聲音</summary>
        <div className="lt-credits-body">
          <div className="lt-credit">
            錄音都來自 {link('https://freesound.org', 'Freesound')}，大多是 CC0，不必標示作者，這裡還是全部列出。每段都經過裁切、淡入淡出、調整音量；沒有錄音或錄音還沒載入的聲音，由瀏覽器當場合成。
          </div>
        </div>
      </details>
      <details className="lt-credits">
        <summary className="lt-credits-head">需要標示作者的錄音</summary>
        <div className="lt-credits-body">
          {ATTRIBUTION_CREDITS.map((credit) => (
            <div className="lt-credit" key={credit.url}>
              <span className="lt-credit-use">{credit.use}</span>
              {link(credit.url, credit.title)}
              <span> — {credit.author}，</span>
              {link(credit.licenseUrl, credit.license)}
              <span>，已裁切、濾波、調整音量</span>
            </div>
          ))}
        </div>
      </details>
      {sources === 'loading' && <div className="lt-credits"><div className="lt-credit">清單讀取中……</div></div>}
      {sources === 'failed' && <div className="lt-credits"><div className="lt-credit">清單讀不到，可以直接看{link(sampleUrl('CREDITS.md'), '完整清單')}</div></div>}
      {sourceGroup('amb', '環境音')}
      {sourceGroup('sfx', '音效')}
      {Array.isArray(sources) && <div className="lt-credits"><div className="lt-credit">每段錄音的來源和處理方式，都寫在{link(sampleUrl('CREDITS.md'), '完整清單')}裡</div></div>}
      <details className="lt-credits">
        <summary className="lt-credits-head">字型</summary>
        <div className="lt-credits-body">
          {FONTS.map((font) => (
            <div className="lt-credit" key={font.url}>{link(font.url, font.name)}<span> — {font.author}，SIL Open Font License 1.1</span></div>
          ))}
        </div>
      </details>
      <details className="lt-credits">
        <summary className="lt-credits-head">寫作參考</summary>
        <div className="lt-credits-body">
          {WRITING.map((ref) => (
            <div className="lt-credit" key={ref.url}>
              <span className="lt-credit-use">{ref.note}</span>
              {link(ref.url, ref.name)}<span> — {ref.author}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/**
 * 開／關 as one switch named by its row: a screen reader hears 「聲音，開關，開啟」. A click on either word sets it to
 * that word; the keyboard (or a screen reader) flips it.
 */
function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (value: boolean) => void }) {
  const id = useId();
  return (
    <div className="lt-row">
      <span id={id}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        className="lt-switch"
        onClick={(event) => {
          const picked = (event.target as HTMLElement).closest<HTMLElement>('[data-value]')?.dataset.value;
          onChange(picked ? picked === 'on' : !on);
        }}
      >
        <span data-value="on" className={`lt-opt${on ? ' on' : ''}`}>開</span>
        <span data-value="off" className={`lt-opt${!on ? ' on' : ''}`}>關</span>
      </button>
    </div>
  );
}

/** A volume, shown and read out as a percentage. */
function Slider({ label, value, restoreVolume, onChange }: { label: string; value: number; restoreVolume: number; onChange: (value: number) => void }) {
  const id = useId();
  const muted = value === 0;
  const valueText = `${Math.round(value * 100)}%`;
  return (
    <div className="lt-row">
      <span id={id}>{label}</span>
      <span className="lt-range-with lt-volume">
        <button
          type="button"
          className="lt-volume-mute"
          aria-label={`${label}靜音`}
          aria-pressed={muted}
          title={muted ? '解除靜音' : '靜音'}
          onClick={() => onChange(muted ? restoreVolume : 0)}
        >
          <svg className="lt-volume-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 9h4l5-4v14l-5-4H3z" />
            {muted ? <path d="m16 10 4 4m0-4-4 4" /> : <path d="M16 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" />}
          </svg>
        </button>
        <input
          className="lt-range"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={value}
          aria-labelledby={id}
          aria-valuetext={valueText}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <span className="lt-range-value" aria-hidden="true">{valueText}</span>
      </span>
    </div>
  );
}

/**
 * How fast the words come in, in characters per second, slow on the left; the far right end is 立即 (all at once).
 * The number is shown beside it, so a pace can be told to someone and set again.
 */
function TextSpeedSlider({ value, onChange }: { value: TextSpeed; onChange: (value: TextSpeed) => void }) {
  const id = useId();
  const instant = TEXT_CPS_MAX + 1;
  const cps = value === 'instant' ? instant : Math.round(value);
  const said = cps === instant ? '立即' : `每秒 ${cps} 字`;
  return (
    <div className="lt-row">
      <span id={id}>文字速度</span>
      <span className="lt-range-with">
        <span className="lt-range-value" aria-hidden="true">{said}</span>
        <input
          className="lt-range"
          type="range"
          min={TEXT_CPS_MIN}
          max={instant}
          step={1}
          value={cps}
          aria-labelledby={id}
          aria-valuetext={said}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(next >= instant ? 'instant' : next);
          }}
        />
      </span>
    </div>
  );
}

/** One of a few: a group named by its row, the chosen one pressed. */
function Options<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  const id = useId();
  return (
    <div className="lt-row">
      <span id={id}>{label}</span>
      <div className="lt-opts" role="group" aria-labelledby={id}>
        {options.map(([key, text]) => (
          <button key={key} type="button" className={`lt-opt${value === key ? ' on' : ''}`} aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

/** Memory full: which line to let go. It floats under the line she is hearing, laid out like the recall list. */
function KeepPrompt({ director, memory, behind }: { director: Director; memory: Memory; behind: boolean }) {
  const short = (text: string, n: number) => { const shown = unstop(text); return shown.length > n ? `${shown.slice(0, n)}……` : shown; };
  const box = useRef<HTMLDivElement>(null);
  // Focus starts on 這次不記了, the one choice that loses nothing.
  useModal(box);
  return (
    <div
      ref={box}
      className="lt-recall lt-keep"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lt-keep-head"
      aria-describedby="lt-keep-hint"
      tabIndex={-1}
      onPointerUp={(event) => event.stopPropagation()}
      onKeyDown={(event) => arrowsBetween(event, '.lt-recall-item')}
      {...inertProps(behind)}
    >
      <div className="lt-recall-head" id="lt-keep-head">記不下了</div>
      <div className="lt-recall-hint" id="lt-keep-hint">要放掉哪一句，換成「{short(memory.text, 14)}」？</div>
      <button type="button" className="lt-recall-cancel" onClick={() => director.skipKeep()}>這次不記了</button>
      <div className="lt-recall-list">
        {director.save.memories.map((existing) => (
          <button key={existing.key} type="button" className="lt-recall-item" aria-label={unstop(existing.text)} onClick={() => director.releaseMemory(existing.key)}>
            <span className="lt-recall-text">{short(existing.text, 22)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────── endings ─────────────────────────

const ENDINGS: Record<'a' | 'c', { lines: string[]; mark: string }> = {
  c: { lines: ['十月四日'], mark: '結局 C' },
  a: { lines: ['十月四日', '舊車站的牆裡，還有一點點聲音'], mark: '結局 A' },
};

/** Who made the sounds and letters, said slowly after the ending: CC BY recordists by name, fonts by license. */
const ENDING_RECORDISTS = [...new Set(ATTRIBUTION_CREDITS.map((credit) => credit.author))];

function Ending({ which, onBack }: { which: 'a' | 'c'; onBack: () => void }) {
  const ending = ENDINGS[which];
  // Focus moves onto the ending's heading, so a screen reader starts reading it rather than the page behind.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const at = (step: number) => ({ animationDelay: `${800 + step * 2600}ms` });
  const after = ending.lines.length;
  return (
    <div className="lt-ending">
      <h1 ref={heading} className="lt-ending-line lt-ending-heading" tabIndex={-1} style={at(0)}>{ending.lines[0]}</h1>
      {ending.lines.slice(1).map((line, index) => <div key={line} className="lt-ending-line" style={at(index + 1)}>{line}</div>)}
      <div className="lt-ending-mark" style={{ animationDelay: `${800 + after * 2600 + 1200}ms` }}>{ending.mark}</div>
      <div className="lt-ending-mark" style={{ animationDelay: `${800 + after * 2600 + 2600}ms` }}>灰潮鎮：第七封信</div>
      <div className="lt-ending-credits" style={{ animationDelay: `${800 + after * 2600 + 4600}ms` }}>
        <div className="lt-ending-credits-roll" style={{ animationDelay: `${800 + after * 2600 + 5600}ms` }}>
          <div className="lt-ending-credits-head">聲音</div>
          {ENDING_RECORDISTS.map((author) => <div key={author}>{author}（CC BY）</div>)}
          <div>其餘錄音來自 Freesound（CC0）</div>
          <div className="lt-ending-credits-head">字體</div>
          {FONTS.map((font) => <div key={font.name}>{font.name}（SIL OFL 1.1）</div>)}
        </div>
      </div>
      <button type="button" className="lt-ending-back" style={{ animationDelay: `${800 + after * 2600 + 6600}ms` }} onClick={onBack}>謝謝你聽完　·　回到標題</button>
    </div>
  );
}

