import { TRAVEL_MODES, TravelMode } from "./commute";
import { isRecord, normalizePlace, WidgetPlace } from "./payload";
import { createStoredValue, StoredValue } from "./stored_value";

export type Preferences = {
  home?: WidgetPlace;
  mode: TravelMode;
  days: number;
};

export type PreferencesStore = Pick<StoredValue<Preferences>, "get" | "clear" | "subscribe"> & {
  update: (change: Partial<Preferences>) => void;
};

export const STORAGE_KEY = "isthisjobgreen:commute";
const DEFAULTS: Preferences = { mode: "car", days: 3 };
const stores = new WeakMap<Document, PreferencesStore>();

function parsePreferences(value: unknown): Preferences {
  if (!isRecord(value)) {
    return { ...DEFAULTS };
  }
  const days = Number(value.days);
  return {
    home: normalizePlace(value.home),
    mode: TRAVEL_MODES.find((mode) => mode === value.mode) ?? DEFAULTS.mode,
    days: Number.isInteger(days) && days >= 1 && days <= 5 ? days : DEFAULTS.days,
  };
}

export function getPreferences(doc: Document): PreferencesStore {
  const existing = stores.get(doc);
  if (existing) {
    return existing;
  }
  const { get, set, clear, subscribe } = createStoredValue(doc, STORAGE_KEY, parsePreferences);
  const store: PreferencesStore = {
    get,
    clear,
    subscribe,
    update: (change) => set({ ...get(), ...change }),
  };
  stores.set(doc, store);
  return store;
}
