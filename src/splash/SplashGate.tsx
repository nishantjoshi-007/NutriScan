/**
 * The in-app half of the splash (D-047; motion spec docs/design/proto/splash.html, frame 3).
 *
 * The native splash (expo-splash-screen config plugin, app.json) is a still PNG and can only vanish.
 * App.tsx holds it with `SplashScreen.preventAutoHideAsync()` at module scope. Underneath it this
 * gate draws an identical in-app layer (same background, mark 120 pt centred) over the app. When
 * `ready` turns true the gate calls `SplashScreen.hide()` once, so the native layer disappears onto
 * an identical picture, then plays the mark sequence (ring, leaf, handle, wordmark) and fades the
 * whole layer over Home, which has been mounted underneath the whole time. Under reduced motion the
 * layer is dropped as soon as the native splash hides: Home shows at once.
 *
 * Docs (Expo SDK 57 / Reanimated 4):
 * - https://docs.expo.dev/versions/v57.0.0/sdk/splash-screen.md (`preventAutoHideAsync`, `hide`)
 * - https://docs.swmansion.com/react-native-reanimated/docs/guides/animating-svg
 * - https://docs.swmansion.com/react-native-reanimated/docs/device/useReducedMotion
 * - https://docs.swmansion.com/react-native-reanimated/docs/guides/accessibility (ReduceMotion)
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { Appearance, StyleSheet, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import AppText from "../components/ui/AppText";
import { MARK_DEF } from "../components/ui/icons/paths";
import { useReduceMotion } from "../theme/ThemeProvider";
import { themeFor } from "../theme/theme";
import { logger } from "../utils/logger";
import {
  ANIMATED_MARK_SIZE,
  EASE_OUT,
  HANDLE_DASH,
  HANDOFF_EASE,
  LEAF_FROM_SCALE,
  NATIVE_MARK_SIZE,
  RING_DASH,
  SPLASH_MARK,
  SPLASH_MOTION,
  SPLASH_TOTAL,
  WORDMARK_LINE_HEIGHT,
  WORDMARK_OFFSET,
  WORDMARK_RISE,
  WORDMARK_SIZE,
  WORDMARK_TRACKING,
} from "./motion";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The logotype. A proper name: the same in English and Gujarati, always a Latin face. */
const WORDMARK = "NutriScan";

/** Held mark: the animated mark scaled down to the native splash's `imageWidth`. */
const HELD_SCALE = NATIVE_MARK_SIZE / ANIMATED_MARK_SIZE;
/** Safety net: if the fade's completion callback never arrives, drop the layer anyway. */
const FALLBACK_MS = SPLASH_TOTAL + 400;

const PX = ANIMATED_MARK_SIZE / SPLASH_MARK.viewBoxSize;
const LEAF_ORIGIN = { x: SPLASH_MARK.leafCenter.x * PX, y: SPLASH_MARK.leafCenter.y * PX };

// Fixed brand artwork colours come from the generated mark, not from theme tokens (see BrandMark).
const { gradient } = MARK_DEF;
const DEEP_GREEN = gradient.stops[gradient.stops.length - 1]?.color;

type Scheme = "light" | "dark";

/**
 * The native splash follows the phone's scheme (app.json `dark`), not the app's stored choice, so
 * the in-app layer is painted in the phone's scheme as it was at launch, before ThemeProvider
 * applies a stored override through `Appearance.setColorScheme`.
 */
function launchScheme(): Scheme {
  return Appearance.getColorScheme() === "dark" ? "dark" : "light";
}

function hideNativeSplash() {
  try {
    SplashScreen.hide();
  } catch (error) {
    logger.warn("Could not hide the native splash:", error);
  }
}

export interface SplashGateProps {
  /** Everything the first frame of the app needs is loaded (stored theme mode, …). */
  ready: boolean;
  children: React.ReactNode;
}

export function SplashGate({ ready, children }: SplashGateProps) {
  const [scheme] = useState(launchScheme);
  const colors = themeFor(scheme).colors;
  const gradientId = `splash-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  // ThemeProvider's flag follows changes but arrives asynchronously; Reanimated's is synchronous
  // (the value at launch). Either one turns the motion off.
  const reduceMotionSetting = useReduceMotion();
  const reduceMotionAtLaunch = useReducedMotion();
  const reduceMotion = reduceMotionSetting || reduceMotionAtLaunch;

  const [finished, setFinished] = useState(false);
  // Reduced motion: no sequence, the layer goes as soon as the app is ready. Adjusting state while
  // rendering (not in an effect) keeps this sticky if the setting changes later.
  if (ready && reduceMotion && !finished) setFinished(true);

  const nativeHidden = useRef(false);

  // 1 while holding the native picture (full mark at 120 pt); 0 once the sequence has started.
  const hold = useSharedValue(1);
  const ring = useSharedValue(0);
  const leaf = useSharedValue(0);
  const handle = useSharedValue(0);
  const word = useSharedValue(0);
  const layer = useSharedValue(1);

  useEffect(() => {
    if (!ready) return;
    if (!nativeHidden.current) {
      nativeHidden.current = true;
      // The in-app layer has been on screen since the first render, so this swaps identical pictures.
      hideNativeSplash();
    }
    if (finished || reduceMotion) return;

    const ease = Easing.bezier(EASE_OUT[0], EASE_OUT[1], EASE_OUT[2], EASE_OUT[3]);
    const handoffEase = Easing.bezier(HANDOFF_EASE[0], HANDOFF_EASE[1], HANDOFF_EASE[2], HANDOFF_EASE[3]);
    const run = (segment: { delay: number; duration: number }) =>
      withDelay(segment.delay, withTiming(1, { duration: segment.duration, easing: ease }));

    // Start from a blank stage (splash.html frame 2), whatever a previous run left behind.
    ring.set(0);
    leaf.set(0);
    handle.set(0);
    word.set(0);
    layer.set(1);
    hold.set(0);

    ring.set(run(SPLASH_MOTION.ring));
    leaf.set(run(SPLASH_MOTION.leaf));
    handle.set(run(SPLASH_MOTION.handle));
    word.set(run(SPLASH_MOTION.wordmark));
    layer.set(
      withDelay(
        SPLASH_MOTION.handoff.delay,
        withTiming(0, { duration: SPLASH_MOTION.handoff.duration, easing: handoffEase }, () => {
          "worklet";
          // Also on cancel (unmount): setting state on an unmounted component is a no-op.
          scheduleOnRN(setFinished, true);
        })
      )
    );
    const fallback = setTimeout(() => setFinished(true), FALLBACK_MS);

    return () => {
      clearTimeout(fallback);
      cancelAnimation(ring);
      cancelAnimation(leaf);
      cancelAnimation(handle);
      cancelAnimation(word);
      cancelAnimation(layer);
    };
  }, [ready, reduceMotion, finished, hold, ring, leaf, handle, word, layer]);

  const layerStyle = useAnimatedStyle(() => ({ opacity: layer.get() }));
  const markStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - hold.get() * (1 - HELD_SCALE) }],
  }));
  const leafStyle = useAnimatedStyle(() => {
    const p = Math.max(hold.get(), leaf.get());
    return { opacity: p, transform: [{ scale: LEAF_FROM_SCALE + (1 - LEAF_FROM_SCALE) * p }] };
  });
  const wordStyle = useAnimatedStyle(() => ({
    opacity: word.get(),
    transform: [{ translateY: WORDMARK_RISE * (1 - word.get()) }],
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_DASH * (1 - Math.max(hold.get(), ring.get())),
  }));
  const handleProps = useAnimatedProps(() => {
    const p = Math.max(hold.get(), handle.get());
    // A zero-length dash still paints its round caps as a dot, so the handle is hidden until it moves.
    return { strokeDashoffset: HANDLE_DASH * (1 - p), opacity: p > 0 ? 1 : 0 };
  });

  const showSplash = !finished;
  const ringStroke = `url(#${gradientId}-ring)`;
  const leafFill = `url(#${gradientId}-leaf)`;

  return (
    <View style={styles.root}>
      <View
        style={styles.root}
        // Home is mounted under the splash so the hand-off reveals it; keep it out of reach until then.
        accessibilityElementsHidden={showSplash}
        importantForAccessibility={showSplash ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
      {showSplash ? (
        <Animated.View
          testID="splash-layer"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }, layerStyle]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={WORDMARK}
        >
          <Animated.View style={[styles.mark, markStyle]}>
            <Svg width={ANIMATED_MARK_SIZE} height={ANIMATED_MARK_SIZE} viewBox={SPLASH_MARK.viewBox}>
              <Defs>
                <MarkGradient id={`${gradientId}-ring`} />
              </Defs>
              <AnimatedCircle
                testID="splash-ring"
                cx={SPLASH_MARK.ring.cx}
                cy={SPLASH_MARK.ring.cy}
                r={SPLASH_MARK.ring.r}
                fill="none"
                stroke={ringStroke}
                strokeWidth={SPLASH_MARK.ring.strokeWidth}
                strokeDasharray={[RING_DASH, RING_DASH]}
                // splash.html: rotate(-90 21 20), so the ring draws from 12 o'clock.
                transform={`rotate(-90 ${SPLASH_MARK.ring.cx} ${SPLASH_MARK.ring.cy})`}
                animatedProps={ringProps}
              />
              <AnimatedPath
                d={SPLASH_MARK.handle.d}
                fill="none"
                stroke={DEEP_GREEN}
                strokeWidth={SPLASH_MARK.handle.strokeWidth}
                strokeLinecap="round"
                strokeDasharray={[HANDLE_DASH, HANDLE_DASH]}
                animatedProps={handleProps}
              />
            </Svg>
            {/* The leaf scales about its own centre, so it sits in its own layer with a view transform. */}
            <Animated.View style={[StyleSheet.absoluteFill, styles.leaf, leafStyle]}>
              <Svg width={ANIMATED_MARK_SIZE} height={ANIMATED_MARK_SIZE} viewBox={SPLASH_MARK.viewBox}>
                <Defs>
                  <MarkGradient id={`${gradientId}-leaf`} />
                </Defs>
                <Path d={SPLASH_MARK.leaf.d} fill={leafFill} />
                <Path
                  d={SPLASH_MARK.vein.d}
                  fill="none"
                  stroke={colors.canvas}
                  strokeWidth={SPLASH_MARK.vein.strokeWidth}
                  strokeLinecap="round"
                />
              </Svg>
            </Animated.View>
          </Animated.View>
          <Animated.View style={[styles.word, wordStyle]}>
            <AppText variant="wordmark" latin center colorValue={colors.ink} style={styles.wordText}>
              {WORDMARK}
            </AppText>
          </Animated.View>
        </Animated.View>
      ) : null}
    </View>
  );
}

function MarkGradient({ id }: { id: string }) {
  return (
    <LinearGradient id={id} x1={gradient.x1} y1={gradient.y1} x2={gradient.x2} y2={gradient.y2}>
      {gradient.stops.map((stop) => (
        <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
      ))}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // splash.html `.splash-mark`: centred on both axes.
  mark: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: ANIMATED_MARK_SIZE,
    height: ANIMATED_MARK_SIZE,
    marginLeft: -ANIMATED_MARK_SIZE / 2,
    marginTop: -ANIMATED_MARK_SIZE / 2,
  },
  leaf: { transformOrigin: [LEAF_ORIGIN.x, LEAF_ORIGIN.y, 0] },
  // splash.html `.splash-word { top: calc(50% + 98px) }`.
  word: { position: "absolute", left: 0, right: 0, top: "50%", marginTop: WORDMARK_OFFSET },
  wordText: { fontSize: WORDMARK_SIZE, lineHeight: WORDMARK_LINE_HEIGHT, letterSpacing: WORDMARK_TRACKING },
});
