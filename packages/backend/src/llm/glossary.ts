import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { glossarySchema, type AnyTranslationLine, type GlossaryEntry, type LanguageCode } from '@teagent/shared';
import { getTextModel } from './openaiClients.js';
import { extractJson } from './parseJson.js';
import { buildGlossarySystemPrompt, buildGlossaryUserPrompt } from './prompts/glossary.prompt.js';
import { logLlmUsage } from './usageLog.js';

/**
 * Picks the tricky words out of one page's translation. Runs on demand (Glossary tab), not during
 * extraction. Throws on unparseable output so the client shows a retry rather than caching an
 * empty glossary as if the page had no hard words.
 */
export async function generateGlossary(language: LanguageCode, translation: AnyTranslationLine[]): Promise<GlossaryEntry[]> {
  const model = await getTextModel();
  const response = await model.invoke([
    new SystemMessage(buildGlossarySystemPrompt(language)),
    new HumanMessage(buildGlossaryUserPrompt(translation)),
  ]);
  logLlmUsage('glossary', 1, response);
  const rawText = typeof response.content === 'string' ? response.content : JSON.stringify(response.content);
  return glossarySchema.parse(extractJson(rawText));
}
