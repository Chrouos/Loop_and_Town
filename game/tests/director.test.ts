import { Director, SHIFT_MS } from '../src/engine/director';
import { freshSave, MEMORY_CAPACITY, type GameSave } from '../src/engine/save';
import { buildScript } from '../src/script/validate';
import { splitPhrases } from '../src/engine/text';
import { silentAudio } from './harness';

const SCRIPT = `
chapter: 1
title: 測試
start: s1
advance:
  - if: know.k_heard
    to: 2
scenes:
  - id: s1
    time: "06:12"
    place: 測試
    cast: { yuan: right }
    beats:
      - { cue: side, at: back-left, text: 窸窸窣窣 }
      - { yuan: 第一句話很長很長很長很長很長。, learn: k_main_one }
      - { yuan: 第二句話也很長很長很長很長。, learn: k_main_two }
      - choice:
          timeout: 5
          options:
            - text: 「好。」
              then:
                - set: said_yes
            - text: （沉默）
      - { wait: 4 }
      - learn: k_heard
      - end: reset
    threads:
      side:
        beats:
          - { woman: 旁邊的人在說一件事，說得很慢很慢。, learn: k_side }
          - woman: 她說完又補了一句，還是很慢很慢。
`;

const NEXT = `
chapter: 2
title: 第二
start: t1
advance:
  - if: "true"
    to: 2
scenes:
  - id: t1
    beats:
      - narr: 下一輪。
      - end: reset
`;

function make(speed = 1) {
  const { script, errors } = buildScript([{ name: 'a.yaml', source: SCRIPT }, { name: 'b.yaml', source: NEXT }]);
  expect(errors).toEqual([]);
  let save: GameSave = freshSave();
  // These timings were written at about 14 characters a second.
  save.settings.textSpeed = 1000 / 72;
  let wall = 0;
  const director = new Director(script, save, { audio: silentAudio(), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => wall }, { speed });
  const run = (ms: number, step = 50) => { for (let t = 0; t < ms; t += step) { wall += step; director.tick(step); } };
  return { director, run, getSave: () => save };
}

function enterScene(director: Director, run: (ms: number) => void) {
  director.start();
  for (let i = 0; i < 400 && director.view.phase !== 'scene'; i++) run(50);
  expect(director.view.phase).toBe('scene');
}

describe('director', () => {
  it('splits text into rhythmic phrases', () => {
    expect(splitPhrases('你……|你怎麼會知道，這件事？').map((part) => part.text)).toEqual(['你……', '你怎麼會知道，', '這件事？']);
  });

  it('draws full stops as rows on the stage and breaths on the phone', () => {
    const shown = (text: string, kind: 'narr' | 'think' | 'char' | 'phone') => splitPhrases(text, kind).map((part) => part.text + (part.br ? '⏎' : ''));
    expect(shown('知夏是我姊。她死了五年了。', 'think')).toEqual(['知夏是我姊⏎', '她死了五年了']);
    expect(shown('「我想知道。」他很少這樣講話。', 'think')).toEqual(['「我想知道」⏎', '他很少這樣講話']);
    expect(shown('好。謝謝。', 'char')).toEqual(['好⏎', '謝謝']);
    expect(shown('「資料我先帶回去。妳準備好再找我。」', 'char')).toEqual(['「資料我先帶回去⏎', '妳準備好再找我」']);
    expect(shown('十月三日。六點十二分。', 'phone')).toEqual(['十月三日\u3000', '六點十二分']);
    expect(shown('妳認識她？我知道。', 'char')).toEqual(['妳認識她？⏎', '我知道']);
  });

  it('only learns what was heard while focused', () => {
    const { director, run } = make();
    enterScene(director, run);
    // Turn away immediately: the main conversation goes on without us.
    director.attend('side');
    expect(director.view.focus).toBeNull();
    run(SHIFT_MS + 50);
    expect(director.view.focus).toBe('side');
    run(8000);
    expect(director.knows.has('k_side')).toBe(true);
    expect(director.knows.has('k_main_one')).toBe(false);
  });

  it('keeps the main conversation in the middle, blurred, while she listens elsewhere', () => {
    const { director, run } = make();
    enterScene(director, run);
    run(600);
    const first = director.view.center;
    expect(first?.thread).toBe('main');
    director.attend('side');
    // The line she turned away from stays put as the away line instead of becoming an echo.
    expect(director.view.away?.key).toBe(first?.key);
    run(SHIFT_MS + 50);
    expect(director.view.focus).toBe('side');
    // The next main line arrives while she is still turned away: it replaces the away line, never a murmur.
    for (let i = 0; i < 200 && director.view.away?.text !== '第二句話也很長很長很長很長。'; i++) run(50);
    expect(director.view.center?.thread).toBe('side');
    expect(director.view.away?.text).toBe('第二句話也很長很長很長很長。');
    expect(director.view.periph.some((item) => item.kind === 'murmur' && item.thread === 'main')).toBe(false);
    director.attend('side');
    run(SHIFT_MS + 50);
    expect(director.view.focus).toBe('main');
    expect(director.view.away).toBeNull();
    expect(director.view.center?.text).toBe('第二句話也很長很長很長很長。');
  });

  it('returns attention to the main thread after the side thread ends (elastic attention)', () => {
    const { director, run } = make();
    enterScene(director, run);
    director.attend('side');
    run(12000);
    expect(director.view.focus).toBe('main');
  });

  it('a question pulls attention back and a timed choice falls back to its default', () => {
    const { director, run } = make();
    enterScene(director, run);
    run(30000);
    expect(director.view.choice).toBeNull();
    expect(director.loopFlags.has('said_yes')).toBe(false); // default = last option (silence)
  });

  it('hurrying finishes a phrase reveal, then moves on, but never skips a wait', () => {
    const { director, run } = make();
    enterScene(director, run);
    run(100);
    const first = director.view.center?.key;
    director.hurry();
    director.hurry();
    run(50);
    expect(director.view.center?.key).not.toBe(first);
    // reach the wait
    for (let i = 0; i < 100 && !director.view.waiting; i++) { director.hurry(); if (director.view.choice) director.choose(0); run(50); }
    expect(director.view.waiting).not.toBeNull();
    const before = director.view.t;
    director.hurry();
    expect(director.view.t - before).toBeLessThan(100);
  });

  it('resets at midnight and advances chapters from what the player learned', () => {
    const { director, run, getSave } = make();
    enterScene(director, run);
    for (let i = 0; i < 2000 && getSave().loop === 1; i++) { director.hurry(); if (director.view.choice) director.choose(0); run(100); }
    expect(getSave().loop).toBe(2);
    expect(getSave().chapter).toBe('2');
    expect(director.loopFlags.size).toBe(0);
  });

  it('tapping the cue being listened to turns her back to herself', () => {
    const { director, run } = make();
    enterScene(director, run);
    director.attend('side');
    run(SHIFT_MS + 50);
    expect(director.view.focus).toBe('side');
    director.attend('side');
    run(SHIFT_MS + 50);
    expect(director.view.focus).toBe('main');
  });

  it('lets the sound she turned to finish before the scene moves on, and says a spoken option before leaving', () => {
    const SIDE = `
chapter: 1
title: 側聽
start: a1
scenes:
  - id: a1
    beats:
      - { cue: side, at: left, text: 窸窣 }
      - narr: 短。
    threads:
      side:
        beats:
          - { woman: 第一句很長很長很長很長很長很長。, learn: k_side_one }
          - { woman: 第二句也很長很長很長很長很長。, learn: k_side_two }
    next: a2
  - id: a2
    beats:
      - choice:
          options:
            - text: 「我留下來。」
              goto: a3
  - id: a3
    beats: [{ narr: 留下來了。 }, { end: reset }]
`;
    const { script, errors } = buildScript([{ name: 'a.yaml', source: SIDE }]);
    expect(errors).toEqual([]);
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    const tick = (ms: number) => { for (let t = 0; t < ms; t += 50) director.tick(50); };
    director.start();
    for (let i = 0; i < 400 && director.view.phase !== 'scene'; i++) tick(50);
    tick(450);
    director.attend('side');
    for (let i = 0; i < 400 && director.view.sceneId === 'a1'; i++) tick(50);
    expect(director.knows.has('k_side_two')).toBe(true);
    for (let i = 0; i < 400 && !director.view.choice; i++) tick(50);
    director.choose(0);
    const said: string[] = [];
    for (let i = 0; i < 400 && director.view.sceneId !== 'a3'; i++) { if (director.view.center) said.push(director.view.center.text); tick(50); }
    expect(said).toContain('我留下來。');
  });

  it('fills the scene with background life from its ambience, and keeps quiet rooms quiet', () => {
    const LIVE = `
chapter: 1
title: 背景
start: a1
scenes:
  - id: a1
    ambience: [cafe]
    cast: { ruoqing: front }
    beats:
      - { wait: 60 }
      - { sfx: hum_rise, at: right, text: 嗡———— }
      - { wait: 12 }
      - goto: a2
  - id: a2
    ambience: [room_tone]
    beats: [{ wait: 40 }, { end: reset }]
`;
    const { script, errors } = buildScript([{ name: 'a.yaml', source: LIVE }]);
    expect(errors).toEqual([]);
    let state = 7; // seeded, so the background life is the same every run
    vi.spyOn(Math, 'random').mockImplementation(() => (state = (state * 16807) % 2147483647) / 2147483647);
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    director.start();
    const seen = new Map<string, { text: string; dir: string; t: number }>();
    for (let i = 0; i < 4000 && director.view.phase !== 'reset'; i++) {
      for (const item of director.view.periph) {
        if ((item.kind === 'life' || item.kind === 'sfx') && !seen.has(`${item.key}`)) seen.set(`${item.key}`, { text: item.text, dir: item.pos.dir, t: director.view.t });
      }
      director.tick(50);
      if (director.view.sceneId === 'a2' && !seen.has('a2')) seen.set('a2', { text: '', dir: '', t: director.view.t });
    }
    const all = [...seen.entries()].filter(([key]) => key !== 'a2').map(([, value]) => value);
    const hum = all.find((item) => item.text === '嗡————')!;
    const inCafe = all.filter((item) => item.t < hum.t);
    expect(new Set(inCafe.map((item) => item.text)).size).toBeGreaterThanOrEqual(5);
    expect(inCafe.some((item) => item.dir === 'front')).toBe(false); // that is where 若晴 sits
    expect(all.filter((item) => item.t > hum.t && item.t < hum.t + 12000)).toHaveLength(0); // hushed after the anomaly
    expect(all.filter((item) => item.t > seen.get('a2')!.t)).toHaveLength(0);
    vi.restoreAllMocks();
  });

  it('strangers never repeat a line until all have been heard, keep apart, and sounds say what they are', () => {
    const { script, errors } = buildScript([{ name: 'l.yaml', source: `
chapter: 1
title: 路人
start: a
scenes:
  - id: a
    life:
      - { say: 媽媽，還有幾站？, voice: child, reply: [{ say: 還早啦。, voice: woman }, { say: 喔。, voice: child }] }
      - { say: 便當——飲料——, voice: man }
      - { say: 借過一下。, voice: man }
      - { text: 喀沙, sfx: leaf_rustle, src: 枯葉 }
      - { text: 沙沙, sfx: paper_rustle }
    beats: [{ wait: 200 }, { end: reset }]
` }]);
    expect(errors).toEqual([]);
    let state = 11;
    vi.spyOn(Math, 'random').mockImplementation(() => (state = (state * 16807) % 2147483647) / 2147483647);
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    director.start();
    const heard = new Map<number, { text: string; src?: string; kind: string; t: number }>();
    for (let i = 0; i < 6000 && director.view.phase !== 'reset'; i++) {
      for (const item of director.view.periph) if (!heard.has(item.key)) heard.set(item.key, { text: item.text, src: item.src, kind: item.kind, t: director.view.t });
      director.tick(50);
    }
    vi.restoreAllMocks();
    const openers = new Set(['媽媽，還有幾站？', '便當——飲料——', '借過一下。']);
    const said = [...heard.values()].filter((item) => item.kind === 'life' && openers.has(item.text));
    expect(said.length).toBeGreaterThanOrEqual(4);
    expect(new Set(said.slice(0, 3).map((item) => item.text)).size).toBe(3); // the whole pool before any repeat
    for (let i = 1; i < said.length; i++) expect(said[i].t - said[i - 1].t).toBeGreaterThanOrEqual(15000);
    expect([...heard.values()].some((item) => item.text === '喔。')).toBe(true); // a three-turn exchange plays out
    const sounds = [...heard.values()].filter((item) => item.kind === 'sfx');
    expect(sounds.find((item) => item.text === '喀沙')?.src).toBe('枯葉');
    expect(sounds.find((item) => item.text === '沙沙')?.src).toBe('紙');
  });

  it('shows the place card only when the area changes', () => {
    const AREAS = `
chapter: 1
title: 地點
start: a1
scenes:
  - id: a1
    time: "08:00"
    place: 林家老屋
    beats: [{ narr: 客廳。 }]
    next: a2
  - id: a2
    time: "08:25"
    place: 林家老屋，知夏的房間
    beats: [{ narr: 房間。 }]
    next: a3
  - id: a3
    time: "11:20"
    place: 老街
    beats: [{ narr: 街上。 }, { end: reset }]
`;
    const { script, errors } = buildScript([{ name: 'a.yaml', source: AREAS }]);
    expect(errors).toEqual([]);
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    director.start();
    const cards: string[] = [];
    const corner: string[] = [];
    for (let i = 0; i < 2000 && director.view.phase !== 'reset'; i++) {
      const view = director.view;
      if (view.phase === 'card' && view.card?.place && cards.at(-1) !== view.card.place) cards.push(view.card.place);
      if (view.phase === 'scene' && view.place && corner.at(-1) !== view.place) corner.push(view.place);
      director.hurry();
      director.tick(50);
    }
    expect(cards).toEqual(['林家老屋', '老街']);
    expect(corner).toEqual(['林家老屋', '林家老屋，知夏的房間', '老街']);
  });

  it('captures only perceived lines and caps memories', () => {
    const { director, run, getSave } = make();
    enterScene(director, run);
    for (let i = 0; i < 200 && !director.view.center?.perceived; i++) run(50);
    expect(director.view.center?.perceived).toBe(true);
    expect(director.capture()).toBe(true);
    expect(getSave().memories).toHaveLength(1);
    expect(director.capture()).toBe(false); // same line twice
    for (let i = 0; i < MEMORY_CAPACITY; i++) getSave().memories.push({ ...getSave().memories[0], key: `x${i}`, text: `x${i}` });
    run(4000);
    if (director.view.center?.perceived) {
      director.capture();
      expect(director.view.keep).not.toBeNull();
    }
  });

  it('a thread that goes quiet while she is turning toward it just turns her back, without a second shift', () => {
    const { script, errors } = buildScript([{ name: 'q.yaml', source: `
chapter: 1
title: 轉身
start: a
scenes:
  - id: a
    time: "06:12"
    place: 房間
    beats:
      - { cue: side, at: left, text: 叩叩 }
      - narr: 這一句很長，長到她轉過去又轉回來都還沒說完，還在繼續慢慢地說下去。
      - end: reset
    threads:
      side:
        beats:
          - pause: 0.4
` }]);
    expect(errors).toEqual([]);
    const log: string[] = [];
    let wall = 0;
    const director = new Director(script, freshSave(), { audio: silentAudio(log), vibrate: () => undefined, persist: () => undefined, wallNow: () => wall }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) { wall += 50; director.tick(50); } };
    enterScene(director, run);
    run(2000);
    director.attend('side');
    const turnedAt = director.view.t;
    run(400);
    expect(director.view.periph.some((item) => item.kind === 'cue')).toBe(false);
    expect(director.view.shiftingTo).toBeNull();
    for (let i = 0; i < 40 && director.view.focus !== 'main'; i++) run(50);
    expect(director.view.focus).toBe('main');
    expect(director.view.t - turnedAt).toBeLessThanOrEqual(SHIFT_MS + 50);
    expect(log.filter((entry) => entry === 'sfx:focus_shift')).toHaveLength(1);
  });

  it('a sound text still in the air is not wiped when the scene fades out', () => {
    const { script, errors } = buildScript([{ name: 's.yaml', source: `
chapter: 1
title: 門
start: a
scenes:
  - id: a
    time: "06:12"
    place: 房間
    beats:
      - narr: 我出去了。
      - { sfx: door_creak, at: front, text: 吱 }
      - goto: b
  - id: b
    time: "07:00"
    place: 別處
    beats:
      - narr: 外面。
      - end: reset
` }]);
    expect(errors).toEqual([]);
    let wall = 0;
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => wall }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) { wall += 50; director.tick(50); } };
    enterScene(director, run);
    for (let i = 0; i < 400 && director.view.phase !== 'out'; i++) run(50);
    expect(director.view.phase).toBe('out');
    expect(director.view.periph.map((item) => item.text)).toContain('吱');
    for (let i = 0; i < 400 && director.view.center?.text !== '外面。'; i++) run(50);
    expect(director.view.periph).toEqual([]);
  });

  it('the last line lingers as an echo through a scene change, and only crosses into a continuous scene', () => {
    const { script, errors } = buildScript([{ name: 'c.yaml', source: `
chapter: 1
title: 換場
start: a
scenes:
  - id: a
    time: "06:12"
    place: 房間
    beats:
      - narr: 房間裡的最後一句。
      - goto: b
  - id: b
    beats:
      - narr: 同一刻，接著說。
      - goto: c
  - id: c
    time: "07:00"
    place: 別處
    beats:
      - narr: 換了地方。
      - end: reset
` }]);
    expect(errors).toEqual([]);
    let wall = 0;
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => wall }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) { wall += 50; director.tick(50); } };
    const until = (done: () => boolean) => { for (let i = 0; i < 1000 && !done(); i++) run(50); expect(done()).toBe(true); };
    director.start();

    until(() => director.view.center?.text === '房間裡的最後一句。');
    until(() => director.view.phase === 'out');
    expect(director.view.center).toBeNull();
    expect(director.view.echo?.text).toBe('房間裡的最後一句。');

    // b has no time/place: the echo is still there when it begins.
    until(() => director.view.center?.text === '同一刻，接著說。');
    expect(director.view.echo?.text).toBe('房間裡的最後一句。');

    // c is somewhere else: by the time it begins the old echo is gone.
    until(() => director.view.phase === 'out');
    expect(director.view.echo?.text).toBe('同一刻，接著說。');
    until(() => director.view.center?.text === '換了地方。');
    expect(director.view.echo).toBeNull();
  });

  it('her heart keeps beating until it is changed or the scene ends, and a jolt shakes the stage', () => {
    const { script, errors } = buildScript([{ name: 'h.yaml', source: `
chapter: 1
title: 心跳
start: a
scenes:
  - id: a
    time: "06:12"
    place: 樓梯
    beats:
      - heart: fast
      - narr: 我捶著自己的胸口。
      - { sfx: thud, at: front, dist: near, text: 匡啷, shake: hard }
      - pause: 3
      - heart: pound
      - pause: 2
      - goto: b
  - id: b
    time: "07:00"
    place: 別處
    beats:
      - { me: 不要！, shake: light }
      - pause: 12
      - end: reset
` }]);
    expect(errors).toEqual([]);
    const log: string[] = [];
    let wall = 0;
    const director = new Director(script, freshSave(), { audio: silentAudio(log), vibrate: () => undefined, persist: () => undefined, wallNow: () => wall }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) { wall += 50; director.tick(50); } };
    enterScene(director, run);
    const shook = director.view.shake;
    run(1500);
    expect(director.view.heart?.level).toBe('fast');
    for (let i = 0; i < 400 && director.view.shake === shook; i++) run(50);
    expect(director.view.shakeLevel).toBe('hard');
    for (let i = 0; i < 400 && director.view.heart?.level !== 'pound'; i++) run(50);
    const beats = () => log.filter((entry) => entry === 'sfx:heartbeat').length;
    const before = beats();
    run(1800);
    expect(beats() - before).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 400 && director.view.center?.text !== '不要！'; i++) run(50);
    expect(director.view.shakeLevel).toBe('light');
    // A new time and place: it calms over several seconds instead of cutting out.
    expect(director.view.heart).not.toBeNull();
    run(10000);
    expect(director.view.heart).toBeNull();
    const after = beats();
    run(1500);
    expect(beats()).toBe(after);
  });

  it('pain dazes her until it is lifted or the scene ends, muffling the world', () => {
    const { script, errors } = buildScript([{ name: 'd.yaml', source: `
chapter: 1
title: 痛
start: a
scenes:
  - id: a
    time: "06:12"
    place: 月台
    beats:
      - daze: heavy
      - narr: 耳朵裡嗡嗡的，誰在說話都像隔著一面牆。
      - daze: light
      - narr: 聲音慢慢回來一點。
      - goto: b
  - id: b
    time: "07:00"
    place: 別處
    beats:
      - narr: 外面。
      - end: reset
` }]);
    expect(errors).toEqual([]);
    const log: string[] = [];
    let wall = 0;
    const director = new Director(script, freshSave(), { audio: silentAudio(log), vibrate: () => undefined, persist: () => undefined, wallNow: () => wall }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) { wall += 50; director.tick(50); } };
    enterScene(director, run);
    run(300);
    expect(director.view.daze).toBe('heavy');
    for (let i = 0; i < 400 && director.view.daze !== 'light'; i++) run(50);
    expect(director.view.daze).toBe('light');
    for (let i = 0; i < 400 && director.view.center?.text !== '外面。'; i++) run(50);
    expect(director.view.daze).toBeNull();
    expect(log.filter((entry) => entry.startsWith('daze:'))).toEqual(['daze:1', 'daze:0.55', 'daze:0']);
  });

  it('rejects unknown shake and heart levels', () => {
    const { errors } = buildScript([{ name: 'x.yaml', source: `
chapter: 1
title: 錯
start: a
scenes:
  - id: a
    beats:
      - heart: racing
      - shake: huge
      - { narr: 好。, shake: big }
      - end: reset
` }]);
    expect(errors.join('\n')).toMatch(/未知心跳「racing」/);
    expect(errors.filter((error) => error.includes('未知震動強度'))).toHaveLength(2);
  });

  it('lights stay where they were put: a flash goes out by itself, one of each kind, off or a new place puts them out', () => {
    const { script, errors } = buildScript([{ name: 'g.yaml', source: `
chapter: 1
title: 光
start: a
scenes:
  - id: a
    time: "18:30"
    place: 街上
    beats:
      - { glow: warm, at: left, dist: near }
      - { glow: flash, at: right }
      - { glow: siren, at: back, dist: far, for: 3 }
      - narr: 太陽在左邊臉上，頭撞到的那一下還在。
      - { glow: warm, at: front-left }
      - narr: 我往前走了幾步。
      - goto: b
  - id: b
    beats:
      - narr: 同一刻，還在街上。
      - glow: "off"
      - narr: 天黑了。
      - { glow: monitor, at: front }
      - goto: c
  - id: c
    time: "19:00"
    place: 別處
    beats:
      - narr: 外面。
      - end: reset
` }]);
    expect(errors).toEqual([]);
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) director.tick(50); };
    const kinds = () => director.view.glows.map((glow) => glow.kind).sort();
    const until = (text: string) => { for (let i = 0; i < 800 && director.view.center?.text !== text; i++) run(50); };
    enterScene(director, run);
    run(300);
    expect(kinds()).toEqual(['flash', 'siren', 'warm']);
    const sun = director.view.glows.find((glow) => glow.kind === 'warm')!;
    expect(sun.pos).toEqual({ dir: 'left', dist: 'near' });
    run(1500);
    expect(kinds()).toEqual(['siren', 'warm']);
    until('我往前走了幾步。');
    expect(director.view.glows).toEqual([expect.objectContaining({ key: sun.key, kind: 'warm', pos: { dir: 'front-left', dist: 'mid' } })]);
    until('同一刻，還在街上。');
    expect(kinds()).toEqual(['warm']);
    until('天黑了。');
    expect(director.view.glows).toEqual([]);
    until('外面。');
    expect(director.view.glows).toEqual([]);
  });

  it('a place has its air: a scene that carries on keeps it, a new place without one is black, and it can change mid-scene', () => {
    const { script, errors } = buildScript([{ name: 't.yaml', source: `
chapter: 1
title: 色調
start: a
scenes:
  - id: a
    time: "16:10"
    place: 咖啡店
    tone: warm
    beats:
      - narr: 咖啡機在噴氣。
      - goto: b
  - id: b
    beats:
      - narr: 同一刻，還在店裡。
      - tone: dusk
      - narr: 門一開，外面的風灌進來。
      - goto: c
  - id: c
    time: "18:00"
    place: 別處
    beats:
      - narr: 外面。
      - tone: none
      - narr: 什麼都沒有。
      - end: reset
` }]);
    expect(errors).toEqual([]);
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    const run = (ms: number) => { for (let t = 0; t < ms; t += 50) director.tick(50); };
    const until = (text: string) => { for (let i = 0; i < 800 && director.view.center?.text !== text; i++) run(50); };
    enterScene(director, run);
    expect(director.view.tone?.kind).toBe('warm');
    const warmKey = director.view.tone?.key;
    until('同一刻，還在店裡。');
    expect(director.view.tone?.key).toBe(warmKey);
    until('門一開，外面的風灌進來。');
    expect(director.view.tone?.kind).toBe('dusk');
    until('外面。');
    expect(director.view.tone).toBeNull();
  });

  it('rejects unknown tones', () => {
    const { errors } = buildScript([{ name: 'x.yaml', source: `
chapter: 1
title: 錯
start: a
scenes:
  - id: a
    tone: neon
    beats:
      - tone: sepia
      - end: reset
` }]);
    expect(errors.filter((error) => error.includes('未知色調'))).toHaveLength(2);
  });

  it('rejects unknown lights and a flash that is told to stay', () => {
    const { errors } = buildScript([{ name: 'x.yaml', source: `
chapter: 1
title: 錯
start: a
scenes:
  - id: a
    beats:
      - { glow: neon, at: left }
      - { glow: flash, at: left, for: 2 }
      - { glow: "off", at: left }
      - { glow: warm, at: left, for: 0 }
      - end: reset
` }]);
    expect(errors.join('\n')).toMatch(/未知光「neon」/);
    expect(errors.join('\n')).toMatch(/glow: flash 一閃就退/);
    expect(errors.join('\n')).toMatch(/glow: off 不用寫/);
    expect(errors.join('\n')).toMatch(/for 必須是正秒數/);
  });
});

describe('a jolt reaches the phone', () => {
  it('a shouted line, a shaking sound and a bare shake all vibrate', () => {
    const source = `
chapter: 1
title: 測試
start: s1
scenes:
  - id: s1
    beats:
      - { me: 若晴！, shake: hard }
      - { sfx: thud, at: front, shake: light }
      - shake: hard
      - { sfx: thud, at: front, vib: buzz, shake: hard }
      - end: reset
`;
    const { script, errors } = buildScript([{ name: 'a.yaml', source }]);
    expect(errors).toEqual([]);
    const felt: string[] = [];
    const director = new Director(script!, freshSave(), { audio: silentAudio(), vibrate: (id) => felt.push(id), persist: () => undefined, wallNow: () => 0 }, { speed: 1 });
    director.start();
    for (let i = 0; i < 400 && director.view.phase !== 'reset'; i++) { director.hurry(); director.tick(100); }
    expect(felt).toEqual(['crash', 'thud', 'crash', 'buzz']);
  });
});
