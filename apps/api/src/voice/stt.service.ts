import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, Env } from '../config/env';

export interface Transcription {
  text: string;
  language: string | null;
}

/**
 * Pluggable speech-to-text. Disabled by default: the user then types or corrects the text, which is always possible.
 * The provider only turns audio into text. It never decides anything: extraction is deterministic and the user confirms.
 */
@Injectable()
export class SttService {
  private readonly log = new Logger(SttService.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  get provider(): string | null {
    return this.env.STT_PROVIDER === 'none' ? null : `${this.env.STT_PROVIDER}:${this.env.STT_MODEL}`;
  }

  /** Returns null when disabled or when the provider fails: callers fall back to manual text. */
  async transcribe(data: Buffer, mime: string, ext: string): Promise<Transcription | null> {
    if (this.env.STT_PROVIDER === 'none' || !this.env.STT_URL || !this.env.STT_API_KEY) return null;
    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(data)], { type: mime }), `voice.${ext}`);
      form.append('model', this.env.STT_MODEL);
      form.append('response_format', 'json');
      const res = await fetch(this.env.STT_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.env.STT_API_KEY}` },
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        this.log.warn(`STT provider returned ${res.status}`);
        return null;
      }
      const body = (await res.json()) as { text?: unknown; language?: unknown };
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
      if (!text) return null;
      return { text, language: typeof body.language === 'string' ? body.language.slice(0, 20) : null };
    } catch (e) {
      // Never log the audio or the transcript.
      this.log.warn(`STT request failed: ${(e as Error).name}`);
      return null;
    }
  }
}
