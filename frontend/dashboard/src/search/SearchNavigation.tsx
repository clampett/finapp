import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import type { SearchTarget } from './search-model';
import type { View } from '../common/finance';

export const SearchNavigation = createContext<SearchTarget | null>(null);
export const useSearchTarget = (view: View) => {
  const target = useContext(SearchNavigation);
  return target?.view === view ? target : null;
};
// Consumed each external navigation intent once after destination data committed, cancelling superseded frame work.
export function useSearchCommand(
  target: SearchTarget | null,
  ready: boolean,
  execute: (target: SearchTarget) => void | false,
) {
  const handled = useRef(0),
    callback = useRef(execute);
  useLayoutEffect(() => {
    callback.current = execute;
  }, [execute]);
  useEffect(() => {
    if (!target || !ready || handled.current === target.request) return;
    const frame = requestAnimationFrame(() => {
      if (callback.current(target) !== false) handled.current = target.request;
    });
    return () => cancelAnimationFrame(frame);
  }, [target, ready]);
}
// Revealed committed destination controls without constructing a selector from user-supplied names or identifiers.
export function revealSearchElement(element: HTMLElement | null) {
  element?.scrollIntoView({ block: 'center', behavior: 'instant' });
  if (element && !element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
  element?.focus({ preventScroll: true });
}
