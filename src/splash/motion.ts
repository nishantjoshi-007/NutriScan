/**
 * Splash motion spec, mirrored from `docs/design/proto/splash.html` (frame 3, "hand-off to Home",
 * chosen in D-047). All times are milliseconds from the moment the native splash is hidden.
 *
 *   ring      0 – 450   stroke draws from 12 o'clock            (ease-out .16,1,.3,1)
 *   leaf    300 – 550   opacity 0 → 1, scale 0.6 → 1            (ease-out .16,1,.3,1)
 *   handle  500 – 700   stroke draws outwards                   (ease-out .16,1,.3,1)
 *   word    650 – 850   opacity 0 → 1, rises 8 px               (ease-out .16,1,.3,1)
 *   hand-off 1100 – 1350 the whole splash layer fades to Home   (CSS ease-out)
 */

export interface Segment {
  /** Start, ms after the native splash is hidden. */
  readonly delay: number;
  readonly duration: number;
}

export const SPLASH_MOTION = {
  ring: { delay: 0, duration: 450 },
  leaf: { delay: 300, duration: 250 },
  handle: { delay: 500, duration: 200 },
  wordmark: { delay: 650, duration: 200 },
  handoff: { delay: 1100, duration: 250 },
} as const satisfies Record<string, Segment>;

export type SplashPart = keyof typeof SPLASH_MOTION;

/** End of a segment (delay + duration). */
export function segmentEnd(segment: Segment): number {
  return segment.delay + segment.duration;
}

/** End of the mark and wordmark motion (850 ms: "Total motion 850 ms" in splash.html). */
export const SPLASH_MOTION_END = Math.max(
  segmentEnd(SPLASH_MOTION.ring),
  segmentEnd(SPLASH_MOTION.leaf),
  segmentEnd(SPLASH_MOTION.handle),
  segmentEnd(SPLASH_MOTION.wordmark)
);

/** The splash layer is gone and Home is fully revealed (1,350 ms). */
export const SPLASH_TOTAL = segmentEnd(SPLASH_MOTION.handoff);

/** `--ease-out: cubic-bezier(.16,1,.3,1)` in splash.html, for the mark and the wordmark. */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
/** CSS `ease-out` (cubic-bezier(0,0,.58,1)), for the hand-off fade. */
export const HANDOFF_EASE = [0, 0, 0.58, 1] as const;

// ---- Geometry (splash.html `.splash-mark`, `.splash-word`; mark viewBox 0 0 48 48)

/** `imageWidth` of the expo-splash-screen plugin in app.json: the native still and the held in-app mark. */
export const NATIVE_MARK_SIZE = 120;
/** `.splash-mark.is-anim`: the animated mark. */
export const ANIMATED_MARK_SIZE = 160;
/** `.splash-word { top: calc(50% + 98px) }`. */
export const WORDMARK_OFFSET = 98;
/** `word-up`: the wordmark rises from 8 px below. */
export const WORDMARK_RISE = 8;
/** `.splash-word`: Bricolage 28 / 800, line-height 1.1, tracking −0.02em. */
export const WORDMARK_SIZE = 28;
export const WORDMARK_LINE_HEIGHT = Math.round(WORDMARK_SIZE * 1.1);
export const WORDMARK_TRACKING = -0.02 * WORDMARK_SIZE;
/** `leaf-in`: the leaf grows from 60 %. */
export const LEAF_FROM_SCALE = 0.6;

/**
 * The mark's parts, as drawn in splash.html (the sprite symbol "mark" without its tile). Kept here
 * instead of looked up in MARK_DEF at runtime so a change to the generated artwork cannot crash the
 * launch; motion-test.ts pins every value to MARK_DEF instead.
 */
export const SPLASH_MARK = {
  viewBox: "0 0 48 48",
  viewBoxSize: 48,
  ring: { cx: 21, cy: 20, r: 11, strokeWidth: 4.5 },
  handle: { d: "M29.2 28.2 37.4 36.4", strokeWidth: 5.5, from: [29.2, 28.2], to: [37.4, 36.4] },
  leaf: { d: "M15.8 25.2C15.2 19.2 19.4 15 26.2 14.8C26.6 21 22.2 25.7 15.8 25.2Z" },
  vein: { d: "M16.9 24.1 22.6 18.4", strokeWidth: 1.4 },
  /** Centre of the leaf's bounding box (`transform-box: fill-box; transform-origin: center`). */
  leafCenter: { x: 20.98, y: 20.02 },
} as const;

/**
 * Dash length for the ring draw. react-native-svg has no `pathLength`, so the dash is the real
 * circumference plus half a unit: at progress 1 the dash overlaps its own start and leaves no seam
 * (splash.html drops the dasharray at 100 % for the same reason).
 */
export const RING_DASH = 2 * Math.PI * SPLASH_MARK.ring.r + 0.5;
/** Length of the handle stroke (its dash). */
export const HANDLE_DASH = Math.hypot(
  SPLASH_MARK.handle.to[0] - SPLASH_MARK.handle.from[0],
  SPLASH_MARK.handle.to[1] - SPLASH_MARK.handle.from[1]
);
