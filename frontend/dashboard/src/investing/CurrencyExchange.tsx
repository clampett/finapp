import { useRef, useState } from 'react';
import { displayCurrencies, type DisplayCurrencyCode } from '../common/display-currency';
import { useCurrency } from '../common/CurrencyContext';
import { useFxRates } from '../common/FxRatesContext';
import {
  currencyNames,
  fetchedTime,
  formatRate,
  fxConversion,
  parseConversionAmount,
  rateFor,
  FX_STALE_AGE,
} from '../common/fx-rates';

const formatAmount = (value: number, currency: DisplayCurrencyCode) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value);

// Converted against shared last-fetched quotes without sending amounts to a server or changing account balances.
export function CurrencyExchange() {
  const fx = useFxRates(),
    display = useCurrency();
  const [from, setFrom] = useState<DisplayCurrencyCode>('USD');
  const [to, setTo] = useState<DisplayCurrencyCode>('EUR');
  const [amount, setAmount] = useState('1000');
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const parsed = parseConversionAmount(amount);
  const conversion = parsed === null ? null : fxConversion(parsed, from, to, fx.quotes, fx.now);
  const unavailable =
    from !== to &&
    (rateFor(from, fx.quotes, fx.now) === null || rateFor(to, fx.quotes, fx.now) === null);
  function choose(code: DisplayCurrencyCode) {
    setFrom('USD');
    setTo(code);
    setNotice('');
    input.current?.focus({ preventScroll: true });
    input.current?.scrollIntoView({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }
  return (
    <section
      className={`fx-section ${paused ? 'fx-paused' : ''}`}
      aria-label="Foreign currency prices"
    >
      <header className="fx-heading">
        <div>
          <p className="fx-eyebrow">CURRENCY EXCHANGE</p>
          <h3>Currency converter</h3>
          <p>Convert with the last fetched rates. Your amounts stay on this device.</p>
        </div>
        <div className="fx-actions">
          <button type="button" onClick={() => setPaused(!paused)} aria-pressed={paused}>
            {paused ? 'Resume converter motion' : 'Pause converter motion'}
          </button>
          <button type="button" disabled={fx.loading} onClick={() => void fx.refresh()}>
            {fx.loading ? 'Refreshing rates…' : 'Refresh exchange rates'}
          </button>
        </div>
      </header>
      <div className="fx-converter" aria-label="Currency conversion">
        <div className="fx-entry">
          <label htmlFor="fx-amount">Amount to convert</label>
          <input
            id="fx-amount"
            ref={input}
            inputMode="decimal"
            type="text"
            value={amount}
            maxLength={40}
            aria-invalid={parsed === null && amount !== ''}
            aria-describedby="fx-input-help"
            onChange={(e) => {
              setAmount(e.target.value);
              setNotice('');
            }}
          />
          <p id="fx-input-help">
            {parsed === null && amount !== ''
              ? 'Enter a number from 0 to 1,000,000,000,000 using a decimal point.'
              : 'Enter an amount, then choose any currency pair.'}
          </p>
          <div className="fx-pair">
            <label>
              From
              <select
                aria-label="Convert from currency"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value as DisplayCurrencyCode);
                  setNotice('');
                }}
              >
                {displayCurrencies.map((code) => (
                  <option key={code} value={code}>
                    {code} · {currencyNames[code]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="fx-swap"
              aria-label="Swap conversion currencies"
              onClick={() => {
                setFrom(to);
                setTo(from);
                setNotice('');
              }}
            >
              ⇄
            </button>
            <label>
              To
              <select
                aria-label="Convert to currency"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value as DisplayCurrencyCode);
                  setNotice('');
                }}
              >
                {displayCurrencies.map((code) => (
                  <option key={code} value={code}>
                    {code} · {currencyNames[code]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="fx-route" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <path className="fx-route-line" d="M0 50 H100" />
            {conversion && parsed! > 0 && from !== to && (
              <path className="fx-route-packet" d="M0 50 H100" />
            )}
            <path className="fx-route-arrow" d="m84 42 10 8-10 8" />
          </svg>
        </div>
        <div className="fx-result" aria-live="polite" aria-atomic="true">
          <span>Converted amount · {to}</span>
          <output aria-label="Converted currency amount">
            {conversion ? formatAmount(conversion.amount, to) : '—'}
          </output>
          <p className="fx-rate-equation">
            {conversion
              ? `1 ${from} = ${formatRate(conversion.rate)} ${to}`
              : unavailable
                ? 'A fetched rate is needed for this pair.'
                : 'Enter an amount to see the conversion.'}
          </p>
          <span className="fx-source">
            {conversion?.asOf
              ? `${conversion.stale ? 'Last available rate' : 'Last fetched rate'} · ${fetchedTime(conversion.asOf)}`
              : from === to
                ? 'Same currency · no exchange needed'
                : fx.loading
                  ? 'Fetching exchange rates…'
                  : 'Refresh rates to try again.'}
          </span>
          <button
            type="button"
            disabled={rateFor(to, fx.quotes, fx.now) === null}
            onClick={() => {
              try {
                display.saveDisplay(to);
                setNotice(`Applied ${to} to workspace balances.`);
              } catch (error) {
                setNotice(
                  error instanceof Error ? error.message : 'Display currency could not be saved.',
                );
              }
            }}
          >
            Use {to} for balances
          </button>
        </div>
      </div>
      {notice && (
        <p role="status" className="fx-notice">
          {notice}
        </p>
      )}
      {fx.error && (
        <p role="status" className="fx-warning">
          {fx.error} Conversion uses valid last-fetched rates when available.
        </p>
      )}
      <p className="fx-disclosure">
        Indicative Yahoo Finance quotes, checked about once a minute while the app is visible. This
        calculator does not exchange money. Bank fees and spreads are not included.
      </p>
      <div className="fx-table-scroll" tabIndex={0} aria-label="Scrollable foreign currency quotes">
        <table className="fx-table">
          <thead>
            <tr>
              <th>Currency</th>
              <th>Per 1 USD</th>
              <th>Value in USD</th>
              <th>Change vs previous close</th>
              <th>Fetched</th>
              <th>
                <span className="sr-only">Convert</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {displayCurrencies
              .filter((code) => code !== 'USD')
              .map((code) => {
                const quote = fx.quotes.find(
                  (q) => q.code === code && rateFor(code, fx.quotes, fx.now) !== null,
                );
                const stale = !!quote && fx.now - Date.parse(quote.as_of) > FX_STALE_AGE;
                return (
                  <tr key={code} className={to === code ? 'fx-selected' : ''}>
                    <td>
                      <strong>{code}</strong>
                      <small>{currencyNames[code]}</small>
                    </td>
                    <td>{quote ? `${formatRate(quote.per_usd)} ${code}` : 'Unavailable'}</td>
                    <td>
                      {quote
                        ? new Intl.NumberFormat('en-US', {
                            style: 'currency',
                            currency: 'USD',
                            maximumSignificantDigits: 8,
                          }).format(quote.usd_per_unit)
                        : '—'}
                    </td>
                    <td
                      className={
                        quote && quote.change_percent < 0
                          ? 'text-coral'
                          : quote && quote.change_percent > 0
                            ? 'text-mint'
                            : 'text-muted'
                      }
                    >
                      {quote
                        ? `${quote.change_percent > 0 ? '+' : ''}${quote.change_percent.toFixed(2)}%`
                        : '—'}
                    </td>
                    <td>
                      {quote ? (
                        <>
                          {fetchedTime(quote.as_of)}
                          {stale && <small>Last available</small>}
                        </>
                      ) : fx.loading ? (
                        'Fetching…'
                      ) : (
                        'No rate fetched'
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => choose(code)}
                        aria-label={`Convert ${code}`}
                        aria-pressed={to === code}
                      >
                        Convert ↗
                      </button>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
