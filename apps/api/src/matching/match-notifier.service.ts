import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MAX_AREA_ALERTS_PER_DAY, OPEN_REQUEST_STATUSES, moroccoToday } from '@alocamio/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.module';
import { FULL_INCLUDE, RequestsService } from '../requests/requests.service';
import { WorkAreasService } from '../offers/work-areas.service';
import type { Party } from '../offers/parties.service';
import { MatchingService } from './matching.service';

const SWEEP_EVERY_MS = 60_000;

/**
 * Tells carriers about a new request that fits one of their trips or free vehicles, or that starts where they work: once
 * per person and request, right after it is published. Work-area alerts stop at a daily number per person. The minute sweep catches what a restart or an error left behind.
 */
@Injectable()
export class MatchNotifier implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(MatchNotifier.name);
  private readonly running = new Set<Promise<unknown>>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: RequestsService,
    private readonly matching: MatchingService,
    private readonly areas: WorkAreasService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.requests.onPublished = (id) => this.inBackground(this.notifyFor(id));
    this.timer = setInterval(() => this.inBackground(this.sweep()), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.requests.onPublished = null;
    if (this.timer) clearInterval(this.timer);
    await this.idle();
  }

  /** Resolves once the work already started is done. */
  async idle(): Promise<void> {
    await Promise.all(this.running);
  }

  /** The customer's publication never waits for this, nor fails because of it. */
  private inBackground(work: Promise<unknown>): void {
    const p = work.catch((e: Error) => this.log.warn(`match notification failed: ${e.message}`)).finally(() => this.running.delete(p));
    this.running.add(p);
  }

  async sweep(): Promise<void> {
    const waiting = await this.prisma.transportRequest.findMany({
      where: { publishedAt: { not: null }, matchNotifiedAt: null, status: { in: [...OPEN_REQUEST_STATUSES] } },
      select: { id: true },
      orderBy: { publishedAt: 'asc' },
      take: 50,
    });
    // One failing request must not hold back the others.
    for (const { id } of waiting) await this.notifyFor(id).catch((e: Error) => this.log.warn(`match notification failed for ${id}: ${e.message}`));
  }

  /** Returns how many people were told; 0 when it was already done. */
  async notifyFor(requestId: string): Promise<number> {
    const r = await this.prisma.transportRequest.findUnique({ where: { id: requestId }, include: FULL_INCLUDE });
    if (!r || r.matchNotifiedAt) return 0;
    const parties = await this.matching.partiesFor(r);
    const around = this.requests.isOpenAndCurrent(r, moroccoToday()) ? await this.areas.partiesFor(r) : [];
    return this.prisma.$transaction(async (tx) => {
      // Claimed and written together: two servers never notify twice, and a failure leaves it for the sweep.
      const claimed = await tx.$executeRaw`UPDATE transport_requests SET match_notified_at = now() WHERE id = ${requestId}::uuid AND match_notified_at IS NULL`;
      if (claimed !== 1) return 0;
      const users = async (list: Party[]) => {
        const ids = new Set<string>();
        for (const party of list) for (const id of await this.notifications.partyUsers(tx, party)) ids.add(id);
        ids.delete(r.customerId);
        return ids;
      };
      const people = await users(parties);
      const nearby = [...(await users(around))].filter((id) => !people.has(id));
      const today = await tx.notification.groupBy({ by: ['userId'], where: { userId: { in: nearby }, type: 'cargo.nearby', createdAt: { gte: new Date(Date.now() - 86_400_000) } }, _count: true });
      const full = new Set(today.filter((x) => x._count >= MAX_AREA_ALERTS_PER_DAY).map((x) => x.userId));
      const told = nearby.filter((id) => !full.has(id));
      const { pickupCity: a, dropoffCity: b } = r;
      const data = { requestId, fromAr: a?.nameAr ?? null, fromFr: a?.nameFr ?? null, toAr: b?.nameAr ?? null, toFr: b?.nameFr ?? null };
      await this.notifications.notify(tx, [...people], 'cargo.match', data);
      await this.notifications.notify(tx, told, 'cargo.nearby', data);
      return people.size + told.length;
    });
  }
}
