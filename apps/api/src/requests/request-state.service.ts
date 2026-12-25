import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma, RequestStatus } from '../generated/prisma/client';

/** Who is asking for a transition. Each edge lists who may take it. */
export type TransitionActor = 'customer' | 'carrier' | 'admin' | 'system';

/**
 * The request lifecycle of spec §11, in one place. Nothing else may write `transport_requests.status`.
 * Later phases use the remaining edges (offers → BOOKED → … → COMPLETED, disputes).
 */
export const TRANSITIONS: Readonly<Record<RequestStatus, Partial<Record<RequestStatus, readonly TransitionActor[]>>>> = {
  DRAFT: { PUBLISHED: ['customer'], CANCELLED: ['customer'] },
  PUBLISHED: { OFFERS_RECEIVED: ['system'], BOOKED: ['customer'], CANCELLED: ['customer', 'admin'] },
  OFFERS_RECEIVED: { NEGOTIATING: ['customer', 'carrier'], BOOKED: ['customer'], CANCELLED: ['customer', 'admin'] },
  NEGOTIATING: { BOOKED: ['customer'], CANCELLED: ['customer', 'admin'] },
  BOOKED: { PICKUP_PENDING: ['carrier', 'system'], CANCELLED: ['customer', 'carrier', 'admin'], DISPUTED: ['customer', 'carrier'] },
  PICKUP_PENDING: { IN_TRANSIT: ['carrier'], CANCELLED: ['customer', 'carrier', 'admin'], DISPUTED: ['customer', 'carrier'] },
  IN_TRANSIT: { DELIVERED_PENDING_CONFIRMATION: ['carrier'], DISPUTED: ['customer', 'carrier'] },
  DELIVERED_PENDING_CONFIRMATION: { COMPLETED: ['customer', 'system'], DISPUTED: ['customer', 'carrier'] },
  DISPUTED: { COMPLETED: ['admin'], CANCELLED: ['admin'] },
  COMPLETED: {},
  CANCELLED: {},
};

export function canTransition(from: RequestStatus, to: RequestStatus, actor: TransitionActor): boolean {
  return TRANSITIONS[from][to]?.includes(actor) ?? false;
}

export interface TransitionInput {
  requestId: string;
  from: RequestStatus | readonly RequestStatus[];
  to: RequestStatus;
  actor: TransitionActor;
  actorId: string | null;
  reason?: string | null;
  /** Extra columns written together with the status (e.g. publishedAt, cancelReason). */
  data?: Omit<Prisma.TransportRequestUncheckedUpdateManyInput, 'status'>;
}

@Injectable()
export class RequestStateService {
  /**
   * Moves a request from one of `from` to `to` inside the caller's transaction.
   * The UPDATE is conditional on the current status, so two concurrent transitions cannot both succeed:
   * the loser sees 0 rows and gets 409 `request_status_changed`.
   */
  async transition(tx: Prisma.TransactionClient, t: TransitionInput): Promise<RequestStatus> {
    const allowed = (Array.isArray(t.from) ? t.from : [t.from]) as RequestStatus[];
    const current = await tx.transportRequest.findUnique({ where: { id: t.requestId }, select: { status: true } });
    if (!current) throw new ConflictException('request_status_changed');
    if (!allowed.includes(current.status) || !canTransition(current.status, t.to, t.actor)) {
      throw new ConflictException('invalid_status_transition');
    }
    const { count } = await tx.transportRequest.updateMany({
      where: { id: t.requestId, status: current.status },
      data: { ...t.data, status: t.to },
    });
    if (count !== 1) throw new ConflictException('request_status_changed');
    await tx.requestStatusEvent.create({
      data: { requestId: t.requestId, fromStatus: current.status, toStatus: t.to, actorId: t.actorId, reason: t.reason ?? null },
    });
    return current.status;
  }
}
