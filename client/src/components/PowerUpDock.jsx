import React from 'react';
import { sounds } from '../utils/sound';

const POWERUP_METADATA = {
  EMP: {
    icon: '✂️',
    title: '50-50',
    desc: 'Removes 2 wrong options',
    color: 'from-cyan-500/25 via-sky-500/15 to-blue-500/10 border-cyan-400 text-cyan-200',
    iconBg: 'bg-cyan-400/20 border-cyan-300/40',
    ring: 'ring-cyan-400/40'
  }
};

const PowerUpDock = ({ powerupSlot, onActivate, disabled, isActivating }) => {
  if (!powerupSlot || powerupSlot.status !== 'READY') return null;

  const meta = POWERUP_METADATA[powerupSlot.type] || POWERUP_METADATA.EMP;
  const expiry = `Exp Q${powerupSlot.expiresAfterRound}`;

  const handleClick = () => {
    if (disabled || isActivating) return;
    sounds.click();
    onActivate(powerupSlot);
  };

  return (
    <button
      type="button"
      disabled={disabled || isActivating}
      aria-busy={isActivating}
      aria-label={`${isActivating ? 'Activating' : 'Use'} ${meta.title} power-up. ${meta.desc}. Expires after question ${powerupSlot.expiresAfterRound}.`}
      onClick={handleClick}
      className={`col-start-1 flex min-h-13 w-full min-w-0 max-w-sm items-center gap-2 rounded-2xl border-2 bg-gradient-to-r ${meta.color} bg-dh-card/95 px-2.5 sm:min-h-16 sm:gap-3 sm:px-3 shadow-xl transition-transform active:scale-95 ${
        disabled ? 'opacity-50 cursor-not-allowed border-dh-border' : `ring-2 ${meta.ring} hover:scale-[1.02] cursor-pointer animate-pulse-subtle`
      }`}
    >
      <span
        aria-hidden="true"
        className={`grid size-8 sm:size-10 shrink-0 place-items-center rounded-xl border ${meta.iconBg} text-base sm:text-xl shadow-inner`}
      >
        {meta.icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center text-left font-heading leading-tight">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm sm:text-base font-black text-white tracking-wide whitespace-nowrap">
            {meta.title}
          </span>
        </span>
        <span className="truncate text-[11px] font-semibold text-cyan-100/80">
          {expiry} · {meta.desc}
        </span>
      </span>
      <span className="ml-auto grid h-8 w-14 sm:w-16 shrink-0 place-items-center rounded-xl bg-white text-slate-950 font-heading font-black text-xs uppercase shadow-md">
        {isActivating ? (
          <span className="size-4 animate-spin rounded-full border-2 border-slate-900 border-t-transparent" />
        ) : (
          'Use ⚡'
        )}
      </span>
    </button>
  );
};

export default PowerUpDock;
