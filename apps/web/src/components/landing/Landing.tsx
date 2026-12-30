import Link from 'next/link';
import { VEHICLE_CATEGORIES } from '@alocamio/shared/constants';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { CITY_POINTS } from './morocco-map-data';
import { MoroccoMap } from './MoroccoMap';
import { HeroTruck, VehicleArt } from './Vehicles';

const ICONS = {
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
  compare: 'M3 21h18 M6 17v-6 M11 17V5 M16 17v-4 M21 17V8',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z M19 11a7 7 0 0 1-14 0 M12 18v3 M8 21h8',
  ret: 'M9 14L4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3',
  cash: 'M2 7h20v10H2z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M6 10v.01 M18 14v.01',
  truck: 'M2 6h12v10H2z M14 10h4l4 3.5V16h-8 M6.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  box: 'M21 8l-9-5-9 5 9 5z M3 8v8l9 5 9-5V8 M12 13v8',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
} as const;

const Icon = ({ name, size = 24 }: { name: keyof typeof ICONS; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

const STRIP_ICONS: (keyof typeof ICONS)[] = ['shield', 'compare', 'mic', 'ret', 'cash'];

export function Landing({ locale, t }: { locale: Locale; t: Dictionary }) {
  const L = t.landing;
  const other: Locale = locale === 'ar' ? 'fr' : 'ar';
  const cityCount = Object.keys(CITY_POINTS).length;
  const regions = L.coverage.regions;
  const soonLabel = (name: string) => `${name} · ${L.coverage.soon}`;

  return (
    <div className="landing">
      {/* ---------- Header + hero ---------- */}
      <section className="l-hero">
        <header className="l-nav">
          <Link href={`/${locale}`} className="l-brand">
            <span className="l-logo">
              <Icon name="truck" size={22} />
            </span>
            ALO CAMIO
          </Link>
          <nav className="l-links">
            <a href="#how">{L.nav.how}</a>
            <a href="#fleet">{L.nav.fleet}</a>
            <a href="#coverage">{L.nav.coverage}</a>
          </nav>
          <div className="l-actions">
            <Link href={`/${other}`} hrefLang={other} lang={other} className="l-lang">
              {t.nav.otherLocale}
            </Link>
            <Link href={`/${locale}/account`} className="l-account">
              {t.nav.account}
            </Link>
            <Link href={`/${locale}/register`} className="l-btn primary sm">
              {L.nav.start}
            </Link>
          </div>
        </header>

        <div className="l-hero-grid">
          <div className="l-hero-text">
            <span className="l-eyebrow">{L.hero.eyebrow}</span>
            <h1>
              {L.hero.title1}
              <span>{L.hero.title2}</span>
            </h1>
            <p>{L.hero.sub}</p>
            <div className="l-cta-row">
              <Link href={`/${locale}/register`} className="l-btn primary">
                {L.hero.ctaCustomer}
              </Link>
              <Link href={`/${locale}/login`} className="l-btn ghost">
                {L.hero.ctaLogin}
              </Link>
            </div>
          </div>
          <div className="l-hero-art">
            <HeroTruck />
          </div>
        </div>

        <ul className="l-strip">
          {L.strip.map((s, i) => (
            <li key={s.title}>
              <span className="l-strip-icon">
                <Icon name={STRIP_ICONS[i] ?? 'shield'} />
              </span>
              <span>
                <strong>{s.title}</strong>
                <small>{s.text}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- How it works ---------- */}
      <section id="how" className="l-section l-light">
        <div className="l-wrap">
          <span className="l-eyebrow">{L.how.eyebrow}</span>
          <h2>{L.how.title}</h2>
          <ol className="l-steps">
            {L.how.steps.map((s, i) => (
              <li key={s.title}>
                <span className="l-step-num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------- Fleet ---------- */}
      <section id="fleet" className="l-section">
        <div className="l-wrap">
          <span className="l-eyebrow">{L.fleet.eyebrow}</span>
          <h2>{L.fleet.title}</h2>
          <p className="l-lead">{L.fleet.sub}</p>
          <ul className="l-fleet">
            {VEHICLE_CATEGORIES.map((c) => (
              <li key={c}>
                <VehicleArt category={c} label={t.categories[c]} />
                <h3>{t.categories[c]}</h3>
                <p>{L.fleet.uses[c]}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------- Coverage ---------- */}
      <section id="coverage" className="l-section l-dark">
        <div className="l-wrap l-coverage">
          <div className="l-map">
            <MoroccoMap
              labels={L.coverage.mapLabels}
              alt={L.coverage.mapAlt}
              europe={{ key: 'europe', label: soonLabel(regions.europe.name) }}
              africa={{ key: 'africa', label: soonLabel(regions.africa.name) }}
              usa={{ key: 'usa', label: soonLabel(regions.usa.name) }}
            />
          </div>
          <div className="l-regions">
            <span className="l-eyebrow">{L.coverage.eyebrow}</span>
            <h2>{L.coverage.title}</h2>
            <p className="l-lead">{L.coverage.sub.replace('{n}', String(cityCount))}</p>

            <article className="l-region live">
              <header>
                <Icon name="pin" />
                <h3>{regions.morocco.name}</h3>
                <span className="l-badge live">{L.coverage.available}</span>
              </header>
              <ul className="l-chips">
                {regions.morocco.cities.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </article>

            {(['europe', 'africa', 'usa'] as const).map((k) => (
              <article key={k} className="l-region">
                <header>
                  <Icon name="globe" />
                  <h3>{regions[k].name}</h3>
                  <span className="l-badge">{L.coverage.soon}</span>
                </header>
                <ul className="l-chips muted">
                  {regions[k].cities.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </article>
            ))}
            <p className="l-note">{L.coverage.soonNote}</p>
          </div>
        </div>
      </section>

      {/* ---------- Two-sided call to action ---------- */}
      <section className="l-section l-cta">
        <div className="l-wrap l-cta-grid">
          <article>
            <Icon name="box" size={32} />
            <h2>{L.cta.customer.title}</h2>
            <p>{L.cta.customer.text}</p>
            <Link href={`/${locale}/register`} className="l-btn dark">
              {L.cta.customer.button}
            </Link>
          </article>
          <article>
            <Icon name="truck" size={32} />
            <h2>{L.cta.carrier.title}</h2>
            <p>{L.cta.carrier.text}</p>
            <Link href={`/${locale}/register?role=carrier`} className="l-btn dark">
              {L.cta.carrier.button}
            </Link>
          </article>
        </div>
      </section>

      <footer className="l-footer">
        <div className="l-wrap">
          <span className="l-brand">
            <span className="l-logo">
              <Icon name="truck" size={20} />
            </span>
            ALO CAMIO
          </span>
          <p>{L.footer.note}</p>
          <small>
            © {new Date().getFullYear()} ALO CAMIO · {L.footer.rights}
          </small>
        </div>
      </footer>
    </div>
  );
}
