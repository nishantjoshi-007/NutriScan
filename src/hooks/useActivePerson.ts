import peopleService, { type Person } from "../services/peopleService";
import { useFocusLoad, type Loadable } from "./useLoad";

/**
 * The active person, re-read whenever the screen gains focus (the person switcher may have changed it).
 * A failed read is "error", never "no person" (D-037); `person` is null until it is known.
 */
export function useActivePerson(): { state: Loadable<Person | null>; person: Person | null; reload: () => void } {
  const { state, reload } = useFocusLoad(() => peopleService.getActivePerson(), [], {
    failure: "Could not read the active person",
  });
  return { state, person: state.status === "ready" ? state.data : null, reload };
}
