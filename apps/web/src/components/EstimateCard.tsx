'use client';

import { formatMad } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Estimate, EstimateFactor, MatchReason } from '@/lib/types';

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

function factorText(t: Dictionary, f: EstimateFactor, locale: Locale): string {
  const F = t.estimate.factors;
  switch (f.code) {
    case 'distance':
      return fill(F.distance, { road: f.roadKm, straight: f.straightKm });
    case 'vehicle_category':
      return fill(f.suggested ? F.vehicle_category_suggested : F.vehicle_category, { category: t.categories[f.category] });
    case 'loading':
    case 'unloading':
      return fill(F[f.code], { amount: formatMad(f.centimes, locale) });
    case 'minimum_fare':
    case 'tolls_not_included':
    case 'moving_extras_not_included':
      return F[f.code];
    default:
      return fill(F[f.code], { p: f.percent });
  }
}

/** Reference price with its range and how it was computed — or, honestly, why none can be given. */
export function EstimateCard({ locale, t, estimate }: { locale: Locale; t: Dictionary; estimate: Estimate | null | undefined }) {
  const e = t.estimate;
  if (!estimate) return null;
  if (!estimate.available) {
    return (
      <section className="card estimate">
        <h2>{e.title}</h2>
        <p className="big">{e.unavailable}</p>
        {estimate.reason && <p className="muted">{e.reasons[estimate.reason]}</p>}
      </section>
    );
  }
  return (
    <section className="card estimate">
      <h2>{e.title}</h2>
      <p className="big">{fill(e.range, { min: formatMad(estimate.minCentimes!, locale), max: formatMad(estimate.maxCentimes!, locale) })}</p>
      <p>
        {e.suggested}: <strong>{formatMad(estimate.suggestedCentimes!, locale)}</strong>
      </p>
      <p className="muted">{e.note}</p>
      {estimate.factors && (
        <details>
          <summary>{e.factorsTitle}</summary>
          <ul className="history">
            {estimate.factors.map((f, k) => (
              <li key={k}>{factorText(t, f, locale)}</li>
            ))}
          </ul>
          {estimate.pricingVersion != null && <p className="muted">{fill(e.version, { n: estimate.pricingVersion })}</p>}
        </details>
      )}
    </section>
  );
}

export function MatchReasons({ t, reasons }: { t: Dictionary; reasons: MatchReason[] }) {
  const R = t.matching.reasons;
  return (
    <ul className="tags">
      {reasons.map((r) => (
        <li key={r.code} className="tag">
          ✓{' '}
          {r.code === 'on_route'
            ? fill(R.on_route, { pickup: r.pickupOffKm, dropoff: r.dropoffOffKm })
            : r.code === 'near_pickup'
              ? fill(R.near_pickup, { pickup: r.pickupOffKm })
            : r.code === 'capacity_available'
              ? fill(R.capacity_available, { available: r.availableKg, load: r.loadKg })
              : R[r.code]}
        </li>
      ))}
    </ul>
  );
}
