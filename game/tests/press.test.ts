import type { Pos } from '../src/script/types';
import { Director, PRESS_GAP_MS, SHIFT_MS } from '../src/engine/director';
import { freshSave, type GameSave } from '../src/engine/save';
import { buildScript } from '../src/script/validate';
import { silentAudio } from './harness';

// 按壓: one tap, one push of her hands. The script carries on after the last press, or after her hands stop.
const indent = (text: string, spaces: number) => text.trim().split('\n').map((line) => `${' '.repeat(spaces)}${line}`).join('\n');
const chapter = (press: string, extra = '') => `
chapter: 1
title: 測試
start: s1
advance:
  - if: "true"
    to: 1
scenes:
  - id: s1
    beats:
      - press:
${indent(press, 10)}
          stop:
            - set: stopped
      - set: went_on
      - pause: 30
      - end: reset
${extra}`;

describe('press script checks', () => {
  const build = (press: string, extra = '') => buildScript([{ name: 'a.yaml', source: chapter(press, extra) }]);
  const errorsOf = (press: string) => build(press).errors.join('\n');

  it('reads a press, filling in what is left out', () => {
    const { script, errors } = build('sfx: glass_break');
    expect(errors).toEqual([]);
    expect(script.scenes.get('s1')!.beats[0]).toEqual({
      k: 'press', sfx: 'glass_break', pos: { dir: 'front', dist: 'near' }, times: 8, gain: 1, louder: 0, tension: 1, idle: 5, count: [],
      stop: [{ k: 'set', flags: ['stopped'] }],
    });
  });

  it('reads every field as written', () => {
    const { script, errors } = build(`
sfx: glass_break
at: front-left
dist: mid
text: 喀
times: 4
gain: 0.3
louder: 0.1
tension: 2
count: [一, 二, '']
idle: 3
prompt: 壓下去`);
    expect(errors).toEqual([]);
    expect(script.scenes.get('s1')!.beats[0]).toMatchObject({
      k: 'press', sfx: 'glass_break', pos: { dir: 'front-left', dist: 'mid' }, text: '喀', times: 4, gain: 0.3, louder: 0.1, tension: 2,
      count: ['一', '二', ''], idle: 3, prompt: '壓下去',
    });
  });

  it.each([
    ['times: 1', 'press 的 times'],
    ['times: 21', 'press 的 times'],
    ['times: 2.5', 'press 的 times'],
    ['gain: 0', 'press 的 gain'],
    ['gain: 1.2', 'press 的 gain'],
    ['louder: -0.1', 'press 的 louder'],
    ['tension: 6', 'press 的 tension'],
    ['tension: 1.5', 'press 的 tension'],
    ['idle: 1', 'press 的 idle'],
    ['idle: 16', 'press 的 idle'],
    ['times: 2\ncount: [一, 二, 三]', 'press 的 count'],
    ['count: 一二三', 'press 的 count'],
    ['count: [一, { a: 1 }]', 'press 的 count'],
    ['at: up', '未知方位'],
    ['speed: 2', 'press 未知欄位「speed」'],
  ])('%s is refused', (field, message) => {
    expect(errorsOf(`sfx: glass_break\n${field}`)).toContain(message);
  });

  it('needs a sound it knows', () => {
    expect(errorsOf('times: 3')).toContain('press 需要 sfx');
    expect(errorsOf('sfx: no_such_sound')).toContain('未知音效「no_such_sound」');
  });

  it('belongs to the main line: a thread cannot press', () => {
    const source = `
chapter: 1
title: 測試
start: s1
scenes:
  - id: s1
    beats:
      - cue: aside
        at: left
        text: 窸窣
      - pause: 5
      - end: reset
    threads:
      aside:
        - press:
            sfx: glass_break
`;
    expect(buildScript([{ name: 'a.yaml', source }]).errors.join('\n')).toContain('thread 裡不能有 press');
  });

  it('a scene reached only from stop is still reached', () => {
    const errors = buildScript([{ name: 'a.yaml', source: chapter('sfx: glass_break', `  - id: s2
    beats:
      - end: reset
`).replace('            - set: stopped', '            - goto: s2') }]).errors;
    expect(errors).toEqual([]);
  });
});

type Played = { id: string; pos?: Pos; gain?: number; t: number };

function rig(source: string, options: { taught?: string[]; tension?: number } = {}) {
  const { script, errors } = buildScript([{ name: 'a.yaml', source }]);
  expect(errors).toEqual([]);
  const played: Played[] = [];
  const vib: string[] = [];
  let save: GameSave = { ...freshSave(), started: true, scene: 's1', taught: options.taught ?? ['locate', 'approach', 'hold', 'sneak', 'press'], tension: options.tension ?? 0 };
  let director!: Director;
  const audio = { ...silentAudio(), play: (id: string, pos?: Pos, o?: { gain?: number }) => { played.push({ id, pos, gain: o?.gain, t: director.view.t }); } };
  director = new Director(script, save, { audio: audio as never, vibrate: (id) => { vib.push(id); }, persist: (next) => { save = next; }, wallNow: () => 0 });
  director.start();
  const run = (ms: number) => { for (let t = 0; t < ms; t += 50) director.tick(50); };
  for (let i = 0; i < 600 && director.view.interact?.type !== 'press' && director.view.teach === null; i++) run(50);
  const done = () => (director.view.interact?.type === 'press' ? director.view.interact.done : null);
  const sounds = (id = 'glass_break') => played.filter((entry) => entry.id === id);
  return { director, played, vib, run, done, sounds, save: () => save };
}

const outcome = (director: Director) => ['stopped', 'went_on'].filter((name) => director.loopFlags.has(name));

describe('press', () => {
  it('each tap is one push: its sound, at its place, louder each time up to full', () => {
    const { director, run, sounds } = rig(chapter('sfx: glass_break\nat: front-left\ntimes: 5\ngain: 0.3\nlouder: 0.3'));
    for (let i = 0; i < 5; i++) { director.press(); run(300); }
    const gains = sounds().map((entry) => entry.gain!);
    expect(gains).toHaveLength(5);
    [0.3, 0.6, 0.9, 1, 1].forEach((gain, n) => expect(gains[n]).toBeCloseTo(gain));
    expect(sounds().every((entry) => entry.pos?.dir === 'front-left' && entry.pos.dist === 'near')).toBe(true);
  });

  it('with nothing to grow, every push is as loud as the first', () => {
    const { director, run, sounds } = rig(chapter('sfx: glass_break\ntimes: 3\ngain: 0.5'));
    for (let i = 0; i < 3; i++) { director.press(); run(300); }
    expect(sounds().map((entry) => entry.gain)).toEqual([0.5, 0.5, 0.5]);
  });

  it('each push winds her up by `tension`', () => {
    const { director, run } = rig(chapter('sfx: glass_break\ntimes: 4\ntension: 3'), { tension: 10 });
    director.press();
    run(300);
    expect(director.tension).toBe(13);
    director.press();
    run(300);
    expect(director.tension).toBe(16);
  });

  it('each push is felt in the hand, its word shows where it lands, and the place ripples', () => {
    const { director, run, vib } = rig(chapter('sfx: glass_break\ntext: 喀\nat: front-left\ntimes: 3'));
    director.press();
    expect(vib.filter((id) => id === 'tap')).toHaveLength(1);
    expect(director.view.periph.some((item) => item.kind === 'sfx' && item.text === '喀' && item.pos.dir === 'front-left')).toBe(true);
    expect(director.view.ripples.some((ripple) => ripple.pos.dir === 'front-left')).toBe(true);
    run(300);
    director.press();
    expect(vib.filter((id) => id === 'tap')).toHaveLength(2);
  });

  it('she counts in her own words, one push at a time; a blank is a push said nothing with', () => {
    const { director, run } = rig(chapter("sfx: glass_break\ntimes: 4\ncount: [一, 二, '']"));
    director.press();
    run(300);
    expect(director.view.center).toMatchObject({ text: '一', kind: 'me', thread: 'main' });
    director.press();
    run(300);
    expect(director.view.center?.text).toBe('二');
    expect(director.view.echo?.text).toBe('一');
    director.press();
    run(300);
    expect(director.view.center).toBeNull();
    expect(director.view.echo?.text).toBe('二');
    // Her count is not a line to keep.
    expect(director.capture()).toBe(false);
  });

  it('after the last push the scene goes on; her last count stays a moment, then steps up like a line of hers', () => {
    const { director, run, sounds } = rig(chapter('sfx: glass_break\ntimes: 3\ncount: [一, 二, 三]'));
    for (let i = 0; i < 3; i++) { expect(director.view.interact?.type).toBe('press'); director.press(); run(300); }
    expect(director.view.interact).toBeNull();
    expect(outcome(director)).toEqual(['went_on']);
    expect(director.view.center?.text).toBe('三');
    run(3000);
    expect(director.view.center).toBeNull();
    expect(director.view.echo?.text).toBe('三');
    director.press();
    expect(sounds()).toHaveLength(3);
  });

  it('a second tap too soon after the first is the same push', () => {
    const { director, run, done, sounds } = rig(chapter('sfx: glass_break\ntimes: 4'));
    director.press();
    run(PRESS_GAP_MS - 50);
    director.press();
    expect(done()).toBe(1);
    expect(sounds()).toHaveLength(1);
    run(50);
    director.press();
    expect(done()).toBe(2);
    expect(sounds()).toHaveLength(2);
  });

  it('her hands still for `idle` seconds: stop plays, then the scene goes on', () => {
    const { director, run } = rig(chapter('sfx: glass_break\ntimes: 4\nidle: 3'));
    director.press();
    run(2900);
    expect(director.view.interact?.type).toBe('press');
    run(200);
    expect(director.view.interact).toBeNull();
    run(100);
    expect(outcome(director)).toEqual(['stopped', 'went_on']);
  });

  it('every push starts the wait again', () => {
    const { director, run } = rig(chapter('sfx: glass_break\ntimes: 4\nidle: 3'));
    for (let i = 0; i < 3; i++) { director.press(); run(2500); }
    expect(director.view.interact?.type).toBe('press');
    director.press();
    run(100);
    expect(outcome(director)).toEqual(['went_on']);
  });

  it('never starting, the wait runs out the same way', () => {
    const { director, run } = rig(chapter('sfx: glass_break\nidle: 2'));
    run(SHIFT_MS + 2100);
    expect(outcome(director)).toEqual(['stopped', 'went_on']);
  });

  it('a paused game does not count as her hands stopping', () => {
    const { director, run } = rig(chapter('sfx: glass_break\ntimes: 4\nidle: 2'));
    director.press();
    director.setPaused(true);
    run(10_000);
    director.setPaused(false);
    expect(director.view.interact?.type).toBe('press');
    run(2100);
    expect(outcome(director)).toEqual(['stopped', 'went_on']);
  });

  it('tense and up, each push jolts the stage and her own heart lands after it; calm, neither', () => {
    for (const [tension, jolts, hearts] of [[0, 0, 0], [60, 1, 1]] as const) {
      const { director, run, played } = rig(chapter('sfx: glass_break\ntimes: 4\ntension: 0'), { tension });
      const shake = director.view.shake;
      const from = director.view.t;
      director.press();
      run(400);
      expect(director.view.shake - shake).toBe(jolts);
      expect(played.filter((entry) => entry.id === 'heartbeat' && entry.t > from)).toHaveLength(hearts);
    }
  });

  it('the first press ever says how it works, and gives the lesson time to be read before the wait starts', () => {
    const { director, run, save } = rig(chapter('sfx: glass_break\nidle: 2'), { taught: [] });
    expect(director.view.interact?.type === 'press' && director.view.interact.lesson).toBe(true);
    expect(save().taught).toContain('press');
    run(SHIFT_MS + 2100);
    expect(director.view.interact?.type).toBe('press');
    run(3000);
    expect(outcome(director)).toEqual(['stopped', 'went_on']);
  });

  it('a line written `teach: press` says it first, and the press itself does not say it again', () => {
    const source = chapter('sfx: glass_break').replace('      - press:', '      - { narr: 她跪下來，手疊在一起。, teach: press }\n      - press:');
    const { director, run, save } = rig(source, { taught: [] });
    expect(director.view.teach).toBe('press');
    expect(save().taught).toContain('press');
    // Held, like the other lessons, until the player goes on.
    run(10_000);
    expect(director.view.interact).toBeNull();
    director.hurry();
    for (let i = 0; i < 400 && director.view.interact?.type !== 'press'; i++) run(50);
    expect(director.view.teach).toBeNull();
    expect(director.view.interact?.type === 'press' && director.view.interact.lesson).toBeUndefined();
  });
});
