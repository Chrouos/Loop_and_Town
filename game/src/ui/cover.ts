import type { GameSave } from '../engine/save';

/**
 * Where she is, as the title shows it. The braille under 退潮以後 is always the letter (不要回來: the letter never
 * changes); the line under the braille is how she reads it now, and the name and that line change their look with it.
 */
export type CoverState = 'letter' | 'looped' | 'pencil' | 'choice' | 'a' | 'b' | 'c';

/** The line under the braille, and how the name and the line look: `broken` slices, `pencil` her sister's hand, … */
export const COVER: Record<CoverState, { line: string; name: 'plain' | 'cracked' | 'faint' | 'shattered' | 'solid'; look: 'print' | 'broken' | 'pencil' | 'faint' | 'shattered' | 'solid' }> = {
  letter: { line: '不要回來', name: 'plain', look: 'print' },
  // The day has sent her back: the same words, coming apart.
  looped: { line: '再次回來', name: 'cracked', look: 'broken' },
  // 若晴 held it to the light (ch6): the same line, in 知夏's own pencil.
  pencil: { line: '不要回來', name: 'plain', look: 'pencil' },
  // The six letters (ch7): what the last one says under everything (可是我一直都相信妳), in 知夏's hand.
  choice: { line: '我相信妳', name: 'plain', look: 'pencil' },
  // A: only that one day is sealed; it will not come again, and the machine is still on behind her.
  a: { line: '不再回來', name: 'faint', look: 'faint' },
  // B: 下一次，我會做得更好。She never left, so there is no 回來 in it.
  b: { line: '下一次', name: 'shattered', look: 'shattered' },
  // C: 下次回來，想請你念給我聽。
  c: { line: '下次回來', name: 'solid', look: 'solid' },
};

export function coverState(save: Pick<GameSave, 'lastEnding' | 'knowledge' | 'loop' | 'reached'>): CoverState {
  if (save.lastEnding) return save.lastEnding;
  if (save.knowledge.includes('k_six_letters')) return 'choice';
  if (save.knowledge.includes('k_pencil_under_braille')) return 'pencil';
  if (save.loop > 1 || save.reached.length > 1) return 'looped';
  return 'letter';
}
