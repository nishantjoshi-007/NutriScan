import { act, renderHook } from "@testing-library/react-native";
import type { GestureResponderEvent } from "react-native";
import { PINCH_PRESS_GRACE_MS, PINCH_RANGE_RATIO, useCameraZoom, type CameraZoomOptions } from "../useCameraZoom";

/** A synthetic touch event with fingers at these x positions (same y). */
function touches(...xs: number[]): GestureResponderEvent {
  return { nativeEvent: { touches: xs.map((x, i) => ({ pageX: x, pageY: 300, identifier: i })) } } as any;
}

/** Let the pending animation frame commit the zoom. */
async function nextFrame() {
  await act(async () => {
    jest.advanceTimersByTime(32);
  });
}

async function setup(options?: CameraZoomOptions) {
  return renderHook(() => useCameraZoom(options));
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useCameraZoom", () => {
  test("starts at the initial zoom", async () => {
    const { result } = await setup({ initial: 0.25 });
    expect(result.current.zoom).toBe(0.25);
  });

  test("a two-finger spread zooms in by the log of the distance ratio", async () => {
    const { result } = await setup();
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100, 200));
      h.onTouchMove(touches(50, 250)); // 100 → 200 apart: ratio 2
    });
    await nextFrame();
    expect(result.current.zoom).toBeCloseTo(Math.log(2) / Math.log(PINCH_RANGE_RATIO));
    expect(result.current.zoom).toBeCloseTo(0.5);
  });

  test("a pinch zooms out from where the gesture started", async () => {
    const { result } = await setup({ initial: 0.8 });
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(0, 200));
      h.onTouchMove(touches(50, 150)); // 200 → 100 apart: ratio ½
    });
    await nextFrame();
    expect(result.current.zoom).toBeCloseTo(0.3);
  });

  test("clamps to the range in both directions", async () => {
    const { result } = await setup({ min: 0, max: 1 });
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100, 110));
      h.onTouchMove(touches(0, 1000)); // ratio 100
    });
    await nextFrame();
    expect(result.current.zoom).toBe(1);

    await act(async () => {
      h.onTouchEnd(touches());
      h.onTouchStart(touches(0, 1000));
      h.onTouchMove(touches(500, 505)); // ratio 1/200
    });
    await nextFrame();
    expect(result.current.zoom).toBe(0);
  });

  test("a single finger does nothing", async () => {
    const onChange = jest.fn();
    const { result } = await setup({ initial: 0.4, onChange });
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100));
      h.onTouchMove(touches(400));
      h.onTouchEnd(touches());
    });
    await nextFrame();
    expect(result.current.zoom).toBe(0.4);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("many touch moves in one frame commit once, with the last value", async () => {
    const onChange = jest.fn();
    const { result } = await setup({ onChange });
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100, 200));
      h.onTouchMove(touches(90, 210));
      h.onTouchMove(touches(80, 220));
      h.onTouchMove(touches(50, 250));
    });
    expect(result.current.zoom).toBe(0); // nothing until the frame
    await nextFrame();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(result.current.zoom);
    expect(result.current.zoom).toBeCloseTo(0.5);
  });

  test("a second gesture continues from the current zoom", async () => {
    const { result } = await setup();
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100, 200));
      h.onTouchMove(touches(50, 250)); // +0.5
      h.onTouchEnd(touches(50));
      h.onTouchEnd(touches());
      h.onTouchStart(touches(100));
      h.onTouchStart(touches(100, 150));
      h.onTouchMove(touches(100, 200)); // 50 → 100: +0.5 more
    });
    await nextFrame();
    expect(result.current.zoom).toBeCloseTo(1);
  });

  test("a second finger landing mid-move starts the pinch from that point", async () => {
    const { result } = await setup();
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100));
      h.onTouchMove(touches(120));
      h.onTouchMove(touches(120, 220)); // baseline only
    });
    await nextFrame();
    expect(result.current.zoom).toBe(0);
    await act(async () => {
      h.onTouchMove(touches(70, 270)); // 100 → 200: +0.5
    });
    await nextFrame();
    expect(result.current.zoom).toBeCloseTo(0.5);
  });

  test("reset goes back to the initial zoom and drops a pending frame", async () => {
    const onChange = jest.fn();
    const { result } = await setup({ initial: 0.1, onChange });
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100, 200));
      h.onTouchMove(touches(50, 250));
    });
    await nextFrame();
    expect(result.current.zoom).toBeCloseTo(0.6);
    onChange.mockClear();

    await act(async () => {
      h.onTouchMove(touches(0, 300)); // pending, then reset before the frame
      result.current.reset();
    });
    await nextFrame();
    expect(result.current.zoom).toBe(0.1);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("isPinching: on from the second finger until the grace time after the last finger lifts", async () => {
    const { result } = await setup();
    const h = result.current.touchHandlers;
    expect(result.current.isPinching()).toBe(false);
    await act(async () => {
      h.onTouchStart(touches(100));
    });
    expect(result.current.isPinching()).toBe(false); // one finger is a tap, not a pinch
    await act(async () => {
      h.onTouchStart(touches(100, 200));
    });
    expect(result.current.isPinching()).toBe(true);
    await act(async () => {
      h.onTouchEnd(touches(100)); // one finger still down: the same pinch
    });
    expect(result.current.isPinching()).toBe(true);
    await act(async () => {
      h.onTouchEnd(touches());
    });
    expect(result.current.isPinching()).toBe(true); // the grace time
    await act(async () => {
      jest.advanceTimersByTime(PINCH_PRESS_GRACE_MS + 1);
    });
    expect(result.current.isPinching()).toBe(false);
  });

  test("a cancelled touch ends the pinch too", async () => {
    const { result } = await setup();
    const h = result.current.touchHandlers;
    await act(async () => {
      h.onTouchStart(touches(100, 200));
      h.onTouchCancel(touches());
    });
    await act(async () => {
      jest.advanceTimersByTime(PINCH_PRESS_GRACE_MS + 1);
    });
    expect(result.current.isPinching()).toBe(false);
  });

  test("unlessPinching drops presses during a pinch and passes them through otherwise", async () => {
    const press = jest.fn();
    const { result } = await setup();
    const guarded = result.current.unlessPinching(press);
    guarded();
    expect(press).toHaveBeenCalledTimes(1);
    await act(async () => {
      result.current.touchHandlers.onTouchStart(touches(100, 200));
    });
    guarded();
    expect(press).toHaveBeenCalledTimes(1);
  });
});
