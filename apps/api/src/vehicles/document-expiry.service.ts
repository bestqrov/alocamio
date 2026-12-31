import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DOCUMENT_REMINDER_DAYS, moroccoToday } from '@alocamio/shared';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.module';

const SWEEP_EVERY_MS = 60 * 60_000;
const FIRST_SWEEP_MS = 60_000;
const BATCH = 500;

interface DueRow {
  id: string;
  type: string;
  expires_on: string;
  expired: boolean;
  user_id: string | null;
  company_id: string | null;
  vehicle_id: string | null;
  plate_number: string | null;
}

/**
 * Reminds carriers and companies that a document ends within 30 days, then once more when it has ended. Only a reminder:
 * nothing is suspended, as long as a lawyer has not confirmed what the law asks for. A document already replaced by a
 * newer one of the same type is left alone.
 */
@Injectable()
export class DocumentExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(DocumentExpiryService.name);
  private timers: NodeJS.Timeout[] = [];
  private running: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    const run = () => {
      this.running = this.sweep().catch((e: Error) => this.log.warn(`document reminders failed: ${e.message}`));
    };
    this.timers = [setTimeout(run, FIRST_SWEEP_MS), setInterval(run, SWEEP_EVERY_MS)];
    for (const t of this.timers) t.unref();
  }

  async onModuleDestroy(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    await this.running;
  }

  /** Returns how many reminders were sent. */
  async sweep(today = moroccoToday()): Promise<number> {
    const due = (d: Prisma.Sql) => Prisma.sql`
      ${d}.expires_on <= ${today}::date + ${DOCUMENT_REMINDER_DAYS}::int AND ${d}.status <> 'REJECTED'
      AND ${d}.expiry_notice < CASE WHEN ${d}.expires_on < ${today}::date THEN 2 ELSE 1 END`;
    const d = Prisma.raw('d');
    const vehicleDocs = await this.prisma.$queryRaw<DueRow[]>`
      SELECT d.id, d.type::text AS type, d.expires_on::text AS expires_on, d.expires_on < ${today}::date AS expired,
             v.owner_user_id AS user_id, v.company_id, v.id AS vehicle_id, v.plate_number
      FROM vehicle_documents d JOIN vehicles v ON v.id = d.vehicle_id
      WHERE ${due(d)} AND v.status <> 'INACTIVE'
        AND (d.type = 'OTHER' OR NOT EXISTS (
          SELECT 1 FROM vehicle_documents n WHERE n.vehicle_id = d.vehicle_id AND n.type = d.type AND n.status <> 'REJECTED' AND n.created_at > d.created_at))
      ORDER BY d.expires_on LIMIT ${BATCH}`;
    const accountDocs = await this.prisma.$queryRaw<DueRow[]>`
      SELECT d.id, d.type::text AS type, d.expires_on::text AS expires_on, d.expires_on < ${today}::date AS expired,
             d.user_id, d.company_id, NULL AS vehicle_id, NULL AS plate_number
      FROM account_documents d
      WHERE ${due(d)}
        AND (d.type = 'OTHER' OR NOT EXISTS (
          SELECT 1 FROM account_documents n WHERE n.user_id IS NOT DISTINCT FROM d.user_id AND n.company_id IS NOT DISTINCT FROM d.company_id
            AND n.type = d.type AND n.status <> 'REJECTED' AND n.created_at > d.created_at))
      ORDER BY d.expires_on LIMIT ${BATCH}`;
    let sent = 0;
    for (const [table, rows] of [['vehicle_documents', vehicleDocs], ['account_documents', accountDocs]] as const) {
      for (const row of rows) {
        // One failing document must not hold back the others.
        sent += await this.remind(table, row).catch((e: Error) => (this.log.warn(`reminder failed for ${row.id}: ${e.message}`), 0));
      }
    }
    return sent;
  }

  private remind(table: 'vehicle_documents' | 'account_documents', r: DueRow): Promise<number> {
    const level = r.expired ? 2 : 1;
    return this.prisma.$transaction(async (tx) => {
      // Claimed and written together: two servers never remind twice.
      const claimed = await tx.$executeRaw`UPDATE ${Prisma.raw(table)} SET expiry_notice = ${level} WHERE id = ${r.id}::uuid AND expiry_notice < ${level}`;
      if (claimed !== 1) return 0;
      const people = await this.notifications.partyUsers(tx, { carrierUserId: r.user_id, companyId: r.company_id });
      const about: Record<string, string | null> = r.vehicle_id ? { vehicleId: r.vehicle_id, plateNumber: r.plate_number } : r.company_id ? { companyId: r.company_id } : {};
      await this.notifications.notify(tx, people, r.expired ? 'document.expired' : 'document.expiring', { documentType: r.type, expiresOn: r.expires_on, ...about });
      return 1;
    });
  }
}
