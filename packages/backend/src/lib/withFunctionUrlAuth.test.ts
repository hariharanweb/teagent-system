import { describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

vi.mock('../auth/ssm.js', () => ({ getJwtSigningSecret: async () => 'test-secret-at-least-32-bytes-long!!' }));

const { signJwt } = await import('../auth/jwt.js');
const { functionUrlHandler } = await import('./withFunctionUrlAuth.js');
const { getAuthContext } = await import('./authContext.js');
const { okResponse } = await import('./httpResponse.js');

const handler = functionUrlHandler(async (event) => okResponse(getAuthContext(event)));

function event(headers: Record<string, string>, requestContext: unknown = {}): APIGatewayProxyEventV2 {
  return { headers, body: '{}', requestContext } as unknown as APIGatewayProxyEventV2;
}

describe('functionUrlHandler', () => {
  it('passes the verified token claims to the handler as the authorizer context', async () => {
    const token = await signJwt({ profileId: 'p1', familyId: 'f1', role: 'kid' });

    const res = await handler(event({ authorization: `Bearer ${token}` }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body as string)).toEqual({ profileId: 'p1', familyId: 'f1', role: 'kid' });
  });

  it('returns 401 without a bearer token', async () => {
    expect((await handler(event({}))).statusCode).toBe(401);
  });

  it('returns 401 for a token that fails verification', async () => {
    expect((await handler(event({ authorization: 'Bearer not-a-jwt' }))).statusCode).toBe(401);
  });

  it('ignores an authorizer context already on the event and still requires a token', async () => {
    const spoofed = { authorizer: { lambda: { profileId: 'p9', familyId: 'f9', role: 'parent' } } };

    expect((await handler(event({}, spoofed))).statusCode).toBe(401);
  });

  it('returns no CORS headers of its own, so the Function URL adds the only Access-Control-Allow-Origin', async () => {
    const token = await signJwt({ profileId: 'p1', familyId: 'f1', role: 'kid' });

    for (const res of [await handler(event({ authorization: `Bearer ${token}` })), await handler(event({}))]) {
      expect(Object.keys(res.headers ?? {}).filter((h) => /^access-control-/i.test(h))).toEqual([]);
      expect(res.headers?.['Content-Type']).toBe('application/json');
    }
  });
});
