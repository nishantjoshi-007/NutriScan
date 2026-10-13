// Node stub: report "online" so geminiClient's offline pre-check lets the request through.
export const NetworkStateType = { NONE: "NONE", UNKNOWN: "UNKNOWN", WIFI: "WIFI", CELLULAR: "CELLULAR" };
export async function getNetworkStateAsync() {
  return { type: "WIFI", isConnected: true, isInternetReachable: true };
}
