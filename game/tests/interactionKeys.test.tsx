import { act } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { Director, InteractView } from '../src/engine/director';
import { ARROW_CHORD_MS, DEFAULT_PROMPT, INTERACT_LESSON, Interaction, arrowChord, keyedDirection } from '../src/ui/Interactions';

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function fakeDirector() {
  return { touchCell: vi.fn(), touchDone: vi.fn(), locatePick: vi.fn(), punchDot: vi.fn(), punchMiss: vi.fn(), punchDone: vi.fn(), approachCall: vi.fn(), holdStart: vi.fn(), holdEnd: vi.fn(), press: vi.fn() };
}

function mount(interact: InteractView) {
  const director = fakeDirector();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root!.render(<Interaction director={director as unknown as Director} interact={interact} />));
  return director;
}

const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  flushSync(() => { target.dispatchEvent(event); });
  return event;
};

const LOCATE: InteractView = { type: 'locate', key: 1, triesLeft: 2, hint: null, wrong: [] };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.unstubAllGlobals();
  if (root) flushSync(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('pointing with the keyboard', () => {
  it('maps the keypad, the letters round S and nothing for S itself', () => {
    const at = (key: string, code = '', mods: Partial<KeyboardEvent> = {}) => keyedDirection({ key, code, ctrlKey: false, metaKey: false, altKey: false, ...mods });
    expect(at('8')).toBe('front');
    expect(at('ArrowUp', 'Numpad8')).toBe('front');
    expect(at('Home', 'Numpad7')).toBe('front-left');
    expect(at('q')).toBe('front-left');
    expect(at('Process', 'KeyC')).toBe('back-right');
    expect(at('d', 'KeyD')).toBe('right');
    expect(at('s', 'KeyS')).toBeUndefined();
    expect(at('w', 'KeyW', { metaKey: true })).toBeUndefined();
    expect(at('ArrowUp', 'ArrowUp')).toBeUndefined();
    expect(arrowChord('front', 'right')).toBe('front-right');
    expect(arrowChord('left', 'back')).toBe('back-left');
    expect(arrowChord('front', 'back')).toBeNull();
  });

  it('one arrow points that way once the chord window has passed', () => {
    const director = mount(LOCATE);
    press('ArrowDown');
    expect(director.locatePick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ARROW_CHORD_MS + 10);
    expect(director.locatePick).toHaveBeenCalledTimes(1);
    expect(director.locatePick).toHaveBeenCalledWith('back');
  });

  it('two arrows together point between them, once', () => {
    const director = mount(LOCATE);
    press('ArrowUp');
    vi.advanceTimersByTime(80);
    press('ArrowRight');
    vi.advanceTimersByTime(400);
    expect(director.locatePick.mock.calls).toEqual([['front-right']]);
  });

  it('two arrows far apart are two turns; a held arrow does not repeat', () => {
    const director = mount(LOCATE);
    press('ArrowLeft');
    vi.advanceTimersByTime(300);
    press('ArrowLeft', { repeat: true });
    press('ArrowDown');
    vi.advanceTimersByTime(300);
    expect(director.locatePick.mock.calls).toEqual([['left'], ['back']]);
  });

  it('the keypad and the letters answer at once', () => {
    const director = mount(LOCATE);
    press('9');
    press('z', { code: 'KeyZ' });
    press('ArrowRight', { code: 'Numpad6' });
    expect(director.locatePick.mock.calls).toEqual([['front-right'], ['back-left'], ['right']]);
  });

  it('the arrows are hers while she points: nothing behind the moment hears them', () => {
    const director = mount(LOCATE);
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const event = press('ArrowDown');
    window.removeEventListener('keydown', behind);
    expect(event.defaultPrevented).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(director.locatePick).toHaveBeenCalledWith('back');
  });

  it('keys inside an open dialog stay the dialog\'s', () => {
    const director = mount(LOCATE);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const inside = document.createElement('button');
    dialog.append(inside);
    document.body.append(dialog);
    expect(press('ArrowDown', {}, inside).defaultPrevented).toBe(false);
    expect(press('8', {}, inside).defaultPrevented).toBe(false);
    vi.advanceTimersByTime(300);
    expect(director.locatePick).not.toHaveBeenCalled();
  });

  it('discards a pending arrow when a dialog blocks pointing', () => {
    const director = mount(LOCATE);
    press('ArrowDown');
    flushSync(() => root!.render(<Interaction director={director as unknown as Director} interact={LOCATE} blocked />));
    vi.advanceTimersByTime(ARROW_CHORD_MS + 10);
    expect(director.locatePick).not.toHaveBeenCalled();
    press('8');
    expect(director.locatePick).not.toHaveBeenCalled();
  });

  it('an immediate direction replaces a pending arrow', () => {
    const director = mount(LOCATE);
    press('ArrowDown');
    press('d', { code: 'KeyD' });
    vi.advanceTimersByTime(ARROW_CHORD_MS + 10);
    expect(director.locatePick.mock.calls).toEqual([['right']]);
  });

  it('leaves modified arrows to the browser', () => {
    const director = mount(LOCATE);
    expect(press('ArrowRight', { metaKey: true }).defaultPrevented).toBe(false);
    vi.advanceTimersByTime(ARROW_CHORD_MS + 10);
    expect(director.locatePick).not.toHaveBeenCalled();
  });

  it('shows eight tappable rings with accessible direction names and no printed labels', () => {
    const director = mount(LOCATE);
    const front = container!.querySelector<HTMLButtonElement>('[aria-label="指向前方"]')!;
    expect(front.getAttribute('aria-keyshortcuts')).toBe('ArrowUp 8 W');
    const spots = container!.querySelectorAll('.lt-locate-spot');
    expect(spots).toHaveLength(8);
    for (const spot of spots) {
      expect(spot.querySelector('.lt-locate-ring')?.getAttribute('aria-hidden')).toBe('true');
      expect(spot.textContent).toBe('');
    }
    expect(container!.querySelector('[aria-label="指向右前方"]')!.getAttribute('aria-keyshortcuts')).toBe('ArrowUp+ArrowRight 9 E');
    front.click();
    expect(director.locatePick).toHaveBeenCalledWith('front');
  });
});

describe('first-time lessons on screen', () => {
  it('shows the lesson only when the moment carries one', () => {
    mount({ ...LOCATE, lesson: true });
    expect(container!.querySelector('.lt-interact-lesson')!.textContent).toBe(INTERACT_LESSON.locate);
    expect(container!.querySelector('.lt-interact-lesson')!.getAttribute('role')).toBe('status');
    flushSync(() => root!.render(<Interaction director={fakeDirector() as unknown as Director} interact={{ type: 'approach', key: 2, lesson: true }} />));
    expect(container!.querySelector('.lt-interact-lesson')!.textContent).toBe('腳步會越來越近。等到最近的那一兩步，再開口。');
    flushSync(() => root!.render(<Interaction director={fakeDirector() as unknown as Director} interact={{ type: 'press', key: 9, done: 0, lesson: true }} />));
    expect(container!.querySelector('.lt-interact-lesson')!.textContent).toBe('她的手壓下去一次，你就按一下。不用數，她會數。');
    flushSync(() => root!.render(<Interaction director={fakeDirector() as unknown as Director} interact={{ type: 'hold', key: 3, seconds: 4, since: null }} />));
    expect(container!.querySelector('.lt-interact-lesson')).toBeNull();
  });
});

describe('the braille slate', () => {
  // Read as [1, 4, 5]: punched from the back, mirrored to [1, 2, 4].
  const PUNCH: InteractView = { type: 'punch', key: 4, cells: [[1, 4, 5]] };

  it('says which dots are to be punched, as the screen shows them', () => {
    mount(PUNCH);
    const labels = [...container!.querySelectorAll('.lt-punch-dot')].map((dot) => dot.getAttribute('aria-label'));
    expect(labels).toEqual(['第 1 點，要打', '第 2 點，要打', '第 3 點', '第 4 點，要打', '第 5 點', '第 6 點']);
  });

  it('a wrong dot slips (sound and buzz from the director) and the note says so; a punched dot is not punched twice', () => {
    const director = mount(PUNCH);
    press('3');
    expect(director.punchMiss).toHaveBeenCalledTimes(1);
    expect(director.punchDot).not.toHaveBeenCalled();
    expect(container!.querySelector('.lt-interact-note')!.textContent).toBe('這一點不用打');
    press('1');
    expect(director.punchDot).toHaveBeenCalledTimes(1);
    expect(container!.querySelector('.lt-interact-note')!.textContent).not.toBe('這一點不用打');
    expect(container!.querySelector('.lt-punch-dot.d1')!.getAttribute('aria-label')).toBe('第 1 點');
    press('1');
    expect(director.punchDot).toHaveBeenCalledTimes(1);
    expect(director.punchMiss).toHaveBeenCalledTimes(1);
  });
});

describe('pressing', () => {
  const PRESS: InteractView = { type: 'press', key: 10, done: 0 };

  it('Space and Enter push once each; a key held down does not keep pushing', () => {
    const director = mount(PRESS);
    expect(press(' ').defaultPrevented).toBe(true);
    press('Enter');
    press(' ', { repeat: true });
    expect(director.press).toHaveBeenCalledTimes(2);
  });

  it('Space let go on the pad (focused by a tap, as Chrome does) is not a second push', () => {
    mount(PRESS);
    const pad = container!.querySelector('.lt-press-pad') as HTMLButtonElement;
    pad.focus();
    const up = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
    pad.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
  });

  it('a tap anywhere on the screen pushes once', () => {
    const director = mount(PRESS);
    (container!.querySelector('.lt-press-pad') as HTMLButtonElement).click();
    expect(director.press).toHaveBeenCalledTimes(1);
  });

  it('leaves shortcuts, other controls and a blocked screen alone', () => {
    const director = mount(PRESS);
    expect(press(' ', { ctrlKey: true }).defaultPrevented).toBe(false);
    const menu = document.createElement('button');
    document.body.append(menu);
    press('Enter', {}, menu);
    expect(director.press).not.toHaveBeenCalled();
    flushSync(() => root!.render(<Interaction director={director as unknown as Director} interact={PRESS} blocked />));
    press(' ');
    (container!.querySelector('.lt-press-pad') as HTMLButtonElement).click();
    expect(director.press).not.toHaveBeenCalled();
  });

  it('says what to do until the first push, then leaves the middle to her count', () => {
    mount(PRESS);
    expect(container!.querySelector('.lt-locate-prompt')!.textContent).toBe(DEFAULT_PROMPT.press);
    flushSync(() => root!.render(<Interaction director={fakeDirector() as unknown as Director} interact={{ ...PRESS, done: 1 }} />));
    expect(container!.querySelector('.lt-locate-prompt')).toBeNull();
  });
});

describe('held interactions', () => {
  it('releases breath even if focus has moved into a menu', () => {
    const director = mount({ type: 'hold', key: 5, seconds: 4, since: null });
    press(' ');
    expect(director.holdStart).toHaveBeenCalledTimes(1);
    const dialog = document.createElement('button');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    dialog.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true }));
    expect(director.holdEnd).toHaveBeenCalledTimes(1);
  });

  it('releases a held key if the window loses focus before keyup', () => {
    const director = mount({ type: 'hold', key: 5, seconds: 4, since: null });
    press(' ');
    window.dispatchEvent(new Event('blur'));
    expect(director.holdEnd).toHaveBeenCalledTimes(1);
  });
});

it('reads a skimmed cell when the finger stays on it', async () => {
  mount({ type: 'touch', key: 6, cells: ['不', '要', '回'], style: 'braille' });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const strip = container!.querySelector('.lt-touch-strip')!;
  const cells = [...strip.querySelectorAll('[data-cell]')];
  cells.forEach((cell, index) => vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue({
    left: 10 + index * 50, right: 50 + index * 50,
  } as DOMRect));
  const pointer = (type: string, x: number) => {
    const event = Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, buttons: 1 }), {
      pointerId: 1, pointerType: 'touch', isPrimary: true,
    });
    return act(async () => { strip.dispatchEvent(event); });
  };
  await pointer('pointerdown', 20);
  await pointer('pointermove', 70);
  expect(cells[1].classList.contains('skim')).toBe(true);
  await act(async () => { vi.advanceTimersByTime(180); });
  expect(cells[1].classList.contains('clear')).toBe(true);
  expect(cells[2].classList.contains('next')).toBe(true);
});


describe('browser shortcuts during interactions', () => {
  it('leaves modified arrows alone while reading', () => {
    const director = mount({ type: 'touch', key: 7, cells: ['不', '要'], style: 'braille' });
    expect(press('ArrowRight', { metaKey: true }).defaultPrevented).toBe(false);
    expect(director.touchCell).not.toHaveBeenCalled();
  });

  it('leaves tab-switching digits alone on the slate', () => {
    const director = mount({ type: 'punch', key: 8, cells: [[4], [4]] });
    expect(press('1', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(director.punchDot).not.toHaveBeenCalled();
  });

  it('does not punch the next cell just because a key is still held', () => {
    const director = mount({ type: 'punch', key: 8, cells: [[4], [4]] });
    press('1');
    press('1', { repeat: true });
    expect(director.punchDot).toHaveBeenCalledTimes(1);
  });
});
