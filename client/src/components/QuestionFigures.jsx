import { useRef } from 'react';

function Figure({ src, label }) {
  const dialog = useRef(null);
  return (
    <>
      <button type="button" aria-label={`Enlarge ${label}`}
        className="relative mx-auto my-3 block max-w-full cursor-zoom-in overflow-hidden rounded-xl border border-dh-border bg-white p-1 shadow-md"
        onClick={event => { event.preventDefault(); dialog.current.showModal(); }}>
        <img src={src} alt={label} loading="lazy" className="max-h-56 max-w-full object-contain" />
        <span aria-hidden="true" className="absolute bottom-1 right-1 rounded-lg bg-slate-900/80 px-2 py-1 text-sm text-white">⤢</span>
      </button>
      <dialog ref={dialog} aria-label={label}
        className="m-auto max-h-[90dvh] max-w-[95vw] overflow-hidden rounded-2xl border border-dh-border bg-dh-card text-dh-text shadow-2xl backdrop:bg-black/80"
        onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
        <div className="flex items-center justify-between gap-5 px-3 text-sm font-bold">
          {label}
          <button type="button" className="min-h-11 px-2 text-dh-accent" onClick={() => dialog.current.close()}>Close ✕</button>
        </div>
        <div className="max-h-[calc(90dvh-3rem)] overflow-auto bg-white p-2">
          <img src={src} alt={label} loading="lazy" className="mx-auto max-w-none" />
        </div>
      </dialog>
    </>
  );
}

export default function QuestionFigures({ question, solution = false }) {
  const urls = solution ? question?.solutionDiagramUrls : [question?.diagramUrl];
  return urls?.map((src, i) => src && (
    <Figure key={src} src={src} label={solution ? `Solution diagram ${i + 1}` : 'Question diagram'} />
  ));
}
