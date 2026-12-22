import React, { useEffect, useState } from 'react';
import { civilSubjectLabel } from '../config/examsConfig';

const minute = 60_000;

function timeLeft(ms) {
  const minutes = Math.ceil(ms / minute);
  if (minutes < 60) return minutes + 'm';
  const extra = minutes % 60;
  return Math.floor(minutes / 60) + 'h' + (extra ? ' ' + extra + 'm' : '');
}

export default function CivilDailyBattle({ event, profile, disabled, onSearch, onReset }) {
  const [clock, setClock] = useState(Date.now);
  // The phone's local timezone and clock offset shouldn't change the event.
  const now = event.serverNow + Math.max(0, clock - event.receivedAt);
  const { startsAt, endsAt, resetsAt, day, subject, dailyCoins, hourCoins } = event;
  const live = now >= startsAt && now < endsAt;
  const ended = now >= endsAt;
  const dailyDone = profile?.civilDailyClaimed === day;
  const hourDone = profile?.civilHourClaimed === day;

  useEffect(() => {
    let timer;
    function tick() {
      const localNow = Date.now();
      setClock(localNow);
      const remaining = resetsAt - event.serverNow - (localNow - event.receivedAt);
      if (remaining <= 0) onReset?.();
      // Refresh on the next IST minute, including the three event boundaries.
      // Retry in a minute if the midnight catalogue request fails.
      timer = setTimeout(tick, remaining > 0 ? remaining % minute || minute : minute);
    }
    tick();
    return () => clearTimeout(timer);
  }, [event, resetsAt, onReset]);

  if (now >= resetsAt) return null;

  return (
    <section aria-label="Daily Civil Battle" className="overflow-hidden rounded-2xl border border-indigo-400/35 bg-linear-to-r from-indigo-950 to-slate-800">
      <div className="flex items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h4 className="text-xs font-bold tracking-wide text-indigo-200">
            <span aria-hidden="true">🏆 </span>Daily Civil Battle
          </h4>
          <p className="my-1 wrap-anywhere font-black leading-tight text-white">{civilSubjectLabel(subject)}</p>
          {dailyDone ? (
            <p className="text-xs font-bold text-dh-accent-light">✓ Daily bonus earned · +{dailyCoins} coins</p>
          ) : (
            <p className="text-xs font-semibold text-slate-200">At least 3/5 correct · <span className="text-amber-300">+{dailyCoins} coins</span></p>
          )}
        </div>
        <button type="button" disabled={disabled} aria-label={'Play Daily Civil Battle in ' + civilSubjectLabel(subject)}
          onClick={() => onSearch({ mode: 'tech', subject, featuredDay: day })}
          className="min-h-11 shrink-0 rounded-xl bg-indigo-200 px-4 text-sm font-black text-indigo-950 hover:bg-indigo-100 disabled:opacity-50">
          Play <span aria-hidden="true">→</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-indigo-300/15 bg-black/15 px-4 py-2 text-xs font-semibold text-slate-200">
        <span className={live ? 'text-dh-accent-light' : 'text-indigo-200'}>
          <span aria-hidden="true">⚡ </span>Battle Hour · {live ? 'Live · ' + timeLeft(endsAt - now) + ' left'
            : ended ? 'Ended for today' : '9–10 PM IST · in ' + timeLeft(startsAt - now)}
        </span>
        {hourDone ? <span className="text-dh-accent-light">✓ +{hourCoins} coins earned</span>
          : ended ? <span>Tomorrow at 9 PM IST</span>
            : <span>First win vs a player · <span className="text-amber-300">+{hourCoins} coins</span></span>}
      </div>
    </section>
  );
}
