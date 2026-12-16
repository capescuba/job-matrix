import { useState } from 'react';
import { hintHeadline } from '@jm/shared';
import { cx } from '../components/ui.tsx';
import { CoachCard } from './CoachCard.tsx';
import { clock, isMain, mainCard, type LiveState } from './live.ts';
import { LiveTranscript } from './TranscriptLines.tsx';

/**
 * The coach during a call: the current card, and under it everything earlier, scrollable. The main
 * card changes only when a different question comes; opening an older card (or Hold) keeps that one
 * up until you go back. Fills its parent's height; each half scrolls on its own.
 */
export function CoachPanel({
  live,
  withTranscript = false,
}: {
  live: Pick<LiveState, 'streaming' | 'cards' | 'turns' | 'pending'>;
  /** Adds a Transcript tab, for the pop-out, which has no room for it alongside. */
  withTranscript?: boolean;
}) {
  const [heldId, setHeldId] = useState<number | null>(null);
  const [tab, setTab] = useState<'earlier' | 'transcript'>('earlier');
  const { shown, writing } = mainCard(live);
  const held = heldId == null ? null : (live.cards.find((c) => c.id === heldId) ?? null);
  const card = held ?? shown;
  const newer = held != null && shown != null && shown.id !== held.id;
  const newestFirst = [...live.cards].reverse();
  const smallButton = 'rounded border border-border px-2 py-0.5 text-sm text-ink-2 hover:text-ink';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <section className="min-h-0 flex-1 overflow-y-auto pb-3" aria-label="Current card">
        {card && (
          <div className="mb-2 flex items-center gap-2 text-sm text-ink-3">
            <span className="tabular-nums">{card.atMs == null ? 'Now' : clock(card.atMs)}</span>
            {held && <span className="font-medium text-ink">Held</span>}
            {!held && writing && <span>Thinking…</span>}
            <span className="ml-auto">
              {held ? (
                <button
                  onClick={() => setHeldId(null)}
                  className={
                    newer
                      ? 'rounded bg-accent px-2 py-0.5 text-sm font-medium text-accent-ink'
                      : smallButton
                  }
                >
                  {newer ? 'Back to latest' : 'Release'}
                </button>
              ) : (
                card.id != null && (
                  <button
                    onClick={() => setHeldId(card.id)}
                    className={smallButton}
                    title="Keep this card up even if they ask something new"
                  >
                    Hold
                  </button>
                )
              )}
            </span>
          </div>
        )}
        <CoachCard card={card?.hint ?? null} writing={writing} />
      </section>

      <section
        className={cx(
          'flex shrink-0 flex-col border-t border-border pt-2 [@media(max-height:340px)]:hidden',
          // The list takes only the room it needs, so the card keeps the rest.
          tab === 'transcript' ? 'h-2/5' : 'max-h-[40%]',
        )}
        aria-label="Earlier in this call"
      >
        <div className="mb-1 flex gap-3 text-sm">
          {(withTranscript ? (['earlier', 'transcript'] as const) : (['earlier'] as const)).map(
            (t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                className={tab === t ? 'font-semibold text-ink' : 'text-ink-3 hover:text-ink'}
              >
                {t === 'earlier' ? `Cards (${live.cards.length})` : 'Transcript'}
              </button>
            ),
          )}
        </div>
        {tab === 'transcript' ? (
          <LiveTranscript turns={live.turns} pending={live.pending} className="flex-1" />
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {!newestFirst.length && (
              <li className="text-sm text-ink-3">Questions and notes collect here.</li>
            )}
            {newestFirst.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => setHeldId(c.id)}
                  className={cx(
                    'flex w-full gap-3 rounded px-2 py-1 text-left text-sm',
                    card?.id === c.id ? 'bg-surface-2' : 'hover:bg-surface-2',
                  )}
                >
                  <span className="shrink-0 tabular-nums text-ink-3">{clock(c.atMs)}</span>
                  <span className={isMain(c) ? 'font-medium text-ink' : 'text-ink-2'}>
                    {!isMain(c) && (
                      <span className={cx('mr-1', c.hint.watch ? 'text-warn' : 'text-ink-3')}>
                        {c.hint.watch ? 'Careful:' : 'Note:'}
                      </span>
                    )}
                    {hintHeadline(c.hint)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
