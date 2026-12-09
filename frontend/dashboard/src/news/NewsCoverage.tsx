import { topics, type NewsFeed } from './news-model';

// Visualized the cached headline mix rather than inventing price movements or sentiment scores.
export function NewsCoverage({
  feed,
  onTopic,
}: {
  feed: NewsFeed | null;
  onTopic: (topic: string) => void;
}) {
  const colors = [
    'var(--ui-paint-60a5fa)',
    'var(--ui-paint-fbbf24)',
    'var(--color-mint)',
    'var(--ui-paint-22d3ee)',
  ];
  const rows = topics.slice(1).map(([id, label], i) => ({
    id,
    label,
    count: feed?.articles.filter((a) => a.topic === id).length ?? 0,
    color: colors[i],
  }));
  const total = rows.reduce((s, r) => s + r.count, 0);
  return (
    <section className="news-coverage" aria-label="Cached headline coverage">
      <div>
        <p className="news-eyebrow">TOPIC COVERAGE</p>
        <h2>Headlines by topic</h2>
        <p>Topic counts describe this cached feed, not market sentiment.</p>
      </div>
      <div className="news-coverage-chart">
        <div
          className="news-coverage-track"
          role="img"
          aria-label={rows.map((r) => `${r.label}: ${r.count}`).join(', ')}
        >
          {rows.map((r) => (
            <span
              key={r.id}
              style={{ width: `${total ? (r.count / total) * 100 : 0}%`, background: r.color }}
            />
          ))}
        </div>
        <div className="news-coverage-legend">
          {rows.map((r) => (
            <button type="button" key={r.id} onClick={() => onTopic(r.id)}>
              <i style={{ background: r.color }} />
              {r.label}
              <strong>{r.count}</strong>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
