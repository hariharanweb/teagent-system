import { describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

vi.mock('../auth/ssm.js', () => ({ getJwtSigningSecret: async () => 'test-secret-at-least-32-bytes-long!!' }));

const { signJwt } = await import('../auth/jwt.js');
const { withErrorHandling } = await import('./handlerWrapper.js');
const { withFunctionUrlAuth } = await import('./withFunctionUrlAuth.js');
const { getAuthContext } = await import('./authContext.js');
const { okResponse } = await import('./httpResponse.js');

const handler = withErrorHandling(withFunctionUrlAuth(async (event) => okResponse(getAuthContext(event))));

function event(headers: Record<string, string>, requestContext: unknown = {}): APIGatewayProxyEventV2 {
  return { headers, body: '{}', requestContext } as unknown as APIGatewayProxyEventV2;
}

describe('withFunctionUrlAuth', () => {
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
});
