import { useEffect, useRef, useState } from 'react';

/** Search, stars and selection for the overlay card rows (kept apart from the components for fast refresh). */

/** Case-insensitive match of a search query against a card's texts. */
export const matchesQuery = (query: string, ...texts: (string | undefined)[]) => {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return texts.some((text) => text?.toLowerCase().includes(needle));
};

// ---------------------------------------------------------------------------------------------
// Stars, kept per profile in localStorage (like the editor's stage background).

const starListeners = new Set<() => void>();

const readStars = (storageKey: string): string[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

export function useStars(storageKey: string) {
  const [stars, setStars] = useState<string[]>(() => readStars(storageKey));
  useEffect(() => {
    const listener = () => setStars(readStars(storageKey));
    starListeners.add(listener);
    return () => {
      starListeners.delete(listener);
    };
  }, [storageKey]);
  const toggle = (id: string) => {
    const current = readStars(storageKey);
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    localStorage.setItem(storageKey, JSON.stringify(next));
    starListeners.forEach((listener) => listener());
  };
  return { isStarred: (id: string) => stars.includes(id), toggle };
}

/** Starred items first; otherwise the order stays as it was. */
export const starredFirst = <T,>(items: T[], isStarred: (item: T) => boolean) => [
  ...items.filter(isStarred),
  ...items.filter((item) => !isStarred(item)),
];

// ---------------------------------------------------------------------------------------------
// Selection: a checkbox shows on hover; Shift-click selects a range.

export function useSelection() {
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const toggle = (key: string, shift: boolean, order: string[]) => {
    const from = anchor.current ? order.indexOf(anchor.current) : -1;
    const to = order.indexOf(key);
    if (shift && from >= 0 && to >= 0) {
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      setSelected((prev) => Array.from(new Set([...prev, ...range])));
    } else {
      setSelected((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
    }
    anchor.current = key;
  };
  const clear = () => {
    setSelected([]);
    anchor.current = null;
  };
  return { selected, setSelected, toggle, clear, isSelected: (key: string) => selected.includes(key) };
}
