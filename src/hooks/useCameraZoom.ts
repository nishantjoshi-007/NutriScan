import { useCallback, useEffect, useRef, useState } from "react";
import type { GestureResponderEvent, ViewProps } from "react-native";

/**
 * Pinch to zoom for an expo-camera `CameraView` (D-060), without react-native-gesture-handler.
 *
 * expo-camera SDK 57 (https://docs.expo.dev/versions/v57.0.0/sdk/camera/, `CameraView` props):
 * `zoom` is "Optional • Type: number • Default: 0 — a value between 0 and 1 being a percentage of
 * device's max zoom, where 0 means not zoomed and 1 means maximum zoom". There is no `onZoomChange`
 * callback and no pinch / gesture prop on `CameraView` (`isPinchToZoomEnabled` exists only in the
 * iOS `launchScanner` options; `animateShutter` is the shutter animation, unrelated to zoom), so the
 * gesture is read here from raw touch events and the value is passed back through `zoom`.
 */

/**
 * Sensitivity: the finger-distance ratio that sweeps the whole zoom range. The change is
 * logarithmic in the ratio (spreading 2× and pinching to ½ move the same amount, in opposite
 * directions), so with 4 a pinch from about a quarter of the screen width to the full width
 * (or back) spans min → max, which is what a full pinch across a phone screen does.
 */
export const PINCH_RANGE_RATIO = 4;

/**
 * After the last finger of a pinch lifts, presses on the controls stay ignored this long: the lift that
 * ends a pinch over Back or the shutter must not count as a tap (D-060).
 */
export const PINCH_PRESS_GRACE_MS = 150;

/** Two fingers closer than this (px) are treated as this far apart, so the ratio never divides by ~0. */
const MIN_FINGER_DISTANCE = 1;

export interface CameraZoomOptions {
  min?: number;
  max?: number;
  /** The zoom when the screen opens and after `reset()`. */
  initial?: number;
  /** Called once per animation frame in which a pinch changed the zoom (not on `reset()`). */
  onChange?: (zoom: number) => void;
}

export type CameraZoomTouchHandlers = Required<
  Pick<ViewProps, "onTouchStart" | "onTouchMove" | "onTouchEnd" | "onTouchCancel">
>;

export interface CameraZoom {
  /** For `CameraView`'s `zoom` prop. */
  zoom: number;
  /** Spread on the full-screen View that wraps the viewfinder. Single touches are ignored. */
  touchHandlers: CameraZoomTouchHandlers;
  /** Back to `initial` (the screen calls it on focus). */
  reset: () => void;
  /**
   * True from the moment a second finger lands until `PINCH_PRESS_GRACE_MS` after the last finger of
   * that touch sequence lifts. Ref-backed: call it in event handlers, not during render.
   */
  isPinching: () => boolean;
  /** Wraps a press handler so it does nothing while `isPinching()` (overlay controls, the dock). */
  unlessPinching: <A extends unknown[]>(handler: (...args: A) => void) => (...args: A) => void;
}

type Point = { pageX: number; pageY: number };

function fingerDistance(touches: readonly Point[]): number {
  const [a, b] = touches;
  return Math.max(MIN_FINGER_DISTANCE, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function useCameraZoom({ min = 0, max = 1, initial = 0, onChange }: CameraZoomOptions = {}): CameraZoom {
  const [zoom, setZoom] = useState(() => clamp(initial, min, max));
  /** Latest zoom from the gesture; ahead of `zoom` until the next frame commits it. */
  const latestRef = useRef(zoom);
  /** The last value handed to state, so a frame with no change does nothing. */
  const committedRef = useRef(zoom);
  /** Finger distance and zoom when the current two-finger gesture started; null when not pinching. */
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const frameRef = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  /** A second finger landed in the current touch sequence (cleared when every finger is up). */
  const sequencePinchedRef = useRef(false);
  /** When the last pinching sequence ended (ms, `Date.now()`); -Infinity before any. */
  const pinchEndedAtRef = useRef(-Infinity);

  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    []
  );

  const flush = () => {
    frameRef.current = null;
    const next = latestRef.current;
    if (next === committedRef.current) return;
    committedRef.current = next;
    setZoom(next);
    onChangeRef.current?.(next);
  };

  /** Track the pinch for `isPinching`: on at two fingers, off (with the grace clock) when all are up. */
  const track = (touchCount: number) => {
    if (touchCount >= 2) {
      sequencePinchedRef.current = true;
    } else if (touchCount === 0 && sequencePinchedRef.current) {
      sequencePinchedRef.current = false;
      pinchEndedAtRef.current = Date.now();
    }
  };

  /** (Re)start the baseline from the fingers now down: a finger added or lifted starts afresh. */
  const rebase = (touches: readonly Point[]) => {
    track(touches.length);
    pinchRef.current = touches.length >= 2 ? { distance: fingerDistance(touches), zoom: latestRef.current } : null;
  };

  const move = (touches: readonly Point[]) => {
    track(touches.length);
    if (touches.length < 2) {
      pinchRef.current = null;
      return;
    }
    const pinch = pinchRef.current;
    if (!pinch) {
      rebase(touches);
      return;
    }
    const ratio = fingerDistance(touches) / pinch.distance;
    const next = clamp(pinch.zoom + (Math.log(ratio) / Math.log(PINCH_RANGE_RATIO)) * (max - min), min, max);
    if (next === latestRef.current) return;
    latestRef.current = next;
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(flush);
  };

  const onTouches = (event: GestureResponderEvent) => rebase(event.nativeEvent.touches);

  const touchHandlers: CameraZoomTouchHandlers = {
    onTouchStart: onTouches,
    onTouchMove: (event: GestureResponderEvent) => move(event.nativeEvent.touches),
    onTouchEnd: onTouches,
    // A cancelled touch (the system took it) ends the pinch; the next move starts a new one.
    onTouchCancel: () => {
      pinchRef.current = null;
      track(0);
    },
  };

  const isPinching = useCallback(
    () => sequencePinchedRef.current || Date.now() - pinchEndedAtRef.current < PINCH_PRESS_GRACE_MS,
    []
  );
  const unlessPinching = useCallback(
    <A extends unknown[]>(handler: (...args: A) => void) =>
      (...args: A) => {
        if (!isPinching()) handler(...args);
      },
    [isPinching]
  );

  const reset = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    pinchRef.current = null;
    const start = clamp(initial, min, max);
    latestRef.current = start;
    committedRef.current = start;
    setZoom(start);
  }, [initial, min, max]);

  return { zoom, touchHandlers, reset, isPinching, unlessPinching };
}
