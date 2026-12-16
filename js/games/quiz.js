// ==================== منطق بازی کوییز بقا (توزیع متوازن بین تمام موضوعات + ۴ گزینه بدون تکرار) ====================
import { GAME_MODES, toPersianDigits, escapeHtml } from '../config.js';
import { state } from '../state.js';
import { shuffleArray } from '../core/RoundManager.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

// سوالات پشتیبان اضطراری (فقط در صورت قطع شبکه هنگام دریافت فایل‌های JSON)
const FALLBACK_QUESTIONS = [
  { c: '🌍 جغرافیا و ایران', q: 'بلندترین قله ایران کدام است؟', o: ['دماوند', 'علم‌کوه', 'سبلان', 'دنا'], a: 0 },
  { c: '🧪 علوم و فیزیک', q: 'نماد شیمیایی عنصر طلا چیست؟', o: ['Au', 'Ag', 'Fe', 'Pt'], a: 0 },
  { c: '🌌 نجوم و فضا', q: 'بزرگ‌ترین سیاره منظومه شمسی کدام است؟', o: ['مشتری', 'زحل', 'مریخ', 'نپتون'], a: 0 },
  { c: '🏛️ تاریخ', q: 'تخت جمشید به دستور کدام پادشاه هخامنشی ساخته شد؟', o: ['داریوش بزرگ', 'کوروش بزرگ', 'خشایارشا', 'کمبوجیه'], a: 0 },
  { c: '🧬 زیست و طبیعت', q: 'بزرگ‌ترین جانور زنده کره زمین کدام است؟', o: ['نهنگ آبی', 'فیل آفریقایی', 'کوسه نهنگ', 'زرافه'], a: 0 },
  { c: '📖 ادبیات و هنر', q: 'کتاب گلستان و بوستان اثر کدام شاعر است؟', o: ['سعدی شیرازی', 'حافظ شیرازی', 'فردوسی', 'مولوی'], a: 0 },
  { c: '🎬 سینما و موسیقی', q: 'کدام فیلم ایرانی اولین جایزه اسکار را کسب کرد؟', o: ['جدایی نادر از سیمین', 'فروشنده', 'بچه‌های آسمان', 'طعم گیلاس'], a: 0 },
  { c: '💡 اطلاعات عمومی', q: 'گران‌ترین ادویه جهان که به «طلای سرخ» معروف است چیست؟', o: ['زعفران', 'هل', 'وانیل', 'دارچین'], a: 0 }
];

let quizAnswerCallback = null;
let loadAllPromise = null;
let lastPickedCategory = '';

// نرمال‌سازی ساختار سوال (پشتیبانی از فرمت آرایه فشرده و آبجکت)
function normalizeQuestionItem(raw, globalIdx) {
  if (!raw) return null;

  // فرمت آرایه: [دسته، متن سوال، پاسخ صحیح، غلط ۱، غلط ۲، غلط ۳]
  if (Array.isArray(raw) && raw.length >= 6) {
    return {
      idx: globalIdx,
      category: String(raw[0] || '💡 اطلاعات عمومی'),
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
      category: String(raw.c || '💡 اطلاعات عمومی'),
      question: String(raw.q || ''),
      correctText: String(raw.o[correctIdx]),
      allOptions: raw.o.slice(0, 4).map(String)
    };
  }

  return null;
}

// ==================== بارگذاری همزمان تمام ۵ بسته سوال برای پوشش کامل همه موضوعات ====================
async function loadAllQuizParts() {
  if (loadAllPromise) return loadAllPromise;

  loadAllPromise = (async () => {
    const totalParts = GAME_MODES.quiz.totalParts || 5;
    const partNumbers = Array.from({ length: totalParts }, (_, i) => i + 1);

    const results = await Promise.allSettled(
      partNumbers.map(async (partNum) => {
        if (state.dataCache.quizLoadedParts[partNum]) return [];
        const res = await fetch(`./data/quiz/part${partNum}.json`, { cache: 'default' });
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        const rawList = await res.json();
        if (!Array.isArray(rawList)) throw new Error('INVALID_QUIZ_JSON');
        state.dataCache.quizLoadedParts[partNum] = true;
        return rawList;
      })
    );

    let nextIdx = state.dataCache.quizBank.length;
    results.forEach((result) => {
      if (result.status === 'fulfilled' && Array.isArray(result.value)) {
        result.value.forEach((item) => {
          const norm = normalizeQuestionItem(item, nextIdx);
          if (norm) {
            state.dataCache.quizBank.push(norm);
            nextIdx++;
          }
        });
      }
    });

    if (state.dataCache.quizBank.length === 0) {
      FALLBACK_QUESTIONS.forEach((item, i) => {
        const norm = normalizeQuestionItem(item, i);
        if (norm) state.dataCache.quizBank.push(norm);
      });
    }

    loadAllPromise = null;
    return true;
  })();

  return loadAllPromise;
}

export async function ensureQuizDataLoaded() {
  const totalParts = GAME_MODES.quiz.totalParts || 5;
  const loadedCount = Object.values(state.dataCache.quizLoadedParts).filter(Boolean).length;
  if (state.dataCache.quizBank.length > 0 && loadedCount >= totalParts) {
    return;
  }
  await loadAllQuizParts();
}

// ==================== انتخاب متوازن سوال از بین تمام موضوعات بدون تکرار ====================
export async function createQuizChallenge(usedIndices = []) {
  await ensureQuizDataLoaded();

  const bank = state.dataCache.quizBank;
  const usedSet = new Set(usedIndices);

  let available = bank.filter((q) => !usedSet.has(q.idx));
  if (available.length === 0) {
    usedIndices.length = 0;
    available = bank;
  }

  // انتخاب ابتدا از بین دسته‌بندی‌های متنوع تا سوالات فقط از یک موضوع نیایند
  const categoriesMap = new Map();
  available.forEach((q) => {
    const cat = q.category || 'عمومی';
    if (!categoriesMap.has(cat)) categoriesMap.set(cat, []);
    categoriesMap.get(cat).push(q);
  });

  const allCategories = Array.from(categoriesMap.keys());
  const otherCategories = allCategories.filter((c) => c !== lastPickedCategory);
  const candidateCategories = otherCategories.length > 0 ? otherCategories : allCategories;

  const chosenCategory =
    candidateCategories[Math.floor(Math.random() * candidateCategories.length)];
  lastPickedCategory = chosenCategory;

  const pool = categoriesMap.get(chosenCategory) || available;
  const picked = pool[Math.floor(Math.random() * pool.length)];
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

  if (badgeEl) badgeEl.textContent = challenge.category || '💡 اطلاعات عمومی';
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

  const hit = Math.random() < 0.74;
  if (hit) {
    return challenge.correctIndex;
  }

  const wrongIndices = [0, 1, 2, 3].filter((i) => i !== challenge.correctIndex);
  return wrongIndices[Math.floor(Math.random() * wrongIndices.length)] ?? 0;
}