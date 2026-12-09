import { useCurrency } from '../common/CurrencyContext';
import { useId, useState } from 'react';

import type { budgetActivity } from './budget-activity';
type Activity = ReturnType<typeof budgetActivity>;
const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

// Drew cumulative recorded movement from the first filtered entry, without presenting it as a bank balance.
export function BudgetMovementChart({ activity }: { activity: Activity }) {
  const { dollars, money } = useCurrency();
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const [focus, setFocus] = useState<number | null>(null);
  const points = activity.buckets;
  const index = Math.min(focus ?? Math.max(0, points.length - 1), points.length - 1);
  const current = points[index];
  const max = Math.max(1, ...points.map((p) => p.cumulative)),
    min = Math.min(0, ...points.map((p) => p.cumulative));
  const y = (v: number) => 30 + ((max - v) / (max - min)) * 170;
  const x = (i: number) => 60 + ((i + 1) / Math.max(1, points.length)) * 670;
  const line = `M60 ${y(0)} ` + points.map((p, i) => `L${x(i)} ${y(p.cumulative)}`).join(' ');
  return (
    <article className="bd-panel bd-reveal">
      <div className="bd-panel-heading">
        <div>
          <p className="bd-eyebrow">RECORDED ACTIVITY</p>
          <h3>Recorded income and expenses</h3>
          <p>Cumulative income minus expenses, starting at {money(0)} for this view.</p>
        </div>
        <span className="bd-chip">
          {points.length
            ? `${shortDate(points[0].start)} – ${shortDate(points[points.length - 1].end)}`
            : 'No activity yet'}
        </span>
      </div>
      {points.length ? (
        <>
          <div
            className="bd-chart-scroll"
            tabIndex={0}
            aria-label="Scrollable recorded cash movement chart"
          >
            <svg
              viewBox="0 0 780 255"
              className="bd-movement"
              role="img"
              aria-label={`Recorded cash movement; ${points.map((p) => `${p.start} to ${p.end}: ${dollars(p.cumulative)}`).join('; ')}`}
            >
              <defs>
                <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--ui-paint-60a5fa)" stopOpacity=".3" />
                  <stop offset="100%" stopColor="var(--ui-paint-60a5fa)" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {[...new Set([max, 0, ...(min < 0 ? [min] : [])])].map((v, i) => (
                <g key={i}>
                  <line x1="60" x2="740" y1={y(v)} y2={y(v)} className="bd-grid-line" />
                  <text x="50" y={y(v) + 4} textAnchor="end" className="bd-svg-hint">
                    {money(v, true)}
                  </text>
                </g>
              ))}
              <path d={`${line} L730 ${y(0)} L60 ${y(0)} Z`} fill={`url(#${id}-fill)`} />
              <path
                className="bd-movement-line"
                d={line}
                fill="none"
                stroke="var(--ui-paint-60a5fa)"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <path
                className="bd-chart-current"
                d={line}
                fill="none"
                stroke="var(--color-mint)"
                strokeWidth="3"
                strokeDasharray="2 35"
                strokeLinecap="round"
              />
              {current && (
                <g>
                  <line x1={x(index)} x2={x(index)} y1="24" y2="204" className="bd-cursor-line" />
                  <circle
                    cx={x(index)}
                    cy={y(current.cumulative)}
                    r="6"
                    fill="var(--color-mint)"
                    stroke="var(--color-surface)"
                    strokeWidth="3"
                  />
                </g>
              )}
              {[0, Math.floor((points.length - 1) / 2), points.length - 1]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((i) => (
                  <text
                    key={i}
                    x={x(i)}
                    y="237"
                    textAnchor={i === points.length - 1 ? 'end' : 'middle'}
                    className="bd-svg-hint"
                  >
                    {shortDate(points[i].end)}
                  </text>
                ))}
            </svg>
          </div>
          <label className="bd-scrubber">
            Explore recorded dates
            <input
              aria-label="Explore recorded dates"
              type="range"
              min="0"
              max={Math.max(0, points.length - 1)}
              value={index}
              disabled={points.length < 2}
              onChange={(e) => setFocus(Number(e.target.value))}
            />
          </label>
          <div className="bd-chart-detail" aria-live="polite">
            <span>
              {current.start === current.end ? current.start : `${current.start} – ${current.end}`}
              <small>
                {current.count} recorded {current.count === 1 ? 'entry' : 'entries'}
              </small>
            </span>
            <span>
              In<strong className="bd-mint">{dollars(current.income)}</strong>
            </span>
            <span>
              Out<strong>{dollars(current.expense)}</strong>
            </span>
            <span>
              Net since start
              <strong className={current.cumulative < 0 ? 'bd-coral' : ''}>
                {dollars(current.cumulative)}
              </strong>
            </span>
          </div>
        </>
      ) : (
        <div className="bd-chart-empty">
          <svg viewBox="0 0 300 100" aria-hidden="true">
            <path d="M0 80H300M0 45H300M0 10H300" className="bd-grid-line" />
            <path
              d="M10 70H290"
              stroke="var(--color-border)"
              strokeWidth="3"
              strokeDasharray="5 8"
            />
          </svg>
          <strong>No transactions in this period</strong>
          <p>Record income or an expense to see real movement here.</p>
        </div>
      )}
      {activity.invalid > 0 && (
        <p className="bd-note bd-coral">
          {activity.invalid} records have unsupported amounts or types and are excluded from these
          charts. Review them in the ledger.
        </p>
      )}
      {activity.undated > 0 && (
        <p className="bd-note">
          {activity.undated} entries without valid dates count in totals but cannot be plotted.
        </p>
      )}
      <p className="bd-note">
        Only dates with activity are plotted. Longer histories are grouped into up to 24 ranges.
        This is recorded movement, not your cash balance.
      </p>
    </article>
  );
}

// Reconciled category arcs and ranked bars to recorded expenses, including uncategorized entries.
export function BudgetSpendingChart({ activity }: { activity: Activity }) {
  const { dollars, money } = useCurrency();
  const total = activity.expense,
    radius = 72,
    circumference = 2 * Math.PI * radius;
  return (
    <article className="bd-panel bd-reveal">
      <div className="bd-panel-heading">
        <div>
          <p className="bd-eyebrow">CATEGORIES</p>
          <h3>Spending by category</h3>
          <p>Recorded expenses in the same filtered ledger.</p>
        </div>
      </div>
      <div className="bd-spending">
        <svg
          viewBox="0 0 210 210"
          role="img"
          className="bd-ring"
          aria-label={`Recorded spending ${dollars(total)}; ${activity.spending.map((c) => `${c.name}: ${dollars(c.value)}`).join('; ')}`}
        >
          <circle
            cx="105"
            cy="105"
            r={radius}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth="21"
          />
          {activity.spending
            .filter((c) => c.value > 0)
            .map((c, i, all) => {
              const length = (c.value / total) * circumference;
              const offset = all
                .slice(0, i)
                .reduce((s, a) => s + (a.value / total) * circumference, 0);
              return (
                <circle
                  key={c.id}
                  className="bd-ring-segment"
                  cx="105"
                  cy="105"
                  r={radius}
                  fill="none"
                  stroke={c.color}
                  strokeWidth="21"
                  strokeDasharray={`${Math.max(0, length - 3)} ${circumference - Math.max(0, length - 3)}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 105 105)"
                >
                  <title>
                    {c.name}: {dollars(c.value)}
                  </title>
                </circle>
              );
            })}
          <text x="105" y="95" textAnchor="middle" className="bd-svg-hint">
            Recorded spending
          </text>
          <text x="105" y="123" textAnchor="middle" className="bd-svg-total">
            {money(total, true)}
          </text>
        </svg>
        <div className="bd-category-list">
          {activity.spending.map((c) => (
            <div key={c.id}>
              <div className="bd-category-label">
                <span>
                  <i style={{ background: c.color }} />
                  {c.name}
                </span>
                <strong>{dollars(c.value)}</strong>
              </div>
              <div className="bd-category-track">
                <span
                  style={{ width: `${total ? (c.value / total) * 100 : 0}%`, background: c.color }}
                />
              </div>
              <small>
                {total ? ((c.value / total) * 100).toFixed(1) : '0.0'}% of recorded spending
              </small>
            </div>
          ))}
          {!activity.spending.length && (
            <p className="bd-note">
              No recorded expenses match this view. Categories will appear as you add them.
            </p>
          )}
        </div>
      </div>
      <p className="bd-note">
        Loan repayments entered as expenses are included. Asset balances and stock purchases are
        tracked separately.
      </p>
    </article>
  );
}
