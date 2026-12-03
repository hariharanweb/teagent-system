import { useEffect, useRef, useState } from 'react';
import { flattenChapterGlossary, pagesNeedingGlossary, type GlossaryEntry, type LanguageCode } from '@teagent/shared';
import { GlossaryCard } from '../components/GlossaryCard';
import { fetchGlossary } from '../api/glossaryApi';
import { ApiError } from '../api/client';
import { useChapterStore } from '../state/chapterStore';

interface Props {
  entries: GlossaryEntry[];
  language: LanguageCode;
}

function matchesQuery(entry: GlossaryEntry, query: string): boolean {
  if (query === '') return true;
  return (
    entry.word.includes(query) ||
    entry.meaning.toLowerCase().includes(query.toLowerCase()) ||
    entry.synonyms.some((s) => s.includes(query))
  );
}

export function Glossary({ entries, language }: Props) {
  const [query, setQuery] = useState('');
  const matchCount = entries.filter((e) => matchesQuery(e, query)).length;

  if (entries.length === 0) {
    return <p style={{ color: 'var(--color-text-muted)' }}>No tricky words found in this chapter yet!</p>;
  }

  return (
    <div>
      <input
        className="no-print"
        placeholder="Search words…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ width: '100%', marginBottom: '1rem' }}
      />
      {matchCount === 0 && (
        <p className="no-print" style={{ color: 'var(--color-text-muted)' }}>
          No words match “{query}”.
        </p>
      )}
      {/* Every entry stays mounted and non-matching ones are hidden with CSS rather than filtered
          out of the list, so Print emits the whole glossary even while a search is narrowing the
          screen down to a few words. */}
      {entries.map((entry) => (
        <div key={entry.word} className={matchesQuery(entry, query) ? undefined : 'screen-hidden'}>
          <GlossaryCard entry={entry} language={language} />
        </div>
      ))}
    </div>
  );
}

/**
 * The Glossary tab. Glossaries aren't made during extraction; the first time this tab opens, it
 * requests one per page that doesn't have one yet and stores it in the chapter, so it's saved
 * with the chapter file and never requested again for that page.
 */
export function GlossaryTab() {
  const chapter = useChapterStore((s) => s.chapter);
  const setPageGlossary = useChapterStore((s) => s.setPageGlossary);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const inFlight = useRef(false);

  const missing = chapter ? pagesNeedingGlossary(chapter) : [];
  const missingKey = missing.map((page) => page.pageId).join(',');

  useEffect(() => {
    if (!chapter || missing.length === 0 || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    void Promise.allSettled(
      missing.map((page) =>
        fetchGlossary({ language: chapter.language, translation: page.translation }).then((res) =>
          setPageGlossary(page.pageId, res.glossary),
        ),
      ),
    ).then((results) => {
      inFlight.current = false;
      const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failure) {
        setError(failure.reason instanceof ApiError ? failure.reason.message : 'Could not find the tricky words right now.');
      }
    });
    // Re-run only when the set of pages without a glossary changes, or on Retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey, retryCount]);

  if (!chapter) return null;

  if (error) {
    return (
      <div>
        <p style={{ color: 'var(--color-danger)' }}>{error}</p>
        <button type="button" className="button-primary no-print" onClick={() => setRetryCount((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (missing.length > 0) {
    return <p style={{ color: 'var(--color-text-muted)' }}>Finding the tricky words…</p>;
  }

  return <Glossary entries={flattenChapterGlossary(chapter)} language={chapter.language} />;
}
