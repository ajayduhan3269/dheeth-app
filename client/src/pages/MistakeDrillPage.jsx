import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api';
import LatexRenderer from '../components/LatexRenderer';
import { sounds } from '../utils/sound';

const MistakeDrillPage = () => {
  const [searchParams] = useSearchParams();
  const subject = searchParams.get('subject') ?? undefined;
  const topic = searchParams.get('topic') ?? undefined;
  const [batch, setBatch] = useState(0);

  return (
    <DrillSession
      key={JSON.stringify([subject, topic, batch])}
      subject={subject}
      topic={topic}
      onRestart={() => setBatch(value => value + 1)}
    />
  );
};

const DrillSession = ({ subject, topic, onRestart }) => {
  const navigate = useNavigate();
  const scope = [subject, topic].filter(Boolean).join(' · ') || 'All subjects';
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedOption, setSelectedOption] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resolveResult, setResolveResult] = useState(null);
  const [answerError, setAnswerError] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadQuestions() {
      try {
        const { data } = await api.get('/api/mistakes/drill', {
          params: { subject, topic, limit: 10 },
          signal: controller.signal
        });
        if (!data?.ok || !Array.isArray(data.questions)) throw new Error('Invalid drill queue');
        if (!controller.signal.aborted) setQuestions(data.questions);
      } catch (err) {
        if (!controller.signal.aborted) {
          setLoadError(err.response?.status === 400
            ? 'Choose a subject or topic from your notebook to start a drill.'
            : 'We couldn’t load these questions. Please try again.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadQuestions();
    return () => controller.abort();
  }, [subject, topic]);

  const currentQ = questions[currentIndex];

  const handleSubmitAnswer = async (optKey) => {
    if (selectedOption || isSubmitting || !currentQ) return;
    setSelectedOption(optKey);
    setIsSubmitting(true);
    sounds.click();

    try {
      const res = await api.post('/api/mistakes/resolve', {
        questionId: currentQ.questionId,
        selectedAnswer: optKey
      });

      if (!res.data?.ok) throw new Error('Invalid grading response');
      setResolveResult(res.data);
      if (res.data.correct) {
        setCorrectCount(count => count + 1);
        sounds.correct();
      } else {
        sounds.wrong();
      }
    } catch {
      setAnswerError(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNext = () => {
    sounds.click();
    setSelectedOption(null);
    setResolveResult(null);
    setCurrentIndex(prev => prev + 1);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-dh-bg text-dh-text flex flex-col">
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center space-y-3">
            <span className="text-4xl animate-spin inline-block">🧠</span>
            <p role="status" className="font-heading font-black text-white">Loading drill…</p>
          </div>
        </div>
      </div>
    );
  }

  if (loadError || questions.length === 0 || currentIndex >= questions.length) {
    const finished = !loadError && questions.length > 0;
    return (
      <div className="min-h-screen bg-dh-bg text-dh-text flex flex-col">
        <main className="flex-1 max-w-lg w-full mx-auto px-4 flex flex-col items-center justify-center text-center">
          <div className="bg-dh-card border-2 border-dh-border rounded-3xl p-8 space-y-6 shadow-2xl animate-fade-in">
            <p className="text-sm font-bold text-dh-accent break-words">{scope}</p>
            <h1 className="text-2xl font-heading font-black text-white">
              {loadError ? 'Drill unavailable' : finished ? 'Drill complete' : 'No active mistakes'}
            </h1>
            {loadError ? <p role="alert" className="text-sm text-dh-text-muted">{loadError}</p> : (
              <p className="text-sm text-dh-text-muted">
                {finished
                  ? `You answered ${correctCount} of ${questions.length} correctly. Your notebook is up to date.`
                  : 'There are no questions to practice in this selection.'}
              </p>
            )}
            <div className="flex flex-col gap-3 pt-2">
              <button
                onClick={() => navigate('/notebook')}
                className="w-full py-3.5 rounded-2xl bg-dh-accent text-black font-heading font-black text-sm shadow-lg shadow-dh-accent/20 active:scale-95 transition-all"
              >
                Back to Mistake Notebook
              </button>
              {(finished || loadError) && (
                <button
                  onClick={onRestart}
                  className="w-full py-3.5 rounded-2xl bg-dh-surface border border-dh-border text-white font-heading font-bold text-sm hover:border-dh-accent transition-all"
                >
                  {loadError ? 'Try again' : 'Practice this selection again'}
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-dh-bg text-dh-text flex flex-col pb-16">
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 pt-6 space-y-6">
        {/* Top Header & Progress */}
        <div className="space-y-3">
          <button
            onClick={() => navigate('/notebook')}
            className="text-xs font-heading font-bold text-dh-text-muted hover:text-white flex items-center gap-1"
          >
            ← Exit Drill
          </button>
          <h1 className="text-xl font-heading font-black text-white break-words">
            {subject || topic ? scope : 'Smart drill'}
          </h1>
        </div>

        {/* Question Card */}
        <div className="bg-dh-card border-2 border-dh-border rounded-3xl p-6 md:p-8 space-y-6 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-dh-border/60 pb-3">
            <span className="text-xs font-heading font-black uppercase text-dh-text-muted tracking-wider">
              Question {currentIndex + 1} of {questions.length}
            </span>
            <span className={`text-[10px] font-heading font-black px-2.5 py-0.5 rounded-full uppercase ${
              currentQ.level === 1 ? 'bg-dh-red/20 text-dh-red border border-dh-red/40' : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
            }`}>
              Level {currentQ.level} • {currentQ.level === 1 ? 'Critical' : 'In Review'}
            </span>
          </div>

          {/* Question Text */}
          {!topic && (
            <p className="text-xs font-heading font-bold text-dh-text-muted">
              {subject ? currentQ.topic || 'General' : `${currentQ.subject || 'General'} · ${currentQ.topic || 'General'}`}
            </p>
          )}
          <div className="text-lg md:text-xl font-medium text-white leading-relaxed">
            <LatexRenderer text={currentQ.questionText} />
          </div>

          {/* Diagram if available */}
          {currentQ.hasDiagram && currentQ.diagramUrl && (
            <div className="flex justify-center my-4">
              <img
                src={currentQ.diagramUrl}
                alt="Diagram"
                className="max-h-60 rounded-xl border border-dh-border bg-dh-surface p-2"
              />
            </div>
          )}

          {/* Options Grid */}
          <div className="grid grid-cols-1 gap-3 pt-2">
            {Object.entries(currentQ.options || {}).map(([key, val]) => {
              const optKey = key.toUpperCase();
              const isSelected = selectedOption === optKey;
              const isCorrect = resolveResult && optKey === resolveResult.solution?.correctOption?.toUpperCase();
              const isWrongSelection = resolveResult && isSelected && !resolveResult.correct;

              let btnStyle = 'bg-dh-surface border-dh-border/80 text-white hover:border-dh-accent hover:bg-dh-surface/90';
              if (resolveResult) {
                if (isCorrect) {
                  btnStyle = 'bg-dh-green/20 border-dh-green text-dh-green font-bold ring-2 ring-dh-green/30';
                } else if (isWrongSelection) {
                  btnStyle = 'bg-dh-red/20 border-dh-red text-dh-red font-bold ring-2 ring-dh-red/30';
                } else {
                  btnStyle = 'bg-dh-surface/40 border-dh-border text-dh-text-muted opacity-50';
                }
              } else if (isSelected) {
                btnStyle = 'bg-dh-accent text-black font-bold';
              }

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSubmitAnswer(optKey)}
                  disabled={Boolean(selectedOption) || isSubmitting}
                  className={`w-full p-4 rounded-2xl border-2 text-left flex items-center justify-between gap-4 transition-all active:scale-[0.99] ${btnStyle}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-xl bg-black/40 border border-white/10 flex items-center justify-center font-heading font-black text-sm flex-shrink-0">
                      {optKey}
                    </span>
                    <span className="text-sm md:text-base font-normal">
                      <LatexRenderer text={val} />
                    </span>
                  </div>
                  {resolveResult && isCorrect && (
                    <span className="text-lg text-dh-green">✓</span>
                  )}
                  {resolveResult && isWrongSelection && (
                    <span className="text-lg text-dh-red">✗</span>
                  )}
                </button>
              );
            })}
          </div>

          {isSubmitting && <p role="status" className="text-sm text-dh-text-muted">Checking your answer…</p>}
          {answerError && (
            <div role="alert" className="space-y-2 text-sm text-dh-text">
              <p>We couldn’t confirm your answer. Return to your notebook to check your progress.</p>
              <button onClick={() => navigate('/notebook')} className="font-heading font-bold text-dh-accent">
                Back to Mistake Notebook
              </button>
            </div>
          )}

          {/* Solution & Explanation Drawer */}
          {resolveResult && (
            <div className="mt-6 pt-6 border-t-2 border-dh-border space-y-4 animate-fade-in">
              {/* Level transition banner */}
              <div className={`p-4 rounded-2xl border flex items-center justify-between ${
                resolveResult.correct
                  ? 'bg-dh-green/15 border-dh-green/40 text-dh-green'
                  : 'bg-dh-red/15 border-dh-red/40 text-dh-red'
              }`}>
                <div className="space-y-0.5">
                  <h4 className="font-heading font-black text-sm flex items-center gap-2">
                    <span>{resolveResult.correct ? 'Correct' : 'Needs practice'}</span>
                    <span>
                      {resolveResult.correct
                        ? `Level ${resolveResult.transition?.fromLevel} ➔ Level ${resolveResult.transition?.toLevel} ${resolveResult.transition?.toLevel === 3 ? '(Mastered! 🏆)' : ''}`
                        : 'Reset to Level 1 (Critical)'}
                    </span>
                  </h4>
                  <p className="text-xs text-dh-text-muted">
                    {resolveResult.correct
                      ? resolveResult.transition?.toLevel === 3
                        ? 'Congratulations! This error has been cleared from your active mistake ledger.'
                        : `Next review on ${new Date(resolveResult.transition.nextReviewAt).toLocaleString()}.`
                      : 'Added back to immediate review queue.'}
                  </p>
                </div>
              </div>

              {/* Detailed Step-by-Step LaTeX Explanation */}
              <div className="bg-dh-surface p-5 rounded-2xl border border-dh-border space-y-2 text-left">
                <h5 className="font-heading font-black text-sm text-dh-accent uppercase tracking-wider">
                  📖 Step-by-Step Solution & Concept
                </h5>
                <div className="text-sm text-dh-text leading-relaxed">
                  <LatexRenderer text={resolveResult.solution?.explanation || 'No explanation available.'} />
                </div>
              </div>

              {/* Next Question Button */}
              <button
                type="button"
                onClick={handleNext}
                className="w-full py-4 rounded-2xl bg-dh-accent hover:bg-yellow-400 text-black font-heading font-black text-base transition-all shadow-lg shadow-dh-accent/20 active:scale-95"
              >
                {currentIndex + 1 < questions.length ? 'Next Question ➔' : 'Complete Drill ➔'}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default MistakeDrillPage;
