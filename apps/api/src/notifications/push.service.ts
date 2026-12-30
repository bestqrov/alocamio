import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import webpush from 'web-push';
import type { z } from 'zod';
import { isPushEndpoint, notificationPath, notificationText, type pushSubscribeSchema } from '@alocamio/shared';
import type { PushSubscription } from '../generated/prisma/client';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

const POLL_EVERY_MS = 10_000;
const BATCH = 100;
/** Older ones are not worth waking a phone for; they stay in the list. */
const MAX_AGE_MS = 3_600_000;
const MAX_DEVICES_PER_USER = 10;

interface Waiting {
  id: string;
  user_id: string;
  type: string;
  data: Record<string, unknown>;
}

/**
 * Phone notifications (Web Push). The notifications table is the queue: a rolled-back action never reaches a phone, and
 * the push service being slow or down never delays a user's action. Each one is tried once.
 */
@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PushService.name);
  private readonly vapid: { subject: string; publicKey: string; privateKey: string } | null;
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<unknown> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) env: Env,
  ) {
    this.vapid =
      env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? { subject: env.VAPID_SUBJECT ?? env.CORS_ORIGINS[0] ?? '', publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY } : null;
  }

  get enabled(): boolean {
    return this.vapid !== null;
  }

  config() {
    return { enabled: this.enabled, publicKey: this.vapid?.publicKey ?? null };
  }

  onModuleInit(): void {
    if (!this.enabled) return;
    this.timer = setInterval(() => {
      // One round at a time.
      this.current ??= this.flush()
        .catch((e: Error) => this.log.warn(`push round failed: ${e.message}`))
        .finally(() => (this.current = null));
    }, POLL_EVERY_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.current;
  }

  /** A device belongs to whoever is signed in on it now. */
  async subscribe(userId: string, d: z.output<typeof pushSubscribeSchema>): Promise<void> {
    const data = { userId, p256dh: d.keys.p256dh, auth: d.keys.auth, locale: d.locale };
    await this.prisma.pushSubscription.upsert({ where: { endpoint: d.endpoint }, create: { ...data, endpoint: d.endpoint }, update: data });
    const extra = await this.prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip: MAX_DEVICES_PER_USER, select: { id: true } });
    if (extra.length) await this.prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((s) => s.id) } } });
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  /** Sends what is waiting. Rows are claimed first, so several servers never send the same one. */
  async flush(): Promise<number> {
    const rows = await this.prisma.$queryRaw<Waiting[]>`
      UPDATE notifications SET pushed_at = now()
      WHERE id IN (
        SELECT id FROM notifications WHERE pushed_at IS NULL AND created_at > ${new Date(Date.now() - MAX_AGE_MS)}
        ORDER BY created_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
      )
      RETURNING id, user_id, type, data`;
    if (!rows.length) return 0;
    const devices = await this.prisma.pushSubscription.findMany({ where: { userId: { in: [...new Set(rows.map((r) => r.user_id))] }, user: { status: 'ACTIVE' } } });
    const jobs = rows.flatMap((n) => devices.filter((s) => s.userId === n.user_id).map((s) => ({ n, s })));
    let sent = 0;
    while (jobs.length) sent += (await Promise.all(jobs.splice(0, 10).map(({ n, s }) => this.send(s, n)))).filter(Boolean).length;
    return sent;
  }

  private async send(s: PushSubscription, n: Waiting): Promise<boolean> {
    if (!this.vapid || !isPushEndpoint(s.endpoint)) return false;
    const payload = JSON.stringify({ body: notificationText(s.locale, n.type, n.data), url: notificationPath(s.locale, n.data) ?? `/${s.locale}/notifications`, tag: n.id, locale: s.locale });
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails: this.vapid, TTL: 6 * 3600, urgency: 'high', timeout: 10_000 });
      return true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // The device withdrew its permission or the browser was removed.
      if (status === 404 || status === 410) await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
      else this.log.warn(`push refused (${status ?? (e as Error).message}) by ${new URL(s.endpoint).hostname}`);
      return false;
    }
  }
}
