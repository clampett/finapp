const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
function load(file) {
  const context = { module: { exports: {} }, URL };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.resolve(__dirname, '../../dashboard/src', file)],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
    }).outputFiles[0].text,
    context,
  );
  return context.module.exports;
}
const { validArticle, newsSources } = load('news/news-model.ts');
const { historyPageStats, filterHistoryPage, savedComparisonPoints, historyPageCsv } = load(
  'history/history-insights.ts',
);
test('news catalog retained 24 unique free feed entries and rejected unexpected publisher hosts', () => {
  assert.equal(newsSources.length, 24);
  assert.equal(new Set(newsSources.map((s) => s.id)).size, 24);
  for (const s of newsSources) {
    const a = {
      id: 'a'.repeat(24),
      title: 'Public headline',
      source_id: s.id,
      source: s.name,
      topic: s.topic,
      published_at: '2026-12-07T12:00:00Z',
      url: `https://${s.hosts[0]}/story`,
    };
    assert(validArticle(a), s.id);
    assert.equal(validArticle({ ...a, url: 'https://attacker.example/story' }), false);
  }
});
const summary = (id, kind, years, createdAt = '2026-12-07T12:00:00Z') => ({
  id,
  title: id,
  kind,
  years,
  createdAt,
  p10: -100,
  p50: 20,
  p90: 500,
});
test('history graphics counted only loaded summaries and represented empty pages without fake spans', () => {
  const rows = [
    summary('A', 'monte_carlo', 10),
    summary('B', 'markov', 30),
    summary('Debt', 'debt', 5),
  ];
  const s = historyPageStats(rows);
  assert.equal(s.loaded, 3);
  assert.equal(s.counts.debt, 1);
  assert.equal(s.counts.markov, 1);
  assert.equal(s.minYears, 5);
  assert.equal(s.maxYears, 30);
  assert.equal(historyPageStats([]).minYears, null);
  assert.equal(historyPageStats([]).maxYears, null);
});
test('history page filters and ordering preserved original records and combined all filters', () => {
  const rows = [
    summary('Baseline', 'monte_carlo', 10),
    summary('Lower return', 'markov', 30, '2026-12-01T12:00:00Z'),
    summary('Debt', 'debt', 5),
  ];
  const original = JSON.stringify(rows);
  assert.equal(filterHistoryPage(rows, ' LOWER ', 'markov', 'latest')[0].id, 'Lower return');
  assert.equal(filterHistoryPage(rows, 'lower', 'debt', 'latest').length, 0);
  assert.equal(filterHistoryPage(rows, '', 'all', 'horizon')[0].years, 30);
  assert.equal(filterHistoryPage(rows, '', 'all', 'oldest')[0].id, 'Lower return');
  assert.equal(JSON.stringify(rows), original);
});
test('saved comparison joined actual years and never mixed debt balances into wealth paths', () => {
  const a = {
    summary: summary('A', 'monte_carlo', 2),
    result: {
      monte_carlo: [
        { year: 0, p50: 10 },
        { year: 1, p50: 20 },
        { year: 2, p50: 30 },
      ],
    },
  };
  const b = {
    summary: summary('B', 'markov', 2),
    result: {
      markov: [
        { year: 2, p50: 40 },
        { year: 0, p50: 15 },
      ],
    },
  };
  const points = savedComparisonPoints(a, b);
  assert.equal(points.map((p) => p.year).join(','), '0,2');
  assert.equal(points[1].b, 40);
  b.summary.kind = 'debt';
  assert.equal(savedComparisonPoints(a, b).length, 0);
});
test('page CSV distinguished debt units, preserved exact values and declared its filtered page scope', () => {
  const rows = historyPageCsv(
    [summary('Debt', 'debt', 5), summary('Wealth', 'monte_carlo', 10)],
    1,
    99,
  );
  assert.equal(rows[1].join(','), 'Loaded page,2,Total saved runs,99');
  assert(rows[2][0].includes('this page only'));
  assert.equal(rows[4][4], 'Remaining debt (nominal USD)');
  assert.equal(rows[5][4], 'Ending net worth (saved dollar basis)');
  assert.equal(rows[5][6], 20);
});
