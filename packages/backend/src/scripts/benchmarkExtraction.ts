/**
 * Runs one page photo through transcribe → translate with whatever models the env selects, and
 * prints token usage, retries, and timing. Writes the full result to a JSON file to diff runs.
 *
 *   OPENAI_API_KEY=… npm run benchmark -w @teagent/backend -- <image.jpg> [kan|hin] [out.json]
 *   OPENAI_VISION_REASONING_EFFORT=low npm run benchmark …
 *   OPENAI_VISION_MODEL=… OPENAI_TRANSLATION_MODEL=… npm run benchmark …
 *
 * Pass a previous result .json instead of an image to reuse its transcript and only re-translate.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { isLanguageCode, type PageTranscript } from '@teagent/shared';
import { extractChapterGraph } from '../graphs/extractChapterGraph.js';
import { translateChapterGraph } from '../graphs/translateChapterGraph.js';
import type { LlmUsage } from '../llm/usageLog.js';

async function main() {
  const [imagePath, language = 'kan', outPath = 'benchmark-result.json'] = process.argv.slice(2);
  if (!imagePath || !isLanguageCode(language)) {
    throw new Error('usage: benchmark <image.jpg|png> [kan|hin] [out.json]');
  }

  const ext = extname(imagePath).toLowerCase();
  const config = {
    vision: process.env.OPENAI_VISION_MODEL ?? 'gpt-6.1-terra (default)',
    visionEffort: process.env.OPENAI_VISION_REASONING_EFFORT ?? 'medium (default)',
    translation: process.env.OPENAI_TRANSLATION_MODEL ?? 'gpt-4.1 (default)',
    translationEffort: process.env.OPENAI_TRANSLATION_REASONING_EFFORT ?? 'none (default)',
    text: process.env.OPENAI_TEXT_MODEL ?? 'gpt-4o-mini (default)',
  };

  let start = Date.now();
  const extracted =
    ext === '.json'
      ? {
          transcript: (JSON.parse(await readFile(imagePath, 'utf8')) as { extracted: PageTranscript }).extracted,
          extractionAttempts: 0,
          usage: [] as LlmUsage[],
          warnings: [] as string[],
        }
      : await extractChapterGraph.invoke({ imageS3Key: 'local', imageUrl: await toDataUrl(imagePath, ext), language });
  const transcribeMs = Date.now() - start;

  start = Date.now();
  const translated =
    extracted.transcript.length > 0
      ? await translateChapterGraph.invoke({ language, transcript: extracted.transcript })
      : undefined;
  const translateMs = Date.now() - start;

  const usage: LlmUsage[] = [...extracted.usage, ...(translated?.usage ?? [])];
  const summary = {
    config,
    transcribe: { ms: transcribeMs, attempts: extracted.extractionAttempts },
    translate: { ms: translateMs, attempts: translated?.translationAttempts ?? 0 },
    lines: translated?.translationLines.length ?? 0,
    warnings: [...extracted.warnings, ...(translated?.warnings ?? [])],
  };

  console.log('\n', JSON.stringify(summary, null, 2));
  console.table(usage);
  await writeFile(outPath, JSON.stringify({ summary, usage, extracted: extracted.transcript, translated }, null, 2));
  console.log(`Full result written to ${outPath}`);
}

async function toDataUrl(path: string, ext: string): Promise<string> {
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${(await readFile(path)).toString('base64')}`;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
