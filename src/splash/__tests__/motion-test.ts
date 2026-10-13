import { MARK_DEF } from "../../components/ui/icons/paths";
import {
  ANIMATED_MARK_SIZE,
  NATIVE_MARK_SIZE,
  SPLASH_MARK,
  SPLASH_MOTION,
  SPLASH_MOTION_END,
  SPLASH_TOTAL,
  segmentEnd,
} from "../motion";

// The config the native splash is built from.
const appJson = require("../../../app.json") as {
  expo: { plugins: (string | [string, Record<string, unknown>])[] };
};

describe("splash motion (docs/design/proto/splash.html)", () => {
  test("segments match the prototype timeline", () => {
    expect(SPLASH_MOTION).toEqual({
      ring: { delay: 0, duration: 450 },
      leaf: { delay: 300, duration: 250 },
      handle: { delay: 500, duration: 200 },
      wordmark: { delay: 650, duration: 200 },
      handoff: { delay: 1100, duration: 250 },
    });
  });

  test("the ring is drawn by 450 ms and the mark motion ends by 850 ms (under a second)", () => {
    expect(segmentEnd(SPLASH_MOTION.ring)).toBeLessThanOrEqual(450);
    expect(SPLASH_MOTION_END).toBe(850);
    expect(SPLASH_MOTION_END).toBeLessThan(1000);
  });

  test("the hand-off starts after the motion and the splash is gone by 1,100 + 250 ms", () => {
    expect(SPLASH_MOTION.handoff.delay).toBeGreaterThanOrEqual(SPLASH_MOTION_END);
    expect(SPLASH_TOTAL).toBeLessThanOrEqual(1100 + 250);
  });

  test("parts overlap in the prototype's order", () => {
    const { ring, leaf, handle, wordmark } = SPLASH_MOTION;
    expect(leaf.delay).toBeLessThan(segmentEnd(ring));
    expect(handle.delay).toBeLessThan(segmentEnd(leaf));
    expect(wordmark.delay).toBeLessThan(segmentEnd(handle));
  });

  test("the held mark matches the native splash imageWidth", () => {
    const plugin = appJson.expo.plugins.find(
      (entry): entry is [string, Record<string, unknown>] => Array.isArray(entry) && entry[0] === "expo-splash-screen"
    );
    expect(plugin?.[1].imageWidth).toBe(NATIVE_MARK_SIZE);
    expect(ANIMATED_MARK_SIZE).toBe(160);
  });

  test("the splash geometry is the brand mark's", () => {
    const attrs = MARK_DEF.elements.map((element) => element.attrs);
    expect(MARK_DEF.viewBox).toBe(SPLASH_MARK.viewBox);
    expect(attrs).toContainEqual(
      expect.objectContaining({
        cx: String(SPLASH_MARK.ring.cx),
        cy: String(SPLASH_MARK.ring.cy),
        r: String(SPLASH_MARK.ring.r),
        strokeWidth: String(SPLASH_MARK.ring.strokeWidth),
      })
    );
    expect(attrs).toContainEqual(
      expect.objectContaining({ d: SPLASH_MARK.handle.d, strokeWidth: String(SPLASH_MARK.handle.strokeWidth) })
    );
    expect(attrs).toContainEqual(expect.objectContaining({ d: SPLASH_MARK.leaf.d }));
    expect(attrs).toContainEqual(
      expect.objectContaining({ d: SPLASH_MARK.vein.d, strokeWidth: String(SPLASH_MARK.vein.strokeWidth) })
    );
  });
});
