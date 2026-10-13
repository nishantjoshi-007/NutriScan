import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { logger } from "../utils/logger";

/** A read from storage or the food table. A failure is "error", never empty data (D-037). */
export type Loadable<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

export interface LoadOptions<T> {
  /** Logged (warn, with the error's message) when the read fails. */
  failure: string;
  /** Nothing to read (for example no id in the params): the state is ready with `data`, no read runs. */
  skip?: { data: T };
}

/** What a read depends on: ids and flags (compared by value). */
export type LoadDeps = readonly (string | number | boolean | null | undefined)[];

export interface LoadResult<T> {
  state: Loadable<T>;
  /** For in-place updates after a write (a refreshed list, a saved value). */
  setState: Dispatch<SetStateAction<Loadable<T>>>;
  /** "Try again": back to loading, then read again. */
  reload: () => void;
}

function useLoadState<T>() {
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { state, setState, attempt, reload };
}

/** One read; its result is dropped once `isCancelled()` says the screen moved on. */
function startRead<T>(
  read: () => Promise<T>,
  failure: string,
  setState: Dispatch<SetStateAction<Loadable<T>>>,
  isCancelled: () => boolean
): void {
  Promise.resolve()
    .then(read)
    .then(
      (data) => {
        if (!isCancelled()) setState({ status: "ready", data });
      },
      (error: unknown) => {
        logger.warn(failure, error instanceof Error ? error.message : "unknown");
        if (!isCancelled()) setState({ status: "error" });
      }
    );
}

/**
 * Reads once on mount and again whenever `deps` change (like `useEffect`), with the cancelled-flag
 * guard every screen needs: a late answer for an old read never lands. `read` is rebuilt each render;
 * `deps` list what it reads with.
 */
export function useLoad<T>(read: () => Promise<T>, deps: LoadDeps, options: LoadOptions<T>): LoadResult<T> {
  const { state, setState, attempt, reload } = useLoadState<T>();
  const skipped = options.skip !== undefined;
  const key = JSON.stringify(deps);
  useEffect(() => {
    if (skipped) return;
    let cancelled = false;
    startRead(read, options.failure, setState, () => cancelled);
    return () => {
      cancelled = true;
    };
    // `key` (the deps) stands in for `read`; `attempt` re-reads after reload().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, skipped, attempt]);
  return { state: options.skip ? { status: "ready", data: options.skip.data } : state, setState, reload };
}

/**
 * Like `useLoad`, but also re-reads every time the screen gains focus, so it shows what another screen
 * or sheet just changed. The last answer stays on screen while the new read runs.
 */
export function useFocusLoad<T>(
  read: () => Promise<T>,
  deps: LoadDeps,
  options: Omit<LoadOptions<T>, "skip">
): LoadResult<T> {
  const { state, setState, attempt, reload } = useLoadState<T>();
  const key = JSON.stringify(deps);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      startRead(read, options.failure, setState, () => cancelled);
      return () => {
        cancelled = true;
      };
      // `key` (the deps) stands in for `read`; `attempt` re-reads after reload().
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, attempt])
  );
  return { state, setState, reload };
}
