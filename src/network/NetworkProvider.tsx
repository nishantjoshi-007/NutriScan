import React, { createContext, use } from "react";
import { useNetworkState } from "expo-network";

/**
 * One subscription to the device's network state for the whole app (D-036).
 * `online` is false only when the OS says there is no usable connection; an unknown state counts
 * as online so a missing signal never blocks the user. Real failures still surface as `AiError`.
 */
const OnlineContext = createContext<boolean>(true);

export function isOnlineState(state: { isConnected?: boolean; isInternetReachable?: boolean }): boolean {
  if (state.isInternetReachable === false) return false;
  if (state.isConnected === false) return false;
  return true;
}

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const state = useNetworkState();
  return <OnlineContext value={isOnlineState(state)}>{children}</OnlineContext>;
}

/** True unless the device reports no connection. Screens gate AI actions on this. */
export function useIsOnline(): boolean {
  return use(OnlineContext);
}
