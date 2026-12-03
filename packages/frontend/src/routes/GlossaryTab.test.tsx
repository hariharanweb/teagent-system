import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CHAPTER_FILE_FORMAT_VERSION, type ChapterFile } from '@teagent/shared';
import { useChapterStore } from '../state/chapterStore';
import { ApiError } from '../api/client';

const fetchGlossaryMock = vi.fn();
vi.mock('../api/glossaryApi', () => ({ fetchGlossary: (...args: unknown[]) => fetchGlossaryMock(...args) }));

const { GlossaryTab } = await import('./Glossary');

const line = (hin: string) => ({ hin, meaning: 'm', wordByWordMeaning: 'w' });
const chapter: ChapterFile = {
  formatVersion: CHAPTER_FILE_FORMAT_VERSION,
  language: 'hin',
  chapterTitle: 'Rivers',
  createdAt: new Date('2026-01-01').toISOString(),
  pages: [
    {
      pageId: '11111111-1111-1111-1111-111111111111',
      translation: [line('पुराना पन्ना')],
      glossary: [{ word: 'पन्ना', language: 'hin', meaning: 'page', synonyms: [] }],
      warnings: [],
      createdAt: new Date('2026-01-01').toISOString(),
    },
    {
      pageId: '22222222-2222-2222-2222-222222222222',
      translation: [line('नदी बहती है')],
      warnings: [],
      createdAt: new Date('2026-01-01').toISOString(),
    },
  ],
};

describe('GlossaryTab', () => {
  beforeEach(() => {
    fetchGlossaryMock.mockReset();
    useChapterStore.setState({ chapter: structuredClone(chapter), chatHistory: [] });
  });

  it('requests a glossary only for pages that lack one, then shows and saves every word', async () => {
    fetchGlossaryMock.mockResolvedValue({ glossary: [{ word: 'नदी', language: 'hin', meaning: 'river', synonyms: [] }] });

    render(<GlossaryTab />);

    expect(screen.getByText('Finding the tricky words…')).toBeInTheDocument();
    expect(await screen.findByText('नदी')).toBeInTheDocument();
    expect(screen.getByText('पन्ना')).toBeInTheDocument();
    expect(fetchGlossaryMock).toHaveBeenCalledTimes(1);
    expect(fetchGlossaryMock).toHaveBeenCalledWith({ language: 'hin', translation: [line('नदी बहती है')] });
    expect(useChapterStore.getState().chapter?.pages[1]?.glossary).toHaveLength(1);
  });

  it('does not request anything when every page already has its glossary', () => {
    const done = structuredClone(chapter);
    done.pages[1]!.glossary = [];
    useChapterStore.setState({ chapter: done });

    render(<GlossaryTab />);

    expect(screen.getByText('पन्ना')).toBeInTheDocument();
    expect(fetchGlossaryMock).not.toHaveBeenCalled();
  });

  it('shows the error with a Try again button that retries only the missing page', async () => {
    fetchGlossaryMock
      .mockRejectedValueOnce(new ApiError(429, 'Daily limit reached'))
      .mockResolvedValueOnce({ glossary: [{ word: 'नदी', language: 'hin', meaning: 'river', synonyms: [] }] });

    render(<GlossaryTab />);

    expect(await screen.findByText('Daily limit reached')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.getByText('नदी')).toBeInTheDocument());
    expect(fetchGlossaryMock).toHaveBeenCalledTimes(2);
  });
});
