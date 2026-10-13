import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import peopleService, { type Person } from "../services/peopleService";
import { logger } from "../utils/logger";

export type ActivePersonState =
  { status: "loading" } | { status: "error" } | { status: "ready"; person: Person | null };

/**
 * The active person, re-read whenever the screen gains focus (the person switcher may have changed it).
 * A failed read is "error", never "no person" (D-037).
 */
export function useActivePerson(): { state: ActivePersonState; reload: () => void } {
  const [state, setState] = useState<ActivePersonState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const run = async () => {
        try {
          const person = await peopleService.getActivePerson();
          if (!cancelled) setState({ status: "ready", person });
        } catch (error) {
          logger.warn("Could not read the active person", error instanceof Error ? error.message : "unknown");
          if (!cancelled) setState({ status: "error" });
        }
      };
      void run();
      return () => {
        cancelled = true;
      };
      // `attempt` re-runs the read after a retry.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attempt])
  );

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, reload };
}
