'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CARGO_CATEGORIES, COLD_CARGO_CATEGORIES, MOVING_SIZE_M3, VEHICLE_CATEGORIES } from '@alocamio/shared/constants';
import { moroccoToday, movingWeightKg } from '@alocamio/shared/rules';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { api } from '@/lib/api';
import type { City, Page, Vehicle, VoiceConfig, VoiceField, VoiceNote } from '@/lib/types';
import { useCities } from '@/lib/use-cities';
import { useLoad } from '@/lib/use-load';
import { errorMessage } from './errors';
import { cityLabel } from './RequestsList';

type Purpose = 'REQUEST' | 'TRIP';

const MIME_PREFERENCE = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
const extFor = (mime: string) => (mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm');

/**
 * Voice (or typed) input → server-side transcript and extraction → a summary the user corrects → explicit confirmation.
 * Nothing is created before the confirm button; a request is created as a DRAFT and published later from the wizard.
 */
export function VoiceCapture({ locale, t, purpose, onDone }: { locale: Locale; t: Dictionary; purpose: Purpose; onDone?: () => void }) {
  const v = t.voice;
  const router = useRouter();
  const { data: config } = useLoad<VoiceConfig>('/voice/config', locale);
  const cities = useCities(locale);
  const { data: vehicles } = useLoad<Page<Vehicle>>(purpose === 'TRIP' ? '/vehicles?pageSize=100' : null, locale);
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState<VoiceNote | null>(null);
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const maxSeconds = config?.maxSeconds ?? 120;
  // Known only in the browser; starts false so server and client render the same HTML.
  const [canRecord, setCanRecord] = useState(false);
  useEffect(() => setCanRecord(!!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'), []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(s);
      if (s >= maxSeconds) recorder.current?.stop();
    }, 250);
    return () => clearInterval(id);
  }, [recording, maxSeconds]);

  // Stop the microphone if the user leaves mid-recording.
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((tr) => tr.stop()), []);

  function received(n: VoiceNote) {
    setNote(n);
    setTranscript(n.transcript ?? '');
    setFormKey((k) => k + 1);
    if (n.hasAudio && !n.transcript) setInfo(n.sttAvailable ? v.sttEmpty : v.sttOff);
    else setInfo(null);
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(v.noMic);
      return;
    }
    const mimeType = MIME_PREFERENCE.find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop());
      setRecording(false);
      const duration = Math.max(1, Math.min(maxSeconds, Math.round((Date.now() - started.current) / 1000)));
      const type = rec.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type });
      const form = new FormData();
      form.append('purpose', purpose);
      form.append('consent', 'true');
      form.append('durationSec', String(duration));
      form.append('file', blob, `voice.${extFor(type)}`);
      void run(async () => received(await api.upload<VoiceNote>('/voice/notes', form)));
    };
    recorder.current = rec;
    started.current = Date.now();
    setSeconds(0);
    setRecording(true);
    rec.start(1000);
  }

  async function submitTyped(e: FormEvent) {
    e.preventDefault();
    if (!typed.trim()) return;
    await run(async () => received(await api.post<VoiceNote>('/voice/notes/text', { purpose, transcript: typed.trim() })));
  }

  async function reanalyse() {
    if (!note || !transcript.trim()) return;
    await run(async () => received(await api.patch<VoiceNote>(`/voice/notes/${note.id}`, { transcript: transcript.trim() })));
  }

  async function replay() {
    if (!note) return;
    await run(async () => {
      const { url } = await api.get<{ url: string }>(`/voice/notes/${note.id}/audio`);
      await new Audio(url).play();
    });
  }

  async function discard() {
    if (!note) return;
    await run(async () => {
      await api.del(`/voice/notes/${note.id}`);
      setNote(null);
      setTranscript('');
      setTyped('');
      setInfo(v.discarded);
    });
  }

  const ex = note?.extraction ?? null;
  const cityId = (f: VoiceField<string> | null | undefined) => (f ? (cities?.find((c) => c.slug === f.value)?.id ?? '') : '');
  const flag = (f: VoiceField<unknown> | null | undefined) =>
    f?.confidence === 'low' ? (
      <small className="warn" role="note">
        ⚠ {v.check}
      </small>
    ) : null;
  const citySelect = (name: string, label: string, f: VoiceField<string> | null | undefined) => (
    <label className={f?.confidence === 'low' ? 'needs-check' : undefined}>
      {label} {flag(f)}
      <select name={name} required defaultValue={String(cityId(f))}>
        <option value="">{t.requests.chooseCity}</option>
        {cities?.map((c) => (
          <option key={c.id} value={c.id}>
            {cityLabel(c, locale)}
          </option>
        ))}
      </select>
    </label>
  );

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!note) return;
    const f = new FormData(e.currentTarget);
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : null);
    await run(async () => {
      if (purpose === 'REQUEST') {
        const category = String(f.get('category') || '');
        // A move is measured by its volume, asked in the form that follows.
        const weightKg = num('weightKg') ?? (category === 'MOVING' ? movingWeightKg(MOVING_SIZE_M3.FEW) : null);
        const draft = {
          pickupCityId: num('pickupCityId'),
          dropoffCityId: num('dropoffCityId'),
          pickupDate: String(f.get('pickupDate') || '') || null,
          preferredVehicleCategory: String(f.get('vehicleCategory') || '') || null,
          items:
            weightKg && category
              ? [{ category, description: String(f.get('description') || t.cargoCategories[category as keyof Dictionary['cargoCategories']]), quantity: 1, quantityUnit: 'OTHER', weightKg, requiresRefrigeration: (COLD_CARGO_CATEGORIES as readonly string[]).includes(category) }]
              : [],
        };
        const r = await api.post<{ id: string }>(`/voice/notes/${note.id}/confirm-request`, { confirmed: true, draft });
        router.push(`/${locale}/requests/${r.id}/edit`);
      } else {
        await api.post(`/voice/notes/${note.id}/confirm-trip`, {
          confirmed: true,
          trip: {
            vehicleId: String(f.get('vehicleId')),
            originCityId: num('originCityId'),
            destinationCityId: num('destinationCityId'),
            departureDate: String(f.get('departureDate')),
            capacityKg: num('capacityKg'),
            isReturn: f.get('isReturn') === 'on',
          },
        });
        setNote(null);
        setTyped('');
        setInfo(v.tripCreated);
        onDone?.();
      }
    });
  }

  const verified = (vehicles?.items ?? []).filter((x) => x.status === 'VERIFIED');

  return (
    <section className="card stack voice">
      <h2>{purpose === 'REQUEST' ? v.requestTitle : v.tripTitle}</h2>
      <p className="muted">{purpose === 'REQUEST' ? v.requestIntro : v.tripIntro}</p>

      {!note && (
        <>
          <p className="muted">
            <small>{v.example}</small>
          </p>
          {canRecord ? (
            <div className="stack">
              <label className="choice">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={recording} />
                {v.consent.replace('{h}', String(config?.audioRetentionHours ?? 24))}
              </label>
              {recording ? (
                <div className="row-actions">
                  <span className="recording" aria-live="polite">
                    🔴 {v.recording.replace('{s}', String(seconds)).replace('{max}', String(maxSeconds))}
                  </span>
                  <button className="button primary" type="button" onClick={() => recorder.current?.stop()}>
                    ⏹ {v.stop}
                  </button>
                </div>
              ) : (
                <button className="button primary" type="button" onClick={startRecording} disabled={!consent || busy}>
                  🎤 {v.record}
                </button>
              )}
            </div>
          ) : (
            <p className="muted">{v.noMic}</p>
          )}
          <form className="form" onSubmit={submitTyped}>
            <label>
              {v.or}
              <textarea value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={2000} placeholder={v.typePlaceholder} rows={3} />
            </label>
            <button className="button" type="submit" disabled={busy || !typed.trim() || recording}>
              {busy ? t.form.working : v.analyse}
            </button>
          </form>
        </>
      )}

      {info && <p className="muted" role="status">{info}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {note && (
        <>
          <div className="form">
            <label>
              {v.transcript}
              <textarea value={transcript} onChange={(e) => setTranscript(e.target.value)} maxLength={2000} rows={3} />
            </label>
            <div className="row-actions">
              <button className="button small" type="button" onClick={reanalyse} disabled={busy || !transcript.trim()}>
                {v.reanalyse}
              </button>
              {note.hasAudio && (
                <button className="button small" type="button" onClick={replay} disabled={busy}>
                  ▶ {v.replay}
                </button>
              )}
            </div>
            {note.audioDeleteBy && (
              <small className="muted">{v.audioDeleteBy.replace('{date}', new Date(note.audioDeleteBy).toLocaleString(locale === 'ar' ? 'ar-MA' : 'fr-FR'))}</small>
            )}
          </div>

          {ex && ex.unclear.length > 0 && (
            <ul className="warnings">
              {ex.unclear.map((u) => (
                <li key={u}>⚠ {v.unclear[u as keyof Dictionary['voice']['unclear']] ?? u}</li>
              ))}
            </ul>
          )}

          <form key={formKey} className="form" onSubmit={confirm}>
            <h3>{v.summary}</h3>
            {purpose === 'REQUEST' ? (
              <>
                {citySelect('pickupCityId', `${t.requests.pickup} · ${t.requests.city}`, ex?.pickupCity)}
                {citySelect('dropoffCityId', `${t.requests.dropoff} · ${t.requests.city}`, ex?.dropoffCity)}
                <div className="grid3">
                  <label className={ex?.date?.confidence === 'low' ? 'needs-check' : undefined}>
                    {t.requests.date} {flag(ex?.date)}
                    <input type="date" name="pickupDate" min={moroccoToday()} defaultValue={ex?.date?.value ?? ''} />
                  </label>
                  <label className={ex?.weightKg?.confidence === 'low' ? 'needs-check' : undefined}>
                    {v.weight} {flag(ex?.weightKg)}
                    <input type="number" name="weightKg" min={1} inputMode="numeric" defaultValue={ex?.weightKg?.value ?? ''} />
                  </label>
                </div>
                <label>
                  {v.cargo}
                  <select name="category" defaultValue={ex?.cargoCategories.length === 1 ? ex.cargoCategories[0] : ''}>
                    <option value="">—</option>
                    {CARGO_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t.cargoCategories[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {v.description} <small>{t.common.optional}</small>
                  <input name="description" maxLength={300} minLength={2} />
                </label>
                <label>
                  {v.vehicleKind}
                  <select name="vehicleCategory" defaultValue={ex?.vehicleCategory?.value ?? ''}>
                    <option value="">{v.anyVehicle}</option>
                    {VEHICLE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t.categories[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted">
                  <small>{v.confirmRequestHint}</small>
                </p>
              </>
            ) : (
              <>
                <label>
                  {t.trips.vehicle}
                  <select name="vehicleId" required>
                    {verified.map((x) => (
                      <option key={x.id} value={x.id}>
                        {t.categories[x.category]} · {x.plateNumber} · {x.maxWeightKg} {t.requests.kg}
                      </option>
                    ))}
                  </select>
                </label>
                {vehicles && verified.length === 0 && <p className="muted">{t.trips.noVehicle}</p>}
                {citySelect('originCityId', t.trips.origin, ex?.pickupCity)}
                {citySelect('destinationCityId', t.trips.destination, ex?.dropoffCity)}
                <label className="choice">
                  <input type="checkbox" name="isReturn" defaultChecked={ex?.isReturn ?? false} />
                  {t.trips.isReturn}
                </label>
                <div className="grid3">
                  <label className={ex?.date?.confidence === 'low' ? 'needs-check' : undefined}>
                    {t.trips.date} {flag(ex?.date)}
                    <input type="date" name="departureDate" min={moroccoToday()} required defaultValue={ex?.date?.value ?? ''} />
                  </label>
                  <label className={ex?.weightKg?.confidence === 'low' ? 'needs-check' : undefined}>
                    {t.trips.capacity} {flag(ex?.weightKg)}
                    <input type="number" name="capacityKg" min={1} inputMode="numeric" required defaultValue={ex?.weightKg?.value ?? ''} />
                  </label>
                </div>
                <p className="muted">
                  <small>{v.confirmTripHint}</small>
                </p>
              </>
            )}
            <div className="row-actions">
              <button className="button primary" type="submit" disabled={busy || (purpose === 'TRIP' && verified.length === 0)}>
                {busy ? t.form.working : purpose === 'REQUEST' ? v.confirmRequest : v.confirmTrip}
              </button>
              <button className="button danger" type="button" onClick={discard} disabled={busy}>
                {v.discard}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
