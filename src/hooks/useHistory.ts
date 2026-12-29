import { useCallback, useRef, useState } from 'react';

interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

type Update<T> = T | ((curr: T) => T);

const resolve = <T,>(next: Update<T>, curr: T): T =>
  typeof next === 'function' ? (next as (c: T) => T)(curr) : next;

/**
 * @param mergeRestored combina o estado restaurado com o atual ao desfazer/refazer
 * (ex.: para que desfazer um ponto não apague anotações digitadas depois)
 */
export function useHistory<T>(
  initialPresent: T,
  mergeRestored: (restored: T, current: T) => T = (r) => r
) {
  const [history, setHistory] = useState<HistoryState<T>>({
    past: [],
    present: initialPresent,
    future: [],
  });
  const mergeRef = useRef(mergeRestored);
  mergeRef.current = mergeRestored;

  const set = useCallback((next: Update<T>) => {
    setHistory((h) => ({
      past: [...h.past.slice(-99), h.present],
      present: resolve(next, h.present),
      future: [],
    }));
  }, []);

  /** Altera sem criar passo de desfazer (nomes, anotações) */
  const replace = useCallback((next: Update<T>) => {
    setHistory((h) => ({ ...h, present: resolve(next, h.present) }));
  }, []);

  const reset = useCallback((next: T) => {
    setHistory({ past: [], present: next, future: [] });
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      return {
        past: h.past.slice(0, -1),
        present: mergeRef.current(h.past[h.past.length - 1], h.present),
        future: [h.present, ...h.future],
      };
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      return {
        past: [...h.past, h.present],
        present: mergeRef.current(h.future[0], h.present),
        future: h.future.slice(1),
      };
    });
  }, []);

  return {
    state: history.present,
    set,
    replace,
    reset,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
