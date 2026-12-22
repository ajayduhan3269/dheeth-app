import React, { useState } from 'react';
import { civilSubjectLabel, getSubjectMeta } from '../config/examsConfig';
import CivilDailyBattle from './CivilDailyBattle';
import CivilFavourites from './CivilFavourites';

const groupIcons = {
  structures: '🏗️',
  materials: '🧱',
  soil: '🔭',
  water: '💧',
  transport: '🚆',
};

function Bridge() {
  return (
    <svg aria-hidden="true" viewBox="0 0 228 86" fill="none" stroke="currentColor"
      className="absolute bottom-0 right-[20%] max-w-[46%] sm:right-24 sm:h-full text-dh-accent/25 pointer-events-none">
      <path d="M0 69H228M0 73H228M51 86V12h5v74M163 86V12h5v74" strokeWidth="2.5" />
      <path d="M0 66Q33 50 53.5 14Q110 103 165.5 14Q188 53 228 66" strokeWidth="2" />
      <path d="M12 60V69M24 51V69M36 39V69M68 34V69M82 47V69M96 56V69M110 59V69M124 56V69M138 47V69M152 34V69M181 37V69M195 50V69M209 59V69" />
    </svg>
  );
}

function WaitingPlayers({ rows, onSearch, disabled }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section aria-label="Live opponents" className="rounded-2xl border border-dh-accent/25 bg-emerald-950/45 px-3 py-1">
      <div className="flex items-center gap-2 py-1.5 text-xs font-bold text-dh-accent-light">
        <span aria-hidden="true" className="size-2 rounded-full bg-dh-accent" />
        {rows.length} {rows.length === 1 ? 'player' : 'players'} waiting
        <span className="ml-auto text-dh-text-muted">Ranked 1v1</span>
      </div>
      {(expanded ? rows : rows.slice(0, 2)).map(({ waitingId, subject, expiresAt }) => (
        <button key={waitingId} type="button" disabled={disabled}
          className="flex min-h-11 w-full items-center gap-2 border-t border-dh-accent/15 py-1.5 text-left text-sm font-bold hover:text-dh-accent-light disabled:opacity-50"
          onClick={() => {
            if (expiresAt > Date.now()) onSearch({ mode: 'tech', subject, waitingId });
          }}>
          <span aria-hidden="true">{getSubjectMeta(subject).emoji}</span>
          <span className="flex-1 wrap-anywhere">{civilSubjectLabel(subject)}</span>
          <span className="shrink-0 rounded-lg bg-dh-accent/15 px-3 py-1.5 text-xs text-dh-accent-light">Join →</span>
        </button>
      ))}
      {rows.length > 2 && (
        <button type="button" className="min-h-11 w-full text-xs font-bold text-dh-accent-light"
          aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          {expanded ? 'Show fewer' : `Show ${rows.length - 2} more`}
        </button>
      )}
    </section>
  );
}

const preferenceKey = 'dheeth_civil_alternatives';

export default function CivilBattles({
  groups, onSearch, disabled, waiting = [], profile, civilEvent, onReset, onSaveFavourites,
}) {
  const [allowAlternatives, setAllowAlternatives] = useState(() => {
    try { return localStorage.getItem(preferenceKey) !== 'off'; } catch { return true; }
  });

  function changePreference(event) {
    const enabled = event.target.checked;
    setAllowAlternatives(enabled);
    try { localStorage.setItem(preferenceKey, enabled ? 'on' : 'off'); } catch { /* Session only */ }
  }

  return (
    <section aria-label="Civil battles" className="space-y-3 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="text-sm font-heading font-black text-white uppercase tracking-wider">Civil Arena</h3>
        <span className="text-xs font-semibold text-dh-text-muted">5 questions · 60s each</span>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSearch({ mode: 'tech' })}
        className="group relative isolate flex w-full items-center justify-between gap-3 overflow-hidden rounded-2xl border border-dh-accent/40 bg-linear-to-r from-emerald-950 to-teal-900 px-4 py-3.5 text-left transition hover:border-dh-accent disabled:opacity-50"
      >
        <Bridge />
        <span className="relative">
          <span className="block text-lg font-black text-white">Quick Match</span>
          <span className="block text-xs font-semibold text-emerald-100">Any Civil subject</span>
        </span>
        <span className="relative flex shrink-0 items-center gap-2 rounded-xl bg-dh-accent px-4 py-2.5 text-sm font-black text-dh-black shadow-dh-accent group-hover:brightness-110">
          Play <span aria-hidden="true">→</span>
        </span>
      </button>

      {waiting.length > 0 && <WaitingPlayers rows={waiting} onSearch={onSearch} disabled={disabled} />}
      {civilEvent && (
        <CivilDailyBattle event={civilEvent} profile={profile} onReset={onReset} onSearch={onSearch} disabled={disabled} />
      )}
      {onSaveFavourites && (
        <CivilFavourites groups={groups} saved={profile?.civilFavourites} onSave={onSaveFavourites}
          onSearch={onSearch} disabled={disabled} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h4 className="text-sm font-bold">Pick a group or subject</h4>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
          <input type="checkbox" className="size-4 accent-dh-accent" checked={allowAlternatives}
            disabled={disabled} onChange={changePreference} />
          Suggest other live subjects
        </label>
      </div>
      <div className="rounded-2xl border border-dh-border bg-dh-surface divide-y divide-dh-border">
        {groups.map(({ id, name, subjects }) => (
          <details key={id} name="civil-battles" className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 font-bold transition-colors hover:bg-dh-card group-open:text-dh-accent-light [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-dh-card text-xl">{groupIcons[id] || '📚'}</span>
              <span className="flex-1 text-sm leading-snug">{name}</span>
              <span className="text-xs tabular-nums text-dh-text-muted">
                {subjects.length}<span className="sr-only sm:not-sr-only">{subjects.length === 1 ? ' subject' : ' subjects'}</span>
              </span>
              <svg aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m5 8 5 5 5-5" />
              </svg>
            </summary>
            <div className="px-2.5 pb-2.5">
              {subjects.length > 1 && (
                <button
                  type="button"
                  className="mb-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-dh-accent/10 px-3 py-2 text-left text-sm font-bold text-dh-accent-light hover:bg-dh-accent/20 disabled:opacity-50"
                  aria-label={`Play any subject in ${name}`}
                  disabled={disabled}
                  onClick={() => onSearch({ mode: 'tech', groupId: id })}
                >
                  Play any subject in this group <span aria-hidden="true">→</span>
                </button>
              )}
              {subjects.map(subject => (
                <button
                  key={subject}
                  type="button"
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold hover:bg-dh-card disabled:opacity-50"
                  disabled={disabled}
                  onClick={() => onSearch({ mode: 'tech', subject, allowAlternatives })}
                >
                  <span aria-hidden="true">{getSubjectMeta(subject).emoji}</span>
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {civilSubjectLabel(subject)}
                  </span>
                  <span className="text-xs font-bold text-dh-accent-light">Play</span>
                </button>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
