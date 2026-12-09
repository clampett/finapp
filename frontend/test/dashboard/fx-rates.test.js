const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
function load() {
  const context = { module: { exports: {} } };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.join(__dirname, '../../dashboard/src/common/fx-rates.ts')],
      bundle: true,
      write: false,
      platform: 'node',
      format: 'cjs',
    }).outputFiles[0].text,
    context,
  );
  return context.module.exports;
}
const fx = load(),
  now = Date.parse('2026-12-08T18:00:00Z');
const quote = (code, rate, ago = 0) => ({
  code,
  name: code,
  per_usd: rate,
  usd_per_unit: 1 / rate,
  change_percent: 0,
  as_of: new Date(now - ago).toISOString(),
});
const quotes = [
  quote('EUR', 0.92),
  quote('GBP', 0.77),
  quote('JPY', 160.88),
  quote('CAD', 1.4252),
  quote('AUD', 1.5198),
  quote('CHF', 0.8562),
  quote('MXN', 19.8638),
  quote('INR', 92.7273),
  quote('CNY', 6.6661),
];
const codes = ['USD', ...quotes.map((q) => q.code)];

test('all 100 currency pairs used the same USD bridge and reversed without rounding drift', () => {
  for (const from of codes)
    for (const to of codes) {
      const rate = (code) => (code === 'USD' ? 1 : quotes.find((q) => q.code === code).per_usd);
      const result = fx.fxConversion(1234.5678, from, to, quotes, now);
      assert(Math.abs(result.amount - (1234.5678 / rate(from)) * rate(to)) < 1e-8, `${from}/${to}`);
      const back = fx.fxConversion(result.amount, to, from, quotes, now);
      assert(Math.abs(back.amount - 1234.5678) < 1e-8, `${from}/${to} round trip`);
    }
  assert.equal(fx.fxConversion(0, 'USD', 'JPY', quotes, now).amount, 0);
  assert.equal(fx.fxConversion(100, 'EUR', 'EUR', [], now).amount, 100);
});

test('missing, expired or invalid rates never produced invented currency conversions', () => {
  for (const corrupt of [
    quote('EUR', 0),
    quote('EUR', -1),
    quote('EUR', Infinity),
    { ...quote('EUR', 0.9), usd_per_unit: 3 },
    { ...quote('EUR', 0.9), as_of: 'invalid' },
    quote('EUR', 0.9, -600000),
    quote('EUR', 0.9, fx.FX_MAX_AGE + 1),
  ])
    assert.equal(fx.validCurrencyQuote(corrupt, now), false);
  assert.equal(fx.fxConversion(100, 'USD', 'EUR', [], now), null);
  assert.equal(fx.fxConversion(100, 'EUR', 'JPY', [quote('EUR', 0.9)], now), null);
  assert.equal(fx.rateFor('USD', [], now), 1);
  assert.equal(fx.parseFxQuotes({ EUR: 0.9 }, now).length, 0);
  assert.equal(fx.parseFxQuotes([...quotes, quotes[0]], now).length, 9);
});

test('cross pairs disclosed the oldest fetch timestamp and marked outage quotes as old', () => {
  const old = quote('EUR', 0.9, 3600000),
    fresh = quote('JPY', 150);
  const result = fx.fxConversion(10, 'EUR', 'JPY', [old, fresh], now);
  assert.equal(result.asOf, old.as_of);
  assert.equal(result.stale, true);
  assert.equal(fx.fxConversion(10, 'USD', 'JPY', [fresh], now).stale, false);
});

test('conversion amount validation rejected malformed values and preserved empty/zero distinctions', () => {
  for (const invalid of [
    '',
    ' ',
    '1,000',
    '-1',
    'NaN',
    'Infinity',
    '1e6',
    '0x20',
    '1.2.3',
    '<script>',
    '1000000000001',
  ])
    assert.equal(fx.parseConversionAmount(invalid), null, invalid);
  for (const [input, expected] of [
    ['0', 0],
    ['0.00', 0],
    ['.25', 0.25],
    ['123.45', 123.45],
    ['1000000000000', 1e12],
  ])
    assert.equal(fx.parseConversionAmount(input), expected);
  for (const invalid of [-1, Infinity, NaN, 1e12 + 1])
    assert.equal(fx.fxConversion(invalid, 'USD', 'USD', [], now), null);
});
