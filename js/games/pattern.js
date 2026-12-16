// ==================== منطق بازی ششم: الگو نوری (حافظه سریع ترتیب روشن شدن خانه‌های ۳×۳) ====================
import { toPersianDigits } from '../config.js';
import { state } from '../state.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

let patternAnswerCallback = null;
let playbackTimerIds = [];
let playerInputStep = 0;
let isPlayingSequence = false;
let isInputLocked = false;
let lastRenderedChallengeKey = '';

function clearPatternPlaybackTimers() {
  playbackTimerIds.forEach((id) => clearTimeout(id));
  playbackTimerIds = [];
}

// ==================== ساخت الگوی تصادفی ۳ یا ۴ خانه‌ای از شبکه ۹ خانه‌ای ====================
export function createPatternChallenge(round = 1) {
  const length = Number(round || 1) >= 3 ? 4 : 3;
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const sequence = [];

  for (let i = 0; i < length; i++) {
    const pickIdx = Math.floor(Math.random() * pool.length);
    sequence.push(pool[pickIdx]);
    pool.splice(pickIdx, 1);
  }

  return {
    type: 'pattern',
    sequence,
    length,
    nonce: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    correctAnswer: sequence.map((n) => `خانه ${toPersianDigits(n + 1)}`).join(' ← ')
  };
}

// ==================== رندر شبکه ۳×۳ و اجرای نمایش نوری الگو ====================
export function renderPatternChallenge(challenge, { locked = false } = {}) {
  if (!challenge) return;

  const statusEl = document.getElementById('pattern-status-badge');
  const progressEl = document.getElementById('pattern-progress-dots');
  const gridEl = document.getElementById('pattern-grid');
  if (!gridEl) return;

  const challengeKey = `${challenge.nonce || ''}_${locked}`;
  const isNewChallenge = challengeKey !== lastRenderedChallengeKey;
  lastRenderedChallengeKey = challengeKey;

  if (!isNewChallenge) {
    return;
  }

  clearPatternPlaybackTimers();
  playerInputStep = 0;
  isInputLocked = Boolean(locked);

  // ساخت ۹ خانه شبکه ۳×۳
  gridEl.innerHTML = Array.from({ length: 9 }, (_, idx) => {
    return `
      <button
        type="button"
        data-cell-idx="${idx}"
        ${locked ? 'disabled' : ''}
        class="pattern-cell ${locked ? 'spectator-locked' : ''} rounded-2xl bg-slate-900/95 border-2 border-slate-700/85 hover:border-cyan-400/60 flex items-center justify-center text-base font-black text-slate-600"
      >
        <span class="w-2.5 h-2.5 rounded-full bg-slate-700/80 pointer-events-none"></span>
      </button>
    `;
  }).join('');

  const updateProgressDots = (doneCount) => {
    if (!progressEl) return;
    const total = challenge.sequence.length;
    progressEl.innerHTML = Array.from({ length: total }, (_, i) => {
      const active = i < doneCount;
      return `<span class="w-2.5 h-2.5 rounded-full transition-all ${
        active ? 'bg-emerald-400 scale-110' : 'bg-slate-700'
      }"></span>`;
    }).join('');
  };

  updateProgressDots(0);

  // پخش توالی نوری روی شبکه
  isPlayingSequence = true;
  if (statusEl) {
    statusEl.textContent = locked ? '👀 تماشای الگو...' : '👀 ترتیب روشن شدن را به خاطر بسپار!';
    statusEl.className =
      'inline-block px-4 py-1.5 rounded-full text-xs font-black bg-cyan-500/20 text-cyan-200 border border-cyan-400/40';
  }

  const cells = gridEl.querySelectorAll('button[data-cell-idx]');
  const seq = challenge.sequence || [];
  const stepInterval = 430;
  const litDuration = 310;

  seq.forEach((cellIndex, order) => {
    const onTimer = setTimeout(() => {
      const cell = cells[cellIndex];
      if (!cell) return;
      cell.classList.add('pattern-cell-lit');
      if (!locked) {
        sfx.countdown(order + 1);
      }
      const offTimer = setTimeout(() => {
        cell.classList.remove('pattern-cell-lit');
      }, litDuration);
      playbackTimerIds.push(offTimer);
    }, 220 + order * stepInterval);

    playbackTimerIds.push(onTimer);
  });

  const finishPlaybackTimer = setTimeout(() => {
    isPlayingSequence = false;
    if (!locked && statusEl) {
      statusEl.textContent = '👆 حالا به همان ترتیب لمس کن!';
      statusEl.className =
        'inline-block px-4 py-1.5 rounded-full text-xs font-black bg-emerald-500/20 text-emerald-200 border border-emerald-400/45 animate-pulse';
    }
  }, 240 + seq.length * stepInterval);

  playbackTimerIds.push(finishPlaybackTimer);
}

// ==================== اتصال کلیک خانه‌های شبکه ۳×۳ ====================
export function bindPatternEvents(onAnswerSubmit) {
  patternAnswerCallback = typeof onAnswerSubmit === 'function' ? onAnswerSubmit : null;

  const gridEl = document.getElementById('pattern-grid');
  if (!gridEl) return;

  gridEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cell-idx]');
    if (!btn || btn.disabled || isInputLocked || isPlayingSequence) return;

    const challenge = state.match.currentChallenge;
    if (!challenge || challenge.type !== 'pattern') return;

    const clickedIdx = Number(btn.dataset.cellIdx);
    const expectedIdx = challenge.sequence[playerInputStep];

    if (clickedIdx === expectedIdx) {
      btn.classList.add('pattern-cell-hit');
      playerInputStep += 1;
      sfx.click();
      haptic('light');

      const progressEl = document.getElementById('pattern-progress-dots');
      if (progressEl) {
        const dots = progressEl.querySelectorAll('span');
        if (dots[playerInputStep - 1]) {
          dots[playerInputStep - 1].className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 scale-110 transition-all';
        }
      }

      if (playerInputStep >= challenge.sequence.length) {
        isInputLocked = true;
        clearPatternPlaybackTimers();
        sfx.success();
        haptic('success');

        if (patternAnswerCallback) {
          patternAnswerCallback({
            isCorrect: true,
            correctAnswer: challenge.correctAnswer
          });
        }
      }
      return;
    }

    // لمس خانه اشتباه => حذف در همان راند
    isInputLocked = true;
    clearPatternPlaybackTimers();
    btn.classList.add('pattern-cell-miss', 'animate-shake');

    const cells = gridEl.querySelectorAll('button[data-cell-idx]');
    if (cells[expectedIdx]) {
      cells[expectedIdx].classList.add('pattern-cell-lit');
    }

    sfx.error();
    haptic('error');

    if (patternAnswerCallback) {
      patternAnswerCallback({
        isCorrect: false,
        correctAnswer: challenge.correctAnswer
      });
    }
  });
}

// ==================== تصمیم‌گیری ربات هوشمند در بازی الگو نوری ====================
export function pickPatternBotAnswer() {
  return Math.random() < 0.75;
}