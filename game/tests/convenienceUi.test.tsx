import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { GameApp } from '../src/GameApp';
import type { Director, View } from '../src/engine/director';
import { BACKUP_KEY, NEWER_KEY, SAVE_KEY, SAVE_VERSION, freshSave, writeSave } from '../src/engine/save';

vi.mock('../src/audio/engine', async () => ({ createAudioEngine: (await import('./harness')).silentAudio }));

type Game = { director: Director; setScreen: (screen: string) => void };

let container: HTMLDivElement;
let root: Root;

function render(): Game {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root.render(<GameApp storage={localStorage} />));
  return (window as unknown as { __game: Game }).__game;
}

function mountPlaying(): Game {
  writeSave(localStorage, { ...freshSave(), started: true, calibrated: true });
  const game = render();
  flushSync(() => game.setScreen('play'));
  game.director.setPaused(true);
  Object.assign(game.director.view, { phase: 'scene', center: null, echo: null, choice: null, periph: [], ripples: [] } satisfies Partial<View>);
  flushSync(() => game.director.updateSettings({}));
  return game;
}

function show(game: Game, patch: Partial<View>) {
  Object.assign(game.director.view, patch);
  flushSync(() => game.director.updateSettings({}));
}

const press = (key: string, target: EventTarget = document.activeElement ?? window, init?: KeyboardEventInit) => {
  flushSync(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })); });
};
const release = (key: string, target: EventTarget = document.activeElement ?? window) => {
  flushSync(() => { target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true })); });
};
function pointer(type: string, id: number, target: EventTarget = container.querySelector('.lt-stage')!) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId: id, pointerType: 'touch' });
  flushSync(() => { target.dispatchEvent(event); });
}
const button = (name: string) => {
  const found = [...container.querySelectorAll<HTMLElement>('button')].find((el) => el.textContent === name || el.getAttribute('aria-label') === name);
  expect(found, name).toBeDefined();
  return found!;
};
const settle = async () => { for (let i = 0; i < 3; i++) await new Promise((resolve) => window.setTimeout(resolve, 0)); };

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  localStorage.clear();
});

describe('清除進度', () => {
  it('forgets everything and goes back to the title, where a tap starts the first day over', () => {
    const game = mountPlaying();
    game.director.save.heard = ['c1_open#1'];
    game.director.save.knowledge = ['k_in_station_hall'];
    press('Escape');
    flushSync(() => button('清除進度').click());
    flushSync(() => button('確定，全部忘記').click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('.lt-title')).not.toBeNull();
    expect(game.director.save).toMatchObject({ started: false, chapter: '1', heard: [], knowledge: [] });
    expect(JSON.parse(localStorage.getItem(SAVE_KEY)!)).toMatchObject({ started: false, heard: [] });
  });
});

describe('fast-forward controls', () => {
  it('holding F fast-forwards; letting go, or any other key, stops it', () => {
    const game = mountPlaying();
    game.director.setPaused(false);
    press('f', window);
    expect(game.director.view.skipping).toBe(true);
    expect(container.querySelector('.lt-skip')!.getAttribute('role')).toBe('status');
    expect(container.querySelector('.lt-skip')!.textContent).toBe('快轉中');
    release('f', window);
    expect(game.director.view.skipping).toBe(false);
    press('F', window);
    expect(game.director.view.skipping).toBe(true);
    press('ArrowLeft', window);
    expect(game.director.view.skipping).toBe(false);
  });

  it('a two-finger tap fast-forwards and is not also a tap; a one-finger tap stops it', () => {
    const game = mountPlaying();
    game.director.setPaused(false);
    const hurry = vi.spyOn(game.director, 'hurry');
    pointer('pointerdown', 1);
    pointer('pointerdown', 2);
    expect(game.director.view.skipping).toBe(true);
    pointer('pointerup', 1);
    pointer('pointerup', 2);
    expect(hurry).not.toHaveBeenCalled();
    expect(game.director.view.skipping).toBe(true);
    return settle().then(() => {
      pointer('pointerdown', 3);
      expect(game.director.view.skipping).toBe(false);
    });
  });

  it('a hidden-until-focused button does it too, and says when there is nothing heard to go past', () => {
    const game = mountPlaying();
    game.director.setPaused(false);
    const forward = button('快轉聽過的話');
    expect(forward.getAttribute('aria-keyshortcuts')).toBe('F');
    show(game, { choice: { key: 9, options: [{ text: '「好。」', index: 0 }], startedAt: 0 } });
    flushSync(() => forward.click());
    expect(game.director.view.skipping).toBe(false);
    expect([...container.querySelectorAll('[aria-live="polite"]')].some((el) => el.textContent === '這裡還沒聽過，不能快轉')).toBe(true);
  });
});

describe('a timed choice says what running out does', () => {
  it('to a screen reader, through the question group', () => {
    const game = mountPlaying();
    show(game, { focus: 'main', choice: { key: 3, options: [{ text: '「好。」', index: 0 }, { text: '「我自己去。」', index: 1 }], startedAt: 0, timeout: 6, fallback: '「我自己去。」' } });
    const group = container.querySelector('.lt-choices')!;
    expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toBe('時間到了還沒選，就會選「我自己去」');
    show(game, { focus: 'main', choice: { key: 4, options: [{ text: '「好。」', index: 0 }], startedAt: 0, timeout: 6, fallback: 'silence' } });
    const silent = container.querySelector('.lt-choices')!;
    expect(document.getElementById(silent.getAttribute('aria-describedby')!)?.textContent).toBe('時間到了還沒選，就當作沉默');
    show(game, { focus: 'main', choice: { key: 5, options: [{ text: '「好。」', index: 0 }], startedAt: 0 } });
    expect(container.querySelector('.lt-choices')!.hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('save notice on the title', () => {
  it('a newer build’s save: says progress will not be kept, and can start over here', () => {
    const raw = JSON.stringify({ ...freshSave(), version: SAVE_VERSION + 1, started: true });
    localStorage.setItem(SAVE_KEY, raw);
    const game = render();
    const note = container.querySelector('.lt-save-note')!;
    expect(note.getAttribute('role')).toBe('alert');
    expect(note.textContent).toContain('這份存檔來自比較新的版本，這次的進度不會存。');
    // Not inside the title's whole-screen button: its own controls stay reachable.
    expect(note.closest('[role="button"]')).toBeNull();
    flushSync(() => button('用這一版重新開始').click());
    expect(localStorage.getItem(NEWER_KEY)).toBe(raw);
    expect(JSON.parse(localStorage.getItem(SAVE_KEY)!).version).toBe(SAVE_VERSION);
    expect(game.director.view.saveProblem).toBeNull();
    expect(container.querySelector('.lt-save-note')).toBeNull();
  });

  it('offers to try the newer-save backup again when storage refuses it', () => {
    const raw = JSON.stringify({ ...freshSave(), version: SAVE_VERSION + 1, started: true });
    localStorage.setItem(SAVE_KEY, raw);
    const game = render();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    try {
      flushSync(() => button('用這一版重新開始').click());
      expect(container.querySelector('.lt-save-note [role="status"]')).not.toBeNull();
      expect(localStorage.getItem(SAVE_KEY)).toBe(raw);
      expect(game.director.view.saveProblem).toBe('newer');
    } finally {
      full.mockRestore();
    }
    flushSync(() => button('用這一版重新開始').click());
    expect(localStorage.getItem(NEWER_KEY)).toBe(raw);
    expect(container.querySelector('.lt-save-note')).toBeNull();
  });

  it('an unreadable save: one sentence and 知道了', () => {
    localStorage.setItem(SAVE_KEY, '{not json');
    const game = render();
    const note = container.querySelector('.lt-save-note')!;
    expect(note.textContent).toContain('存檔讀不出來，只好從頭開始。');
    flushSync(() => button('知道了').click());
    expect(game.director.view.saveProblem).toBeNull();
    expect(container.querySelector('.lt-save-note')).toBeNull();
  });

  it('a save restored from the backup is news, not an alarm', () => {
    writeSave(localStorage, { ...freshSave(), started: true, chapter: '2', reached: ['1', '2'] });
    // A clean load keeps a backup; then the main copy goes bad.
    render();
    flushSync(() => root.unmount());
    container.remove();
    localStorage.setItem(SAVE_KEY, '{broken');
    render();
    const note = container.querySelector('.lt-save-note')!;
    expect(note.getAttribute('role')).toBe('status');
    expect(note.textContent).toContain('換回了上一次的備份');
  });

  it('a write that fails mid-play is said once, and 知道了 puts it away for the session', () => {
    const game = mountPlaying();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    flushSync(() => game.director.updateSettings({ volume: 0.5 }));
    const note = container.querySelector('.lt-save-note')!;
    expect(note.getAttribute('role')).toBe('alert');
    expect(note.textContent).toContain('進度存不下來');
    flushSync(() => button('知道了').click());
    expect(container.querySelector('.lt-save-note')).toBeNull();
    // Still failing: not said again on every line.
    flushSync(() => game.director.updateSettings({ volume: 0.6 }));
    expect(container.querySelector('.lt-save-note')).toBeNull();
    // Working again, then failing again: that is new, and said.
    full.mockRestore();
    flushSync(() => game.director.updateSettings({ volume: 0.7 }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    flushSync(() => game.director.updateSettings({ volume: 0.8 }));
    expect(container.querySelector('.lt-save-note')).not.toBeNull();
    vi.restoreAllMocks();
  });
});

describe('playtest links', () => {
  it.each(['?scene=c1_house', '?chapter=2', '?dev', '?reset&scene=c1_house', '?reset&scene=unknown_scene', '?tension=70'])(
    'leaves the normal save and backup intact when opened with %s',
    async (search) => {
      const main = { ...freshSave(), started: true, calibrated: true, chapter: '4', scene: 'c4_train', reached: ['1', '2', '3', '4'] };
      writeSave(localStorage, main);
      const original = localStorage.getItem(SAVE_KEY);
      const backup = localStorage.getItem(BACKUP_KEY);
      const path = window.location.pathname;
      window.history.replaceState(null, '', path + search);
      try {
        const { director } = render();
        flushSync(() => container.querySelector<HTMLElement>('.lt-title')!.click());
        flushSync(() => button(director.save.started ? '繼續遊戲' : '遊戲開始').click());
        await new Promise((resolve) => window.setTimeout(resolve, 950));
        expect(container.querySelector('.lt-stage')).toBeTruthy();
        flushSync(() => director.updateSettings({ volume: 0.2 }));
        expect(director.settings.volume).toBe(0.2);
        expect(localStorage.getItem(SAVE_KEY)).toBe(original);
        expect(localStorage.getItem(BACKUP_KEY)).toBe(backup);
      } finally {
        window.history.replaceState(null, '', path);
      }
    },
  );
});

describe('interrupted play input', () => {
  it('a held Escape does not reopen or close a menu repeatedly', () => {
    mountPlaying();
    press('Escape');
    press('Escape', window, { repeat: true });
    expect(container.querySelector('[role="dialog"][aria-label="選單"]')).not.toBeNull();
  });

  it('reserves modified digits and ignores repeats for story choices', () => {
    const game = mountPlaying();
    show(game, { choice: { key: 3, options: [{ text: '「好。」', index: 0 }], startedAt: 0 } });
    const choose = vi.spyOn(game.director, 'choose');
    press('1', window, { metaKey: true });
    press('1', window, { repeat: true });
    expect(choose).not.toHaveBeenCalled();
    press('1', window);
    expect(choose).toHaveBeenCalledWith(0);
  });

  it('stops fast-forward upon losing focus before keyup', () => {
    const game = mountPlaying();
    game.director.setPaused(false);
    press('f', window);
    expect(game.director.view.skipping).toBe(true);
    flushSync(() => { window.dispatchEvent(new Event('blur')); });
    expect(game.director.view.skipping).toBe(false);
  });

  it('closing a menu while hidden keeps the story paused and remembers elapsed time away', () => {
    const game = mountPlaying();
    game.director.setPaused(false);
    show(game, { waiting: { startedAt: 0, seconds: 20 } });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const visibilityChanged = () => flushSync(() => { document.dispatchEvent(new Event('visibilitychange')); });
    try {
      press('Escape');
      hidden.mockReturnValue(true);
      visibilityChanged();
      now.mockReturnValue(2_000);
      press('Escape');
      game.director.tick(100);
      expect(game.director.view.t).toBe(0);
      now.mockReturnValue(5_000);
      hidden.mockReturnValue(false);
      visibilityChanged();
      expect(game.director.view.t).toBe(3_000);
    } finally {
      hidden.mockRestore();
      now.mockRestore();
    }
  });
});

it('can pick the tenth memory with the shortcut shown in its row', () => {
  const game = mountPlaying();
  show(game, { recall: { key: 1, memories: Array.from({ length: 10 }, (_, i) => ({
    key: String(i + 1), text: '一句話', kind: 'narr' as const, loop: 1, chapter: '1',
  })) } });
  const recall = vi.spyOn(game.director, 'recallPick');
  expect(container.querySelector('.lt-recall-item:last-child')?.getAttribute('aria-keyshortcuts')).toBe('0');
  press('0');
  expect(recall).toHaveBeenCalledWith('10');
});

it.each([['Infinity', 1], ['1e99', 100], ['20', 20]])('keeps ?fast=%s in the supported range', (fast, expected) => {
  const path = window.location.pathname;
  window.history.replaceState(null, '', path + '?fast=' + fast);
  try {
    expect(render().director.speed).toBe(expected);
  } finally {
    window.history.replaceState(null, '', path);
  }
});
