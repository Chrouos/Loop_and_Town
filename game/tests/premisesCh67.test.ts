import { DIRECTIONS, type Direction } from '../src/audio/catalog';
import { Director } from '../src/engine/director';
import { freshSave, type GameSave } from '../src/engine/save';
import { loadScriptFromDisk, silentAudio } from './harness';

// Lines and choices must stand on what happened this loop (flag.*) or what she carries (know.*), never on a run that did not happen.

type Policy = (options: string[], sceneId: string, chLoop: number) => number;
type Line = { chLoop: number; scene: string; text: string; label?: string };

function play(chapter: string, policy: Policy, opts: { loops?: number; forget?: string[]; replay?: string } = {}) {
  const { script, errors } = loadScriptFromDisk();
  if (errors.length) throw new Error(errors.join('\n'));
  let wall = 0;
  let save: GameSave = freshSave();
  const director = new Director(script, save, { audio: silentAudio(), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => wall }, { speed: 1 });
  director.jumpToChapter(chapter, true);
  if (opts.replay) director.selectChapter(opts.replay);
  const known = (director as unknown as { knowledge: Set<string> }).knowledge;
  for (const id of opts.forget ?? []) known.delete(id);
  director.save.knowledge = [...known];
  const home = director.save.chapter;
  const startLoop = director.save.loop;
  const lines: Line[] = [];
  const choices: { chLoop: number; scene: string; options: string[] }[] = [];
  let lastKey = -1;
  for (let steps = 0; steps < 400_000; steps++) {
    const view = director.view;
    if (view.phase === 'ending' || director.save.chapter !== home || director.save.loop - startLoop >= (opts.loops ?? 1)) break;
    const chLoop = director.save.chLoop;
    const scene = view.sceneId ?? '';
    if (view.center && view.center.key !== lastKey) { lastKey = view.center.key; lines.push({ chLoop, scene, text: view.center.text, label: view.center.label }); }
    if (view.choice && view.focus === 'main') {
      const texts = view.choice.options.map((option) => option.text);
      choices.push({ chLoop, scene, options: texts });
      director.choose(view.choice.options[policy(texts, scene, chLoop)]?.index ?? -1);
    } else if (view.interact?.type === 'touch') director.touchDone();
    else if (view.interact?.type === 'punch') director.punchDone();
    else if (view.interact?.type === 'approach') director.approachCall();
    else if (view.interact?.type === 'hold') { if (view.interact.since === null) director.holdStart(); }
    else if (view.interact?.type === 'sneak') { if (view.interact.since === null) director.sneakStart(); }
    else if (view.interact?.type === 'locate') {
      const at = (director as unknown as { runs: Map<string, { pendingInteract?: { beat: { at: Direction } } }> }).runs.get('main')?.pendingInteract?.beat.at;
      director.locatePick(at ?? DIRECTIONS[0]);
    } else if (view.recall) director.recallPick(null);
    else director.hurry();
    if (view.keep) director.skipKeep();
    if (view.teach === 'keep') director.capture();
    if (view.teach === 'tap') director.hurry();
    wall += 200;
    director.tick(200);
  }
  return { lines, choices, knowledge: new Set(director.save.knowledge) };
}

const prefer = (...patterns: RegExp[]) => (options: string[]) => {
  for (const pattern of patterns) { const i = options.findIndex((text) => pattern.test(text)); if (i >= 0) return i; }
  return 0;
};
const said = (lines: Line[], scene: string, chLoop?: number) => lines.filter((l) => l.scene === scene && (chLoop === undefined || l.chLoop === chLoop)).map((l) => l.text);

// Everyone told plainly: the day reaches the final chapter, so one loop is one run.
const tellAll = prefer(/是妳的事/, /妳先聽我說完/, /當成推測/, /去不去，是你的事/);
// Ordering 周警官 to go hurts him, so 10/3 of chapter 7 comes round again with what she learned the first time.
const hurtZhou = (then: (options: string[], scene: string) => number): Policy => (options, scene, chLoop) =>
  chLoop === 1 ? prefer(/對。你去/, /是妳的事/, /妳先聽我說完/, /當成推測/)(options) : then(options, scene);

describe('chapter 7: 若晴 told in full can still be asked why the old station', () => {
  it('the short telling keeps 「妳為什麼約在舊車站？」, and asking it moves the handover to the café', () => {
    const r = play('7', hurtZhou((options) => prefer(/為什麼約在舊車站/, /是妳的事/, /當成推測/, /去不去，是你的事/)(options)), { loops: 2 });
    expect(r.knowledge.has('k_c7_told_ruoqing')).toBe(true);
    const loop2 = r.choices.filter((c) => c.chLoop === 2 && c.scene === 'c7_tell_ruoqing');
    expect(loop2.some((c) => c.options.includes('「妳為什麼約在舊車站？」'))).toBe(true);
    // What she already got right is not asked again.
    expect(loop2.some((c) => c.options.includes('「今天不要去。」'))).toBe(false);
    expect(r.knowledge.has('k_c7_ruoqing_why')).toBe(true);
    expect(said(r.lines, 'c7_tell_ruoqing', 2)).toContain('那我叫陳醫生來店裡好了。東西在哪裡交都一樣啊。');
    expect(said(r.lines, 'c7_tell_boxun', 2)).toContain('……若晴剛剛打給我，說改在咖啡店。是妳的意思？');
  });

  it('telling it all again in one breath still ends with her going to the station', () => {
    const r = play('7', hurtZhou((options) => tellAll(options)), { loops: 2 });
    const ruoqing = said(r.lines, 'c7_tell_ruoqing', 2);
    expect(ruoqing).toContain('有一次我照實跟她講完。她聽完，還是要去。');
    expect(ruoqing).toContain('我還是要去。那是知夏姊留給我的。拿了就走，六點半以前我不會在那裡。');
    expect(r.knowledge.has('k_c7_ruoqing_why')).toBe(false);
  });
});

describe('chapter 7: 陳醫生 wanting proof is remembered, not found again', () => {
  it('the second loop recalls 「通道的事他到了自己看」 and does not replay the discovery', () => {
    const discovery = '他要的是查得到的東西。我給他的，都是我自己聽來的。';
    const r = play('7', hurtZhou((options) => tellAll(options)), { loops: 2, forget: ['k_boxun_which_time'] });
    expect(said(r.lines, 'c7_tell_boxun', 1)).toContain(discovery);
    expect(r.knowledge.has('lead_c7_boxun_proof')).toBe(true);
    const loop2 = said(r.lines, 'c7_tell_boxun', 2);
    expect(loop2).toContain('有一次我照實跟他講完，他說通道的事他到了自己看。我拿得出來的，還是只有自己聽來的。');
    expect(loop2).not.toContain(discovery);
  });
});

describe('chapter 7: what she passes on is what 陳醫生 said this loop', () => {
  const gate = ['六點左右有兩個人會在正門附近。一個說拿了東西就走，一個說會在外面等。', '六點左右，陳醫生會在正門等人。若晴去不去，我沒問到。', '若晴拿了東西就走。陳醫生在正門等。'];
  const relays = (r: ReturnType<typeof play>) => r.lines.filter((l) => l.scene === 'c7_tell_zhiyuan' || l.scene === 'c7_shop_late').map((l) => l.text);

  it('without 「這是第幾次」 he only says he will look at the passage himself, and that is what Zhou and 予安 hear', () => {
    const r = play('7', tellAll, { forget: ['k_boxun_which_time'] });
    expect(said(r.lines, 'c7_tell_boxun')).toContain('通道的事，我到了自己看。');
    const out = relays(r);
    for (const line of gate) expect(out).not.toContain(line);
    expect(out).toContain('六點左右有兩個人會去舊車站。一個說拿了東西就走，一個說通道的事，他到了自己看。');
    expect(said(r.lines, 'c7_shop_late')).toContain('若晴拿了東西就走。陳醫生說，通道的事他到了自己看。');
  });

  it('with 若晴 sent off, Zhou hears that 陳醫生 will see to the passage himself, not that he waits at the gate', () => {
    const r = play('7', prefer(/今天不要去/, /是妳的事/, /當成推測/, /去不去，是你的事/), { forget: ['k_boxun_which_time'] });
    const zhou = said(r.lines, 'c7_tell_zhiyuan');
    expect(zhou).not.toContain(gate[1]);
    expect(zhou).toContain('六點左右，陳醫生會去舊車站，通道的事他說要自己看。若晴去不去，我沒問到。');
  });

  it('when he did say he would wait at the front gate, she says so', () => {
    const r = play('7', tellAll);
    expect(said(r.lines, 'c7_tell_boxun')).toContain('我在正門等她。不走那條通道。');
    expect(relays(r)).toContain(gate[0]);
    expect(said(r.lines, 'c7_shop_late')).toContain(gate[2]);
  });
});

describe('chapter 6: she only says she asked around town all day if she did', () => {
  const angry = prefer(/你今天本來要做什麼/, /直接說/, /結束調查/, /把信放在櫃台上/, /你拆了她的信/);
  const visits = /^c6_(library|hospital|cafe|police|institute)$/;

  it('a chapter-list replay that goes nowhere and straight to the shop does not claim a day of asking', () => {
    const r = play('7', angry, { replay: '6' });
    expect(r.lines.some((l) => visits.test(l.scene))).toBe(false);
    const answer = said(r.lines, 'c6_answer');
    expect(answer).toContain('你拆了她的信。');
    expect(answer).not.toContain('然後你讓我在鎮上問了一整天。');
    expect(answer).toContain('然後你什麼都沒說，讓我自己猜到晚上。');
  });

  it('a day spent at the library still says it', () => {
    const r = play('7', prefer(/去圖書館/, /你今天本來要做什麼/, /直接說/, /結束調查/, /把信放在櫃台上/, /你拆了她的信/), { replay: '6' });
    expect(r.lines.some((l) => l.scene === 'c6_library')).toBe(true);
    expect(said(r.lines, 'c6_answer')).toContain('然後你讓我在鎮上問了一整天。');
  });
});
