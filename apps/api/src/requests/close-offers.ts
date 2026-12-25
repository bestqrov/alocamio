import type { Prisma } from '../generated/prisma/client';

/** Closes a request's pending offers (e.g. on cancellation), writing one CLOSED event per offer. Returns how many. */
export async function closePendingOffers(tx: Prisma.TransactionClient, requestId: string, actorId: string, reason: string): Promise<number> {
  const pending = await tx.offer.findMany({ where: { requestId, status: 'PENDING' }, select: { id: true, priceCentimes: true } });
  if (!pending.length) return 0;
  await tx.offer.updateMany({ where: { id: { in: pending.map((o) => o.id) } }, data: { status: 'CLOSED' } });
  await tx.offerEvent.createMany({ data: pending.map((o) => ({ offerId: o.id, type: 'CLOSED' as const, actorId, priceCentimes: o.priceCentimes, data: { reason } })) });
  return pending.length;
}
