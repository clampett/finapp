import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { GraphData } from '../common/finance';
import { parseGraph } from '../common/finance';
import { PULSE_UPDATED } from '../pulse/pulse-events';
import { searchCategories, searchEntries, searchPages } from './search-model';
import type { SearchDestination, SearchEntry } from './search-model';
import { loadSearchSources } from './search-sources';
import './workspace-search.css';

export interface WorkspaceSearchHandle {
  open: () => void;
}
export const WorkspaceSearch = forwardRef<
  WorkspaceSearchHandle,
  {
    userId: number;
    demo: boolean;
    onNavigate: (destination: SearchDestination) => Promise<boolean>;
  }
>(function WorkspaceSearch({ userId, demo, onNavigate }, ref) {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null),
    latestGraph = useRef<GraphData | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all'),
    [active, setActive] = useState(0),
    [limit, setLimit] = useState(20);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [sources, setSources] = useState<Record<string, SearchEntry[]>>({}),
    [busy, setBusy] = useState(false),
    [failures, setFailures] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [inlineOpen, setInlineOpen] = useState(false);
  const entries = useMemo(
    () => [
      ...searchPages(demo),
      ...[
        'Goals & watchlists',
        'Nodes & groups',
        'Budget records',
        'Investments',
        'News',
        'Saved runs',
      ].flatMap((name) => sources[name] ?? []),
    ],
    [demo, sources],
  );
  const results = useMemo(
      () => searchEntries(entries, query, category),
      [entries, query, category],
    ),
    visible = results.slice(0, limit);
  const keyed = activeKey ? visible.findIndex((entry) => entry.key === activeKey) : -1;
  const selected = keyed >= 0 ? keyed : Math.min(active, visible.length - 1);
  const scope = `finapp-scenario-v2:${demo ? 'demo' : 'user'}:${userId}`;
  useEffect(() => {
    const changed = (event: Event) => {
      const data = (event as CustomEvent).detail;
      if (data?.key !== scope || !data.graph) return;
      try {
        latestGraph.current = parseGraph(data.graph);
      } catch {
        /* Retained the last validated scenario snapshot. */
      }
    };
    window.addEventListener(PULSE_UPDATED, changed);
    return () => {
      window.removeEventListener(PULSE_UPDATED, changed);
      controller.current?.abort();
    };
  }, [scope]);
  function refresh() {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setSources({});
    setFailures([]);
    setBusy(true);
    void loadSearchSources(
      { userId, demo },
      request.signal,
      () => latestGraph.current,
      (name, rows) => {
        if (!request.signal.aborted) setSources((current) => ({ ...current, [name]: rows }));
      },
    )
      .then((failed) => {
        if (!request.signal.aborted) setFailures(failed);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailures(['Workspace records']);
      })
      .finally(() => {
        if (!request.signal.aborted) setBusy(false);
      });
  }
  function open(preferTrigger = false) {
    if (dialog.current?.open) {
      input.current?.focus();
      return;
    }
    returnFocus.current = preferTrigger
      ? trigger.current
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setQuery('');
    setCategory('all');
    setActive(0);
    setActiveKey(null);
    setLimit(20);
    setIsOpen(true);
    dialog.current?.showModal();
    input.current?.focus();
    refresh();
  }
  function close() {
    controller.current?.abort();
    dialog.current?.close();
    setIsOpen(false);
    setInlineOpen(false);
    (returnFocus.current?.isConnected ? returnFocus.current : trigger.current)?.focus({
      preventScroll: true,
    });
  }
  useImperativeHandle(ref, () => ({ open: () => open(true) }));
  const openPalette = useRef(open);
  useLayoutEffect(() => {
    openPalette.current = open;
  });
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'k'
      )
        return;
      if (document.querySelector('dialog[open]') && !dialog.current?.open) return;
      event.preventDefault();
      openPalette.current();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    if (isOpen && selected >= 0)
      document
        .getElementById(`workspace-search-option-${selected}`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [selected, isOpen]);
  async function choose(entry: SearchEntry) {
    close();
    await onNavigate(entry.destination);
  }
  return (
    <>
      <div
        className="workspace-inline-search"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setInlineOpen(false);
        }}
      >
        <div className="workspace-search-trigger">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Search workspace"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={inlineOpen}
            aria-controls="workspace-inline-results"
            aria-activedescendant={
              inlineOpen && visible[selected] ? `inline-result-${selected}` : undefined
            }
            placeholder="Search workspace…"
            value={query}
            maxLength={160}
            onFocus={() => {
              setInlineOpen(true);
              refresh();
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setCategory('all');
              setActive(0);
              setActiveKey(null);
              setInlineOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape') setInlineOpen(false);
              else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveKey(null);
                setActive((n) =>
                  Math.max(
                    0,
                    Math.min(visible.length - 1, n + (event.key === 'ArrowDown' ? 1 : -1)),
                  ),
                );
              } else if (event.key === 'Enter' && visible[selected]) {
                event.preventDefault();
                void choose(visible[selected]);
              }
            }}
          />
          <button
            ref={trigger}
            type="button"
            aria-label="Open expanded workspace search"
            title="Expanded search (Ctrl/⌘ K)"
            onClick={() => {
              setInlineOpen(false);
              open(true);
            }}
          >
            ⌘
          </button>
        </div>
        {inlineOpen && (
          <div className="workspace-inline-dropdown">
            <ul id="workspace-inline-results" role="listbox" aria-label="Workspace search results">
              {visible.map((entry, i) => (
                <li
                  key={entry.key}
                  id={`inline-result-${i}`}
                  role="option"
                  aria-selected={selected === i}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void choose(entry)}
                >
                  <strong>{entry.title}</strong>
                  <small>{entry.detail}</small>
                </li>
              ))}
            </ul>
            {!visible.length && <p>{busy ? 'Searching…' : 'No matching results'}</p>}
            <small>
              {busy ? 'Checking records…' : 'News includes saved and available headlines.'}
            </small>
            {failures.length > 0 && (
              <p>
                Some saved records are unavailable. <button onClick={refresh}>Retry</button>
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                setInlineOpen(false);
                open(true);
              }}
            >
              Expanded search and filters
            </button>
          </div>
        )}
      </div>
      {createPortal(
        <dialog
          ref={dialog}
          className="workspace-search-dialog"
          aria-labelledby="workspace-search-title"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const r = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < r.left ||
              event.clientX > r.right ||
              event.clientY < r.top ||
              event.clientY > r.bottom
            )
              close();
          }}
          onClose={() => {
            // Ignored a queued close event from an earlier session after the palette had already reopened.
            if (dialog.current?.open) return;
            controller.current?.abort();
            setIsOpen(false);
          }}
        >
          <header>
            <div>
              <h2 id="workspace-search-title">Search your workspace</h2>
              <p>{demo ? 'This demo profile' : 'Your account'} · Pages, tools and saved records</p>
            </div>
            <button type="button" aria-label="Close workspace search" onClick={close}>
              ×
            </button>
          </header>
          <div className="workspace-search-field">
            <span aria-hidden="true">⌕</span>
            <input
              ref={input}
              role="combobox"
              aria-label="Search all application content"
              aria-controls="workspace-search-results"
              aria-expanded={isOpen}
              aria-autocomplete="list"
              aria-activedescendant={
                selected >= 0 ? `workspace-search-option-${selected}` : undefined
              }
              autoComplete="off"
              spellCheck={false}
              maxLength={160}
              placeholder="Try salary, groceries, a saved run, or dark mode…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
                setActiveKey(null);
                setLimit(20);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const next = visible.length
                    ? (Math.max(0, selected) +
                        (event.key === 'ArrowDown' ? 1 : visible.length - 1)) %
                      visible.length
                    : 0;
                  setActive(next);
                  setActiveKey(visible[next]?.key ?? null);
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  if (visible[selected]) void choose(visible[selected]);
                }
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear workspace search"
                onClick={() => {
                  setQuery('');
                  setActive(0);
                  setActiveKey(null);
                  input.current?.focus();
                }}
              >
                ×
              </button>
            )}
          </div>
          <nav aria-label="Search categories">
            {searchCategories.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={category === id}
                onClick={() => {
                  setCategory(id);
                  setActive(0);
                  setActiveKey(null);
                  setLimit(20);
                  input.current?.focus();
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="workspace-search-status" role="status">
            {busy
              ? 'Checking workspace records…'
              : `${results.length} ${results.length === 1 ? 'result' : 'results'}${query ? '' : ' · Start typing or choose a shortcut'}`}
          </div>
          {failures.length > 0 && (
            <div className="workspace-search-warning" role="status">
              Some records could not be checked: {failures.join(', ')}. Available results are shown.{' '}
              <button type="button" onClick={refresh}>
                Retry
              </button>
            </div>
          )}
          <ul id="workspace-search-results" role="listbox" aria-label="Workspace search results">
            {visible.map((entry, i) => (
              <li
                id={`workspace-search-option-${i}`}
                key={entry.key}
                data-result-key={entry.key}
                role="option"
                aria-selected={selected === i}
                onMouseMove={() => {
                  setActive(i);
                  setActiveKey(entry.key);
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void choose(entry)}
              >
                <span
                  className={`workspace-result-icon result-${entry.category}`}
                  aria-hidden="true"
                >
                  {
                    {
                      pages: '↗',
                      nodes: '⌘',
                      budget: '▤',
                      investments: '↗',
                      news: '▧',
                      history: '◷',
                    }[entry.category]
                  }
                </span>
                <div>
                  <strong>{entry.title}</strong>
                  <small>{entry.detail}</small>
                </div>
                <span className="workspace-result-kind">
                  {searchCategories.find(([id]) => id === entry.category)?.[1]}
                </span>
              </li>
            ))}
          </ul>
          {!visible.length && (
            <div className="workspace-search-empty">
              <strong>{busy ? 'Looking for matching records…' : 'No matching results'}</strong>
              <p>Try a shorter phrase, another category, a name, ticker, amount or date.</p>
            </div>
          )}
          {results.length > limit && (
            <button
              type="button"
              className="workspace-search-more"
              onClick={() => setLimit((n) => n + 40)}
            >
              Show more results ({results.length - limit} remaining)
            </button>
          )}
          <footer>
            <span>↑ ↓ to browse · Enter to open · Esc to close</span>
            <span>Search stays in this browser</span>
          </footer>
        </dialog>,
        document.body,
      )}
    </>
  );
});
