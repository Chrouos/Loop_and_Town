import { Director } from '../src/engine/director';
import { freshSave, type GameSave } from '../src/engine/save';
import { buildScript } from '../src/script/validate';
import { silentAudio } from './harness';

const SCRIPT = `
chapter: 1
title: 測試
start: s1
advance:
  - if: "true"
    to: 1
scenes:
  - id: s1
    beats:
      - touch:
          cells: [不, 要, 回, 來]
          timeout: 20
      - set: read
      - locate:
          sfx: hum_rise
          at: right
          decoys: [{ sfx: light_buzz, at: left }]
          tries: 2
          success:
            - set: found
          fail:
            - set: lost
      - punch:
          cells: [[3, 4, 5, 6], [1, 4, 5]]
          label: 4
      - set: punched
      - pause: 30
      - end: reset
`;

// These moments have been taught already: the first-time lesson (and the time it gives to read it) is tested on its own.
const TAUGHT = ['locate', 'approach', 'hold'];

function setup(source = SCRIPT) {
  const { script, errors } = buildScript([{ name: 'a.yaml', source }]);
  expect(errors).toEqual([]);
  let save: GameSave = { ...freshSave(), started: true, scene: 's1', taught: TAUGHT };
  const director = new Director(script, save, { audio: silentAudio(), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => 0 });
  director.start();
  const run = (ms: number) => { for (let t = 0; t < ms; t += 50) director.tick(50); };
  const until = (type: string) => { for (let i = 0; i < 600 && director.view.interact?.type !== type; i++) run(50); };
  return { director, run, until };
}

describe('hands and ears interactions', () => {
  it('touch blocks the scene until she has read every cell', () => {
    const { director, run, until } = setup();
    until('touch');
    expect(director.view.interact?.type).toBe('touch');
    run(5000);
    expect(director.loopFlags.has('read')).toBe(false);
    director.touchDone();
    run(200);
    expect(director.loopFlags.has('read')).toBe(true);
  });

  it('touch finishes on its own when time runs out (the day does not wait)', () => {
    const { director, run, until } = setup();
    until('touch');
    run(22000);
    expect(director.loopFlags.has('read')).toBe(true);
  });

  it('locate accepts the right direction, its neighbour, or the front/back mirror', () => {
    for (const pick of ['right', 'front-right', 'back-right'] as const) {
      const { director, run, until } = setup();
      until('touch'); director.touchDone(); until('locate');
      director.locatePick(pick);
      run(100);
      expect(director.loopFlags.has('found')).toBe(true);
    }
  });

  it('locate with exact: only the one direction counts, a neighbour is a miss', () => {
    const exact = SCRIPT.replace('          tries: 2\n', '          tries: 1\n          exact: true\n');
    for (const [pick, flag] of [['right', 'found'], ['front-right', 'lost'], ['back-right', 'lost']] as const) {
      const { director, run, until } = setup(exact);
      until('touch'); director.touchDone(); until('locate');
      director.locatePick(pick);
      run(100);
      expect(director.loopFlags.has(flag)).toBe(true);
    }
  });

  it('locate: a wrong turn leaves a hint, a second wrong turn takes the fail branch', () => {
    const { director, run, until } = setup();
    until('touch'); director.touchDone(); until('locate');
    director.locatePick('left');
    expect(director.view.interact?.type === 'locate' && director.view.interact.hint).toBe('right');
    director.locatePick('back-left');
    run(100);
    expect(director.loopFlags.has('lost')).toBe(true);
  });

  it('a direction already ruled out cannot spend a second try', () => {
    const { director, run, until } = setup();
    until('touch'); director.touchDone(); until('locate');
    director.locatePick('left');
    director.locatePick('left');
    expect(director.view.interact).toMatchObject({ type: 'locate', triesLeft: 1, wrong: ['left'] });
    director.locatePick('right');
    run(100);
    expect(director.loopFlags.has('found')).toBe(true);
  });

  it('punch waits for the slate, then moves on', () => {
    const { director, run, until } = setup();
    until('touch'); director.touchDone(); until('locate'); director.locatePick('right'); until('punch');
    expect(director.view.interact?.type).toBe('punch');
    director.punchDone();
    run(100);
    expect(director.loopFlags.has('punched')).toBe(true);
  });

  const APPROACH = `
chapter: 1
title: 測試
start: s1
advance:
  - if: "true"
    to: 1
scenes:
  - id: s1
    beats:
      - approach:
          sfx: step
          at: front
          steps: 6
          interval: 0.8
          text: 叩
          hit:
            - set: hit
          early:
            - set: early
          late:
            - set: late
      - pause: 30
      - end: reset
`;

  it('approach: speaking up too soon, as the steps reach her, or after they pass', () => {
    // Steps start 0.7 s in (the turn back to the main line) and land every 0.8 s; the last two toward her count.
    for (const [waitMs, flag] of [[1200, 'early'], [4300, 'hit'], [6400, 'late']] as const) {
      const { director, run, until } = setup(APPROACH);
      until('approach');
      run(waitMs);
      expect(director.view.interact?.type).toBe('approach');
      director.approachCall();
      run(100);
      expect([...director.loopFlags].filter((name) => ['hit', 'early', 'late'].includes(name))).toEqual([flag]);
    }
  });

  it('approach: saying nothing lets the steps walk past (late)', () => {
    const { director, run, until } = setup(APPROACH);
    until('approach');
    run(9000);
    expect(director.view.interact).toBeNull();
    expect(director.loopFlags.has('late')).toBe(true);
  });

  it('approach: past defaults to the opposite side and threads cannot hold one', () => {
    const { script } = buildScript([{ name: 'a.yaml', source: APPROACH }]);
    const beat = script.scenes.get('s1')!.beats[0];
    expect(beat.k === 'approach' && beat.past).toBe('back');
    const inThread = APPROACH.replace('    beats:\n      - approach:', '    threads:\n      t:\n        beats:\n          - approach:\n              sfx: step\n    beats:\n      - approach:');
    expect(buildScript([{ name: 'a.yaml', source: inThread }]).errors.join('\n')).toMatch(/thread 裡不能有 approach/);
  });

  it('locate with lag: the others tick together once a second, the one she is after comes just behind', () => {
    const lagged = SCRIPT.replace('          tries: 2\n', '          tries: 2\n          lag: 0.25\n');
    const { script, errors } = buildScript([{ name: 'a.yaml', source: lagged }]);
    expect(errors).toEqual([]);
    const log: string[] = [];
    let save: GameSave = { ...freshSave(), started: true, scene: 's1' };
    const director = new Director(script, save, { audio: silentAudio(log), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => 0 });
    director.start();
    for (let i = 0; i < 600 && director.view.interact?.type !== 'touch'; i++) director.tick(50);
    log.length = 0;
    director.touchDone();
    for (let i = 0; i < 600 && director.view.interact?.type !== 'locate'; i++) director.tick(50);
    for (let t = 0; t < 1900; t += 50) director.tick(50);
    const heard = log.filter((entry) => entry === 'sfx:hum_rise' || entry === 'sfx:light_buzz');
    expect(heard.slice(0, 4)).toEqual(['sfx:light_buzz', 'sfx:hum_rise', 'sfx:light_buzz', 'sfx:hum_rise']);
  });

  it('locate with times: the sound she is after clicks twice before the decoy answers', () => {
    const twice = SCRIPT.replace('          tries: 2\n', '          tries: 2\n          times: 2\n');
    const { script, errors } = buildScript([{ name: 'a.yaml', source: twice }]);
    expect(errors).toEqual([]);
    const log: string[] = [];
    let save: GameSave = { ...freshSave(), started: true, scene: 's1' };
    const director = new Director(script, save, { audio: silentAudio(log), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => 0 });
    director.start();
    for (let i = 0; i < 600 && director.view.interact?.type !== 'touch'; i++) director.tick(50);
    log.length = 0;
    director.touchDone();
    for (let i = 0; i < 600 && director.view.interact?.type !== 'locate'; i++) director.tick(50);
    for (let t = 0; t < 1500; t += 50) director.tick(50);
    const heard = log.filter((entry) => entry === 'sfx:hum_rise' || entry === 'sfx:light_buzz');
    expect(heard.slice(0, 3)).toEqual(['sfx:hum_rise', 'sfx:hum_rise', 'sfx:light_buzz']);
    expect(buildScript([{ name: 'a.yaml', source: SCRIPT.replace('          tries: 2\n', '          tries: 2\n          times: 2\n          lag: 0.2\n') }]).errors.join('\n')).toMatch(/times 不能配 lag/);
  });

  it('validator keeps interactions out of side threads and checks their sounds', () => {
    const bad = SCRIPT.replace('sfx: hum_rise', 'sfx: no_such_sound');
    expect(buildScript([{ name: 'a.yaml', source: bad }]).errors.join('\n')).toMatch(/no_such_sound/);
  });
});

describe('locate from memory', () => {
  it('replay: false plays nothing more; she points at where she heard it', () => {
    const source = SCRIPT.replace("          decoys: [{ sfx: light_buzz, at: left }]\n", '          replay: false\n');
    const { script, errors } = buildScript([{ name: 'a.yaml', source }]);
    expect(errors).toEqual([]);
    const log: string[] = [];
    let save: GameSave = { ...freshSave(), started: true, scene: 's1' };
    const director = new Director(script, save, { audio: silentAudio(log), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => 0 });
    director.start();
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) director.tick(50); };
    for (let i = 0; i < 600 && director.view.interact?.type !== 'touch'; i++) run(50);
    director.touchDone();
    for (let i = 0; i < 600 && director.view.interact?.type !== 'locate'; i++) run(50);
    run(8000);
    expect(log.filter((entry) => entry === 'sfx:hum_rise')).toEqual([]);
    director.locatePick('right');
    run(100);
    expect(director.loopFlags.has('found')).toBe(true);
  });

  it('replay: false takes no decoys', () => {
    const { errors } = buildScript([{ name: 'a.yaml', source: SCRIPT.replace('          tries: 2\n', '          tries: 2\n          replay: false\n') }]);
    expect(errors.some((error) => error.includes('replay: false'))).toBe(true);
  });
});
