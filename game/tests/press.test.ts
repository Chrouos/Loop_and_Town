import { buildScript } from '../src/script/validate';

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
