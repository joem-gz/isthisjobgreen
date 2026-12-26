import { TRAVEL_MODES, TravelMode } from "./commute";
import { isRecord, normalizePlace, WidgetPlace } from "./payload";

export type Preferences = {
  home?: WidgetPlace;
  mode: TravelMode;
  days: number;
};

export type PreferencesStore = {
  get: () => Preferences;
  update: (change: Partial<Preferences>) => void;
  /** Forgets everything, on this device and on screen. */
  clear: () => void;
  subscribe: (listener: Listener) => () => void;
};

type Listener = (next: Preferences, previous: Preferences) => void;

export const STORAGE_KEY = "isthisjobgreen:commute";
const DEFAULTS: Preferences = { mode: "car", days: 3 };
const stores = new WeakMap<Document, PreferencesStore>();

function getStorage(doc: Document): Storage | null {
  try {
    return doc.defaultView?.localStorage ?? null;
  } catch {
    // Storage is blocked (privacy settings, sandboxed frame): keep choices in memory.
    return null;
  }
}

function parsePreferences(raw: string | null | undefined): Preferences {
  if (!raw) {
    return { ...DEFAULTS };
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) {
      return { ...DEFAULTS };
    }
    const days = Number(value.days);
    return {
      home: normalizePlace(value.home),
      mode: TRAVEL_MODES.find((mode) => mode === value.mode) ?? DEFAULTS.mode,
      days: Number.isInteger(days) && days >= 1 && days <= 5 ? days : DEFAULTS.days,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function createStore(doc: Document): PreferencesStore {
  const storage = getStorage(doc);
  const listeners = new Set<Listener>();
  const read = () => {
    try {
      return storage?.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  };
  let current = parsePreferences(read());

  const set = (next: Preferences) => {
    const previous = current;
    current = next;
    for (const listener of [...listeners]) {
      listener(next, previous);
    }
  };

  // Keep other open tabs of the same job site in step.
  doc.defaultView?.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      set(parsePreferences(event.newValue));
    }
  });

  return {
    get: () => current,
    update: (change) => {
      const next = { ...current, ...change };
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Full or blocked storage: the choice still applies to this page.
      }
      set(next);
    },
    clear: () => {
      try {
        storage?.removeItem(STORAGE_KEY);
      } catch {
        // Nothing stored that we can reach.
      }
      set({ ...DEFAULTS });
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function getPreferences(doc: Document): PreferencesStore {
  const existing = stores.get(doc);
  if (existing) {
    return existing;
  }
  const store = createStore(doc);
  stores.set(doc, store);
  return store;
}
