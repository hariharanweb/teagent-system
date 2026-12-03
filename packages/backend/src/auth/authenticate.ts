import { verifyJwt } from './jwt.js';
import type { LambdaAuthorizerContext } from '../lib/authContext.js';

/** Verifies a `Bearer <jwt>` header; returns the caller's context, or undefined if it isn't valid. */
export async function authenticate(
  authorizationHeader: string | undefined,
): Promise<LambdaAuthorizerContext | undefined> {
  if (!authorizationHeader?.startsWith('Bearer ')) return undefined;
  try {
    const claims = await verifyJwt(authorizationHeader.slice('Bearer '.length));
    return { profileId: claims.sub, familyId: claims.familyId, role: claims.role };
  } catch {
    return undefined;
  }
}
