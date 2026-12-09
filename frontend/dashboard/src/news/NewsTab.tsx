import { useEffect, useRef, useState } from 'react';
import { FeatureIcon } from '../common/FeatureIcon';
import { NewsCard } from './NewsCard';
import { NewsSidebar } from './NewsSidebar';
import { relativeDate, topics, newsSources } from './news-model';
import { NewsCoverage } from './NewsCoverage';
import { useNews, useReadingList } from './useNews';
import './news.css';
import './news-redesign.css';
import { useSearchTarget, revealSearchElement } from '../search/SearchNavigation';
import { validArticle } from './news-model';

export default function NewsTab({ storageKey }: { storageKey: string }) {
  const { feed, busy, error, reload } = useNews();
  const { saved, toggle, notice } = useReadingList(storageKey);
  const [topic, setTopic] = useState('all');
  const [source, setSource] = useState('all');
  const [query, setQuery] = useState('');
  const [onlySaved, setOnlySaved] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState('latest');
  const [limit, setLimit] = useState(12);
  const [cooldown, setCooldown] = useState(false);
  const [paused, setPaused] = useState(false);
  const searchTarget = useSearchTarget('news');
  const searchSpotlight = useRef<HTMLElement>(null);
  const [closedSpotlight, setClosedSpotlight] = useState(0);
  const spotlight =
    searchTarget?.kind === 'article' &&
    validArticle(searchTarget.article) &&
    closedSpotlight !== searchTarget.request
      ? searchTarget.article
      : null;
  useEffect(() => {
    if (spotlight) revealSearchElement(searchSpotlight.current);
  }, [searchTarget?.request, spotlight]);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(cooldownTimer.current), []);
  const articles = onlySaved ? saved : (feed?.articles ?? []);
  const filtered = (() => {
    const search = query.trim().toLocaleLowerCase();
    // Applied all filters to the same publisher snapshot and kept saved articles available offline.
    return articles
      .filter(
        (article) =>
          (topic === 'all' || article.topic === topic) &&
          (source === 'all' || article.source_id === source) &&
          (!search || `${article.title} ${article.source}`.toLocaleLowerCase().includes(search)),
      )
      .sort(
        (a, b) =>
          (sort === 'latest' ? 1 : -1) * (Date.parse(b.published_at) - Date.parse(a.published_at)),
      );
  })();
  const publishers = feed?.sources ?? [];
  const savedIds = new Set(saved.map((article) => article.id));
  const reset = () => {
    setQuery('');
    setTopic('all');
    setSource('all');
    setLimit(12);
  };

  return (
    <div className={`news-tab ${paused ? 'news-motion-paused' : ''}`}>
      <header className="news-masthead">
        <div>
          <span className="news-eyebrow">
            <FeatureIcon name="news" />
            PUBLISHER FEEDS
          </span>
          <h1>Financial news</h1>
          <p>
            Headlines from financial news and policy sources, with links to the original articles.
          </p>
          <div className="news-live-note">
            <span />
            {feed?.fetched_at
              ? `Feeds checked ${relativeDate(feed.fetched_at).replace('Just published', 'just now')}`
              : 'Public headlines · Direct publisher links'}
          </div>
          <div className="news-hero-actions">
            <button
              type="button"
              className="news-btn"
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              {paused ? 'Resume motion' : 'Pause motion'}
            </button>
            <span>{newsSources.length} sources</span>
          </div>
        </div>
        <div className="news-desk-art" aria-hidden="true">
          <div className="news-art-grid" />
          <FeatureIcon name="news" />
          <span>
            FINANCIAL
            <br />
            NEWS
          </span>
          <div className="news-art-orbit" />
        </div>
      </header>
      <div className="news-stat-row">
        {[
          {
            label: 'Headlines',
            value: feed?.articles.length ?? '—',
            hint: 'From publisher feeds',
          },
          {
            label: 'Sources available',
            value: feed
              ? `${feed.sources.filter((s) => s.status === 'ready').length}/${newsSources.length}`
              : '—',
            hint: 'Availability by source',
          },
          { label: 'Reading list', value: saved.length, hint: 'Saved in this browser' },
        ].map((stat) => (
          <article key={stat.label}>
            <span>{stat.label}</span>
            <strong>{stat.value}</strong>
            <small>{stat.hint}</small>
          </article>
        ))}
      </div>
      <NewsCoverage
        feed={feed}
        onTopic={(id) => {
          setTopic(id);
          setLimit(12);
        }}
      />

      {spotlight && (
        <section
          ref={searchSpotlight}
          tabIndex={-1}
          className="news-search-spotlight"
          aria-label="Headline opened from workspace search"
        >
          <div className="workspace-target-notice">
            Opened from workspace search{' '}
            <button
              type="button"
              className="news-btn"
              onClick={() => setClosedSpotlight(searchTarget!.request)}
            >
              Close search result
            </button>
          </div>
          <NewsCard
            article={spotlight}
            saved={savedIds.has(spotlight.id)}
            onSave={() => toggle(spotlight)}
            featured
          />
        </section>
      )}
      <div className="news-toolbar">
        <div className="news-segment" role="group" aria-label="News collection">
          <button
            aria-pressed={!onlySaved}
            onClick={() => {
              setOnlySaved(false);
              setLimit(12);
            }}
          >
            Headlines <span>{feed?.articles.length ?? '—'}</span>
          </button>
          <button
            aria-pressed={onlySaved}
            onClick={() => {
              setOnlySaved(true);
              setLimit(12);
            }}
          >
            <FeatureIcon name="bookmark" />
            Reading list <span>{saved.length}</span>
          </button>
        </div>
        <button
          className="news-btn"
          disabled={busy || cooldown}
          onClick={() => {
            // Throttled repeated clicks while the service reused its shared publisher cooldown.
            setCooldown(true);
            reload();
            cooldownTimer.current = setTimeout(() => setCooldown(false), 10000);
          }}
        >
          <FeatureIcon name="refresh" className={busy ? 'news-refreshing' : ''} />
          {busy ? 'Checking feeds' : cooldown ? 'Checked recently' : 'Refresh'}
        </button>
      </div>
      <div className="news-topics" role="group" aria-label="News topic">
        {topics.map(([id, label]) => (
          <button
            key={id}
            aria-pressed={topic === id}
            onClick={() => {
              setTopic(id);
              setLimit(12);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="news-content-layout">
        <section className="min-w-0" aria-label="News headlines">
          <div className="news-filter-row">
            <label className="news-search">
              <FeatureIcon name="search" />
              <span className="sr-only">Search headlines</span>
              <input
                placeholder="Search the headlines…"
                value={query}
                maxLength={120}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(12);
                }}
              />
              {query && (
                <button aria-label="Clear headline search" onClick={() => setQuery('')}>
                  <FeatureIcon name="close" />
                </button>
              )}
            </label>
            <label className="sr-only" htmlFor="news-publisher">
              Publisher
            </label>
            <select
              id="news-publisher"
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setLimit(12);
              }}
            >
              <option value="all">All publishers</option>
              {publishers.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="news-sort">
              Sort headlines
            </label>
            <select id="news-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="latest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
            <div className="news-segment news-layout" role="group" aria-label="Article layout">
              {(['grid', 'list'] as const).map((value) => (
                <button
                  key={value}
                  aria-label={`${value} view`}
                  aria-pressed={layout === value}
                  onClick={() => setLayout(value)}
                >
                  <FeatureIcon name={value} />
                </button>
              ))}
            </div>
          </div>
          <div className="news-results-label">
            <h2>
              {onlySaved
                ? 'Reading list'
                : topic === 'all'
                  ? 'Latest headlines'
                  : topics.find(([id]) => id === topic)?.[1]}
            </h2>
            <span aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'story' : 'stories'}
            </span>
          </div>
          {error && (
            <p role="alert" className="news-notice">
              {error}
              {feed?.articles.length ? ' Previously fetched headlines remain available.' : ''}
            </p>
          )}
          {!onlySaved && (busy || feed?.pending) && !feed?.articles.length ? (
            <div className="news-grid" role="status" aria-label="Loading financial headlines">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="news-skeleton">
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          ) : filtered.length ? (
            <div className={`news-grid ${layout === 'list' ? 'news-list' : ''}`}>
              {filtered.slice(0, limit).map((article, index) => (
                <NewsCard
                  key={article.id}
                  article={article}
                  saved={savedIds.has(article.id)}
                  onSave={() => toggle(article)}
                  index={index}
                  featured={
                    layout === 'grid' &&
                    index === 0 &&
                    !onlySaved &&
                    !query &&
                    topic === 'all' &&
                    source === 'all' &&
                    sort === 'latest'
                  }
                />
              ))}
            </div>
          ) : (
            <div className="news-empty">
              <FeatureIcon name={onlySaved ? 'bookmark' : 'search'} />
              <h3>
                {onlySaved && !saved.length
                  ? 'No saved articles'
                  : !feed?.articles.length && !onlySaved
                    ? 'No headlines available'
                    : 'No matching headlines'}
              </h3>
              <p>
                {onlySaved && !saved.length
                  ? 'Save a headline with the bookmark icon to find it here later.'
                  : !feed?.articles.length && !onlySaved
                    ? 'Feeds may be temporarily unavailable. Try refreshing in a moment.'
                    : 'Try another topic, publisher, or search term.'}
              </p>
              <button className="news-btn" onClick={reset}>
                Clear filters
              </button>
            </div>
          )}
          {filtered.length > limit && (
            <button className="news-btn news-more" onClick={() => setLimit((value) => value + 12)}>
              More headlines <FeatureIcon name="arrow" />
            </button>
          )}
          <p className="news-reading-notice" role="status">
            {notice}
          </p>
        </section>
        <NewsSidebar feed={feed} />
      </div>
      <footer className="news-footer">
        Source links open the original publisher.
        <span>Informational content · Not investment advice</span>
      </footer>
    </div>
  );
}
