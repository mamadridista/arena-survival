// ==================== منطق بازی تله رنگ‌ها (رنگ کلمه، معنی کلمه و رنگ نقطه‌ها — ۴ گزینه) ====================
import {
  STROOP_COLORS,
  STROOP_CHALLENGE_TYPES,
  escapeHtml
} from '../config.js';
import { state } from '../state.js';
import { shuffleArray } from '../core/RoundManager.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

let stroopAnswerCallback = null;

function getColorById(id) {
  return STROOP_COLORS.find((c) => c.id === id) || STROOP_COLORS[0];
}

// ==================== تولید چالش جدید تله رنگ‌ها (با ۳ رنگ کاملاً متفاوت برای معنی، کلمه و نقطه‌ها) ====================
export function createStroopChallenge() {
  const modes = Object.keys(STROOP_CHALLENGE_TYPES); // ['ink', 'meaning', 'dots']
  const modeKey = modes[Math.floor(Math.random() * modes.length)];
  const modeMeta = STROOP_CHALLENGE_TYPES[modeKey];

  // انتخاب ۳ رنگ متمایز از بین ۴ رنگ اصلی تا معنی کلمه، رنگ کلمه و رنگ نقطه‌ها با هم فرق داشته باشند
  const [meaningColor, inkColor, dotsColor] = shuffleArray(STROOP_COLORS);

  let targetColor = inkColor;
  if (modeKey === 'meaning') {
    targetColor = meaningColor;
  } else if (modeKey === 'dots') {
    targetColor = dotsColor;
  }

  // ترتیب ۴ دکمه گزینه (همگام برای تمام اعضای اتاق آنلاین)
  const options = shuffleArray(STROOP_COLORS).map((c) => ({
    id: c.id,
    name: c.name,
    hex: c.hex
  }));

  return {
    type: 'stroop',
    mode: modeKey,
    instruction: modeMeta.label,
    badgeCls: modeMeta.badgeCls,
    wordText: meaningColor.name,
    meaningColorId: meaningColor.id,
    inkColorId: inkColor.id,
    inkHex: inkColor.hex,
    dotsColorId: dotsColor.id,
    dotsHex: dotsColor.hex,
    correctColorId: targetColor.id,
    correctAnswer: targetColor.name,
    options
  };
}

// ==================== رسم کلمه و نقطه‌های رنگی روی Canvas با وضوح بالا ====================
function drawStroopCanvas(challenge) {
  const canvas = document.getElementById('stroop-canvas');
  if (!canvas || !challenge) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const logicalW = 360;
  const logicalH = 140;

  if (canvas.width !== logicalW * dpr || canvas.height !== logicalH * dpr) {
    canvas.width = logicalW * dpr;
    canvas.height = logicalH * dpr;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, logicalW, logicalH);

  // کادر پس‌زمینه داخلی بوم
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.beginPath();
  ctx.roundRect(6, 6, logicalW - 12, logicalH - 12, 18);
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.stroke();

  const dotsHex = challenge.dotsHex || '#38bdf8';
  const inkHex = challenge.inkHex || '#ef4444';
  const wordText = challenge.wordText || 'قرمز';

  // رسم نقطه‌های رنگی هم‌رنگ و کاملاً واضح در ردیف بالا و پایین کلمه (متفاوت از رنگ کلمه)
  const dotOffsetsX = [-96, -48, 0, 48, 96];
  const topY = 25;
  const bottomY = logicalH - 25;
  const dotRadius = 8;

  dotOffsetsX.forEach((dx) => {
    const cx = logicalW / 2 + dx;

    [topY, bottomY].forEach((cy) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = dotsHex;
      ctx.shadowColor = dotsHex;
      ctx.shadowBlur = 10;
      ctx.fill();

      // حاشیه ظریف برای خوانایی بیشتر نقطه‌ها
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.stroke();
      ctx.restore();
    });
  });

  // رسم کلمه در مرکز بوم با رنگ جوهر (inkHex)
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 46px Vazirmatn, Tahoma, sans-serif';
  ctx.fillStyle = inkHex;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 8;
  ctx.fillText(wordText, logicalW / 2, logicalH / 2 + 2);
  ctx.restore();

  ctx.restore();
}

// ==================== رندر چالش تله رنگ‌ها و ۴ دکمه پاسخ ====================
export function renderStroopChallenge(challenge, { locked = false, selectedId = null, revealCorrect = false } = {}) {
  if (!challenge) return;

  const instrEl = document.getElementById('stroop-instruction');
  const btnsEl = document.getElementById('stroop-buttons');

  if (instrEl) {
    const modeMeta = STROOP_CHALLENGE_TYPES[challenge.mode] || STROOP_CHALLENGE_TYPES.ink;
    instrEl.textContent = challenge.instruction || modeMeta.label;
    instrEl.className = `inline-block px-5 py-2 rounded-full text-sm sm:text-base font-black border ${challenge.badgeCls || modeMeta.badgeCls}`;
  }

  drawStroopCanvas(challenge);

  if (!btnsEl) return;

  const options = Array.isArray(challenge.options) && challenge.options.length === 4
    ? challenge.options
    : STROOP_COLORS;

  btnsEl.innerHTML = options
    .map((opt) => {
      const meta = getColorById(opt.id);
      const isSelected = selectedId === opt.id;
      const isCorrect = opt.id === challenge.correctColorId;

      let cardStyle = `${meta.btnBg} ${meta.btnBorder} ${meta.textCls} hover:brightness-110`;

      if (revealCorrect) {
        if (isCorrect) {
          cardStyle = 'border-emerald-400 bg-emerald-500/25 text-emerald-100';
        } else if (isSelected && !isCorrect) {
          cardStyle = 'border-rose-500 bg-rose-500/25 text-rose-100 animate-shake';
        } else {
          cardStyle = 'border-slate-800/70 bg-slate-950/60 text-slate-500';
        }
      }

      const disabledAttr = locked || revealCorrect ? 'disabled' : '';
      const lockCls = locked && !revealCorrect ? 'spectator-locked' : '';

      return `
        <button
          type="button"
          data-stroop-id="${escapeHtml(opt.id)}"
          ${disabledAttr}
          class="option-btn ${lockCls} py-3.5 px-3 rounded-2xl border-2 ${cardStyle} flex items-center justify-center gap-2.5 shadow-sm"
        >
          <span class="w-4 h-4 rounded-full shrink-0 border border-white/40 shadow" style="background-color: ${escapeHtml(opt.hex || meta.hex)};"></span>
          <span class="text-base font-black">${escapeHtml(opt.name || meta.name)}</span>
        </button>
      `;
    })
    .join('');
}

// ==================== اتصال کلیک دکمه‌های ۴ رنگ ====================
export function bindStroopEvents(onAnswerSubmit) {
  stroopAnswerCallback = typeof onAnswerSubmit === 'function' ? onAnswerSubmit : null;

  const btnsEl = document.getElementById('stroop-buttons');
  if (!btnsEl) return;

  btnsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-stroop-id]');
    if (!btn || btn.disabled) return;

    const chosenId = btn.dataset.stroopId;
    const challenge = state.match.currentChallenge;
    if (!challenge || challenge.type !== 'stroop') return;

    const isCorrect = chosenId === challenge.correctColorId;

    renderStroopChallenge(challenge, {
      locked: true,
      selectedId: chosenId,
      revealCorrect: true
    });

    if (isCorrect) {
      sfx.success();
      haptic('success');
    } else {
      sfx.error();
      haptic('error');
    }

    if (stroopAnswerCallback) {
      stroopAnswerCallback({
        isCorrect,
        chosenColorId: chosenId,
        correctAnswer: challenge.correctAnswer
      });
    }
  });
}

// ==================== تصمیم‌گیری ربات هوشمند در تله رنگ‌ها ====================
export function pickStroopBotAnswer(challenge) {
  if (!challenge) return 'red';

  // ربات با احتمال ۷۶٪ رنگ صحیح را تشخیص می‌دهد
  if (Math.random() < 0.76) {
    return challenge.correctColorId;
  }

  const wrongIds = STROOP_COLORS
    .map((c) => c.id)
    .filter((id) => id !== challenge.correctColorId);

  return wrongIds[Math.floor(Math.random() * wrongIds.length)] || 'red';
}