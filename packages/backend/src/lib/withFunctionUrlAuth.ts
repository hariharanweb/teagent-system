import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticate } from '../auth/authenticate.js';
import type { AuthenticatedEvent } from './authContext.js';
import { UnauthorizedError } from './errors.js';

/**
 * Lambda Function URLs have no API Gateway authorizer, so the long-running endpoints verify the
 * bearer JWT themselves and hand the handler the same `requestContext.authorizer.lambda` shape it
 * gets behind API Gateway — `getAuthContext()` works unchanged. Always verifies, never trusts an
 * existing context. Wrap inside `withErrorHandling` so the 401 becomes a response.
 */
export function withFunctionUrlAuth(
  fn: (event: AuthenticatedEvent) => Promise<APIGatewayProxyStructuredResultV2>,
): (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2> {
  return async (event) => {
    const context = await authenticate(event.headers?.authorization ?? event.headers?.Authorization);
    if (!context) throw new UnauthorizedError();
    return fn({
      ...event,
      requestContext: { ...event.requestContext, authorizer: { lambda: context } },
    } as AuthenticatedEvent);
  };
}
