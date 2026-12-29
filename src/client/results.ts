import type { Finish, Finished } from '../shared/api.js';
import { TICKS } from '../shared/battle.js';
import type { Fight, Match } from '../shared/match.js';
import { button, make } from './dom.js';
import type { Recap } from './recap.js';

export type Result = { f: Fight; story: ReturnType<Recap['summary']>; cost: string; lost: number };
export const verdict = (f: Fight): string => ['Victory', 'Defeat', 'Draw'][f.winner]!;

/** Compare actual heart costs (clamped at zero) before looking for a narrative difference. */
export function compare(original: Result, replay: Result): string {
  const { story: old } = original, { f, story } = replay;
  if (original.f.winner === f.winner && original.lost !== replay.lost)
    return `${f.winner ? 'Your hearts lost' : 'Rival hearts lost'} · ${original.lost} → ${replay.lost}`;
  if (old.opening && old.opening !== story.opening && (story.detail === story.opening || story.first === story.opening))
    return 'Original · ' + old.opening;
  if (old.lead !== story.lead) return 'Original · ' + old.lead;
  if (old.first && old.first !== story.first) return 'Original · ' + old.first;
  if (old.detail && old.detail !== story.detail) return 'Original · ' + old.detail;
  if (old.at !== story.at || old.casts !== story.casts) return `Original · ${old.at / TICKS}s · ${old.casts} casts`;
  return 'Same recap · No change to your match';
}

export function showReport(report: HTMLDialogElement, r: Result, original: Result | undefined,
                           rehearse: (() => void) | undefined, leave: () => void): void {
  const { story, f } = r;
  const beats = story.detail === story.opening ? [story.detail, story.first] : [story.first, story.detail];
  const head = original ? `${verdict(original.f)} → ${verdict(f)}` : `${verdict(f)} · R${f.round}`;
  report.replaceChildren(make('h2', head), make('p', original ? 'Original → Replay · Unscored' : r.cost),
    make('strong', story.lead), ...beats.filter(Boolean).map(beat => make('p', beat)),
    make('small', `${story.at / TICKS}s of combat · ${story.casts} skill cast${story.casts === 1 ? '' : 's'}`));
  if (original) report.append(make('p', compare(original, r), 'comparison'));
  if (rehearse) report.append(button(original ? 'Try another move' : 'What if? Try one move', rehearse));
  report.append(button(original ? 'Back to match' : 'Close', original ? leave : () => report.close()));
  if (!report.open) report.showModal();
}

function rematch(begin: (daily: boolean) => void): HTMLButtonElement[] {
  return [button("Play today's brawl again", () => begin(true)), button('Practice a random brawl', () => begin(false))];
}

/** An unfinished match at the server's log limit has no legal next action. */
export function showLimit(box: HTMLDialogElement, begin: (daily: boolean) => void): void {
  box.replaceChildren(make('h2', 'Move limit reached'), make('p', 'This match ended without a score.'), ...rematch(begin));
  if (!box.open) box.showModal();
}

/** The dialog and its retry action always refer to the finished match, even if a new one begins. */
export async function showEnd(box: HTMLDialogElement, m: Match, day: number | undefined,
                              begin: (daily: boolean) => void, review: () => void): Promise<void> {
  const title = ['', 'You outlasted them all!', 'Second place', 'Third place', 'Fourth place'][m.place]!;
  const note = make('p', day !== undefined ? 'Saving your score...' : 'Practice match. Scores are not saved.'), list = make('ol');
  box.replaceChildren(make('h2', title), make('div', String(m.score), 'score'),
    make('p', 'Place ' + (m.score - m.me.hp * 25 - m.me.wins * 10) + ' + hearts ' + m.me.hp * 25 + ' + wins ' + m.me.wins * 10), note, list,
    ...rematch(begin));
  box.append(button('Last fight', review));
  if (!box.open) box.showModal();
  if (day === undefined) return;
  const body = JSON.stringify({ day, log: m.log } satisfies Finish);
  const send = async (): Promise<void> => {
    try {
      const r = await fetch('/api/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      if (!r.ok) throw new Error(String(r.status));
      const s = (await r.json()) as Finished;
      note.textContent = s.saved ? `Your best today: ${s.best} (rank ${s.rank})` : 'Sign in to Reddit to join the leaderboard.';
      list.replaceChildren(...s.top.slice(0, 5).map((t, i) => {
        const li = make('li', '', t.name === s.name ? 'me' : '');
        li.append(make('span', `${i + 1}. ${t.name}`), make('span', String(t.score)));
        return li;
      }));
    } catch {
      note.textContent = 'Your score could not be saved. ';
      note.append(button('Try again', () => { note.textContent = 'Saving your score...'; void send(); }));
    }
  };
  await send();
}
