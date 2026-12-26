type Listener<T> = (next: T, previous: T) => void;

export type StoredValue<T> = {
  get: () => T;
  set: (next: T) => void;
  /** Forgets it, on this device and on screen. */
  clear: () => void;
  subscribe: (listener: Listener<T>) => () => void;
};

function getStorage(doc: Document): Storage | null {
  try {
    return doc.defaultView?.localStorage ?? null;
  } catch {
    // Storage is blocked (privacy settings, sandboxed frame): keep the value in memory.
    return null;
  }
}

function parseJson(raw: string | null): unknown {
  try {
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** A value kept in this browser, in step across tabs. `parse` must cope with anything. */
export function createStoredValue<T>(
  doc: Document,
  key: string,
  parse: (value: unknown) => T,
): StoredValue<T> {
  const storage = getStorage(doc);
  const listeners = new Set<Listener<T>>();
  const read = () => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  let raw = read();
  let current = parse(parseJson(raw));

  const publish = (next: T) => {
    const previous = current;
    current = next;
    for (const listener of [...listeners]) {
      listener(next, previous);
    }
  };
  const readAgain = () => {
    const latest = read();
    if (latest !== raw) {
      raw = latest;
      publish(parse(parseJson(raw)));
    }
  };

  const win = doc.defaultView;
  win?.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) {
      readAgain();
    }
  });
  // The Back button can bring a page back as it was, before a change made on the next one.
  win?.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      readAgain();
    }
  });

  return {
    get: () => current,
    set: (next) => {
      try {
        const nextRaw = JSON.stringify(next);
        storage?.setItem(key, nextRaw);
        raw = storage ? nextRaw : raw;
      } catch {
        // Full or blocked storage: the change still applies to this page.
      }
      publish(next);
    },
    clear: () => {
      try {
        storage?.removeItem(key);
        raw = null;
      } catch {
        // Nothing stored that we can reach.
      }
      publish(parse(undefined));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
