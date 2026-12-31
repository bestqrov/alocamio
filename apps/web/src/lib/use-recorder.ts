'use client';

import { useEffect, useRef, useState } from 'react';

const MIME_PREFERENCE = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
const extFor = (mime: string) => (mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm');

export interface Recording {
  blob: Blob;
  filename: string;
  durationSec: number;
}

/** Microphone recording. `onDone` gets the sound when it is stopped, by hand or at the maximum length. */
export function useRecorder(maxSeconds: number, onDone: (r: Recording) => void) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const cancelled = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  // Known only in the browser; starts false so server and client render the same HTML.
  const [canRecord, setCanRecord] = useState(false);
  useEffect(() => setCanRecord(!!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'), []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const s = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(s);
      if (s >= maxSeconds && recorder.current?.state === 'recording') recorder.current.stop();
    }, 250);
    return () => clearInterval(id);
  }, [recording, maxSeconds]);

  // Leaving mid-recording stops the microphone and sends nothing.
  useEffect(
    () => () => {
      cancelled.current = true;
      recorder.current?.stream.getTracks().forEach((tr) => tr.stop());
    },
    [],
  );

  /** False when the microphone was refused. */
  async function start(): Promise<boolean> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return false;
    }
    const mimeType = MIME_PREFERENCE.find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop());
      if (cancelled.current) return;
      setRecording(false);
      const type = rec.mimeType || 'audio/webm';
      done.current({
        blob: new Blob(chunks, { type }),
        filename: `voice.${extFor(type)}`,
        durationSec: Math.max(1, Math.min(maxSeconds, Math.round((Date.now() - started.current) / 1000))),
      });
    };
    cancelled.current = false;
    recorder.current = rec;
    started.current = Date.now();
    setSeconds(0);
    setRecording(true);
    rec.start(1000);
    return true;
  }

  const stop = () => recorder.current?.state === 'recording' && recorder.current.stop();
  function cancel() {
    cancelled.current = true;
    stop();
    setRecording(false);
  }

  return { canRecord, recording, seconds, start, stop, cancel };
}
