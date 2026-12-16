import { describe, expect, it } from 'vitest';
import type { CoachHint, LiveCard } from '@jm/shared';
import { clock, initialLive, liveReducer, mainCard, talkShare, type Turn } from './live.ts';

const hint: CoachHint = {
  kind: 'question',
  question: 'Why us?',
  probing: 'Motivation',
  points: ['a'],
  story: null,
  watch: null,
  askBack: null,
};

const card = (
  id: number,
  h: Partial<CoachHint> = {},
  trigger: LiveCard['trigger'] = 'utterance',
): LiveCard => ({ id, atMs: id * 1000, trigger, hint: { ...hint, ...h } });
const note: Partial<CoachHint> = { kind: 'note', question: null, points: ['They use Sierra'] };

describe('liveReducer', () => {
  it('replaces a speaker’s partial line, then appends the final turn', () => {
    let s = liveReducer(initialLive, {
      type: 'transcript',
      speaker: 'them',
      text: 'So why',
      startMs: 0,
      final: false,
    });
    expect(s.pending.them).toBe('So why');
    s = liveReducer(s, {
      type: 'transcript',
      speaker: 'them',
      text: 'So why us?',
      startMs: 0,
      endMs: 1500,
      final: true,
      segmentId: 7,
    });
    expect(s.pending.them).toBeNull();
    expect(s.turns).toEqual([
      { id: 7, speaker: 'them', text: 'So why us?', startMs: 0, endMs: 1500 },
    ]);
  });

  it('streams a card, keeps every finished one, and drops an aborted or quiet one', () => {
    let s = liveReducer(initialLive, { type: 'hint', phase: 'done', card: card(1) });
    for (const phase of ['aborted', 'quiet'] as const) {
      s = liveReducer(s, { type: 'hint', phase: 'start', trigger: 'nudge' });
      s = liveReducer(s, { type: 'hint', phase: 'delta', text: '{"kind":"none"' });
      expect(s.streaming).toEqual({ text: '{"kind":"none"', trigger: 'nudge' });
      s = liveReducer(s, { type: 'hint', phase });
      expect(s.streaming).toBeNull();
    }
    for (let i = 2; i <= 40; i++)
      s = liveReducer(s, { type: 'hint', phase: 'done', card: card(i) });
    expect(s.cards).toHaveLength(40);
    expect(s.cards[0]).toEqual(card(1));
  });

  it('marks the recording as being prepared after stop, until it is ready', () => {
    let s = liveReducer({ ...initialLive, live: true }, { type: 'stopped', durationMs: 1000 });
    expect(s).toMatchObject({ live: false, ended: true, audioPending: true });
    s = liveReducer(s, { type: 'audioReady', audioFile: 'call.ogg', audioMs: 1000 });
    expect(s).toMatchObject({ audioPending: false, audioFile: 'call.ogg' });
  });
});

describe('mainCard', () => {
  const streaming = (text: string, trigger: LiveCard['trigger'] = 'utterance') => ({
    text,
    trigger,
  });
  const cards = [card(1), card(2, note)];

  it('keeps the last question up while notes arrive and the coach is checking', () => {
    expect(mainCard({ streaming: null, cards })).toEqual({ shown: card(1), writing: false });
    expect(mainCard({ streaming: streaming('{"kind":"none","que'), cards })).toEqual({
      shown: card(1),
      writing: false,
    });
    const aNote = '{"kind":"note","question":null,"points":["x"]';
    expect(mainCard({ streaming: streaming(aNote), cards }).shown?.id).toBe(1);
  });

  it('switches to a new question only once it is fully worded, never to a paraphrase', () => {
    const q = (rest: string) => streaming(`{"kind":"question","question":"${rest}`);
    expect(mainCard({ streaming: q('Tell me about a'), cards }).shown?.id).toBe(1);
    expect(mainCard({ streaming: q('Tell me about a launch","points":["Led'), cards })).toEqual({
      shown: {
        id: null,
        atMs: null,
        hint: { kind: 'question', question: 'Tell me about a launch', points: ['Led'] },
      },
      writing: true,
    });
    expect(mainCard({ streaming: q('Why us?","points":["Led'), cards }).shown?.id).toBe(1);
  });

  it('a nudge shows that it is working, then takes the main spot even as a note', () => {
    expect(mainCard({ streaming: streaming('', 'nudge'), cards }).writing).toBe(true);
    const nudged = card(3, note, 'nudge');
    expect(mainCard({ streaming: null, cards: [...cards, nudged] }).shown).toEqual(nudged);
  });

  it('is empty before the first question', () => {
    expect(mainCard({ streaming: null, cards: [] })).toEqual({ shown: null, writing: false });
  });
});

describe('talkShare and clock', () => {
  it('splits speaking time by speaker', () => {
    const turns: Turn[] = [
      { id: 1, speaker: 'them', text: 'q', startMs: 0, endMs: 6000 },
      { id: 2, speaker: 'me', text: 'a', startMs: 6000, endMs: 10_000 },
    ];
    expect(talkShare(turns)).toEqual({ meMs: 4000, themMs: 6000, mePct: 40 });
    expect(talkShare([]).mePct).toBe(0);
  });

  it('formats elapsed time', () => {
    expect(clock(65_000)).toBe('1:05');
    expect(clock(3_725_000)).toBe('1:02:05');
  });
});
