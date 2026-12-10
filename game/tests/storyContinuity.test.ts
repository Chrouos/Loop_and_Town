import { Director } from '../src/engine/director';
import { freshSave } from '../src/engine/save';
import { loadScriptFromDisk, silentAudio } from './harness';

function readScene(scene: string, knowledge: string[] = [], onChoice?: (texts: string[]) => number) {
  const { script, errors } = loadScriptFromDisk();
  expect(errors).toEqual([]);
  const chapter = script.scenes.get(scene)!.chapter;
  let wall = 0;
  const director = new Director(script, { ...freshSave(), started: true, chapter, scene, knowledge }, {
    audio: silentAudio(), persist: () => undefined, vibrate: () => undefined, wallNow: () => wall,
  });
  const lines: string[] = [];
  let lastKey: number | undefined;
  director.subscribe(() => {
    const line = director.view.center;
    if (director.view.sceneId === scene && line && line.key !== lastKey) {
      lines.push(line.text);
      lastKey = line.key;
    }
  });
  director.start();
  for (let i = 0; i < 10000 && (!director.view.sceneId || director.view.sceneId === scene); i++) {
    const { choice, interact } = director.view;
    if (choice) {
      director.choose(choice.options[onChoice?.(choice.options.map((option) => option.text)) ?? 0].index);
    } else if (interact?.type === 'touch') {
      director.touchDone();
    } else {
      director.hurry();
    }
    wall += 250;
    director.tick(250);
  }
  return { lines, director };
}

describe('the six letters across chapter seven loops', () => {
  it('remembers the four letters and finishes from the fifth', () => {
    const shop = 'c7_shop';
    const first = readScene(shop, [], (texts) => Math.max(0, texts.findIndex((text) => text.includes('今天先聽到這裡'))));
    expect(first.lines).toContain('第四封。');
    expect(first.lines).not.toContain('第五封。');
    expect(first.director.save.knowledge).toContain('lead_c7_four');
    const morning = readScene('c7_train', first.director.save.knowledge);
    expect(morning.lines.some((line) => line.includes('剩下兩封'))).toBe(true);
    expect(morning.lines).not.toContain('五年了，我一封都沒有讓人念過。');
    const resumed = readScene(shop, first.director.save.knowledge);
    expect(resumed.lines).toContain('第五封。');
    expect(resumed.lines).not.toContain('第四封。');
    expect(resumed.director.save.knowledge).toContain('k_six_letters');
  });
});

it('recalls one failed attempt on the final morning even after several failures', () => {
  const { lines } = readScene('f_train', ['k_f_again', 'lead_f_tingan', 'lead_f_yuan_pushed', 'lead_f_breath', 'lead_f_hum_missed']);
  expect(lines).toContain('我在機房那裡說過「再一次」。');
  expect(lines.filter((line) => line.startsWith('有一次'))).toHaveLength(1);
});
