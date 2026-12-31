'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import { MOROCCO_BOUNDS } from '@alocamio/shared/constants';
import type { Dictionary } from '@/i18n/dictionaries';
import 'leaflet/dist/leaflet.css';

export interface Place {
  lat: number;
  lng: number;
}

/** About 1 m: enough for a door. */
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * Full-screen map: the person moves it under a fixed pin, then confirms. Only opened on request, because the map images
 * come from an outside supplier, which then sees the area being looked at.
 */
export default function MapPicker({ t, title, center, exact, onPick, onClose }: { t: Dictionary; title: string; center: Place; exact: boolean; onPick: (at: Place) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [note, setNote] = useState<string | null>(null);
  // Where the map starts; later changes of the form do not move it.
  const start = useRef({ center, exact });

  useEffect(() => {
    let alive = true;
    const shown = dialog.current;
    if (shown && !shown.open) shown.showModal();
    void (async () => {
      try {
        const [L, config] = await Promise.all([import('leaflet').then((m) => m.default), fetch('/map-config.json').then((r) => r.json() as Promise<{ tiles: string; attribution: string }>)]);
        if (!alive || !box.current) return;
        const { center: c, exact: known } = start.current;
        const m = L.map(box.current, {
          center: [c.lat, c.lng],
          zoom: known ? 17 : 13,
          // Towns and streets, never the whole country.
          minZoom: 10,
          maxBounds: [
            [MOROCCO_BOUNDS.minLat, MOROCCO_BOUNDS.minLng],
            [MOROCCO_BOUNDS.maxLat, MOROCCO_BOUNDS.maxLng],
          ],
        });
        m.attributionControl.setPrefix(false);
        const tiles = L.tileLayer(config.tiles, { attribution: config.attribution, maxZoom: 19 }).addTo(m);
        let loaded = false;
        tiles.on('tileload', () => {
          loaded = true;
          setNote(null);
        });
        tiles.on('tileerror', () => !loaded && setNote(t.map.noImages));
        map.current = m;
        setState('ready');
      } catch {
        if (alive) setState('failed');
      }
    })();
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
    };
  }, [t]);

  function locate() {
    const failed = () => setNote(t.requests.locationDenied);
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => map.current?.setView([coords.latitude, coords.longitude], 17), failed, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  }

  function confirm() {
    const c = map.current?.getCenter();
    if (c) onPick({ lat: round(c.lat), lng: round(c.lng) });
  }

  return (
    <dialog ref={dialog} className="map-dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="map-head">
        <strong>{title}</strong>
        <small className="muted">{t.map.hint}</small>
      </div>
      <div className="map-area">
        {/* The map library lays itself out from left to right. */}
        <div ref={box} className="map-box" dir="ltr" />
        {state === 'ready' && (
          <span className="map-pin" aria-hidden="true">
            <svg viewBox="0 0 24 32" width="36" height="48">
              <path d="M12 0C5.4 0 0 5.3 0 11.8 0 20.5 12 32 12 32s12-11.5 12-20.2C24 5.3 18.6 0 12 0z" fill="#b3261e" stroke="#fff" strokeWidth="1" />
              <circle cx="12" cy="12" r="4.5" fill="#fff" />
            </svg>
          </span>
        )}
        {state !== 'ready' && <p className="map-state">{state === 'loading' ? t.account.loading : t.map.failed}</p>}
      </div>
      <div className="map-foot">
        {note && <p role="status">{note}</p>}
        <button type="button" className="button small" onClick={locate} disabled={state !== 'ready'}>
          📍 {t.requests.useLocation}
        </button>
        <div className="row-actions">
          <button type="button" className="button primary" onClick={confirm} disabled={state !== 'ready'}>
            {t.map.confirm}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t.common.cancel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
