import type { CoachHint } from '@jm/shared';
import { cx } from '../components/ui.tsx';

/**
 * The one thing to look at during a call. What to say is the biggest, darkest thing on it; the
 * question sits above as a reminder. Colour means exactly two things: blue is the story to use,
 * amber is something to be careful about. Sizes are in rem, so the pop-out can scale them.
 */
export function CoachCard({
  card,
  writing,
  compact = false,
}: {
  card: Partial<CoachHint> | null;
  writing: boolean;
  compact?: boolean;
}) {
  if (!card)
    return (
      <p className={cx('text-ink-3', compact ? 'text-base' : 'text-xl')}>
        {writing
          ? 'Thinking…'
          : 'Listening. A card appears when they ask you something, and stays until the next question.'}
      </p>
    );
  const label = 'text-xs font-semibold uppercase tracking-wide';
  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {card.question && (
        <p className={cx('leading-snug text-ink-2', compact ? 'text-sm' : 'text-lg')}>
          {card.question}
        </p>
      )}
      {!!card.points?.length && (
        <ul className={compact ? 'space-y-1' : 'space-y-2'}>
          {card.points.map((p, i) => (
            <li
              key={i}
              className={cx(
                'border-l-4 border-ink pl-3 font-semibold leading-tight text-ink',
                compact ? 'text-base' : 'text-2xl',
              )}
            >
              {p}
            </li>
          ))}
        </ul>
      )}
      {card.story && (
        <p className={cx('rounded-md bg-accent/15 px-3 py-2', compact ? 'text-sm' : 'text-lg')}>
          <span className={cx(label, 'mr-2 text-accent')}>Use</span>
          {card.story}
        </p>
      )}
      {card.watch && (
        <p className={cx('rounded-md bg-warn/20 px-3 py-2', compact ? 'text-sm' : 'text-lg')}>
          <span className={cx(label, 'mr-2 text-warn')}>Careful</span>
          {card.watch}
        </p>
      )}
      {card.askBack && (
        <p className={compact ? 'text-sm' : 'text-lg'}>
          <span className={cx(label, 'mr-2 text-ink-3')}>Ask them</span>
          {card.askBack}
        </p>
      )}
      {card.probing && (
        <p className={cx('text-ink-3', compact ? 'text-xs' : 'text-sm')}>
          They want to know: {card.probing}
        </p>
      )}
    </div>
  );
}
