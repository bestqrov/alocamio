import type { NextFunction, Request, Response } from 'express';
import { CSRF_COOKIE, csrfMiddleware } from './csrf.middleware';

function run(method: string, cookie?: string, header?: string) {
  const req = { method, cookies: cookie ? { [CSRF_COOKIE]: cookie } : {}, get: () => header } as unknown as Request;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
  const next = jest.fn() as NextFunction;
  csrfMiddleware(req, res, next);
  return { res, next };
}

describe('csrfMiddleware', () => {
  it('lets safe methods through without a token', () => {
    expect(run('GET').next).toHaveBeenCalled();
  });

  it('accepts a matching cookie and header', () => {
    expect(run('POST', 'abc123', 'abc123').next).toHaveBeenCalled();
  });

  it.each([
    ['no cookie', undefined, 'abc'],
    ['no header', 'abc', undefined],
    ['mismatch', 'abc', 'abd'],
    ['different length', 'abc', 'abcd'],
  ])('rejects state-changing requests with %s', (_label, cookie, header) => {
    const { res, next } = run('POST', cookie, header);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
