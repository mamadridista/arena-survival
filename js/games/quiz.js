// ==================== منطق بازی کوییز بقا (لود تنبل ۵۰۰ سوال سطح متوسط + ۴ گزینه) ====================
import { GAME_MODES, toPersianDigits, escapeHtml } from '../config.js';
import { state } from '../state.js';
import { shuffleArray } from '../core/roundManager.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

// سوالات پشتیبان اضطراری (فقط در صورت قطع شبکه هنگام دریافت فایل‌های JSON)
const FALLBACK_QUESTIONS = [
  { c: '🌍 جغرافیا', q: 'بلندترین قله ایران کدام است؟', o: ['دماوند', 'علم‌کوه', 'سبلان', 'دنا'], a: 0 },
  { c: '🧪 علوم', q: 'نماد شیمیایی عنصر طلا چیست؟', o: ['Au', 'Ag', 'Fe', 'Pt'], a: 0 },
  { c: '🌌 نجوم', q: 'بزرگ‌ترین سیاره منظومه شمسی کدام است؟', o: ['مشتری', 'زحل', 'مریخ', 'نپتون'], a: 0 },
  { c: '🏛️ تاریخ', q: 'تخت جمشید به دستور کدام پادشاه هخامنشی ساخته شد؟', o: ['داریوش بزرگ', 'کوروش بزرگ', 'خشایارشا', 'کمبوجیه'], a: 0 },
  { c: '🧬 زیست', q: 'بزرگ‌ترین جانور زنده کره زمین کدام است؟', o: ['نهنگ آبی', 'فیل آفریقایی', 'کوسه نهنگ', 'زرافه'], a: 0 },
  { c: '📖 ادبیات', q: 'کتاب گلستان و بوستان اثر کدام شاعر است؟', o: ['سعدی شیرازی', 'حافظ شیرازی', 'فردوسی', 'مولوی'], a: 0 },
  { c: '⚽ ورزش', q: 'کدام کشور بیشترین قهرمانی جام جهانی فوتبال را دارد؟', o: ['برزیل', 'آلمان', 'ایتالیا', 'آرژانتین'], a: 0 },
  { c: '💻 فناوری', q: 'بنیان‌گذار تلگرام چه کسی است؟', o: ['پاول دورف', 'مارک زاکربرگ', 'ایلان ماسک', 'جک دورسی'], a: 0 }
];

let quizAnswerCallback = null;
let partLoadOrder = [];

// نرمال‌سازی ساختار سوال (پشتیبانی از فرمت آرایه فشرده و آبجکت)
function normalizeQuestionItem(raw, globalIdx) {
  if (!raw) return null;

  // فرمت آرایه: [دسته، متن سوال، پاسخ صحیح، غلط ۱، غلط ۲، غلط ۳]
  if (Array.isArray(raw) && raw.length >= 6) {
    return {
      idx: globalIdx,
      category: String(raw[0] || '🧠 عمومی'),
      question: String(raw[1] || ''),
      correctText: String(raw[2] || ''),
      allOptions: [String(raw[2]), String(raw[3]), String(raw[4]), String(raw[5])]
    };
  }

  // فرمت آبجکت: { c, q, o: [4 options], a: correctIndex }
  if (typeof raw === 'object' && Array.isArray(raw.o) && raw.o.length >= 4) {
    const correctIdx = Math.max(0, Math.min(3, Number(raw.a || 0)));
    return {
      idx: globalIdx,
      category: String(raw.c || '🧠 عمومی'),
      question: String(raw.q || ''),
      correctText: String(raw.o[correctIdx]),
      allOptions: raw.o.slice(0, 4).map(String)
    };
  }

  return null;
}

// ==================== لود تنبل (Lazy Load) بسته‌های ۱۰۰ سوالی ====================
async function loadNextQuizPart() {
  const totalParts = GAME_MODES.quiz.totalParts || 5;

  if (partLoadOrder.length === 0) {
    partLoadOrder = shuffleArray([1, 2, 3, 4, 5].slice(0, totalParts));
  }

  const nextPart = partLoadOrder.find((p) => !state.dataCache.quizLoadedParts[p]);
  if (!nextPart) return false;

  state.dataCache.quizLoadedParts[nextPart] = true;

  try {
    const res = await fetch(`./data/quiz/part${nextPart}.json`, { cache: 'default' });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);

    const rawList = await res.json();
    if (!Array.isArray(rawList)) throw new Error('INVALID_QUIZ_JSON');

    let startIdx = state.dataCache.quizBank.length;
    rawList.forEach((item) => {
      const normalized = normalizeQuestionItem(item, startIdx);
      if (normalized) {
        state.dataCache.quizBank.push(normalized);
        startIdx++;
      }
    });

    return true;
  } catch (err) {
    state.dataCache.quizLoadedParts[nextPart] = false;
    return false;
  }
}

export async function ensureQuizDataLoaded(usedIndices = []) {
  // اگر هنوز هیچ بسته‌ای لود نشده، اولین بسته ۱۰۰ سوالی تصادفی را لود کن
  if (state.dataCache.quizBank.length === 0) {
    const loaded = await loadNextQuizPart();
    if (!loaded && state.dataCache.quizBank.length === 0) {
      FALLBACK_QUESTIONS.forEach((item, i) => {
        const norm = normalizeQuestionItem(item, i);
        if (norm) state.dataCache.quizBank.push(norm);
      });
    }
  }

  // اگر کمتر از ۱۵ سوال استفاده‌نشده باقی مانده بود، بسته بعدی را در پس‌زمینه لود کن
  const remainingCount = state.dataCache.quizBank.length - usedIndices.length;
  if (remainingCount < 15) {
    await loadNextQuizPart();
  }
}

// ==================== ساخت چالش جدید کوییز (۴ گزینه‌ای بدون تکرار) ====================
export async function createQuizChallenge(usedIndices = []) {
  await ensureQuizDataLoaded(usedIndices);

  const bank = state.dataCache.quizBank;
  const usedSet = new Set(usedIndices);

  let available = bank.filter((q) => !usedSet.has(q.idx));
  if (available.length === 0) {
    // اگر کل ۵۰۰ سوال در یک مسابقه طولانی تمام شد، چرخه را ریست کن
    usedIndices.length = 0;
    available = bank;
  }

  const picked = available[Math.floor(Math.random() * available.length)];
  usedIndices.push(picked.idx);

  // درهم‌سازی ترتیب ۴ گزینه برای نمایش یکسان روی تمام گوشی‌های اتاق
  const shuffledOptions = shuffleArray(picked.allOptions);
  const correctIndex = shuffledOptions.indexOf(picked.correctText);

  return {
    type: 'quiz',
    sourceIndex: picked.idx,
    category: picked.category,
    question: picked.question,
    options: shuffledOptions,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    correctAnswer: picked.correctText
  };
}

// ==================== رندر سوال و ۴ گزینه در صفحه بازی ====================
export function renderQuizChallenge(challenge, { locked = false, selectedIndex = null, revealCorrect = false } = {}) {
  if (!challenge) return;

  const badgeEl = document.getElementById('quiz-category-badge');
  const questionEl = document.getElementById('quiz-question-text');
  const gridEl = document.getElementById('quiz-options-grid');

  if (badgeEl) badgeEl.textContent = challenge.category || '🧠 عمومی';
  if (questionEl) questionEl.textContent = challenge.question || '';
  if (!gridEl) return;

  const options = Array.isArray(challenge.options) ? challenge.options.slice(0, 4) : [];

  gridEl.innerHTML = options
    .map((optText, idx) => {
      const isSelected = selectedIndex === idx;
      const isCorrect = idx === challenge.correctIndex;

      let cardStyle =
        'border-slate-700/90 bg-slate-900/90 hover:border-cyan-400/70 hover:bg-slate-800/90 text-white';
      let badgeStyle = 'bg-slate-800 text-cyan-300 border-slate-700';

      if (revealCorrect) {
        if (isCorrect) {
          cardStyle = 'border-emerald-400 bg-emerald-500/20 text-emerald-100';
          badgeStyle = 'bg-emerald-500 text-slate-950 border-emerald-400';
        } else if (isSelected && !isCorrect) {
          cardStyle = 'border-rose-500 bg-rose-500/20 text-rose-100 animate-shake';
          badgeStyle = 'bg-rose-500 text-white border-rose-400';
        } else {
          cardStyle = 'border-slate-800/70 bg-slate-950/60 text-slate-500';
          badgeStyle = 'bg-slate-900 text-slate-600 border-slate-800';
        }
      }

      const disabledAttr = locked || revealCorrect ? 'disabled' : '';
      const lockCls = locked && !revealCorrect ? 'spectator-locked' : '';

      return `
        <button
          type="button"
          data-quiz-idx="${idx}"
          ${disabledAttr}
          class="option-btn ${lockCls} w-full p-3.5 rounded-2xl border-2 ${cardStyle} flex items-center gap-3 text-right shadow-sm"
        >
          <span class="w-8 h-8 rounded-xl border ${badgeStyle} text-xs font-black flex items-center justify-center shrink-0">
            ${toPersianDigits(idx + 1)}
          </span>
          <span class="text-sm sm:text-[15px] font-extrabold leading-snug flex-1">${escapeHtml(optText)}</span>
        </button>
      `;
    })
    .join('');
}

// ==================== اتصال کلیک گزینه‌ها ====================
export function bindQuizEvents(onAnswerSubmit) {
  quizAnswerCallback = typeof onAnswerSubmit === 'function' ? onAnswerSubmit : null;

  const gridEl = document.getElementById('quiz-options-grid');
  if (!gridEl) return;

  gridEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-quiz-idx]');
    if (!btn || btn.disabled) return;

    const chosenIdx = Number(btn.dataset.quizIdx);
    const challenge = state.match.currentChallenge;
    if (!challenge || challenge.type !== 'quiz') return;

    const isCorrect = chosenIdx === challenge.correctIndex;

    // نمایش فوری نتیجه روی دکمه‌ها
    renderQuizChallenge(challenge, {
      locked: true,
      selectedIndex: chosenIdx,
      revealCorrect: true
    });

    if (isCorrect) {
      sfx.success();
      haptic('success');
    } else {
      sfx.error();
      haptic('error');
    }

    if (quizAnswerCallback) {
      quizAnswerCallback({
        isCorrect,
        chosenIndex: chosenIdx,
        correctAnswer: challenge.correctAnswer
      });
    }
  });
}

// ==================== تصمیم‌گیری ربات هوشمند در کوییز ====================
export function pickQuizBotAnswer(challenge) {
  if (!challenge || !Array.isArray(challenge.options)) return 0;

  // ربات با احتمال ۷۴٪ پاسخ درست و ۲۶٪ گزینه غلط تصادفی انتخاب می‌کند
  const hit = Math.random() < 0.74;
  if (hit) {
    return challenge.correctIndex;
  }

  const wrongIndices = [0, 1, 2, 3].filter((i) => i !== challenge.correctIndex);
  return wrongIndices[Math.floor(Math.random() * wrongIndices.length)] ?? 0;
}