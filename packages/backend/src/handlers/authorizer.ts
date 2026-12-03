import type { APIGatewaySimpleAuthorizerWithContextResult, APIGatewayRequestAuthorizerEventV2 } from 'aws-lambda';
import { authenticate } from '../auth/authenticate.js';
import type { LambdaAuthorizerContext } from '../lib/authContext.js';

type AuthorizerResult = APIGatewaySimpleAuthorizerWithContextResult<LambdaAuthorizerContext>;

const DENY: AuthorizerResult = { isAuthorized: false, context: {} as LambdaAuthorizerContext };

export async function handler(
  event: APIGatewayRequestAuthorizerEventV2,
): Promise<AuthorizerResult> {
  const context = await authenticate(event.headers?.authorization ?? event.headers?.Authorization);
  return context ? { isAuthorized: true, context } : DENY;
}
