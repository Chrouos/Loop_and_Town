import { Director } from '../src/engine/director';
import { soundsAround } from '../src/engine/prefetch';
import { DEFAULT_SETTINGS, freshSave, readSave } from '../src/engine/save';
import { buildScript } from '../src/script/validate';
import { silentAudio } from './harness';

const SOURCE = `
chapter: 1
title: 測試
start: s1
scenes:
  - id: s1
    time: "06:12"
    place: 測試
    ambience: [train_interior]
    beats:
      - { sfx: envelope, at: front, dist: near, text: 沙 }
      - choice:
          options:
            - text: 「走吧。」
              goto: s2
            - text: 「再等一下。」
              then:
                - locate: { sfx: phone_buzz, at: right, decoys: [{ sfx: dog_bark, at: left }], success: [], fail: [] }
    next: s2
  - id: s2
    ambience: [street_morning]
    beats:
      - { sfx: door_slam, at: left, dist: mid, text: 碰 }
      - punch: { cells: [[1, 4]] }
      - end: reset
`;

function make() {
  const { script, errors } = buildScript([{ name: 'a.yaml', source: SOURCE }]);
  expect(errors).toEqual([]);
  return script;
}

describe('loading sounds before they are needed', () => {
  it("puts the scene's own story sounds first, then its life and the scenes it leads to", () => {
    const sounds = soundsAround(make(), 's1');
    expect(sounds.now).toEqual(['envelope', 'phone_buzz', 'dog_bark']);
    expect(sounds.soon).toContain('rail_clack'); // the train's background life
    expect(sounds.soon).toContain('door_slam'); // the next scene
    expect(sounds.soon).not.toContain('envelope');
    expect(sounds.amb).toEqual(['train_interior', 'street_morning']);
  });

  it('asks the engine for them as a chapter opens, before its first scene plays', () => {
    const asked: string[][] = [];
    const audio = { ...silentAudio(), prefetch: (sounds: { now: readonly string[] }) => { asked.push([...sounds.now]); } };
    const director = new Director(make(), freshSave(), { audio, vibrate: () => undefined, persist: () => undefined, wallNow: () => 0 });
    director.start();
    expect(asked[0]).toEqual(['envelope', 'phone_buzz', 'dog_bark']);
  });

  it('fetches the braille stylus ahead and decodes it when the slate scene opens', () => {
    const script = make();
    expect(soundsAround(script, 's1').soon).toContain('braille_stylus');
    expect(soundsAround(script, 's2').now).toContain('braille_stylus');
  });
});

describe('settings from older saves', () => {
  it('keeps the 讀屏 level the settings page sets, clamped to 0–1', () => {
    const read = (voice: unknown) => readSave({ getItem: () => JSON.stringify({ ...freshSave(), settings: { ...DEFAULT_SETTINGS, voice } }) } as unknown as Storage).settings.voice;
    expect(read(0.2)).toBe(0.2);
    expect(read(0)).toBe(0);
    expect(read(3)).toBe(1);
    expect(read('loud')).toBe(DEFAULT_SETTINGS.voice);
  });
});
