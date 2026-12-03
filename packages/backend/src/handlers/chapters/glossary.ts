import { MAX_TRANSLATION_LINES_PER_PAGE, glossaryRequestSchema, type GlossaryResponse } from '@teagent/shared';
import { generateGlossary } from '../../llm/glossary.js';
import { RateLimitedError, ValidationError } from '../../lib/errors.js';
import { okResponse } from '../../lib/httpResponse.js';
import { withErrorHandling } from '../../lib/handlerWrapper.js';
import { getAuthContext, type AuthenticatedEvent } from '../../lib/authContext.js';
import { incrementAndCheckDailyUsage } from '../../db/profilesRepo.js';

const DAILY_GLOSSARY_CAP = Number(process.env.DAILY_GLOSSARY_CAP ?? 20);

/** One page's translation → its glossary. Called when the Glossary tab opens, once per page. */
async function glossaryHandler(event: AuthenticatedEvent) {
  const { profileId } = getAuthContext(event);
  const parsed = glossaryRequestSchema.safeParse(JSON.parse(event.body ?? '{}'));
  if (!parsed.success || parsed.data.translation.length > MAX_TRANSLATION_LINES_PER_PAGE) {
    throw new ValidationError(`language and 1–${MAX_TRANSLATION_LINES_PER_PAGE} translation lines are required`);
  }

  const usage = await incrementAndCheckDailyUsage(profileId, 'glossary', DAILY_GLOSSARY_CAP);
  if (!usage.withinCap) throw new RateLimitedError();

  const glossary = await generateGlossary(parsed.data.language, parsed.data.translation);
  const response: GlossaryResponse = { glossary };
  return okResponse(response);
}

export const handler = withErrorHandling(glossaryHandler);
