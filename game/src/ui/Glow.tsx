import { useEffect, useMemo, useState } from 'react';
import type { Glow as GlowItem, View } from '../engine/director';
import { placeOf } from './geometry';

// Light, placed around her like a sound: a flash behind her eyes, the sun on one side of her face, the red and blue
// a siren paints in from memory. Under it, the air of the place at the edges of the screen (the tone). Everything comes
// up slowly and goes out slowly; none of it is what she sees.

/** How long a light takes to go out once it is taken away (matches .lt-glow-fade.out in game.css). */
const OUT_MS = 2400;
/** The air of a place changes more slowly than a light (matches .lt-tone.out). */
const TONE_OUT_MS = 3600;

type Shown<T> = { item: T; out: boolean; outAt?: number };

/** What is on screen: the items given, plus the ones just taken away, kept (in place, never reordered, so nothing
 *  already up restarts its fade-in) until they have faded out. */
function useFading<T extends { key: number }>(items: T[], outMs: number): Shown<T>[] {
  const [shown, setShown] = useState<Shown<T>[]>(() => items.map((item) => ({ item, out: false })));
  const [seen, setSeen] = useState(items);
  if (seen !== items) {
    const live = new Set(items.map((item) => item.key));
    const known = new Set(shown.map((entry) => entry.item.key));
    const now = performance.now();
    setSeen(items);
    setShown([
      ...shown.map((entry) => live.has(entry.item.key) || entry.out ? entry : { ...entry, out: true, outAt: now }),
      ...items.filter((item) => !known.has(item.key)).map((item) => ({ item, out: false })),
    ]);
  }
  const anyOut = shown.some((entry) => entry.out);
  useEffect(() => {
    if (!anyOut) return undefined;
    const timer = window.setTimeout(() => {
      const cutoff = performance.now() - outMs;
      setShown((current) => current.filter((entry) => !entry.out || entry.outAt! > cutoff));
    }, outMs + 50);
    return () => window.clearTimeout(timer);
  }, [anyOut, shown, outMs]);
  return shown;
}

const NO_TONE: NonNullable<View['tone']>[] = [];

export function Glow({ glows, tone }: { glows: GlowItem[]; tone: View['tone'] }) {
  const shown = useFading(glows, OUT_MS);
  // The view keeps the same tone object until it changes; the list must be just as steady.
  const toneList = useMemo(() => (tone ? [tone] : NO_TONE), [tone]);
  const tones = useFading(toneList, TONE_OUT_MS);

  return (
    <div className="lt-glows" aria-hidden="true">
      {tones.map(({ item, out }) => <div key={item.key} className={`lt-tone tone-${item.kind}`}><div className={`lt-tone-fade${out ? ' out' : ''}`} /></div>)}
      {shown.map(({ item: glow, out }) => {
        const at = glow.pos.dir === 'center' ? { left: '50%', top: '50%' } : placeOf(glow.pos);
        // Three layers so nothing fights over opacity: the outer one comes up, the middle one goes out, the light itself pulses.
        return (
          <div key={glow.key} className={`lt-glow glow-${glow.kind} dist-${glow.pos.dist}${glow.pos.dir === 'center' ? ' around' : ''}`} style={{ left: at.left, top: at.top }}>
            <div className={`lt-glow-fade${out ? ' out' : ''}`}><div className="lt-glow-light" /></div>
          </div>
        );
      })}
    </div>
  );
}
