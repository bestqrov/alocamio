import type { ReactNode } from 'react';
import type { VehicleCategory } from '@alocamio/shared/constants';

/*
 * Side-view illustrations, drawn for ALO CAMIO (no third-party artwork). Front faces the end of the line:
 * CSS mirrors them in RTL so the vehicles drive in the reading direction.
 */

const CAB = '#f26b1d';
const BOX = '#eef1f4';
const BOX_EDGE = '#cfd6dd';
const GLASS = '#1f2a35';
const TYRE = '#161b21';
const HUB = '#9aa4ae';

const Wheel = ({ cx, cy = 62, r = 9 }: { cx: number; cy?: number; r?: number }) => (
  <g>
    <circle cx={cx} cy={cy} r={r} fill={TYRE} />
    <circle cx={cx} cy={cy} r={r * 0.4} fill={HUB} />
  </g>
);

/** Rigid-truck cab, front at x+40. */
const TruckCab = ({ x }: { x: number }) => (
  <g>
    <path d={`M${x} 58V24q0-6 6-6h14l14 16q6 2 6 10v14z`} fill={CAB} />
    <path d={`M${x + 5} 23h14l10 11H${x + 5}z`} fill={GLASS} />
    <rect x={x + 30} y={50} width={10} height={4} rx={1} fill="#ffd9a8" />
  </g>
);

const DRAWINGS: Record<VehicleCategory, ReactNode> = {
  MOTORCYCLE: (
    <>
      <rect x={34} y={22} width={28} height={22} rx={3} fill={BOX} stroke={BOX_EDGE} />
      <path d="M46 62L62 46h26l12 16" fill="none" stroke="#59636e" strokeWidth={4} strokeLinejoin="round" />
      <path d="M52 46h22l6-6h14l4 8-8 6H60z" fill={CAB} />
      <path d="M94 30l14 32M88 30h9" fill="none" stroke="#59636e" strokeWidth={3} strokeLinecap="round" />
      <Wheel cx={46} r={10} />
      <Wheel cx={108} r={10} />
    </>
  ),
  TRIPORTEUR: (
    <>
      <rect x={20} y={28} width={62} height={30} rx={3} fill={BOX} stroke={BOX_EDGE} />
      <path d="M84 58V40q0-8 8-8h14q8 0 10 8l4 18z" fill={CAB} />
      <path d="M96 37h9q4 0 5 4l1 5H96z" fill={GLASS} />
      <Wheel cx={38} />
      <Wheel cx={106} />
    </>
  ),
  SMALL_UTILITY: (
    <>
      <path d="M22 58V30q0-6 6-6h68q8 0 13 7l12 13q7 2 7 9v5z" fill={CAB} />
      <path d="M98 29h7q3 0 5 3l9 11H98z" fill={GLASS} />
      <rect x={22} y={44} width={70} height={4} fill="#fff" opacity={0.55} />
      <Wheel cx={44} />
      <Wheel cx={108} />
    </>
  ),
  PICKUP: (
    <>
      <rect x={18} y={42} width={62} height={16} rx={2} fill={BOX} stroke={BOX_EDGE} />
      <rect x={26} y={32} width={18} height={10} rx={1} fill="#c9a27a" />
      <rect x={47} y={35} width={14} height={7} rx={1} fill="#b8906a" />
      <path d="M80 58V34q0-6 6-6h18l14 14h8q6 0 6 6v10z" fill={CAB} />
      <path d="M87 33h16l9 10H87z" fill={GLASS} />
      <Wheel cx={40} />
      <Wheel cx={112} />
    </>
  ),
  CAMIONNETTE: (
    <>
      <rect x={14} y={22} width={82} height={36} rx={3} fill={BOX} stroke={BOX_EDGE} />
      <rect x={14} y={48} width={82} height={4} fill={CAB} opacity={0.85} />
      <TruckCab x={96} />
      <Wheel cx={38} />
      <Wheel cx={120} />
    </>
  ),
  FOURGON: (
    <>
      <path d="M14 58V24q0-6 6-6h82q10 0 16 8l12 14q8 2 8 10v8z" fill={BOX} stroke={BOX_EDGE} />
      <rect x={14} y={40} width={124} height={5} fill={CAB} />
      <path d="M105 24h8q3 0 5 3l9 12h-22z" fill={GLASS} />
      <Wheel cx={36} />
      <Wheel cx={114} />
    </>
  ),
  TRUCK: (
    <>
      <rect x={6} y={12} width={104} height={46} rx={3} fill={BOX} stroke={BOX_EDGE} />
      <path d="M6 44h104v6H6z" fill={CAB} />
      <TruckCab x={112} />
      <Wheel cx={26} />
      <Wheel cx={47} />
      <Wheel cx={134} />
    </>
  ),
  HEAVY_TRUCK: (
    <>
      <path d="M4 20h108l-6 34H10z" fill={CAB} />
      <path d="M22 22l3 30M42 22l2 30M62 22v30M82 22l-2 30" stroke="#c4520f" strokeWidth={2} />
      <rect x={6} y={54} width={108} height={5} fill="#59636e" />
      <TruckCab x={112} />
      <Wheel cx={22} />
      <Wheel cx={43} />
      <Wheel cx={64} />
      <Wheel cx={134} />
    </>
  ),
  SEMI_TRAILER: (
    <>
      <rect x={2} y={10} width={106} height={42} rx={2} fill={BOX} stroke={BOX_EDGE} />
      <path d="M2 40h106v6H2z" fill={CAB} />
      <rect x={6} y={52} width={112} height={5} fill="#59636e" />
      <TruckCab x={113} />
      <Wheel cx={14} r={8} />
      <Wheel cx={32} r={8} />
      <Wheel cx={50} r={8} />
      <Wheel cx={106} r={8} />
      <Wheel cx={138} r={8} />
    </>
  ),
  SPECIALIZED_TRUCK: (
    <>
      <rect x={6} y={46} width={106} height={8} rx={1} fill="#59636e" />
      <rect x={30} y={30} width={34} height={16} rx={2} fill="#8d98a3" />
      <rect x={96} y={30} width={12} height={16} rx={1} fill="#c4520f" />
      <path d="M102 32L34 10" stroke={CAB} strokeWidth={5} strokeLinecap="round" />
      <path d="M34 10v14" stroke="#59636e" strokeWidth={1.5} />
      <path d="M31 24h6" stroke="#59636e" strokeWidth={2} strokeLinecap="round" />
      <TruckCab x={112} />
      <Wheel cx={26} />
      <Wheel cx={47} />
      <Wheel cx={134} />
    </>
  ),
  REFRIGERATED_TRUCK: (
    <>
      <rect x={6} y={12} width={104} height={46} rx={3} fill="#f7fafc" stroke={BOX_EDGE} />
      <rect x={100} y={14} width={9} height={16} rx={1} fill="#3b4651" />
      <g stroke="#2a8fd6" strokeWidth={2.4} strokeLinecap="round">
        <path d="M55 22v24" />
        <path d="M44.6 28l20.8 12" />
        <path d="M44.6 40l20.8-12" />
      </g>
      <TruckCab x={112} />
      <Wheel cx={26} />
      <Wheel cx={47} />
      <Wheel cx={134} />
    </>
  ),
};

export function VehicleArt({ category, label }: { category: VehicleCategory; label: string }) {
  return (
    <svg className="vehicle-art" viewBox="0 0 160 80" role="img" aria-label={label}>
      <path d="M4 72h152" stroke="#d9dee3" strokeWidth={2} strokeLinecap="round" />
      {DRAWINGS[category]}
    </svg>
  );
}

/** Hero illustration: articulated truck on a road at dusk. */
export function HeroTruck() {
  return (
    <svg className="hero-truck" viewBox="0 0 720 340" aria-hidden="true">
      <defs>
        <linearGradient id="trailer" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4f6f8" />
          <stop offset="1" stopColor="#d6dce2" />
        </linearGradient>
        <linearGradient id="cab" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8a3d" />
          <stop offset="1" stopColor="#e2560c" />
        </linearGradient>
        <radialGradient id="beam" cx="0" cy="0.5" r="1">
          <stop offset="0" stopColor="#ffd9a8" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffd9a8" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* road */}
      <path d="M0 268h720v72H0z" fill="#1a1f25" />
      <path d="M0 268h720" stroke="#2c333b" strokeWidth="2" />
      <g className="road-dashes" stroke="#f2b47a" strokeWidth="4" strokeLinecap="round">
        <path d="M20 306h60M140 306h60M260 306h60M380 306h60M500 306h60M620 306h60" />
      </g>
      {/* speed lines */}
      <g stroke="#f26b1d" strokeLinecap="round" opacity="0.55">
        <path d="M0 120h70" strokeWidth="3" />
        <path d="M10 160h44" strokeWidth="2" />
        <path d="M0 200h80" strokeWidth="3" />
      </g>
      {/* trailer */}
      <rect x="40" y="70" width="420" height="168" rx="8" fill="url(#trailer)" />
      <path d="M40 186h420v14H40z" fill="#f26b1d" />
      <path d="M40 206h420v5H40z" fill="#f26b1d" opacity="0.6" />
      <path d="M60 238h380v14H60z" fill="#2b323a" />
      {/* tractor */}
      <rect x="452" y="56" width="10" height="72" rx="3" fill="#3a434d" />
      <path d="M470 252V122q0-24 24-24h88q22 0 34 18l40 52q36 8 36 32v52z" fill="url(#cab)" />
      <path d="M494 118h82q12 0 20 12l28 38H494z" fill="#1f2a35" />
      <path d="M500 124h30l-18 38h-12z" fill="#ffffff" opacity="0.12" />
      <rect x="470" y="190" width="222" height="8" fill="#c4520f" />
      <rect x="664" y="206" width="30" height="14" rx="3" fill="#ffe2bd" />
      <path d="M694 213l26 -14v28z" fill="url(#beam)" />
      <rect x="452" y="238" width="250" height="16" rx="4" fill="#2b323a" />
      {/* wheels */}
      {[320, 384, 530, 650].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="256" r="28" fill="#12161b" />
          <circle cx={cx} cy="256" r="12" fill="#9aa4ae" />
          <circle cx={cx} cy="256" r="4" fill="#12161b" />
        </g>
      ))}
    </svg>
  );
}
