import type { GlossaryRequest, GlossaryResponse } from '@teagent/shared';
import { apiRequest } from './client';

/** One page's glossary, generated when the Glossary tab is first opened. */
export function fetchGlossary(request: GlossaryRequest): Promise<GlossaryResponse> {
  return apiRequest<GlossaryResponse>('/chapters/glossary', { method: 'POST', body: request });
}
