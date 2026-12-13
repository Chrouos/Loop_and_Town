import { Director } from '../src/engine/director';
import { freshSave, type GameSave } from '../src/engine/save';
import { buildScript } from '../src/script/validate';
import type { Direction } from '../src/audio/catalog';
import { loadScriptFromDisk, silentAudio } from './harness';

// 緊張時聽錯（docs/design.md §10.2.1）：同一刻，慌的時候聽到 panic，冷靜時聽到 calm；知道接下來會怎樣，就冷靜一段。
const chapter = (beats: string) => `
chapter: 1
title: 測試
start: s1
advance: []
scenes:
  - id: s1
    ambience: [room_tone]
    life: "off"
    beats:
${[...beats.trim().split('\n'), '- end: reset'].map((line) => `      ${line}`).join('\n')}
`;

const MOMENT = `
- perceive:
    steady: know.k_seen_it
    panic:
      - narr: 沒有人回答我。
    calm:
      - narr: 有人回答了。
- pause: 30
- learn: k_seen_it`;

function play(beats: string, options: { tension: number; know?: string[] }) {
  const { script, errors } = buildScript([{ name: 'a.yaml', source: chapter(beats) }]);
  expect(errors).toEqual([]);
  const save: GameSave = { ...freshSave(), started: true, scene: 's1', tension: options.tension, knowledge: options.know ?? [] };
  const director = new Director(script, save, { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 });
  director.start();
  const heard: string[] = [];
  for (let t = 0; t < 20_000; t += 50) {
    director.tick(50);
    const text = director.view.center?.text;
    if (text && heard[heard.length - 1] !== text) heard.push(text);
  }
  return heard;
}

describe('perceive: what she takes in depends on how wound up she is', () => {
  it('in a panic she hears the panic version', () => {
    expect(play(MOMENT, { tension: 90 })).toContain('沒有人回答我。');
  });

  it('below a panic she hears the calm version', () => {
    const heard = play(MOMENT, { tension: 60 });
    expect(heard).toContain('有人回答了。');
    expect(heard).not.toContain('沒有人回答我。');
  });

  it('knowing what is coming takes her down one band', () => {
    expect(play(MOMENT, { tension: 90, know: ['k_seen_it'] })).toContain('有人回答了。');
  });

  it('at: picks the band the panic version starts from', () => {
    const tense = `
- perceive:
    at: 2
    panic:
      - narr: 聽錯了。
    calm:
      - narr: 聽清楚了。
- pause: 30`;
    expect(play(tense, { tension: 60 })).toContain('聽錯了。');
    expect(play(tense, { tension: 40 })).toContain('聽清楚了。');
  });

  it('a perceive needs both versions and a band from 1 to 3', () => {
    const { errors } = buildScript([{ name: 'a.yaml', source: chapter(`
- perceive:
    at: 4
    panic:
      - narr: 只有一邊。`) }]);
    expect(errors.some((error) => error.includes('perceive.at'))).toBe(true);
    expect(errors.some((error) => error.includes('同時有 panic 和 calm'))).toBe(true);
  });
});

describe('perceive: a calm-only clue never holds a chapter shut', () => {
  it('validation refuses a clue only the calm version teaches when a chapter needs it to advance', () => {
    const source = `
chapter: 1
title: 測試
start: s1
advance:
  - if: know.k_calm_only
    to: 2
scenes:
  - id: s1
    ambience: [room_tone]
    life: "off"
    beats:
      - perceive:
          panic:
            - narr: 聽不清楚。
          calm:
            - { narr: 聽清楚了。, learn: k_calm_only }
      - end: reset
`;
    const { errors } = buildScript([{ name: 'a.yaml', source }]);
    expect(errors.some((error) => error.includes('k_calm_only') && error.includes('不能當過章條件'))).toBe(true);
  });
});

// 不變量：聽錯只換她在那一刻聽進去的東西。同一個今天，慌著過和冷靜地過，到下一章時的章節、緊張值都一樣，
// 知識只差那幾處 perceive 自己學到的線索。以第一章為例，整章玩到進第二章，把 felt 強制成兩邊各跑一次。
describe('perceive: the two versions of a day end in the same place', () => {
  const { script, errors } = loadScriptFromDisk();
  const perceiveScenes: string[] = [];
  const branchKnow = new Set<string>();
  const collect = (node: unknown, scene: string, inBranch = false): void => {
    if (Array.isArray(node)) { node.forEach((item) => collect(item, scene, inBranch)); return; }
    if (!node || typeof node !== 'object') return;
    const beat = node as Record<string, unknown>;
    const felt = beat.k === 'if' && (beat.cond as { op?: string })?.op === 'felt';
    if (felt) perceiveScenes.push(scene);
    if (inBranch && beat.k === 'learn') (beat.ids as string[]).forEach((id) => branchKnow.add(id));
    if (inBranch && beat.k === 'line' && typeof beat.learn === 'string') branchKnow.add(beat.learn);
    for (const value of Object.values(beat)) collect(value, scene, inBranch || felt);
  };
  for (const scene of script.scenes.values()) collect([scene.beats, ...Object.values(scene.threads)], scene.id);

  function playChapterOne(felt: boolean) {
    let wall = 0;
    const director = new Director(script, freshSave(), { audio: silentAudio(), vibrate: () => undefined, persist: () => undefined, wallNow: () => wall }, { speed: 1 });
    const hooked = director as unknown as { condContext: () => Record<string, unknown> };
    const own = hooked.condContext.bind(director);
    hooked.condContext = () => ({ ...own(), felt: () => felt });
    director.jumpToChapter('1', true);
    // Back from a later chapter: she already knows Ruoqing dies (the chapter-list replay).
    (director.knows as Set<string>).add('k_ruoqing_died');
    const picks: Record<string, string> = { c1_1752: '舊車站', c1_1831: '站著沒動' };
    const runs = (director as unknown as { runs: Map<string, { pendingInteract?: { start: number; beat: { at?: Direction; steps: number; interval: number } } }> }).runs;
    let lastChoice = -1;
    let lastInteract = -1;
    const heard: string[] = [];
    for (let step = 0; step < 400_000 && director.save.chapter === '1'; step++) {
      const v = director.view;
      if (v.center?.text && heard[heard.length - 1] !== v.center.text) heard.push(v.center.text);
      if (v.keep) director.skipKeep();
      if (v.recall) director.recallPick(v.recall.memories[0]?.key ?? null);
      else if (v.interact?.type === 'hold') { if (v.interact.since === null) director.holdStart(); }
      else if (v.choice && v.focus === 'main' && v.choice.key !== lastChoice) {
        lastChoice = v.choice.key;
        const open = v.choice.options.map((option, i) => (option.disabled ? -1 : i)).filter((i) => i >= 0);
        const want = picks[v.sceneId ?? ''];
        let index = want ? v.choice.options.findIndex((option, i) => option.text.includes(want) && open.includes(i)) : -1;
        if (index < 0) index = open[open.length - 1]!;
        director.choose(v.choice.options[index]!.index);
      } else if (v.interact && v.interact.key !== lastInteract) {
        const it = v.interact;
        const pending = runs.get('main')?.pendingInteract;
        if (it.type === 'touch') { lastInteract = it.key; director.touchDone(); }
        else if (it.type === 'punch') { lastInteract = it.key; director.punchDone(); }
        else if (it.type === 'locate') { director.locatePick(pending?.beat.at ?? 'front'); if (director.view.interact?.key !== it.key) lastInteract = it.key; }
        else if (it.type === 'approach' && pending && v.t >= pending.start + (pending.beat.steps - 1) * pending.beat.interval * 1000) { lastInteract = it.key; director.approachCall(); }
      } else if (!v.choice && !v.interact) director.hurry();
      director.tick(150);
      wall += 150;
    }
    return { chapter: director.save.chapter, tension: director.save.tension, knows: new Set(director.knows), heard };
  }

  it('loads, and every perceive is a scene in the story', () => {
    expect(errors).toEqual([]);
    expect(perceiveScenes).toContain('c1_locate_success');
  });

  it('chapter 1 lived in a panic or calmly reaches chapter 2 with the same tension and the same clues, bar the moment itself', () => {
    const panic = playChapterOne(true);
    const calm = playChapterOne(false);
    expect(panic.heard).toContain('沒有人回答我問的那一句。');
    expect(calm.heard).toContain('……她沒在動了。');
    expect(panic.chapter).toBe('2');
    expect(calm.chapter).toBe('2');
    expect(calm.tension).toBe(panic.tension);
    const differ = [...panic.knows].filter((id) => !calm.knows.has(id)).concat([...calm.knows].filter((id) => !panic.knows.has(id)));
    expect(differ.length).toBeGreaterThan(0);
    for (const id of differ) expect(branchKnow).toContain(id);
  });
});
