// ==================== منطق بازی ریاضی انفجاری (محاسبه ذهنی سرعتی + کیبورد لمسی و فیزیکی) ====================
import { state, isMyOnlineTurn } from '../state.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

let mathAnswerCallback = null;
let mathLocked = false;

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// ==================== تولید معادله ریاضی متناسب با سطح راند ====================
export function createMathChallenge(level = 1) {
  const lv = Math.max(1, Number(level || 1));
  let expression = '';
  let answer = 0;

  if (lv === 1) {
    // سطح ۱: جمع و تفریق ساده
    if (Math.random() < 0.55) {
      const a = randInt(3, 24);
      const b = randInt(2, 19);
      answer = a + b;
      expression = `${a} + ${b} = ?`;
    } else {
      const b = randInt(2, 16);
      const answerVal = randInt(2, 22);
      const a = b + answerVal;
      answer = answerVal;
      expression = `${a} - ${b} = ?`;
    }
  } else if (lv === 2) {
    // سطح ۲: جمع و تفریق دو رقمی یا ضرب پایه
    const mode = Math.random();
    if (mode < 0.35) {
      const a = randInt(12, 48);
      const b = randInt(9, 39);
      answer = a + b;
      expression = `${a} + ${b} = ?`;
    } else if (mode < 0.68) {
      const b = randInt(8, 35);
      const answerVal = randInt(6, 42);
      const a = b + answerVal;
      answer = answerVal;
      expression = `${a} - ${b} = ?`;
    } else {
      const a = randInt(3, 9);
      const b = randInt(3, 9);
      answer = a * b;
      expression = `${a} × ${b} = ?`;
    }
  } else if (lv === 3) {
    // سطح ۳: ضرب تا ۱۲، تقسیم رند، جمع و تفریق سریع
    const mode = Math.random();
    if (mode < 0.35) {
      const a = randInt(4, 12);
      const b = randInt(4, 11);
      answer = a * b;
      expression = `${a} × ${b} = ?`;
    } else if (mode < 0.65) {
      const divisor = randInt(2, 9);
      const quotient = randInt(3, 12);
      const dividend = divisor * quotient;
      answer = quotient;
      expression = `${dividend} ÷ ${divisor} = ?`;
    } else if (mode < 0.83) {
      const a = randInt(24, 75);
      const b = randInt(14, 58);
      answer = a + b;
      expression = `${a} + ${b} = ?`;
    } else {
      const b = randInt(15, 55);
      const answerVal = randInt(12, 60);
      const a = b + answerVal;
      answer = answerVal;
      expression = `${a} - ${b} = ?`;
    }
  } else {
    // سطح ۴ به بالا: عبارات ترکیبی دو مرحله‌ای با پاسخ صحیح مثبت
    const mode = Math.random();
    if (mode < 0.45) {
      const a = randInt(3, 10);
      const b = randInt(3, 9);
      const c = randInt(2, 18);
      answer = a * b + c;
      expression = `(${a} × ${b}) + ${c} = ?`;
    } else if (mode < 0.8) {
      const a = randInt(4, 11);
      const b = randInt(4, 10);
      const prod = a * b;
      const c = randInt(2, Math.min(18, prod - 1));
      answer = prod - c;
      expression = `(${a} × ${b}) - ${c} = ?`;
    } else {
      const a = randInt(6, 15);
      const b = randInt(6, 12);
      answer = a * b;
      expression = `${a} × ${b} = ?`;
    }
  }

  return {
    type: 'math',
    expression,
    answer,
    level: lv,
    correctAnswer: String(answer)
  };
}

// ==================== رندر معادله، نمایشگر عدد و کیبورد عددی ====================
export function renderMathChallenge(challenge, { locked = false } = {}) {
  if (!challenge) return;
  mathLocked = Boolean(locked);

  const exprEl = document.getElementById('math-expression');
  const displayEl = document.getElementById('math-input-display');
  const numpadEl = document.getElementById('math-numpad');

  if (exprEl) {
    exprEl.textContent = challenge.expression || '';
  }

  if (displayEl) {
    const val = String(state.match.mathInput || '');
    if (val.length > 0) {
      displayEl.innerHTML = `<span class="text-3xl font-black text-cyan-300 tracking-widest">${val}</span>`;
    } else {
      displayEl.innerHTML = `<span class="text-slate-600 text-sm font-bold">${locked ? '...' : 'پاسخ'}</span>`;
    }
  }

  if (numpadEl) {
    numpadEl.classList.toggle('spectator-locked', locked);
    numpadEl.querySelectorAll('button[data-key]').forEach((btn) => {
      btn.disabled = locked;
    });
  }
}

function pulseDisplayError() {
  const displayEl = document.getElementById('math-input-display');
  if (!displayEl) return;
  displayEl.classList.remove('animate-shake', 'border-rose-500');
  void displayEl.offsetWidth;
  displayEl.classList.add('animate-shake', 'border-rose-500');
  setTimeout(() => {
    displayEl.classList.remove('border-rose-500');
  }, 450);
}

// ==================== پردازش کلیدهای کیبورد عددی و ثبت پاسخ ====================
function handleMathKeyInput(key) {
  if (mathLocked) return;
  if (!state.match.active || state.match.phase !== 'playing' || state.match.game !== 'math') return;
  if (state.match.isOnline && !isMyOnlineTurn()) return;

  const challenge = state.match.currentChallenge;
  if (!challenge || challenge.type !== 'math') return;

  let currentInput = String(state.match.mathInput || '');

  if (/^[0-9]$/.test(key)) {
    if (currentInput.length >= 4) return;
    if (currentInput === '0') {
      currentInput = key;
    } else {
      currentInput += key;
    }

    state.match.mathInput = currentInput;
    sfx.click();
    haptic('light');
    renderMathChallenge(challenge, { locked: false });

    // ثبت سریع خودکار به محض تطابق کامل عدد واردشده با پاسخ صحیح
    if (Number(currentInput) === Number(challenge.answer)) {
      mathLocked = true;
      sfx.success();
      haptic('success');
      if (mathAnswerCallback) {
        mathAnswerCallback({
          isCorrect: true,
          userAnswer: currentInput,
          correctAnswer: challenge.correctAnswer
        });
      }
    }
    return;
  }

  if (key === 'clear') {
    if (!currentInput) return;
    state.match.mathInput = '';
    sfx.click();
    renderMathChallenge(challenge, { locked: false });
    return;
  }

  if (key === 'back') {
    if (!currentInput) return;
    state.match.mathInput = currentInput.slice(0, -1);
    sfx.click();
    renderMathChallenge(challenge, { locked: false });
    return;
  }

  if (key === 'submit') {
    if (!currentInput) {
      pulseDisplayError();
      return;
    }

    const isCorrect = Number(currentInput) === Number(challenge.answer);
    mathLocked = true;

    if (isCorrect) {
      sfx.success();
      haptic('success');
    } else {
      pulseDisplayError();
      sfx.error();
      haptic('error');
    }

    if (mathAnswerCallback) {
      mathAnswerCallback({
        isCorrect,
        userAnswer: currentInput,
        correctAnswer: challenge.correctAnswer
      });
    }
  }
}

// ==================== اتصال رویدادهای کیبورد لمسی و فیزیکی ====================
export function bindMathEvents(onAnswerSubmit) {
  mathAnswerCallback = typeof onAnswerSubmit === 'function' ? onAnswerSubmit : null;

  const numpadEl = document.getElementById('math-numpad');
  if (numpadEl) {
    numpadEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-key]');
      if (!btn || btn.disabled) return;
      handleMathKeyInput(btn.dataset.key);
    });
  }

  // پشتیبانی از کیبورد فیزیکی در دسکتاپ/تبلت
  document.addEventListener('keydown', (e) => {
    if (
      state.screen !== 'game' ||
      !state.match.active ||
      state.match.phase !== 'playing' ||
      state.match.game !== 'math' ||
      mathLocked
    ) {
      return;
    }

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      handleMathKeyInput(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleMathKeyInput('back');
    } else if (e.key === 'Escape' || e.key === 'Delete') {
      e.preventDefault();
      handleMathKeyInput('clear');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleMathKeyInput('submit');
    }
  });
}

// ==================== تصمیم‌گیری ربات هوشمند در بازی ریاضی ====================
export function pickMathBotAnswer(challenge) {
  const exact = Number(challenge?.answer || 0);
  const hit = Math.random() < 0.78;
  if (hit) {
    return { isCorrect: true, answer: exact };
  }

  const delta = (Math.random() < 0.5 ? 1 : -1) * randInt(1, 4);
  const wrongVal = Math.max(0, exact + delta === exact ? exact + 2 : exact + delta);
  return { isCorrect: false, answer: wrongVal };
}