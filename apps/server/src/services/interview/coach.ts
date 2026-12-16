import { AbortedError, LLMError, type Block, type LLMProvider } from '@jm/ai';
import {
  coachHintSchema,
  hintHeadline,
  sameQuestion,
  type CoachHint,
  type LiveCard,
  type Speaker,
} from '@jm/shared';
import type { Db } from '../../db/client.ts';
import { COACH_EFFORT } from '../settings.ts';
import { recordUsage } from '../usage.ts';
import { renderContext, type CoachContext } from './context.ts';
import { saveHint, type SessionRow } from './store.ts';

export const COACH_SYSTEM_PROMPT = `You coach a job seeker live, during an interview call. They glance at your card while speaking to someone, so a card only helps if it stays still and says little. Every new card pulls their eyes off the interviewer: show one only when it is worth that.

You get the applicant's context (resume, career profile, the job, the company brief, answers they drafted, earlier rounds, a prep card) and the running transcript. Lines are tagged THEM (the interviewer) and ME (the applicant). Transcription is imperfect: speech arrives in fragments, and without headphones the microphone also picks up the interviewer, so a ME line that repeats a THEM line is an echo. Ignore echoes, and never comment on who is talking more.

First decide kind:
- question: THEM just put a new question or request to the applicant ("tell me about...", "walk me through...", "any questions for me?"). It must be addressed to the applicant and complete enough to answer. A question they ask rhetorically, or answer themselves, does not count.
- same: they are still on the question already on the applicant's screen: rewording it, adding detail, or listening to the answer.
- note: not a question, but something the applicant would regret missing: a fact that changes how they should answer later, a commitment, a real trap. Rare, at most one every few minutes, and never a point already noted.
- none: everything else. Small talk, them describing the company or their process, half sentences, acknowledgements. Most turns are none.

For same and none, leave every other field null or empty.

Fields for question and note:
- question: the question being asked, reworded clearly in one short line. Null for a note.
- points: up to 3 things to say, 8 words or fewer each, the strongest first. Concrete: a number, a program, an outcome. Use only facts from the resume, career profile and drafted answers. Never invent employers, numbers, projects or dates. For a note, one point.
- story: the one experience to reach for, named by company and program, for example "Workday: agentic AI platform migration". Null when nothing fits.
- watch: a trap or red flag, 12 words or fewer, only when it is real: an early compensation anchor, an illegal question, a known gap being probed, something that contradicts a drafted answer. Usually null. General advice about listening or tone is not a trap.
- askBack: a question for them, only when they opened the floor. Otherwise null.
- probing: what they are really assessing, 8 words or fewer. Empty for a note.

Calibrate to the round. In a recruiter screen the questions are about logistics, motivation, level, compensation and timeline: keep points to short factual answers and watch for compensation anchoring. In a hiring manager or technical round they probe depth, numbers and trade-offs: point to the specific story and the number that proves it.

Write in the second person to the applicant. No preamble, no markdown, no filler.`;

/** One finished utterance, as the coach sees it. */
export interface Turn {
  speaker: Speaker;
  text: string;
  startMs: number;
}

const label = (s: Speaker) => (s === 'them' ? 'THEM' : 'ME');
const renderTurns = (turns: Turn[]) => turns.map((t) => `${label(t.speaker)}: ${t.text}`).join('\n');

/**
 * The transcript as an append-only list of chunks. Every coach call commits the finished turns
 * since the last call as one new chunk, so call N's prompt is a strict prefix of call N+1's and
 * the cache breakpoint on the newest chunk lets the next call read everything before it.
 */
export class CoachTranscript {
  private readonly chunks: string[] = [];
  private pending: Turn[] = [];
  /** The interviewer's words that are still being said, not yet final. */
  partialThem = '';

  addFinal(turn: Turn) {
    this.pending.push(turn);
  }

  /** Moves finished turns into a new chunk and returns every chunk so far. */
  commit(): string[] {
    if (this.pending.length) {
      this.chunks.push(renderTurns(this.pending));
      this.pending = [];
    }
    return [...this.chunks];
  }
}

/** The prompt for one call: stable system + context, committed transcript, then a volatile tail. */
export function buildCoachBlocks(
  ctx: CoachContext,
  transcript: CoachTranscript,
  asked: string[],
  shown: { question: string | null; notes: string[]; nudge?: boolean } = { question: null, notes: [] },
): { system: Block[]; content: Block[] } {
  const chunks = transcript.commit();
  const tail = [
    transcript.partialThem ? `THEM (still talking): ${transcript.partialThem}` : '',
    asked.length ? `Questions the applicant has already asked: ${asked.join(' | ')}` : '',
    shown.question ? `On the applicant's screen now: ${shown.question}` : '',
    shown.notes.length ? `Already noted: ${shown.notes.join(' | ')}` : '',
    shown.nudge
      ? 'The applicant pressed Nudge: they want help right now. Use kind question or note, with points they can say next. Never same or none.'
      : 'Is there something new the applicant needs on screen? If not, kind is same or none.',
  ]
    .filter(Boolean)
    .join('\n\n');
  return {
    system: [{ text: COACH_SYSTEM_PROMPT }, { text: renderContext(ctx), cache: true }],
    content: [
      ...(chunks.length
        ? chunks.map((text, i) => ({ text, cache: i === chunks.length - 1 }))
        : [{ text: '(The call has just started.)', cache: false }]),
      { text: tail },
    ],
  };
}

export type CoachTrigger = 'utterance' | 'nudge';

export type CoachEvent =
  | { type: 'hint'; phase: 'start'; trigger: CoachTrigger }
  | { type: 'hint'; phase: 'delta'; text: string }
  | { type: 'hint'; phase: 'done'; card: LiveCard }
  /** The coach looked and had nothing new to show; whatever is on screen stays. */
  | { type: 'hint'; phase: 'quiet' }
  | { type: 'hint'; phase: 'aborted' }
  | { type: 'hint'; phase: 'error'; message: string };

/** Notes closer together than this are dropped: they are a side channel, not a feed. */
export const NOTE_GAP_MS = 60_000;

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** A call still running after this long is given up on when something newer arrives. */
const STUCK_MS = 15_000;

/**
 * Decides when to ask the coach. Interviewer utterances are spaced at least `minIntervalMs` apart
 * (a burst becomes one call at the end of the wait) and wait for the call in flight, so a card that
 * has started to appear is never pulled away; a nudge aborts it and goes now; "mm-hmm" does not
 * count as something to coach.
 */
export class CoachScheduler {
  private lastStart = Number.NEGATIVE_INFINITY;
  private timer: unknown = null;
  private runId = 0;
  private running = false;
  /** Something was said while a call was running: ask again once it finishes. */
  private queued = false;
  private readonly minIntervalMs: number;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(
    private readonly o: {
      run: (kind: CoachTrigger) => Promise<void>;
      abort: () => void;
      minIntervalMs?: number;
      now?: () => number;
      setTimer?: (fn: () => void, ms: number) => unknown;
      clearTimer?: (h: unknown) => void;
    },
  ) {
    this.minIntervalMs = o.minIntervalMs ?? 4000;
    this.now = o.now ?? Date.now;
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  }

  trigger(kind: CoachTrigger, text = '') {
    if (kind === 'utterance' && wordCount(text) < 3) return;
    if (kind === 'nudge') return this.start(kind);
    this.startSpaced();
  }

  private startSpaced() {
    if (this.running && this.now() - this.lastStart < STUCK_MS) {
      this.queued = true;
      return;
    }
    const wait = this.lastStart + this.minIntervalMs - this.now();
    if (wait <= 0) return this.start('utterance');
    // Within the spacing window: one deferred call replaces any earlier deferred one.
    if (this.timer != null) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => this.start('utterance'), wait);
  }

  /** Stop everything, e.g. when the call ends. */
  cancel() {
    if (this.timer != null) this.clearTimer(this.timer);
    this.timer = null;
    this.runId++;
    this.running = false;
    this.queued = false;
    this.o.abort();
  }

  private start(kind: CoachTrigger) {
    if (this.timer != null) this.clearTimer(this.timer);
    this.timer = null;
    this.o.abort();
    this.lastStart = this.now();
    const id = ++this.runId;
    this.running = true;
    this.queued = false;
    const finished = () => {
      if (id !== this.runId) return; // a newer call took over
      this.running = false;
      if (!this.queued) return;
      this.queued = false;
      this.startSpaced();
    };
    // run() reports its own failures
    void this.o.run(kind).then(finished, finished);
  }
}

export interface CoachRunnerDeps {
  db: Db;
  provider: LLMProvider;
  session: SessionRow;
  ctx: CoachContext;
  transcript: CoachTranscript;
  asked: () => string[];
  emit: (e: CoachEvent) => void;
  /** Session-clock ms, for stamping when a hint fired. */
  clockMs: () => number;
}

/** Runs one coach call at a time and streams the card as it arrives. */
export class CoachRunner {
  private controller: AbortController | null = null;
  /** The latest segment id from the interviewer, so a hint can be tied to what prompted it. */
  lastSegmentId: number | null = null;
  /** The question on the applicant's screen, and the notes given so far. */
  private question: string | null = null;
  private notes: string[] = [];
  private lastNoteMs = Number.NEGATIVE_INFINITY;

  constructor(private readonly d: CoachRunnerDeps) {}

  abort() {
    this.controller?.abort();
    this.controller = null;
  }

  /**
   * Whether a finished hint earns a card. The prompt asks for restraint; this enforces it, because
   * a card that replaces the one being read costs more than a missed one. A nudge always shows.
   */
  private admit(trigger: CoachTrigger, hint: CoachHint, atMs: number): boolean {
    const headline = hintHeadline(hint);
    if (!headline) return false;
    const isQuestion = hint.kind === 'question' && Boolean(hint.question);
    if (trigger !== 'nudge') {
      if (isQuestion) {
        if (sameQuestion(hint.question, this.question)) return false;
      } else if (hint.kind === 'note') {
        if (atMs - this.lastNoteMs < NOTE_GAP_MS) return false;
        if (this.notes.some((n) => sameQuestion(n, headline))) return false;
      } else return false;
    }
    if (isQuestion) this.question = hint.question;
    else {
      this.notes = [...this.notes, headline].slice(-8);
      this.lastNoteMs = atMs;
    }
    return true;
  }

  async run(trigger: CoachTrigger): Promise<void> {
    const { db, provider, session, ctx, transcript } = this.d;
    if (!provider.completeBlocks)
      return this.d.emit({ type: 'hint', phase: 'error', message: 'This AI provider cannot coach live.' });
    const controller = new AbortController();
    this.controller = controller;
    const atMs = this.d.clockMs();
    const segmentId = this.lastSegmentId;
    const { system, content } = buildCoachBlocks(ctx, transcript, this.d.asked(), {
      question: this.question,
      notes: this.notes,
      nudge: trigger === 'nudge',
    });
    this.d.emit({ type: 'hint', phase: 'start', trigger });
    try {
      const res = await provider.completeBlocks({
        model: session.coachModel,
        schema: coachHintSchema,
        system,
        content,
        effort: COACH_EFFORT,
        signal: controller.signal,
        onEvent: (e) => e.type === 'output' && this.d.emit({ type: 'hint', phase: 'delta', text: e.text }),
      });
      const usageId = recordUsage(db, {
        feature: 'coach',
        provider: res.provider,
        model: res.model,
        usage: res.usage,
        applicationId: ctx.applicationId,
        companyId: ctx.companyId,
        trace: res.trace,
      });
      const hint = res.data;
      if (!this.admit(trigger, hint, atMs)) return this.d.emit({ type: 'hint', phase: 'quiet' });
      const id = saveHint(db, session.id, { segmentId, trigger, hint, usageId, atMs });
      this.d.emit({ type: 'hint', phase: 'done', card: { id, atMs, trigger, hint } });
    } catch (e) {
      if (e instanceof AbortedError) {
        // Aborted calls are still billed for what they read, so they are logged too.
        recordUsage(db, {
          feature: 'coach',
          provider: provider.name,
          model: session.coachModel,
          usage: e.usage,
          applicationId: ctx.applicationId,
          companyId: ctx.companyId,
          trace: e.trace,
          error: 'aborted',
        });
        this.d.emit({ type: 'hint', phase: 'aborted' });
      } else {
        const message = e instanceof LLMError ? e.message : (e as Error).message;
        this.d.emit({ type: 'hint', phase: 'error', message });
      }
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }
}
