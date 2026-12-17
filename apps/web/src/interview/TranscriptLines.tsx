import { memo, useLayoutEffect, useRef } from 'react';
import { cx } from '../components/ui.tsx';
import type { LiveState } from './live.ts';

type Lines = Pick<LiveState, 'turns' | 'pending'>;

/** The call so far, with what is being said right now (dimmed) at the bottom. */
export function TranscriptLines({ turns, pending }: Lines) {
  const label = (s: 'me' | 'them') => (s === 'me' ? 'You' : 'Them');
  const empty = !turns.length && !pending.me && !pending.them;
  return (
    <div className="space-y-1 text-sm">
      {turns.map((t) => (
        <p key={t.id} className={t.speaker === 'me' ? 'text-ink-3' : 'text-ink'}>
          <span className="mr-1 text-xs font-semibold">{label(t.speaker)}</span>
          {t.text}
        </p>
      ))}
      {(['them', 'me'] as const).map(
        (s) =>
          pending[s] && (
            <p key={s} className="italic text-ink-3">
              <span className="mr-1 text-xs font-semibold">{label(s)}</span>
              {pending[s]}
            </p>
          ),
      )}
      {empty && <p className="text-ink-3">Transcript appears here.</p>}
    </div>
  );
}

/**
 * The whole transcript in a scroll box. It follows the call while you are at the bottom, and stays
 * put once you scroll up to read something. Memoised: the page re-renders on every audio level.
 */
export const LiveTranscript = memo(function LiveTranscript({
  turns,
  pending,
  className,
}: Lines & { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  /** Height before the newest line, to tell whether the reader was at the bottom of it. */
  const before = useRef(0);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) return;
    if (before.current - b.scrollTop - b.clientHeight < 40) b.scrollTop = b.scrollHeight;
    before.current = b.scrollHeight;
  }, [turns, pending]);
  return (
    <div ref={box} className={cx('min-h-0 overflow-y-auto', className)}>
      <TranscriptLines turns={turns} pending={pending} />
    </div>
  );
});
