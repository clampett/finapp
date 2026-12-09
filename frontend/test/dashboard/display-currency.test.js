const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');

function load(file, storage = new Map()) {
  const context = {
    module: { exports: {} },
    localStorage: { getItem: (key) => storage.get(key) ?? null },
  };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.join(__dirname, '../../dashboard/src', file)],
      bundle: true,
      write: false,
      platform: 'node',
      format: 'cjs',
    }).outputFiles[0].text,
    context,
  );
  return context.module.exports;
}
const currency = load('common/display-currency.ts');

test('all fetched currencies remained selectable and legacy manual rates were ignored when reading the choice', () => {
  assert.equal(currency.displayCurrencies.length, 10);
  for (const code of currency.displayCurrencies)
    assert.equal(currency.currencyPreference(JSON.stringify({ currency: code, rate: 999 })), code);
  assert.equal(currency.currencyPreference('{bad'), 'USD');
  assert.equal(currency.currencyPreference('{"currency":"BTC"}'), 'USD');
});

test('display conversion preserved canonical balances, signs, precision and compact notation', () => {
  const raw = { balance: -150.25 };
  const eur = currency.currencyFormatters({ currency: 'EUR', rate: 0.9 });
  assert.equal(eur.dollars(raw.balance), '-€135.23');
  assert.equal(eur.money(10000, true), '€9K');
  assert.equal(eur.convert(100), 90);
  assert.equal(raw.balance, -150.25);
  assert.equal(
    currency.currencyFormatters({ currency: 'JPY', rate: 150 }).dollars(10.25),
    '¥1,538',
  );
  assert.equal(currency.currencyFormatters({ currency: 'USD', rate: 100 }).dollars(10), '$10.00');
});

test('invalid, corrupt and unbounded currency settings fell back to USD', () => {
  for (const raw of [
    '',
    'null',
    '{broken',
    '{"currency":"BTC","rate":1}',
    '{"currency":"EUR","rate":0}',
    '{"currency":"EUR","rate":-1}',
    '{"currency":"EUR","rate":1e100}',
  ]) {
    assert.equal(currency.parseCurrencySnapshot(raw).currency, 'USD');
    assert.equal(currency.parseCurrencySnapshot(raw).rate, 1);
  }
});

test('currency migration isolated signed-in accounts from matching demo IDs', () => {
  const old = JSON.stringify({ currency: 'GBP', rate: 0.8 });
  const store = new Map([['finapp-balance-display:7', old]]);
  const mod = load('common/display-currency.ts', store);
  assert.equal(mod.currencySnapshot('user:7'), old);
  assert.equal(mod.currencySnapshot('demo:7'), '');
  store.set(mod.currencyStorageKey('demo:7'), JSON.stringify({ currency: 'CAD', rate: 1.3 }));
  assert.equal(mod.parseCurrencySnapshot(mod.currencySnapshot('demo:7')).currency, 'CAD');
  assert.equal(mod.parseCurrencySnapshot(mod.currencySnapshot('user:7')).currency, 'GBP');
});

test('simulation defaults persisted zero values, custom horizons and model-specific options', () => {
  const mod = load('simulation/simulationPreferences.ts');
  const result = mod.normalizeSimulationDefaults({
    years: 17,
    contribution: 0,
    annualReturn: 0,
    volatility: 0,
    inflation: 0,
    fee: 0,
    borrowingApr: 0,
    target: 0,
    model: 'debt',
    strategy: 'snowball',
    scheduledInvesting: false,
    assetClass: 'BONDS',
    marketSource: 'manual',
    returnMode: 'observed',
  });
  assert.equal(result.years, 17);
  for (const key of [
    'contribution',
    'annualReturn',
    'volatility',
    'inflation',
    'fee',
    'borrowingApr',
    'target',
  ])
    assert.equal(result[key], 0);
  assert.equal(result.model, 'debt');
  assert.equal(result.scheduledInvesting, false);
  assert.equal(result.strategy, 'snowball');
  assert.equal(result.assetClass, 'BONDS');
  assert.equal(
    mod.normalizeSimulationDefaults({ years: 1.5, model: 'invalid', contribution: Infinity }).years,
    30,
  );
});

test('simulation preference migration kept demo and account scopes separate', () => {
  const store = new Map([['finapp-simulation-defaults:7', JSON.stringify({ years: 11 })]]);
  const mod = load('simulation/simulationPreferences.ts', store);
  assert.equal(mod.loadSimulationDefaults(7).years, 11);
  assert.equal(mod.loadSimulationDefaults(7, true).years, 30);
  store.set(mod.simulationSettingsKey(7, true), JSON.stringify({ years: 17, model: 'markov' }));
  assert.equal(mod.loadSimulationDefaults(7, true).years, 17);
  assert.equal(mod.loadSimulationDefaults(7).years, 11);
  store.set(mod.simulationSettingsKey(7), '{bad');
  assert.equal(mod.loadSimulationDefaults(7).years, 30);
});
