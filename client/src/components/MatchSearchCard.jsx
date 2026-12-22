import React, { useEffect, useState } from 'react';
import { civilSubjectLabel } from '../config/examsConfig';

const labels = {
  preparing: 'Starting search…',
  searching: 'Looking for an opponent…',
  starting_match: 'Opponent found. Starting match…',
  starting_bot: 'Starting a bot match…',
  failed: 'Could not start the match',
};

export default function MatchSearchCard({ search, onCancel, onRetry, onRespond }) {
  const [now, setNow] = useState(Date.now);
  const searching = search.phase === 'searching';
  const failed = search.phase === 'failed';
  useEffect(() => {
    if (!searching || !search.deadline) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= search.deadline) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [searching, search.deadline]);

  const subject = civilSubjectLabel(search.subject);
  const offer = searching && search.offer?.expiresAt > now ? search.offer : null;
  const botSeconds = Math.max(0, Math.ceil((search.deadline - now) / 1000));
  const actionClass = 'min-h-11 rounded-xl px-3 text-sm font-bold disabled:opacity-50';

  return (
    <section aria-label="Matchmaking" className="fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-[45] mx-auto max-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] max-w-md overflow-y-auto rounded-2xl border border-dh-border-dark bg-dh-card p-4 shadow-2xl">
      <div className="flex items-center justify-between gap-2.5">
        <div role="status" aria-atomic="true" className="min-w-0 flex-1 wrap-anywhere">
          <p className={`font-bold ${failed ? 'text-dh-red' : 'text-dh-accent-light'}`}>{labels[search.phase]}</p>
          {subject && <p className="text-sm font-semibold">{subject}</p>}
          {search.message && <p className="mt-0.5 text-sm text-slate-300">{search.message}</p>}
          {offer && <span className="sr-only">Live opponent available in {civilSubjectLabel(offer.subject)}.</span>}
        </div>
        <button type="button" onClick={onCancel} className={`${actionClass} border border-dh-border-dark hover:border-dh-accent`}>
          {failed ? 'Dismiss' : 'Cancel'}
        </button>
      </div>
      {searching && (
        <p className="mt-1 text-xs text-slate-300 tabular-nums">
          {search.deadline ? (botSeconds ? `Bot joins in ${botSeconds}s if no one matches.` : 'Checking for a match…') : 'A bot joins if no one matches.'}
        </p>
      )}
      {offer && (
        <div className="mt-3 rounded-xl bg-dh-bg/80 p-3">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-dh-accent-light">
            <span>● Live opponent · Ranked</span>
            <span className="tabular-nums">{Math.ceil((offer.expiresAt - now) / 1000)}s left</span>
          </div>
          <p className="my-2 wrap-anywhere text-sm font-semibold">Switch subjects for this duel?</p>
          <button type="button" disabled={search.responding} onClick={() => onRespond(offer.id, 'accept')}
            className={`${actionClass} w-full wrap-anywhere bg-dh-accent py-2 text-dh-black hover:brightness-110`}>
            {search.responding ? 'Checking…' : `Play ${civilSubjectLabel(offer.subject)}`}
          </button>
          <div className="mt-1 flex flex-wrap gap-1">
            <button type="button" disabled={search.responding} onClick={() => onRespond(offer.id, 'decline')}
              className={`${actionClass} grow text-slate-200 hover:bg-dh-card`}>Keep searching</button>
            <button type="button" disabled={search.responding} onClick={() => onRespond(offer.id, 'bot')}
              className={`${actionClass} grow text-slate-200 hover:bg-dh-card`}>Play bot now</button>
          </div>
          <p className="text-center text-xs text-slate-300 wrap-anywhere">Your bot match stays on {subject}.</p>
        </div>
      )}
      {failed && !search.intent.waitingId && (
        <button type="button" onClick={onRetry} className={`${actionClass} mt-2 w-full bg-dh-accent text-dh-black`}>
          {search.intent.featuredDay ? 'Refresh battles' : 'Retry'}
        </button>
      )}
    </section>
  );
}
