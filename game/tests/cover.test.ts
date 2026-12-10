import { COVER, coverState } from '../src/ui/cover';
import { freshSave, type GameSave } from '../src/engine/save';

const save = (over: Partial<GameSave>) => ({ ...freshSave(), ...over });

// The title says where she is without a word of explanation: the line under the braille follows what she has learned.
describe('the title follows her', () => {
  it('starts with the letter as it is', () => {
    expect(coverState(save({}))).toBe('letter');
    expect(COVER.letter.line).toBe('不要回來');
  });

  it('comes apart once the day has sent her back', () => {
    expect(coverState(save({ loop: 2 }))).toBe('looped');
    expect(coverState(save({ reached: ['1', '2'] }))).toBe('looped');
  });

  it("turns to her sister's pencil, then to the last line of the last letter", () => {
    expect(coverState(save({ loop: 9, knowledge: ['k_pencil_under_braille'] }))).toBe('pencil');
    expect(coverState(save({ loop: 12, knowledge: ['k_pencil_under_braille', 'k_six_letters'] }))).toBe('choice');
  });

  it('shows the ending she last reached, B included, until a new game forgets it', () => {
    expect(coverState(save({ knowledge: ['k_six_letters'], lastEnding: 'c' }))).toBe('c');
    expect(COVER.c.line).toBe('下次回來');
    expect(coverState(save({ lastEnding: 'b' }))).toBe('b');
    expect(coverState(save({ lastEnding: 'a' }))).toBe('a');
    expect(freshSave(save({ lastEnding: 'c' })).lastEnding).toBeUndefined();
  });
});
