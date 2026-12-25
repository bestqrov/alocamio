import { CITY_POINTS, MAP_H, MAP_W, MOROCCO_PATH } from './morocco-map-data';

type Labels = Record<string, string>;

/** Coastal labels sit over the ocean, inland ones beside or under their dot, so none overlap. */
const LABEL_SIDE: Record<string, { side: 'east' | 'west' | 'below'; dy?: number }> = {
  tanger: { side: 'west', dy: -2 },
  casablanca: { side: 'west', dy: 10 },
  fes: { side: 'below' },
  oujda: { side: 'below' },
  marrakech: { side: 'east' },
  agadir: { side: 'west' },
  laayoune: { side: 'west' },
  dakhla: { side: 'west' },
};

/** National routes drawn between platform cities (decorative). */
const ROUTES: string[][] = [
  ['tanger', 'rabat', 'casablanca', 'marrakech', 'agadir', 'laayoune', 'dakhla'],
  ['casablanca', 'fes', 'oujda'],
  ['tanger', 'fes', 'marrakech'],
];

const pt = (slug: string) => CITY_POINTS[slug] ?? { x: 0, y: 0 };

function curve(a: { x: number; y: number }, b: { x: number; y: number }) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // gentle bow perpendicular to the segment
  return `M${a.x} ${a.y}Q${mx - dy * 0.15} ${my + dx * 0.15} ${b.x} ${b.y}`;
}

interface Outbound {
  key: string;
  label: string;
}

/**
 * Morocco (whole national territory) with every city of the platform. International destinations are shown as
 * dashed, grey "soon" arrows leaving the map, never as available routes.
 */
export function MoroccoMap({ labels, alt, europe, africa, usa }: { labels: Labels; alt: string; europe: Outbound; africa: Outbound; usa: Outbound }) {
  const tanger = pt('tanger');
  const casa = pt('casablanca');
  const dakhla = pt('dakhla');
  return (
    <svg className="morocco-map" viewBox={`-150 -100 ${MAP_W + 260} ${MAP_H + 190}`} role="img" aria-label={alt} direction="ltr">
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="#8a949e" />
        </marker>
      </defs>

      {/* international: soon */}
      <g className="outbound" fill="none" stroke="#8a949e" strokeWidth="2" strokeDasharray="6 7" markerEnd="url(#arrow)">
        <path d={`M${tanger.x} ${tanger.y - 6}Q${tanger.x + 40} ${tanger.y - 60} ${tanger.x + 90} ${tanger.y - 78}`} />
        <path d={`M${casa.x - 8} ${casa.y - 6}Q${casa.x - 150} ${casa.y - 72} ${casa.x - 300} ${casa.y - 60}`} />
        <path d={`M${dakhla.x - 4} ${dakhla.y + 8}Q${dakhla.x - 30} ${dakhla.y + 80} ${dakhla.x - 10} ${dakhla.y + 150}`} />
      </g>
      <g className="outbound-labels">
        <text x={tanger.x + 98} y={tanger.y - 70}>{europe.label}</text>
        <text x={casa.x - 300} y={casa.y - 82} textAnchor="start">{usa.label}</text>
        <text x={dakhla.x + 8} y={dakhla.y + 162}>{africa.label}</text>
      </g>

      <path d={MOROCCO_PATH} className="land" filter="url(#glow)" />

      <g className="routes" fill="none">
        {ROUTES.flatMap((r) => r.slice(1).map((slug, i) => <path key={`${r[i]}-${slug}`} d={curve(pt(r[i] ?? slug), pt(slug))} />))}
      </g>

      <g className="dots">
        {Object.entries(CITY_POINTS).map(([slug, p]) => (
          <circle key={slug} cx={p.x} cy={p.y} r={labels[slug] ? 0 : 4} />
        ))}
      </g>
      <g className="hubs">
        {Object.keys(labels).map((slug) => {
          const p = pt(slug);
          const place = LABEL_SIDE[slug] ?? { side: 'east' };
          const x = place.side === 'east' ? p.x + 14 : place.side === 'west' ? p.x - 14 : p.x;
          const y = place.side === 'below' ? p.y + 34 : p.y + 8 + (place.dy ?? 0);
          const anchor = place.side === 'east' ? 'start' : place.side === 'west' ? 'end' : 'middle';
          return (
            <g key={slug}>
              <circle className="pulse" cx={p.x} cy={p.y} r="7" />
              <circle cx={p.x} cy={p.y} r="7" className="hub" />
              <text x={x} y={y} textAnchor={anchor}>
                {labels[slug]}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
