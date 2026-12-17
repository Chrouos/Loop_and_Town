import type { LifeEvent } from '../engine/life';
import type { AmbienceList, Direction, Distance, SfxId, VibrationId, VoiceId, Via } from '../audio/catalog';

export type Pos = { dir: Direction | 'center'; dist: Distance };

export type LineKind = 'narr' | 'me' | 'think' | 'phone' | 'char';
export type EndKind = 'reset' | 'ending_a' | 'ending_b' | 'ending_c';
/** Her body on screen: a one-off jolt of the whole stage. */
export const SHAKE_LEVELS = ['light', 'hard'] as const;
export type ShakeLevel = (typeof SHAKE_LEVELS)[number];
/** Her heart, held until changed or the scene ends: the stage pulses with it. */
export const HEART_LEVELS = ['off', 'slow', 'fast', 'pound'] as const;
export type HeartLevel = (typeof HEART_LEVELS)[number];
/** Pain or shock, held until changed or the scene ends: the stage blurs and sways, the world sounds far away. */
export const DAZE_LEVELS = ['off', 'light', 'heavy'] as const;
export type DazeLevel = (typeof DAZE_LEVELS)[number];

/**
 * Light on the screen. She sees nothing, so nothing here is what is in front of her: `flash` is her own head (a blow,
 * standing too fast, a migraine), `warm` / `cold` is what her skin feels from one side (sun, a stove, air conditioning),
 * and the rest are colours she remembers seeing before she went blind, painted back in by a sound (docs/design.md §10.3).
 */
export const GLOW_KINDS = ['flash', 'warm', 'cold', 'siren', 'monitor', 'redlamp'] as const;
export type GlowKind = (typeof GLOW_KINDS)[number];

/**
 * The air of a place, faint at the edges of the whole screen for a whole scene: what her skin and ears tell her about
 * where she is (cold or warm, dry or damp, open or shut in, day or night), not anything she sees (docs/design.md §10.4).
 */
export const TONES = ['chill', 'morning', 'afternoon', 'dusk', 'warm', 'wood', 'sterile', 'dust', 'wet', 'night'] as const;
export type Tone = (typeof TONES)[number];

export const NOISE_LEVELS = ['off', 'light', 'heavy'] as const;
export type NoiseLevel = (typeof NOISE_LEVELS)[number];
/** Hidden tension, 0–100, carried across chapters: how wound up her body is from what has happened so far. */
export const TENSION_MAX = 100;
/** A single `tension:` beat moves it by at most this much. */
export const TENSION_STEP_MAX = 40;

export type Cond =
  | { op: 'true' }
  | { op: 'false' }
  | { op: 'know' | 'flag' | 'mem' | 'seen'; id: string; later?: boolean }
  | { op: 'cmp'; left: 'loop' | 'chloop'; cmp: '>=' | '<=' | '==' | '>' | '<'; value: number }
  /** How wound up she feels right now (tension band 0–3), one band lower when `steady` holds: she knows what is coming. Only `perceive:` writes it. */
  | { op: 'felt'; at: number; steady?: Cond }
  | { op: 'not'; arg: Cond }
  | { op: 'and' | 'or'; args: Cond[] };

/** A hands-and-ears moment taught once: the first time it comes (or on a line that says `teach: locate` before it). */
export type InteractLesson = 'locate' | 'approach' | 'hold' | 'sneak' | 'press';
export type Lesson = 'tap' | 'turn' | 'keep' | InteractLesson;

/** 偷偷做: where the one she is hiding from is for a while. `still`: no sound at all (stopped, maybe turned her way). */
export type SneakLeg = { at: Direction; dist: Distance; for: number; sfx?: SfxId; text?: string; every: number; still: boolean; looks: boolean };
/** 偷偷做: `at` seconds into the work, her hands make one loud sound (a drawer catching). */
export type SneakSlip = { at: number; sfx: SfxId; text?: string };

export type LineBeat = {
  k: 'line';
  kind: LineKind;
  speaker: VoiceId | 'me';
  text: string;
  /** Stable across edits elsewhere in the script: scene id + a hash of who says what (parse.ts lineId). Set at parse
   *  time; a line made up at play time (a spoken option) gets one the same way. */
  id?: string;
  at?: Pos;
  /** The voice moves while it speaks, from `at` to here. */
  to?: Pos;
  label?: string;
  learn?: string;
  mem?: string;
  shake?: ShakeLevel;
  /** Heard through a device (a loudspeaker, the radio, a TV, a tape, a phone call), not from someone beside her. */
  via?: Via;
  /** A stranger lowering their voice (true) or not (false); unset, the thread's cue or the place decides. */
  whisper?: boolean;
  /** A first-play lesson: the line waits here, the first time ever, until the player does it once.
   *  'tap' = tap the screen to go on, 'turn' = tap a sound to turn toward it, 'keep' = long-press the line to keep it.
   *  'locate' / 'approach' / 'hold' / 'sneak' / 'press': says how the moment coming up works, waits for a tap, and that lesson is then given. */
  teach?: Lesson;
  /** Her phone only: read at full level (true) or quietly (false). Unset, reader.ts phoneMatters decides. */
  loud?: boolean;
  /** Her phone only: read out (true) or only shown (false). Unset, a message's words are only shown (`message`). */
  read?: boolean;
  /** Set at parse time (parse.ts markMessages): someone's words arriving on her phone, shown and not read out. */
  message?: boolean;
  /** Set at parse time for a message written `name：words`: what the phone says instead (「來自周予安的訊息。」). */
  announce?: string;
};

/** Memory Input: she says a remembered line out loud. Only the accepted memories change anything. */
export type RecallAccept = { mem: string; then: Beat[]; goto?: string };
export type Recall = { accept: RecallAccept[]; miss: Beat[] };
/** `silent` is the choice's `silence:` branch: never shown, taken when time runs out with nothing picked. */
export type ChoiceOption = { text: string; cond?: Cond; disabledCond?: Cond; then: Beat[]; goto?: string; recall?: Recall; silent?: boolean };

export type Beat =
  | LineBeat
  | { k: 'sfx'; id: SfxId; pos: Pos; to?: Pos; variant?: number; text?: string; vib?: VibrationId; gain?: number; shake?: ShakeLevel; src?: string }
  | { k: 'amb'; ids: AmbienceList; fade?: number }
  | { k: 'move'; moves: Record<string, Pos> }
  | { k: 'pause'; seconds: number }
  | { k: 'wait'; seconds: number; clock?: string; until?: string }
  | { k: 'vib'; id: VibrationId }
  | { k: 'shake'; level: ShakeLevel }
  | { k: 'heart'; level: HeartLevel }
  /** The words come in this many characters per second faster (+) or slower (−) than the player's own setting,
   *  until changed or the scene ends; 0 = back to theirs. */
  | { k: 'pace'; delta: number }
  | { k: 'daze'; level: DazeLevel }
  /** `flash` comes and goes by itself; any other light stays (one of each kind) for `seconds`, or until `off` or a new
   *  time or place. `off` puts every light out. */
  | { k: 'glow'; kind: GlowKind | 'off'; pos: Pos; seconds?: number }
  /** The air changes in the middle of a scene (the afternoon goes by, a door opens onto the street); `none` = black. */
  | { k: 'tone'; tone: Tone | 'none' }
  /** Panic: the noise around her comes faster and louder until it crowds the voice she is trying to hear. */
  | { k: 'noise'; level: NoiseLevel; speed?: number; loud?: number; with?: LifeEvent[] }
  /** What just happened winds her up (+) or lets her breathe (−); see Director TENSION_BANDS. */
  | { k: 'tension'; delta: number }
  | { k: 'clock'; time: string }
  /** `whisper`: the strangers in this thread talk under their breath (gossip behind her on the train). */
  | { k: 'cue'; thread: string; pos: Pos; text: string; sfx?: SfxId; grab: boolean; src?: string; whisper?: boolean }
  | { k: 'choice'; timeout?: number; default?: number; options: ChoiceOption[] }
  /** 摸讀: drag a finger left to right across cells; each one surfaces only when touched slowly enough. */
  | { k: 'touch'; cells: string[]; style: 'braille' | 'groove' | 'engrave'; prompt?: string; timeout: number }
  /** 聽聲辨位: a sound repeats from one direction (with decoys); she points to it. */
  | { k: 'locate'; sfx: SfxId; at: Direction; decoys: { sfx: SfxId; at: Direction; gain?: number }[]; tries: number; exact?: boolean; replay?: boolean; times?: number; lag?: number; timeout?: number; interval?: number; gain?: number; prompt?: string; success: Beat[]; fail: Beat[] }
  /** 聽距離: a sound walks toward her from `at`, one step at a time; she speaks up when it reaches her. Too early it cannot hear her, too late it has gone past. */
  | { k: 'hold'; seconds: number; timeout: number; sfx?: SfxId; at?: Direction; prompt?: string; success: Beat[]; fail: Beat[] }
  | { k: 'approach'; sfx: SfxId; at: Direction; past: Direction; steps: number; interval: number; text?: string; prompt?: string; hit: Beat[]; early: Beat[]; late: Beat[] }
  /** 偷偷做: held, her hands work (and make a little noise); someone moves around the room on a loop of legs. Working while
   *  they are close or have gone quiet (`looks`) gets her caught; `slips` are loud moments in the work that make them stop and listen. */
  | { k: 'sneak'; work: number; timeout: number; sfx: SfxId; text?: string; watch: SneakLeg[]; slips: SneakSlip[]; prompt?: string; success: Beat[]; caught: Beat[]; fail: Beat[] }
  /** 按壓: one tap, one push of her hands, `times` in all. Each press is heard at `pos` (`gain`, then `louder` more each
   *  time, up to 1) and winds her up by `tension`; `count[n]` is what she says with press n + 1 ('' = nothing). Her hands
   *  still for `idle` seconds runs `stop`; either way the scene goes on. */
  | { k: 'press'; sfx: SfxId; pos: Pos; text?: string; times: number; gain: number; louder: number; tension: number; count: string[]; idle: number; prompt?: string; stop: Beat[] }
  /** 點字板: punch braille cells from the back of the paper (mirrored); cells are dot numbers as they will be read. */
  | { k: 'punch'; cells: number[][]; label?: string; prompt?: string; timeout: number }
  | { k: 'if'; cond: Cond; then: Beat[]; else: Beat[] }
  | { k: 'set'; flags: string[] }
  | { k: 'learn'; ids: string[] }
  | { k: 'goto'; scene: string }
  | { k: 'end'; kind: EndKind };

export type Scene = {
  id: string;
  chapter: string;
  time?: string;
  place?: string;
  /** `landmarks`: where this scene puts a place's fixed sources (`ambience: [{ id, at: { tower: front-left } }]`). */
  ambience?: AmbienceList;
  /** The air of the place; unset, a scene that carries straight on keeps the last one and anywhere else is black. */
  tone?: Tone | 'none';
  cast: Record<string, Pos>;
  beats: Beat[];
  threads: Record<string, Beat[]>;
  next?: string;
  /** Extra background life for this scene only, or 'off' to keep it silent. */
  life?: LifeEvent[] | 'off';
};

export type Chapter = {
  key: string; // '1'..'7' | 'final'
  title: string;
  start: string;
  /** Morning entry for chapter selection and subsequent loops; defaults to start. */
  restart?: string;
  advance: { cond: Cond; to: string }[];
  scenes: Scene[];
};

export type GameScript = {
  chapters: Chapter[];
  scenes: Map<string, Scene>;
  order: string[]; // chapter keys in play order
};

export const CHAPTER_ORDER = ['1', '2', '3', '4', '5', '6', '7', 'final'] as const;

export const SPEAKER_LABELS: Record<string, string> = {
  yuan: '予安',
  ruoqing: '若晴',
  boxun: '陳醫生',
  tingan: '庭安',
  zhiyuan: '周警官',
  zhixia: '知夏',
  man: '男人的聲音',
  woman: '女人的聲音',
  child: '小孩',
  old_man: '老先生',
  old_woman: '老太太',
  announcer: '廣播',
  phone: '手機',
};

export const CHAPTER_NUMERALS: Record<string, string> = {
  '1': '第一章',
  '2': '第二章',
  '3': '第三章',
  '4': '第四章',
  '5': '第五章',
  '6': '第六章',
  '7': '第七章',
  final: '最終章',
};
