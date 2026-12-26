import { useSyncExternalStore } from "react";
import { EXTENSIONS_CHANGED } from "./host.ts";

let version = 0;
const subscribers = new Set<() => void>();

function handleExtensionsChanged() {
  version++;
  for (const subscriber of subscribers) subscriber();
}

function subscribe(onChange: () => void): () => void {
  if (subscribers.size === 0) {
    window.addEventListener(EXTENSIONS_CHANGED, handleExtensionsChanged);
  }
  subscribers.add(onChange);
  return () => {
    subscribers.delete(onChange);
    if (subscribers.size === 0) {
      window.removeEventListener(EXTENSIONS_CHANGED, handleExtensionsChanged);
    }
  };
}

/** The object a hosting script put on `window.feedkeeperExtensions`, read again whenever it announces a change. */
export function useExtensions(): unknown {
  useSyncExternalStore(subscribe, () => version);
  return window.feedkeeperExtensions;
}
