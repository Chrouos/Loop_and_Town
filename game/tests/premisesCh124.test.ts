import { DIRECTIONS } from '../src/audio/catalog';
import { Director } from '../src/engine/director';
import { freshSave, type GameSave } from '../src/engine/save';
import { loadScriptFromDisk, silentAudio } from './harness';

// Chapters one, two and four: a line can only claim what she has actually lived. Gauze needs someone to have put it on,
// "this time" needs a first time, and a chapter-select replay of day two is not her first morning.
type Policy = (options: string[], sceneId: string, chLoop: number) => number;
type Line = { chapter: string; chLoop: number; scene: string; text: string };

function director() {
  const { script, errors } = loadScriptFromDisk();
  if (errors.length) throw new Error(errors.join('\n'));
  let wall = 0;
  let save: GameSave = freshSave();
  const d = new Director(script, save, { audio: silentAudio(), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => wall }, { speed: 1 });
  const tick = () => { wall += 200; d.tick(200); };
  return { d, tick };
}

function edit(d: Director, forget: string[] = [], add: string[] = []) {
  const known = (d as unknown as { knowledge: Set<string> }).knowledge;
  for (const id of forget) known.delete(id);
  for (const id of add) known.add(id);
  d.save.knowledge = [...known];
}

/** Plays until `done`; picks with the policy, does every hand interaction, finds sounds where they are. */
function drive(d: Director, tick: () => void, policy: Policy, done: (d: Director) => boolean) {
  const lines: Line[] = [];
  let lastKey = -1;
  for (let steps = 0; steps < 400_000 && !done(d); steps++) {
    const view = d.view;
    if (view.phase === 'ending') break;
    const scene = view.sceneId ?? '';
    if (view.center && view.center.key !== lastKey) { lastKey = view.center.key; lines.push({ chapter: d.save.chapter, chLoop: d.save.chLoop, scene, text: view.center.text }); }
    if (view.keep) d.skipKeep();
    if (view.teach === 'keep') d.capture();
    if (view.teach === 'tap') d.hurry();
    if (view.choice && view.focus === 'main') {
      d.choose(view.choice.options[policy(view.choice.options.map((option) => option.text), scene, d.save.chLoop)]?.index ?? -1);
    } else if (view.interact) {
      const it = view.interact;
      if (it.type === 'touch') d.touchDone();
      else if (it.type === 'punch') d.punchDone();
      else if (it.type === 'approach') d.approachCall();
      else if (it.type === 'hold') { if (it.since === null) d.holdStart(); }
      else if (it.type === 'sneak') { if (it.since === null) d.sneakStart(); }
      else if (it.type === 'locate') {
        const target = (d as unknown as { runs: Map<string, { pendingInteract?: { beat: { at: (typeof DIRECTIONS)[number] } } }> }).runs.get('main')?.pendingInteract?.beat.at;
        d.locatePick(target ?? DIRECTIONS[0]);
      }
    } else d.hurry();
    if (view.recall) d.recallPick(null);
    tick();
  }
  return lines;
}

const prefer = (...patterns: RegExp[]) => (options: string[]) => {
  for (const pattern of patterns) {
    const index = options.findIndex((text) => pattern.test(text));
    if (index >= 0) return index;
  }
  return 0;
};
const texts = (lines: Line[], filter: (line: Line) => boolean) => lines.filter(filter).map((line) => line.text);

// Chapter two: warn her hard enough that she goes anyway, then follow (or stay) by the day's plan.
const goes = (follow: (chLoop: number) => boolean): Policy => (options, scene, chLoop) => {
  if (scene === 'c2_goes') return prefer(follow(chLoop) ? /跟上去）$/ : /站在原地，沒有跟上去/)(options);
  return prefer(/妳晚點有事/, /妳會死/)(options);
};

describe('chapter two: the 麻 state stays out of the loop where she has stopped to ask', () => {
  it('after learning k_c2_never_asked, the platform has the deliberate line and not the autopilot one', () => {
    const { d, tick } = director();
    d.jumpToChapter('2', true);
    const lines = drive(d, tick, goes(() => true), (dir) => dir.save.chapter !== '2' || dir.save.chLoop > 3);
    expect(d.knows.has('k_c2_never_asked')).toBe(true);
    const day3 = texts(lines, (line) => line.chLoop === 3 && line.scene === 'c2_arrival');
    expect(day3).toContain('我等他把這句講完，換過那口氣，才開口。');
    expect(day3).not.toContain('他接下來要說什麼，我都知道了。我嗯嗯啊啊地應著，沒在聽。');
    expect(texts(lines, (line) => line.chLoop === 3 && line.scene === 'c2_cafe')).not.toContain('我沒有再按側鍵。幾點了，聽店裡的聲音就知道。');
    // Day two (累) still tunes him out.
    expect(texts(lines, (line) => line.chLoop === 2 && line.scene === 'c2_arrival')).toContain('他接下來要說什麼，我都知道了。我嗯嗯啊啊地應著，沒在聽。');
  });
});

describe('chapter two: "this time" lines need a first time', () => {
  const SHOCK = '我想再叫她，吸進來的全是灰，嗆得我彎下腰咳個不停。';
  const CALM = /我用袖子摀住口鼻，等灰落下來。/;

  it('the first time she is in the hall at 18:31 (day two, after a café day) is the first reaction, not the calm one', () => {
    const { d, tick } = director();
    d.jumpToChapter('2', true);
    edit(d, ['k_in_station_hall']); // chapter one spent away from the old station
    const lines = drive(d, tick, goes((chLoop) => chLoop >= 2), (dir) => dir.save.chapter !== '2' || dir.save.chLoop > 2);
    const hall = texts(lines, (line) => line.chLoop === 2 && line.scene === 'c2_goes_station');
    expect(hall).toContain(SHOCK);
    expect(hall.some((text) => CALM.test(text))).toBe(false);
  });

  it('a later day in the hall, after one she lived through, is the calm one', () => {
    const { d, tick } = director();
    d.jumpToChapter('2', true);
    const lines = drive(d, tick, goes(() => true), (dir) => dir.save.chapter !== '2' || dir.save.chLoop > 3);
    const hall = texts(lines, (line) => line.chLoop === 3 && line.scene === 'c2_goes_station');
    expect(hall.some((text) => CALM.test(text))).toBe(true);
    expect(hall).not.toContain(SHOCK);
  });

  it('the first time she waits at the café for the 19:05 call (day two, after a hall day), the phone is not expected', () => {
    const { d, tick } = director();
    d.jumpToChapter('2', true);
    const lines = drive(d, tick, goes((chLoop) => chLoop === 1), (dir) => dir.save.chapter !== '2' || dir.save.chLoop > 3);
    const day2 = texts(lines, (line) => line.chLoop === 2 && line.scene === 'c2_goes_stay');
    expect(day2).not.toContain('電話還沒響，我先把杯子推到桌子裡面。');
    expect(day2).toContain('是我的手在抖。');
    // Day three, the call already heard once: she waits for it.
    expect(texts(lines, (line) => line.chLoop === 3 && line.scene === 'c2_goes_stay')).toContain('電話還沒響，我先把杯子推到桌子裡面。');
  });
});

describe('chapter two replayed from the chapter list is not her first morning', () => {
  const FIRST_DAY = /她要出發了|是我的手在抖|我又帶著它回來了|我按側鍵|後頸一陣發麻|^十月三日？$|十八點三十一分。$/;

  it('a replay from chapter three plays none of the first-day lines, and says she has lived this day', () => {
    const { d, tick } = director();
    d.jumpToChapter('3', true);
    edit(d, [], ['k_c2_ruoqing_died_again']);
    d.selectChapter('2');
    expect(d.save.chLoop).toBe(1);
    const lines = drive(d, tick, goes(() => false), (dir) => dir.save.chapter !== '2' || dir.view.sceneId === 'c2_night');
    expect(lines.some((line) => line.scene === 'c2_goes_stay')).toBe(true);
    expect(texts(lines, (line) => FIRST_DAY.test(line.text))).toEqual([]);
    expect(texts(lines, (line) => line.scene === 'c2_train')).toContain('又是這班車。若晴幾點出門、陳醫生傍晚走哪一條路，我都知道。');
  });

  it('the real first day still plays them', () => {
    const { d, tick } = director();
    d.jumpToChapter('2', true);
    const lines = drive(d, tick, goes(() => false), (dir) => dir.save.chapter !== '2' || dir.view.sceneId === 'c2_night');
    const said = texts(lines, () => true);
    expect(said).toContain('叫我不要回來的信，我又帶著它回來了。');
    expect(said).toContain('是我的手在抖。');
    expect(said).not.toContain('又是這班車。若晴幾點出門、陳醫生傍晚走哪一條路，我都知道。');
  });
});

describe('chapter one: gauze only where someone put it on', () => {
  const night = (locate: 'found' | 'lost') => {
    const { d, tick } = director();
    d.jumpToChapter('1', true);
    const policy: Policy = prefer(/拿出那封信/, /去舊車站/);
    // Finding her is the target direction; losing her is anything else.
    const lines: Line[] = [];
    let lastKey = -1;
    for (let steps = 0; steps < 400_000 && d.save.loop < 2 && d.save.chapter === '1'; steps++) {
      const view = d.view;
      if (view.phase === 'ending') break;
      if (view.center && view.center.key !== lastKey) { lastKey = view.center.key; lines.push({ chapter: '1', chLoop: d.save.chLoop, scene: view.sceneId ?? '', text: view.center.text }); }
      if (view.keep) d.skipKeep();
      if (view.teach === 'keep') d.capture();
      if (view.teach === 'tap') d.hurry();
      if (view.choice && view.focus === 'main') d.choose(view.choice.options[policy(view.choice.options.map((o) => o.text), view.sceneId ?? '', 1)]?.index ?? -1);
      else if (view.interact?.type === 'locate') {
        const target = (d as unknown as { runs: Map<string, { pendingInteract?: { beat: { at: (typeof DIRECTIONS)[number] } } }> }).runs.get('main')?.pendingInteract?.beat.at ?? 'front';
        const wrong = DIRECTIONS[(DIRECTIONS.indexOf(target) + 4) % DIRECTIONS.length];
        d.locatePick(locate === 'found' ? target : wrong);
      } else if (view.interact?.type === 'touch') d.touchDone();
      else if (view.interact?.type === 'punch') d.punchDone();
      else if (view.interact?.type === 'approach') d.approachCall();
      else if (view.interact?.type === 'hold') { if (view.interact.since === null) d.holdStart(); }
      else if (view.interact?.type === 'sneak') { if (view.interact.since === null) d.sneakStart(); }
      else d.hurry();
      if (view.recall) d.recallPick(null);
      tick();
    }
    return lines;
  };

  it('not finding her at the old station: nobody bandaged her, so 予安 does not bring new gauze', () => {
    const lines = night('lost');
    expect(lines.some((line) => line.scene === 'c1_locate_fail')).toBe(true);
    expect(lines.some((line) => line.scene === 'c1_night_yuan')).toBe(true);
    expect(texts(lines, (line) => line.text.includes('紗布明天要換'))).toEqual([]);
  });

  it('finding her: the ambulance put gauze on her knee, and 予安 will change it', () => {
    const lines = night('found');
    expect(lines.some((line) => line.scene === 'c1_locate_success')).toBe(true);
    expect(texts(lines, (line) => line.scene === 'c1_night_yuan')).toContain('紗布明天要換。我早上帶新的過來。');
  });
});

describe('chapter four: "you asked me which time" names the time she heard it', () => {
  const office = (add: string[], forget: string[] = []) => {
    const { d, tick } = director();
    d.jumpToChapter('4', true);
    edit(d, forget, ['k_recorder_voice', ...add]); // straight from the platform to the hospital
    const lines = drive(d, tick, (options, scene) => (scene === 'c4_hospital' ? prefer(/你問過我：這是第幾次？/)(options) : 0), (dir) => dir.save.loop > 1 || dir.save.chapter !== '4' || dir.view.sceneId === 'c4_call_tingan');
    return texts(lines, (line) => line.scene === 'c4_hospital');
  };

  it('heard only at the hospital back door in chapter three: she says the back door, not getting up from his chair', () => {
    const said = office([], ['lead_c4_count']);
    expect(said).toContain('我什麼時候問的？');
    expect(said).not.toContain('我起身要走的時候。你不記得，我記得。');
    expect(said).toContain('在醫院後門。我說上一個拿到你那包東西的人死了，你就問了。你不記得，我記得。');
  });

  it('heard in this office on an earlier loop: she says when she got up to leave', () => {
    const said = office(['lead_c4_count']);
    expect(said).toContain('我起身要走的時候。你不記得，我記得。');
  });
});
