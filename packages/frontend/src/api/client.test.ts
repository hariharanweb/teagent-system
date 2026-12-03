import { describe, expect, it } from 'vitest';
import { resolveUrl } from './client';

const API = 'https://api.example.com';
const env = {
  VITE_EXTRACT_URL: 'https://extract.lambda-url.us-east-1.on.aws/',
  VITE_TRANSLATE_URL: 'https://translate.lambda-url.us-east-1.on.aws/',
  VITE_NARRATE_URL: 'https://narrate.lambda-url.us-east-1.on.aws/',
};

describe('resolveUrl', () => {
  it('sends the slow endpoints to their Function URLs', () => {
    expect(resolveUrl('/chapters/extract', env, API)).toBe(env.VITE_EXTRACT_URL);
    expect(resolveUrl('/chapters/translate', env, API)).toBe(env.VITE_TRANSLATE_URL);
    expect(resolveUrl('/chapters/narrate', env, API)).toBe(env.VITE_NARRATE_URL);
  });

  it('sends every other endpoint to the API base URL', () => {
    expect(resolveUrl('/chat/ask', env, API)).toBe(`${API}/chat/ask`);
    expect(resolveUrl('/chapters/lesson-plan', env, API)).toBe(`${API}/chapters/lesson-plan`);
  });

  it('falls back to the API base URL when no Function URL is configured (local dev)', () => {
    expect(resolveUrl('/chapters/extract', {}, API)).toBe(`${API}/chapters/extract`);
  });
});
