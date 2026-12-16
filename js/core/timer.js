// ==================== مدیریت تایمر ۳۰ ثانیه‌ای بمب، +۳ ثانیه زیر ۵ ثانیه و شمارش معکوس‌ها ====================
import {
  ROUND_DURATION,
  DANGER_THRESHOLD,
  LOW_TIME_THRESHOLD,
  LOW_TIME_BONUS,
  START_COUNTDOWN_SEC,
  ROUND_END_WAIT_SEC,
  VICTORY_WAIT_SEC,
  toPersianDigits
} from '../config.js';
import { state } from '../state.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

// ==================== زمان همگام‌شده با سرور (رفع اختلاف ساعت گوشی‌ها) ====================
export function getSyncedNow() {
  if (state.match.isOnline) {
    return Date.now() + (Number(state.fb.serverTimeOffsetMs) || 0);
  }
  return Date.now();
}

export function getRemainingMs(endsAt = state.match.roundEndsAt) {
  return Math.max(0, Number(endsAt || 0) - getSyncedNow());
}

export function getRemainingSec(endsAt = state.match.roundEndsAt) {
  return Math.ceil(getRemainingMs(endsAt) / 1000);
}

// ==================== محاسبه تایمر هنگام تغییر نوبت (+۳ ثانیه اگر زیر ۵ ثانیه باشد) ====================
export function computeNextTurnTimer(currentEndsAt = state.match.roundEndsAt) {
  const now = getSyncedNow();
  const remMs = Math.max(0, Number(currentEndsAt || 0) - now);
  const remSecExact = remMs / 1000;

  if (remSecExact > 0 && remSecExact < LOW_TIME_THRESHOLD) {
    const newEndsAt = Math.min(
      now + ROUND_DURATION * 1000,
      Number(currentEndsAt) + LOW_TIME_BONUS * 1000
    );
    return {
      roundEndsAt: newEndsAt,
      bonusApplied: true
    };
  }

  return {
    roundEndsAt: Number(currentEndsAt),
    bonusApplied: false
  };
}

// نمایش نشان +۳ ثانیه روی کارت تایمر
export function showBonusTimeEffect() {
  sfx.bonus();
  haptic('warning');

  const badge = document.getElementById('bonus-time-badge');
  if (!badge) return;

  badge.textContent = `+${toPersianDigits(LOW_TIME_BONUS)}`;
  badge.classList.remove('hidden', 'animate-bonus');
  void badge.offsetWidth; // ریست انیمیشن CSS
  badge.classList.add('animate-bonus');

  setTimeout(() => {
    badge.classList.add('hidden');
  }, 950);
}

// ==================== بروزرسانی بصری نوار و عدد تایمر بمب ====================
export function renderBombTimerUI(remainingMs) {
  const sec = Math.max(0, Math.ceil(remainingMs / 1000));
  const pct = Math.max(0, Math.min(100, (remainingMs / (ROUND_DURATION * 1000)) * 100));
  const isDanger = sec > 0 && sec <= DANGER_THRESHOLD;

  const timerText = document.getElementById('timer-text');
  const progressBar = document.getElementById('timer-progress-bar');
  const timerCard = document.getElementById('bomb-timer-card');
  const bombIcon = document.getElementById('bomb-icon');
  const dangerOverlay = document.getElementById('danger-edge-overlay');

  if (timerText) {
    timerText.textContent = toPersianDigits(String(sec).padStart(2, '0'));
    timerText.className = isDanger
      ? 'text-2xl font-black tabular-nums text-rose-400 leading-none animate-pulse'
      : 'text-2xl font-black tabular-nums text-emerald-400 leading-none';
  }

  if (progressBar) {
    progressBar.style.width = `${pct}%`;
    progressBar.className = isDanger
      ? 'h-full bg-gradient-to-l from-rose-500 to-amber-500 transition-all duration-150'
      : 'h-full bg-gradient-to-l from-emerald-400 to-cyan-400 transition-all duration-150';
  }

  if (timerCard) {
    timerCard.classList.toggle('bomb-urgent', isDanger);
  }

  if (bombIcon) {
    bombIcon.textContent = isDanger ? '🧨' : '💣';
  }

  if (dangerOverlay) {
    dangerOverlay.classList.toggle('hidden', !isDanger);
  }
}

export function stopBombTimer() {
  if (state.timers.tickInterval) {
    clearInterval(state.timers.tickInterval);
    state.timers.tickInterval = null;
  }
  const dangerOverlay = document.getElementById('danger-edge-overlay');
  const timerCard = document.getElementById('bomb-timer-card');
  if (dangerOverlay) dangerOverlay.classList.add('hidden');
  if (timerCard) timerCard.classList.remove('bomb-urgent');
}

// ==================== حلقه اصلی تایمر ۳۰ ثانیه‌ای راند ====================
export function startRoundBombTimer({ onExpire, onTick } = {}) {
  stopBombTimer();

  let lastAnnouncedSec = null;
  let expiredHandled = false;

  const step = () => {
    if (!state.match.active || state.match.phase !== 'playing') {
      stopBombTimer();
      return;
    }

    const remMs = getRemainingMs(state.match.roundEndsAt);
    const sec = Math.max(0, Math.ceil(remMs / 1000));
    state.match.remainingSec = sec;

    renderBombTimerUI(remMs);

    if (sec !== lastAnnouncedSec) {
      lastAnnouncedSec = sec;
      if (sec > 0 && sec <= DANGER_THRESHOLD) {
        sfx.tick(true);
        haptic('light');
      } else if (sec > DANGER_THRESHOLD && sec % 5 === 0) {
        sfx.tick(false);
      }
      if (typeof onTick === 'function') {
        onTick(sec, remMs);
      }
    }

    if (remMs <= 0 && !expiredHandled) {
      expiredHandled = true;
      stopBombTimer();
      if (typeof onExpire === 'function') {
        onExpire();
      }
    }
  };

  step();
  state.timers.tickInterval = setInterval(step, 120);
}

// ==================== مدیریت شمارش معکوس‌های خودکار (۴ ثانیه، ۶ ثانیه، ۲۰ ثانیه) ====================
export function stopOverlayCountdown() {
  if (state.timers.overlayInterval) {
    clearInterval(state.timers.overlayInterval);
    state.timers.overlayInterval = null;
  }
}

export function startAutoCountdown({
  durationSec,
  endsAt = null,
  playSound = false,
  onTick,
  onComplete
}) {
  stopOverlayCountdown();

  const targetEndsAt = endsAt ? Number(endsAt) : getSyncedNow() + durationSec * 1000;
  state.match.countdownEndsAt = targetEndsAt;

  let lastSec = null;
  let completed = false;

  const step = () => {
    const remMs = Math.max(0, targetEndsAt - getSyncedNow());
    const sec = Math.max(0, Math.ceil(remMs / 1000));

    if (sec !== lastSec) {
      lastSec = sec;
      if (playSound && sec > 0) {
        sfx.countdown(false);
        haptic('light');
      }
      if (typeof onTick === 'function') {
        onTick(sec);
      }
    }

    if (remMs <= 0 && !completed) {
      completed = true;
      stopOverlayCountdown();
      if (playSound) {
        sfx.countdown(true);
        haptic('medium');
      }
      if (typeof onComplete === 'function') {
        onComplete();
      }
    }
  };

  step();
  state.timers.overlayInterval = setInterval(step, 150);
}

// ۱. شمارش معکوس ۴ ثانیه‌ای شروع بازی
export function runStartCountdown({ endsAt = null, onTick, onComplete } = {}) {
  startAutoCountdown({
    durationSec: START_COUNTDOWN_SEC,
    endsAt,
    playSound: true,
    onTick,
    onComplete
  });
}

// ۲. شمارش معکوس ۶ ثانیه‌ای خودکار بین راندها
export function runRoundEndCountdown({ endsAt = null, onTick, onComplete } = {}) {
  startAutoCountdown({
    durationSec: ROUND_END_WAIT_SEC,
    endsAt,
    playSound: false,
    onTick,
    onComplete
  });
}

// ۳. شمارش معکوس ۲۰ ثانیه‌ای بازگشت خودکار از صفحه قهرمانی به اتاق
export function runVictoryCountdown({ endsAt = null, onTick, onComplete } = {}) {
  startAutoCountdown({
    durationSec: VICTORY_WAIT_SEC,
    endsAt,
    playSound: false,
    onTick,
    onComplete
  });
}