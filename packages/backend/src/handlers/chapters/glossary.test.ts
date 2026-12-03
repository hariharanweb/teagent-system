import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedEvent } from '../../lib/authContext.js';

const textInvokeMock = vi.fn();
const usageMock = vi.fn();

vi.mock('../../llm/openaiClients.js', () => ({ getTextModel: async () => ({ invoke: textInvokeMock }) }));
vi.mock('../../db/profilesRepo.js', () => ({ incrementAndCheckDailyUsage: usageMock }));

const { handler } = await import('./glossary.js');

const line = { kan: 'ಬಾಲು ವಠಾರದಲ್ಲಿ ವಾಸ ಮಾಡುತ್ತಿದ್ದರು.', meaning: 'Balu lived in a compound.', wordByWordMeaning: 'Balu compound-in lived' };
const entry = { word: 'ವಠಾರ', language: 'kan', meaning: 'a shared housing compound', synonyms: [] };

function event(body: unknown): AuthenticatedEvent {
  return {
    body: JSON.stringify(body),
    requestContext: { authorizer: { lambda: { profileId: 'p1', familyId: 'f1', role: 'kid' } } },
  } as unknown as AuthenticatedEvent;
}

describe('glossary handler', () => {
  beforeEach(() => {
    textInvokeMock.mockReset();
    usageMock.mockReset().mockResolvedValue({ count: 1, withinCap: true });
  });

  it("returns the page's glossary and counts one glossary use", async () => {
    textInvokeMock.mockResolvedValue({ content: '```json\n' + JSON.stringify([entry]) + '\n```' });

    const res = await handler(event({ language: 'kan', translation: [line] }));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body as string)).toEqual({ glossary: [entry] });
    expect(usageMock).toHaveBeenCalledWith('p1', 'glossary', expect.any(Number));
  });

  it('rejects an empty page without spending usage', async () => {
    const res = await handler(event({ language: 'kan', translation: [] }));

    expect(res.statusCode).toBe(422);
    expect(usageMock).not.toHaveBeenCalled();
  });

  it('returns 429 once the daily cap is reached, without calling the model', async () => {
    usageMock.mockResolvedValue({ count: 21, withinCap: false });

    const res = await handler(event({ language: 'kan', translation: [line] }));

    expect(res.statusCode).toBe(429);
    expect(textInvokeMock).not.toHaveBeenCalled();
  });

  it('fails (so the client can retry) rather than returning an empty glossary on unparseable output', async () => {
    textInvokeMock.mockResolvedValue({ content: 'not json' });

    const res = await handler(event({ language: 'kan', translation: [line] }));

    expect(res.statusCode).toBe(500);
  });
});
