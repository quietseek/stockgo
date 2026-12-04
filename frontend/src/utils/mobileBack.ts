import { useEffect, useRef } from 'react';

export const BACK_PRIORITY = {
  ROOT: 0,
  SUBVIEW: 10,
  MODAL: 20,
  OVERLAY: 30,
} as const;

export type BackPriority = (typeof BACK_PRIORITY)[keyof typeof BACK_PRIORITY];

/** Return false to fall through to lower-priority handlers / native exit; void or true means consumed. */
export type BackHandler = () => boolean | void;

interface BackEntry {
  id: number;
  priority: number;
  handler: BackHandler;
}

declare global {
  interface Window {
    __stockgoHandleBack?: () => boolean;
  }
}

let nextId = 1;
const entries: BackEntry[] = [];

export function registerBackHandler(
  handler: BackHandler,
  priority: number = BACK_PRIORITY.MODAL
): () => void {
  const entry: BackEntry = {
    id: nextId++,
    priority,
    handler,
  };
  entries.push(entry);
  return () => {
    const idx = entries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) entries.splice(idx, 1);
  };
}

/**
 * Dispatches a mobile hardware/gesture back event from highest priority (LIFO within same tier)
 * down to root. Returns true when consumed by the app, false when the OS may exit/background.
 */
export function dispatchMobileBack(): boolean {
  const ordered = [...entries].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.id - a.id;
  });

  for (const entry of ordered) {
    const res = entry.handler();
    if (res !== false) {
      return true;
    }
  }
  return false;
}

export function clearBackHandlers(): void {
  entries.length = 0;
}

if (typeof window !== 'undefined') {
  window.__stockgoHandleBack = dispatchMobileBack;
}

/** Registers a back handler while `active` is true without churning stack order on re-renders. */
export function useBackHandler(
  active: boolean,
  handler: BackHandler,
  priority: number = BACK_PRIORITY.MODAL
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    return registerBackHandler(() => handlerRef.current(), priority);
  }, [active, priority]);
}
