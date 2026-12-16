import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Turn } from './live.ts';
import { TranscriptLines } from './TranscriptLines.tsx';

const turns: Turn[] = [
  { id: 1, speaker: 'them', text: 'Thanks for joining.', startMs: 0, endMs: 1000 },
  { id: 2, speaker: 'me', text: 'Happy to be here.', startMs: 1200, endMs: 2000 },
  { id: 3, speaker: 'them', text: 'Tell me about yourself.', startMs: 2500, endMs: 4000 },
  { id: 4, speaker: 'me', text: 'I run large programs.', startMs: 4500, endMs: 7000 },
];

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('TranscriptLines', () => {
  it('keeps the whole call, then what is being said now', () => {
    const t = text(
      renderToStaticMarkup(
        <TranscriptLines turns={turns} pending={{ me: null, them: 'And why did you' }} />,
      ),
    );
    expect(t.startsWith('Them Thanks for joining.')).toBe(true);
    expect(t).toContain('You I run large programs.');
    expect(t.endsWith('Them And why did you')).toBe(true);
  });

  it('says where the transcript will appear before anyone speaks', () => {
    const html = renderToStaticMarkup(
      <TranscriptLines turns={[]} pending={{ me: null, them: null }} />,
    );
    expect(text(html)).toBe('Transcript appears here.');
  });
});
