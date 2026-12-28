// React's view of the player store.

import { useSyncExternalStore } from "react";
import { getPlayerState, type PlayerState, subscribePlayer } from "./store";

export function usePlayerState(): PlayerState {
  return useSyncExternalStore(subscribePlayer, getPlayerState);
}

// Subscribe to one value derived from the player state. The selector must
// return a primitive, so components that do not show the clock are not
// rendered again on every time update.
export function usePlayerSelector<T extends string | number | boolean | null>(
  selector: (state: PlayerState) => T,
): T {
  return useSyncExternalStore(subscribePlayer, () => selector(getPlayerState()));
}
