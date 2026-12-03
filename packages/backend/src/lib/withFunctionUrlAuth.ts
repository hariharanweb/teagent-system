import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticate } from '../auth/authenticate.js';
import type { AuthenticatedEvent } from './authContext.js';
import { UnauthorizedError } from './errors.js';
import { withErrorHandling } from './handlerWrapper.js';

/**
 * Lambda Function URLs have no API Gateway authorizer, so the long-running endpoints verify the
 * bearer JWT themselves and hand the handler the same `requestContext.authorizer.lambda` shape it
 * gets behind API Gateway — `getAuthContext()` works unchanged. Always verifies, never trusts an
 * existing context. Use `functionUrlHandler` below rather than this directly.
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

/**
 * The full wrapper for a Function URL endpoint: JWT check, error → response, and no CORS headers
 * of our own. Lambda *adds* the Function URL's CORS headers to whatever the function returns
 * (it doesn't replace them), and browsers reject a response with two Access-Control-Allow-Origin
 * headers. API Gateway (the old routes) and localServer set their own CORS headers anyway.
 */
export function functionUrlHandler(
  fn: (event: AuthenticatedEvent) => Promise<APIGatewayProxyStructuredResultV2>,
): (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2> {
  const handler = withErrorHandling(withFunctionUrlAuth(fn));
  return async (event) => {
    const result = await handler(event);
    const headers = Object.fromEntries(
      Object.entries(result.headers ?? {}).filter(([name]) => !/^access-control-/i.test(name)),
    );
    return { ...result, headers };
  };
}
