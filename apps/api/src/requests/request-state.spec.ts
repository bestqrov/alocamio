import { ConflictException } from '@nestjs/common';
import { RequestStateService, TRANSITIONS, canTransition } from './request-state.service';

describe('request lifecycle', () => {
  it('follows spec §11 and has no way out of terminal states', () => {
    expect(canTransition('DRAFT', 'PUBLISHED', 'customer')).toBe(true);
    expect(canTransition('DRAFT', 'PUBLISHED', 'carrier')).toBe(false);
    expect(canTransition('DRAFT', 'BOOKED', 'customer')).toBe(false);
    expect(canTransition('IN_TRANSIT', 'CANCELLED', 'customer')).toBe(false);
    expect(canTransition('DELIVERED_PENDING_CONFIRMATION', 'COMPLETED', 'customer')).toBe(true);
    expect(canTransition('DELIVERED_PENDING_CONFIRMATION', 'COMPLETED', 'carrier')).toBe(false);
    expect(Object.keys(TRANSITIONS.COMPLETED)).toHaveLength(0);
    expect(Object.keys(TRANSITIONS.CANCELLED)).toHaveLength(0);
  });

  function fakeTx(status: string, updated = 1) {
    const events: unknown[] = [];
    return {
      events,
      tx: {
        transportRequest: {
          findUnique: jest.fn().mockResolvedValue({ status }),
          updateMany: jest.fn().mockResolvedValue({ count: updated }),
        },
        requestStatusEvent: { create: jest.fn(({ data }) => (events.push(data), Promise.resolve(data))) },
      },
    };
  }

  it('writes a status event with actor, old and new status and reason', async () => {
    const { tx, events } = fakeTx('PUBLISHED');
    await new RequestStateService().transition(tx as never, { requestId: 'r1', from: 'PUBLISHED', to: 'CANCELLED', actor: 'customer', actorId: 'u1', reason: 'plus besoin' });
    expect(tx.transportRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'r1', status: 'PUBLISHED' }, data: { status: 'CANCELLED' } });
    expect(events).toEqual([{ requestId: 'r1', fromStatus: 'PUBLISHED', toStatus: 'CANCELLED', actorId: 'u1', reason: 'plus besoin' }]);
  });

  it('refuses disallowed edges and loses races cleanly', async () => {
    const svc = new RequestStateService();
    const a = fakeTx('BOOKED');
    await expect(svc.transition(a.tx as never, { requestId: 'r', from: 'PUBLISHED', to: 'CANCELLED', actor: 'customer', actorId: 'u' })).rejects.toThrow('invalid_status_transition');
    const b = fakeTx('DRAFT', 0);
    await expect(svc.transition(b.tx as never, { requestId: 'r', from: 'DRAFT', to: 'PUBLISHED', actor: 'customer', actorId: 'u' })).rejects.toBeInstanceOf(ConflictException);
    expect(b.events).toHaveLength(0);
  });
});
