import { z } from 'zod';
import { LANGUAGE_CODES } from './languages.js';
import { anyTranslationLineSchema } from './translationLine.schema.js';

export const glossaryEntrySchema = z.object({
  word: z.string().min(1),
  language: z.enum(LANGUAGE_CODES),
  meaning: z.string().min(1),
  synonyms: z.array(z.string().min(1)).default([]),
});

export const glossarySchema = z.array(glossaryEntrySchema);

export type GlossaryEntry = z.infer<typeof glossaryEntrySchema>;

/** One page's translation lines in; that page's glossary out. Requested when the Glossary tab opens. */
export const glossaryRequestSchema = z.object({
  language: z.enum(LANGUAGE_CODES),
  translation: z.array(anyTranslationLineSchema).min(1),
});
export type GlossaryRequest = z.infer<typeof glossaryRequestSchema>;

export const glossaryResponseSchema = z.object({
  glossary: glossarySchema,
});
export type GlossaryResponse = z.infer<typeof glossaryResponseSchema>;
