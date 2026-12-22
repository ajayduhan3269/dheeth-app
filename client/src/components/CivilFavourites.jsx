import React, { useRef, useState } from 'react';
import { civilSubjectLabel } from '../config/examsConfig';

const limit = 5;

export default function CivilFavourites({ groups, saved, onSave, onSearch, disabled }) {
  const dialog = useRef(null);
  const [draft, setDraft] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const available = new Set(groups.flatMap(group => group.subjects));
  const favourites = Array.isArray(saved) ? saved : [];
  const playable = favourites.filter(subject => available.has(subject));
  const missing = favourites.length - playable.length;

  function edit() {
    setDraft(playable);
    setError('');
    dialog.current.showModal();
  }

  function toggle(subject) {
    setDraft(current => current.includes(subject)
      ? current.filter(name => name !== subject)
      : current.length < limit ? [...current, subject] : current);
  }

  async function save(event) {
    event.preventDefault();
    if (saving || disabled) return;
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
      dialog.current?.close();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save your favourites. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Favourite subjects" className="flex items-center gap-2 rounded-2xl border border-dh-border bg-dh-surface px-3 py-2">
      <span aria-hidden="true" className="text-lg text-amber-300">★</span>
      <div className="min-w-0 flex-1">
        <h4 className="text-sm font-bold">My subjects{playable.length > 0 && ' (' + playable.length + ')'}</h4>
        <p className="line-clamp-2 wrap-anywhere text-xs text-slate-300">
          {playable.length ? playable.map(civilSubjectLabel).join(' · ') : missing ? 'Saved subjects unavailable' : 'Pick up to 5 favourites'}
        </p>
      </div>
      <button type="button" onClick={edit} disabled={disabled || saving}
        className="min-h-11 rounded-xl px-2 text-sm font-bold text-slate-200 hover:bg-dh-card disabled:opacity-50">
        {favourites.length ? 'Edit' : 'Choose'}
      </button>
      {playable.length > 0 && (
        <button type="button" disabled={disabled || saving} aria-label="Play my subjects"
          onClick={() => onSearch({ mode: 'tech', favourites: true })}
          className="min-h-11 shrink-0 rounded-xl bg-dh-accent/15 px-3 text-sm font-bold text-dh-accent-light hover:bg-dh-accent/25 disabled:opacity-50">
          Play <span aria-hidden="true">→</span>
        </button>
      )}

      <dialog ref={dialog} aria-labelledby="civil-favourites-title" onCancel={event => { if (saving) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-dh-border-dark bg-dh-surface text-dh-text shadow-xl backdrop:bg-slate-950/80">
        <form onSubmit={save} className="flex max-h-[85dvh] flex-col">
          <div className="border-b border-dh-border p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 id="civil-favourites-title" className="text-lg font-black">Favourite subjects</h3>
              <span aria-live="polite" className="text-sm font-bold text-amber-300">{draft.length}/{limit} selected</span>
            </div>
            <p className="mt-1 text-sm text-slate-300">Pick up to five. Each match uses one of your picks.</p>
            {missing > 0 && <p className="mt-1 text-xs text-amber-200">Saving will remove unavailable subjects.</p>}
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-2 focus-visible:outline-dh-accent/50 focus-visible:-outline-offset-2">
            {groups.map(({ id, name, subjects }) => (
              <fieldset key={id} disabled={saving} className="mt-3 min-w-0">
                <legend className="mb-1 px-1 text-xs font-bold text-dh-accent-light">{name}</legend>
                {subjects.map(subject => {
                  const checked = draft.includes(subject);
                  return (
                    <label key={subject} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 py-1 text-sm font-semibold hover:bg-dh-card has-checked:bg-dh-accent/10 has-disabled:opacity-50">
                      <input type="checkbox" className="size-4 shrink-0 accent-dh-accent"
                        checked={checked} disabled={!checked && draft.length >= limit} onChange={() => toggle(subject)} />
                      <span className="wrap-anywhere">{civilSubjectLabel(subject)}</span>
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </div>
          <div className="border-t border-dh-border px-4 py-3">
            {error && <p role="alert" className="mb-2 text-sm text-rose-300">{error}</p>}
            <div className="flex items-center gap-3 text-sm font-bold">
              <button type="button" className="mr-auto min-h-11 text-slate-300 disabled:opacity-50"
                disabled={saving || !draft.length} onClick={() => setDraft([])}>Clear</button>
              <button type="button" className="min-h-11 px-1" disabled={saving} onClick={() => dialog.current.close()}>Cancel</button>
              <button type="submit" className="min-h-11 rounded-xl bg-dh-accent px-4 text-dh-black disabled:opacity-50"
                disabled={saving || disabled}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </form>
      </dialog>
    </section>
  );
}
