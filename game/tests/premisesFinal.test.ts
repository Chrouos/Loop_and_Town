import type { Direction } from '../src/audio/catalog';
import { Director } from '../src/engine/director';
import { freshSave, type GameSave } from '../src/engine/save';
import { loadScriptFromDisk, silentAudio } from './harness';

// The final day replays from 06:12 every loop: nobody but her remembers, so a line can only answer what was said, or happened, today.
type Policy = (options: string[], sceneId: string) => number;
type Line = { scene: string; text: string };

function play(policy: Policy, forget: string[] = [], add: string[] = []) {
  const { script, errors } = loadScriptFromDisk();
  if (errors.length) throw new Error(errors.join('\n'));
  let wall = 0;
  let save: GameSave = freshSave();
  const director = new Director(script, save, { audio: silentAudio(), vibrate: () => undefined, persist: (next) => { save = next; }, wallNow: () => wall }, { speed: 1 });
  director.jumpToChapter('final', true);
  const known = (director as unknown as { knowledge: Set<string> }).knowledge;
  for (const id of forget) known.delete(id);
  for (const id of add) known.add(id);
  director.save.knowledge = [...known];
  const lines: Line[] = [];
  const options: { scene: string; texts: string[] }[] = [];
  let flags = new Set<string>();
  let lastKey = -1;
  for (let steps = 0; steps < 200_000; steps++) {
    const view = director.view;
    if (view.phase === 'ending' || director.save.loop > 1) break;
    const scene = view.sceneId ?? '';
    if (scene === 'f_choice' && !flags.size) flags = new Set(director.loopFlags);
    const center = view.center;
    if (center && center.key !== lastKey) { lastKey = center.key; lines.push({ scene, text: center.text }); }
    if (view.choice && view.focus === 'main') {
      const texts = view.choice.options.map((option) => option.text);
      options.push({ scene, texts });
      director.choose(view.choice.options[policy(texts, scene)]?.index ?? -1);
    } else if (view.interact?.type === 'touch') director.touchDone();
    else if (view.interact?.type === 'punch') director.punchDone();
    else if (view.interact?.type === 'locate') director.locatePick('right' as Direction);
    else if (view.interact?.type === 'hold') { if (view.interact.since === null) director.holdStart(); }
    else director.hurry();
    wall += 200;
    director.tick(200);
  }
  const said = (scene: string) => lines.filter((line) => line.scene === scene).map((line) => line.text);
  return { lines, said, options, flags };
}

const pick = (pattern: RegExp, fallback = 0) => (texts: string[]) => {
  const index = texts.findIndex((text) => pattern.test(text));
  return index >= 0 ? index : fallback;
};
// Respectful everywhere (the first option), the full seal at 23:40; one scene answers with its own pattern.
const at = (sceneId: string, pattern: RegExp): Policy => (texts, scene) => (scene === sceneId ? pick(pattern)(texts) : pick(/撤銷所有改寫/)(texts));
const has = (said: string[], pattern: RegExp) => said.some((text) => pattern.test(text));

describe('final day: NPCs only rebut what she said aloud today', () => {
  // Without a source of her own, so the visit reaches the rebuttal.
  const NO_SOURCE = ['k_burned_copy', 'k_c1_map_sources'];

  it('庭安 does not bring up a tape or the plan nobody mentioned when she only asked to come in', () => {
    const said = play(at('f_tingan', /把手杖收起來|我沒有來源/), NO_SOURCE).said('f_tingan');
    expect(has(said, /帶子|錄音/)).toBe(false);
    expect(has(said, /計畫書/)).toBe(false);
    expect(has(said, /給我一件只有我在場的事/)).toBe(true);
  });

  it('庭安 answers the tape when she quoted the tape, and the research purpose when she named it', () => {
    const tape = play(at('f_tingan', /看過結果|我沒有來源/), NO_SOURCE).said('f_tingan');
    expect(has(tape, /錄音，我也放給別人聽過/)).toBe(true);
    expect(has(tape, /計畫書/)).toBe(false);
    const purpose = play(at('f_tingan', /颱風夜|我沒有來源/), NO_SOURCE).said('f_tingan');
    expect(has(purpose, /計畫書有人會外流/)).toBe(true);
    expect(has(purpose, /放給別人聽過/)).toBe(false);
  });

  it('陳醫生 does not rebut the counselling record unless she recited it', () => {
    const waited = play(at('f_boxun', /等他先開口|沒有。只有我記得/), ['k_record_12days', 'k_boxun_which_time']).said('f_boxun');
    expect(has(waited, /諮詢紀錄/)).toBe(false);
    const recited = play(at('f_boxun', /右手腕|沒有。只有我記得/), ['k_record_12days', 'k_boxun_which_time']).said('f_boxun');
    expect(has(recited, /諮詢紀錄，她生前給好幾個人看過/)).toBe(true);
  });

  it('周警官 does not rebut the voice on the tape unless she named it', () => {
    const sat = play(at('f_zhiyuan', /坐下|我只知道它在/), ['k_tape_1803']).said('f_zhiyuan');
    expect(has(sat, /帶子/)).toBe(false);
    const voiced = play(at('f_zhiyuan', /錄音裡有你的聲音|我只知道它在/), ['k_tape_1803']).said('f_zhiyuan');
    expect(has(voiced, /帶子/)).toBe(true);
  });
});

describe('final day: withholding evidence names the evidence she holds', () => {
  it('holding only the flood-map sources, she does not think about the burning in the yard', () => {
    const said = play(at('f_tingan', /把手杖收起來|我沒有來源/), ['k_burned_copy'], ['k_c1_map_sources']).said('f_tingan');
    expect(has(said, /空地/)).toBe(false);
    expect(has(said, /淹水圖/)).toBe(true);
  });

  it('holding only his own question, she does not think about the private record', () => {
    const said = play(at('f_boxun', /等他先開口|沒有。只有我記得/), ['k_record_12days']).said('f_boxun');
    expect(has(said, /私下整理/)).toBe(false);
    expect(has(said, /他等一下會問的那句/)).toBe(true);
  });

  it('holding the notebook page, she thinks of the page, not the car', () => {
    const said = play(at('f_zhiyuan', /坐下|我只知道它在/)).said('f_zhiyuan');
    expect(has(said, /車上講的話/)).toBe(false);
    expect(has(said, /最後一頁/)).toBe(true);
  });
});

describe('final day: no proof leans on another loop', () => {
  it('周警官 never sealed 若晴\'s bag today, so its page is not offered as proof', () => {
    const result = play(at('f_zhiyuan', /坐下|若晴背包|我只知道它在/), ['k_tape_1803'], ['k_c1_note_full']);
    expect(result.options.some(({ scene, texts }) => scene === 'f_zhiyuan' && texts.some((text) => text.includes('若晴背包')))).toBe(false);
    expect(has(result.said('f_zhiyuan'), /封條是我貼的/)).toBe(false);
    expect(result.flags.has('ev_zhiyuan_partial')).toBe(true);
  });

  it('the notebook page still opens the drawer, without him remembering whom he read it to', () => {
    const result = play(at('f_zhiyuan', /坐下|最後一頁/));
    expect(has(result.said('f_zhiyuan'), /只念給一個人聽過/)).toBe(false);
    expect(result.flags.has('ev_zhiyuan')).toBe(true);
  });

  it('visiting 庭安 last (15:50), the east wall does not call it "this morning"', () => {
    const ORDER = [/予安/, /若晴/, /陳醫生/, /周警官/, /庭安/];
    const result = play((texts, scene) => {
      if (scene === 'f_hub_pick') for (const re of ORDER) { const i = texts.findIndex((t) => re.test(t)); if (i >= 0) return i; }
      return pick(/撤銷所有改寫/)(texts);
    }, [], ['k_c1_note_full']);
    const gate = result.said('f_gate2');
    expect(has(gate, /只關一條等於沒關/)).toBe(true);
    expect(has(gate, /早上/)).toBe(false);
  });
});

describe('final day: the pushed 若晴 is not at the shop', () => {
  const PUSH = at('f_ruoqing', /會死在舊車站/);

  it('at the station she is not thought to be at the shop, and she still comes', () => {
    const said = play(PUSH, [], ['k_c1_moved_her']).said('f_station');
    expect(has(said, /今天她在店裡/)).toBe(false);
    expect(said).toContain('她還是來了。');
  });

  it('陳醫生 does not deliver to her shop a thing she never asked him to', () => {
    const pushed = play(PUSH).said('f_meeting');
    expect(has(pushed, /送去她店裡/)).toBe(false);
    // She asked him to, when she kept her photos.
    const kept = play(at('f_ruoqing', /點一杯黑咖啡|我說不出來/), ['k_new_cabinet', 'k_cabinet_spot', 'k_c2_photos_heard', 'k_cabinet_warm']).said('f_meeting');
    expect(has(kept, /送去她店裡/)).toBe(true);
  });
});
