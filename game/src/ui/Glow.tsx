import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Glow as GlowItem, View } from '../engine/director';
import type { Pos } from '../script/types';
import { placeOf } from './geometry';

// Light, placed around her like a sound: a flash behind her eyes, the sun on one side of her face, the red and blue
// a siren paints in from memory. Under it, the air of the place at the edges of the screen (the tone). Everything comes
// up slowly and goes out slowly; none of it is what she sees.

/** How long a light takes to go out once it is taken away (matches .lt-glow-fade.out in game.css). */
const OUT_MS = 2400;
/** The air of a place changes more slowly than a light (matches .lt-tone-fade.out). */
const TONE_OUT_MS = 3600;

type Shown<T> = { item: T; out: boolean; outAt?: number };

/** What is on screen: the items given, plus the ones just taken away, kept (in place, never reordered, so nothing
 *  already up restarts its fade-in) until they have faded out. */
function useFading<T extends { key: number }>(items: T[], outMs: number): Shown<T>[] {
  const [shown, setShown] = useState<Shown<T>[]>(() => items.map((item) => ({ item, out: false })));
  const [seen, setSeen] = useState(items);
  if (seen !== items) {
    const live = new Map(items.map((item) => [item.key, item]));
    const known = new Set(shown.map((entry) => entry.item.key));
    const now = performance.now();
    setSeen(items);
    setShown([
      ...shown.map((entry) => {
        const item = live.get(entry.item.key);
        if (item) return item === entry.item ? entry : { item, out: false };
        return entry.out ? entry : { ...entry, out: true, outAt: now };
      }),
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

export function Glow({ glows, tone, look, daze, rain }: { glows: GlowItem[]; tone: View['tone']; look?: Pos; daze: View['daze']; rain: View['rain'] }) {
  const shown = useFading(glows, OUT_MS);
  // The view keeps the same tone object until it changes; the list must be just as steady.
  const toneList = useMemo(() => (tone ? [tone] : NO_TONE), [tone]);
  const tones = useFading(toneList, TONE_OUT_MS);
  const offset = look && look.dir !== 'center' ? placeOf(look) : null;
  const style = offset ? { '--look-x': `${-offset.x * 26}px`, '--look-y': `${-offset.y * 16}px` } as CSSProperties : undefined;

  return (
    <div className={`lt-glows${shown.some(({ item }) => item.kind === 'siren') ? ' siren' : ''}${daze ? ` daze-${daze}` : ''}${rain ? ` light-rain-${rain}` : ''}`} aria-hidden="true">
      <div className="lt-light-jolt">
        <div className="lt-light-field" style={style}>
          {tones.map(({ item, out }) => (
            <div key={item.key} className={`lt-tone tone-${item.kind}`}>
              <div className={`lt-tone-fade${out ? ' out' : ''}`}>
                <div className="lt-tone-light" />
              </div>
            </div>
          ))}
          {shown.map(({ item: glow, out }) => {
            const at = glow.pos.dir === 'center' ? { left: '50%', top: '50%', x: 0, y: 0 } : placeOf(glow.pos);
            const position = {
              left: at.left,
              top: at.top,
              '--glow-air-x': `${-at.x * 12}%`,
              '--glow-air-y': `${-at.y * 9}%`,
            } as CSSProperties;
            // Three layers keep fade-in, fade-out, and the pulse from competing for opacity.
            return (
              <div key={glow.key} className={`lt-glow glow-${glow.kind} dist-${glow.pos.dist}${glow.pos.dir === 'center' ? ' around' : ''}${glow.until !== undefined ? ' timed' : ''}`} style={position}>
                <div className={`lt-glow-fade${out ? ' out' : ''}`}><div className="lt-glow-light" /></div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="lt-daze" />
    </div>
  );
}
