// ==================== منطق بازی بمب کلمات دسته‌بندی‌شده (حفظ کامل گیم‌پلی + پیشنهاد کلمه) ====================
import {
  WORD_CATEGORIES,
  WORD_MAX_LIVES,
  WORD_ERROR_PENALTY_SEC,
  toPersianDigits,
  escapeHtml
} from '../config.js';
import { state, getCurrentTurnPlayer } from '../state.js';
import { submitWordSuggestion } from '../online/reactions.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

// فرهنگ لغت پشتیبان اضطراری (در صورت عدم دسترسی به data/words.json)
const FALLBACK_WORDS_DICT = {
  food: ['سیب', 'بستنی', 'انار', 'رشته', 'هندوانه', 'نارنگی', 'کباب', 'بادام', 'ماست', 'توت', 'خرما', 'آش', 'شیرینی', 'یخ'],
  animal: ['شیر', 'روباه', 'هدهد', 'دلفین', 'نهنگ', 'گربه', 'هدیه', 'اسب', 'ببر', 'راکون', 'نمر', 'مار', 'زرافه', 'فیل'],
  place: ['تهران', 'نیشابور', 'رشت', 'تبریز', 'زنجان', 'نجف', 'فارس', 'ساری', 'یزد', 'دماوند', 'مشهد', 'اصفهان', 'شیراز'],
  object: ['کتاب', 'بخاری', 'یخچال', 'لیوان', 'نردبان', 'میز', 'زنگ', 'گوشی', 'صندلی', 'دفتر', 'مداد', 'چتر', 'ساعت'],
  name: ['آرش', 'شیرین', 'نیما', 'امیر', 'رضا', 'سارا', 'کیان', 'نرگس', 'سهراب', 'بهرام', 'مریم', 'مهرداد', 'دارا']
};

const STARTER_POOL = [
  { word: 'سیب', categoryId: 'food' },
  { word: 'تهران', categoryId: 'place' },
  { word: 'کتاب', categoryId: 'object' },
  { word: 'آرش', categoryId: 'name' },
  { word: 'شیر', categoryId: 'animal' },
  { word: 'انار', categoryId: 'food' },
  { word: 'رشت', categoryId: 'place' }
];

let wordsHandlers = {
  onSuccess: null,
  onMistake: null,
  onOutOfLives: null
};

// نرمال‌سازی حروف فارسی و عربی برای تطابق دقیق کلمات
export function normalizePersianWord(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/ۀ/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/إ|أ/g, 'ا');
}

// نرمال‌سازی حرف اول و آخر (یکسان‌سازی «آ» و «ا» برای روان‌تر شدن بازی)
function normalizeEdgeLetter(ch) {
  const norm = normalizePersianWord(ch);
  if (norm === 'آ') return 'ا';
  return norm;
}

function getFirstLetter(word) {
  const clean = normalizePersianWord(word).replace(/\s/g, '');
  if (!clean) return '';
  return clean[0] === 'آ' ? 'آ' : clean[0];
}

function getLastLetter(word) {
  const clean = normalizePersianWord(word).replace(/\s/g, '');
  if (!clean) return '';
  const last = clean[clean.length - 1];
  return last === 'آ' ? 'ا' : last;
}

// ==================== بارگذاری فرهنگ لغت ۵ دسته‌ای از data/words.json ====================
export async function ensureWordsDataLoaded() {
  if (state.dataCache.wordsDict) return state.dataCache.wordsDict;

  try {
    const res = await fetch('./data/words.json', { cache: 'default' });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const json = await res.json();

    const normalizedDict = {};
    WORD_CATEGORIES.forEach((cat) => {
      const list = Array.isArray(json[cat.id]) ? json[cat.id] : [];
      const uniqueSet = new Set();
      list.forEach((w) => {
        const nw = normalizePersianWord(w);
        if (nw.length >= 2) uniqueSet.add(nw);
      });
      normalizedDict[cat.id] = Array.from(uniqueSet);
    });

    state.dataCache.wordsDict = normalizedDict;
    return normalizedDict;
  } catch (err) {
    state.dataCache.wordsDict = FALLBACK_WORDS_DICT;
    return FALLBACK_WORDS_DICT;
  }
}

function getCategoryMeta(categoryId) {
  return WORD_CATEGORIES.find((c) => c.id === categoryId) || WORD_CATEGORIES[0];
}

function findMatchingWords(dict, requiredLetter, categoryId, usedSet) {
  const reqNorm = normalizeEdgeLetter(requiredLetter);
  const list = dict?.[categoryId] || [];
  return list.filter((w) => {
    if (usedSet.has(w)) return false;
    const first = normalizeEdgeLetter(w[0]);
    return first === reqNorm;
  });
}

// انتخاب دسته‌بندی بعدی به شکلی که حتماً کلمه معتبری با آن حرف در فرهنگ لغت وجود داشته باشد
function pickCategoryWithAvailableWord(dict, requiredLetter, usedSet) {
  const shuffledCats = [...WORD_CATEGORIES].sort(() => Math.random() - 0.5);
  for (const cat of shuffledCats) {
    const matches = findMatchingWords(dict, requiredLetter, cat.id, usedSet);
    if (matches.length > 0) {
      return cat;
    }
  }
  return shuffledCats[0];
}

// ==================== ساخت چالش شروع راند در بمب کلمات ====================
export async function createInitialWordChallenge() {
  const dict = await ensureWordsDataLoaded();
  const starter = STARTER_POOL[Math.floor(Math.random() * STARTER_POOL.length)];
  const startWord = normalizePersianWord(starter.word);
  const nextLetter = getLastLetter(startWord) || 'ب';
  const usedSet = new Set([startWord]);
  const nextCat = pickCategoryWithAvailableWord(dict, nextLetter, usedSet);

  return {
    type: 'words',
    requiredLetter: nextLetter,
    categoryId: nextCat.id,
    categoryLabel: nextCat.label,
    seedWord: startWord
  };
}

// ==================== ساخت چالش نوبت بعدی پس از ثبت کلمه صحیح ====================
export async function createNextWordChallenge(acceptedWord, usedWords = []) {
  const dict = await ensureWordsDataLoaded();
  const cleanAccepted = normalizePersianWord(acceptedWord);
  const nextLetter = getLastLetter(cleanAccepted) || 'ا';
  const usedSet = new Set(usedWords.map(normalizePersianWord));
  usedSet.add(cleanAccepted);

  const nextCat = pickCategoryWithAvailableWord(dict, nextLetter, usedSet);

  return {
    type: 'words',
    requiredLetter: nextLetter,
    categoryId: nextCat.id,
    categoryLabel: nextCat.label
  };
}

// ==================== نمایش و مخفی‌سازی هشدار خطا + دکمه پیشنهاد کلمه ====================
export function showWordInlineAlert(message, { showSuggest = false, rejectedWord = '' } = {}) {
  const box = document.getElementById('word-inline-alert');
  const textEl = document.getElementById('word-inline-alert-text');
  const suggestBtn = document.getElementById('word-suggest-btn');
  if (!box || !textEl) return;

  if (state.timers.alertTimeout) {
    clearTimeout(state.timers.alertTimeout);
    state.timers.alertTimeout = null;
  }

  box.className =
    'text-xs font-bold px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-center justify-between gap-2 animate-pop';
  textEl.textContent = message;

  if (suggestBtn) {
    if (showSuggest && rejectedWord) {
      state.match.lastRejectedWord = rejectedWord;
      suggestBtn.classList.remove('hidden');
      suggestBtn.disabled = false;
      suggestBtn.textContent = '+ پیشنهاد کلمه';
    } else {
      state.match.lastRejectedWord = null;
      suggestBtn.classList.add('hidden');
    }
  }

  state.timers.alertTimeout = setTimeout(() => {
    box.classList.add('hidden');
  }, 3600);
}

export function hideWordInlineAlert() {
  const box = document.getElementById('word-inline-alert');
  if (box) box.classList.add('hidden');
}

// ==================== رندر وضعیت بازی کلمات در صفحه ====================
export function renderWordsChallenge(challenge, { locked = false } = {}) {
  if (!challenge) return;

  const letterEl = document.getElementById('word-required-letter');
  const catEl = document.getElementById('word-required-category');
  const chainEl = document.getElementById('word-chain-list');
  const livesEl = document.getElementById('word-lives-badge');
  const hintBtn = document.getElementById('word-hint-btn');
  const inputEl = document.getElementById('word-input');
  const submitBtn = document.getElementById('word-submit-btn');

  if (letterEl) letterEl.textContent = challenge.requiredLetter || 'ا';
  if (catEl) {
    const meta = getCategoryMeta(challenge.categoryId);
    catEl.textContent = challenge.categoryLabel || meta.label;
  }

  // نمایش زنجیره ۴ کلمه اخیر
  if (chainEl) {
    const recent = (state.match.wordChain || []).slice(-4);
    chainEl.innerHTML = recent
      .map((w, idx) => {
        const isLast = idx === recent.length - 1;
        const cls = isLast
          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 font-black'
          : 'bg-slate-900 border-slate-800 text-slate-400 font-bold';
        return `<span class="px-2.5 py-1 rounded-lg border text-xs ${cls}">${escapeHtml(w)}</span>`;
      })
      .join('');
  }

  // نمایش جان‌های باقیمانده (حداکثر ۳ جان)
  if (livesEl) {
    const lives = Math.max(0, Math.min(WORD_MAX_LIVES, Number(state.match.wordLives ?? WORD_MAX_LIVES)));
    const hearts = '❤️'.repeat(lives) + '🖤'.repeat(WORD_MAX_LIVES - lives);
    livesEl.textContent = hearts;
  }

  // کنترل دکمه راهنما (۱ بار برای هر بازیکن در کل مسابقه)
  const currentPlayer = getCurrentTurnPlayer();
  if (hintBtn) {
    hintBtn.disabled = locked || Boolean(currentPlayer?.hintUsed);
  }

  if (inputEl) {
    inputEl.disabled = locked;
    inputEl.placeholder = locked
      ? 'منتظر نوبت خود بمانید...'
      : `کلمه با «${challenge.requiredLetter}»...`;
    if (!locked && document.activeElement !== inputEl) {
      inputEl.focus({ preventScroll: true });
    }
  }

  if (submitBtn) {
    submitBtn.disabled = locked;
  }
}

// ==================== اعتبارسنجی کلمه واردشده ====================
export async function validateSubmittedWord(rawInput, challenge, usedWords = []) {
  const dict = await ensureWordsDataLoaded();
  const cleanWord = normalizePersianWord(rawInput);

  if (!cleanWord || cleanWord.length < 2) {
    return { valid: false, reason: 'کلمه باید حداقل ۲ حرف باشد!', notInDict: false };
  }

  if (!/^[\u0600-\u06FF\s]+$/.test(cleanWord)) {
    return { valid: false, reason: 'فقط حروف فارسی مجاز است!', notInDict: false };
  }

  const expectedFirst = normalizeEdgeLetter(challenge.requiredLetter);
  const actualFirst = normalizeEdgeLetter(getFirstLetter(cleanWord));
  if (actualFirst !== expectedFirst) {
    return {
      valid: false,
      reason: `کلمه باید با «${challenge.requiredLetter}» شروع شود!`,
      notInDict: false
    };
  }

  const usedSet = new Set(usedWords.map(normalizePersianWord));
  if (usedSet.has(cleanWord)) {
    return {
      valid: false,
      reason: `«${cleanWord}» قبلاً در این راند گفته شده است!`,
      notInDict: false
    };
  }

  const categoryList = dict?.[challenge.categoryId] || [];
  if (!categoryList.includes(cleanWord)) {
    return {
      valid: false,
      reason: `«${cleanWord}» در دسته ${challenge.categoryLabel} نیست!`,
      notInDict: true,
      cleanWord
    };
  }

  return {
    valid: true,
    cleanWord
  };
}

// ==================== اتصال رویدادهای فرم، راهنما و پیشنهاد کلمه ====================
export function bindWordsEvents({ onSuccess, onMistake, onOutOfLives } = {}) {
  wordsHandlers.onSuccess = typeof onSuccess === 'function' ? onSuccess : null;
  wordsHandlers.onMistake = typeof onMistake === 'function' ? onMistake : null;
  wordsHandlers.onOutOfLives = typeof onOutOfLives === 'function' ? onOutOfLives : null;

  const form = document.getElementById('word-form');
  const inputEl = document.getElementById('word-input');
  const hintBtn = document.getElementById('word-hint-btn');
  const suggestBtn = document.getElementById('word-suggest-btn');

  if (form && inputEl) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (inputEl.disabled) return;

      const challenge = state.match.currentChallenge;
      if (!challenge || challenge.type !== 'words') return;

      const rawVal = inputEl.value;
      const result = await validateSubmittedWord(rawVal, challenge, state.match.usedWords);

      if (result.valid) {
        inputEl.value = '';
        hideWordInlineAlert();
        sfx.success();
        haptic('success');

        if (wordsHandlers.onSuccess) {
          wordsHandlers.onSuccess(result.cleanWord);
        }
        return;
      }

      // خطا: کسر ۱ جان و کسر ۲ ثانیه از بمب
      sfx.error();
      haptic('error');

      const nextLives = Math.max(0, Number(state.match.wordLives ?? WORD_MAX_LIVES) - 1);
      state.match.wordLives = nextLives;

      if (state.match.roundEndsAt > 0) {
        state.match.roundEndsAt = Math.max(
          Date.now(),
          state.match.roundEndsAt - WORD_ERROR_PENALTY_SEC * 1000
        );
      }

      renderWordsChallenge(challenge, { locked: false });
      inputEl.classList.remove('animate-shake');
      void inputEl.offsetWidth;
      inputEl.classList.add('animate-shake');

      if (nextLives <= 0) {
        if (wordsHandlers.onOutOfLives) {
          wordsHandlers.onOutOfLives(result.reason);
        }
      } else {
        showWordInlineAlert(
          `${result.reason} (${toPersianDigits(WORD_ERROR_PENALTY_SEC)}− ثانیه)`,
          {
            showSuggest: Boolean(result.notInDict),
            rejectedWord: result.cleanWord || normalizePersianWord(rawVal)
          }
        );
        if (wordsHandlers.onMistake) {
          wordsHandlers.onMistake({
            reason: result.reason,
            remainingLives: nextLives,
            newRoundEndsAt: state.match.roundEndsAt
          });
        }
      }
    });
  }

  // دکمه راهنما (۱ بار در کل مسابقه برای هر بازیکن)
  if (hintBtn && inputEl) {
    hintBtn.addEventListener('click', async () => {
      if (hintBtn.disabled) return;
      const challenge = state.match.currentChallenge;
      const currentPlayer = getCurrentTurnPlayer();
      if (!challenge || !currentPlayer || currentPlayer.hintUsed) return;

      const dict = await ensureWordsDataLoaded();
      const usedSet = new Set((state.match.usedWords || []).map(normalizePersianWord));
      const matches = findMatchingWords(dict, challenge.requiredLetter, challenge.categoryId, usedSet);

      if (matches.length === 0) {
        showWordInlineAlert('کلمه‌ای برای راهنمایی یافت نشد!');
        return;
      }

      currentPlayer.hintUsed = true;
      hintBtn.disabled = true;
      const suggestion = matches[Math.floor(Math.random() * matches.length)];
      inputEl.value = suggestion;
      inputEl.focus();
      sfx.click();
      haptic('light');
    });
  }

  // دکمه کوچک «+ پیشنهاد کلمه» وقتی کلمه در فرهنگ لغت نباشد
  if (suggestBtn) {
    suggestBtn.addEventListener('click', async () => {
      const wordToSuggest = state.match.lastRejectedWord;
      const categoryId = state.match.currentChallenge?.categoryId;
      if (!wordToSuggest || suggestBtn.disabled) return;

      suggestBtn.disabled = true;
      suggestBtn.textContent = 'در حال ثبت...';
      const ok = await submitWordSuggestion(wordToSuggest, categoryId);
      suggestBtn.textContent = ok ? 'ثبت شد ✓' : 'خطا';
      sfx.click();
    });
  }
}

// ==================== تصمیم‌گیری ربات هوشمند در بازی کلمات ====================
export async function pickWordBotMove(challenge, usedWords = []) {
  const dict = await ensureWordsDataLoaded();
  const usedSet = new Set(usedWords.map(normalizePersianWord));
  const matches = findMatchingWords(dict, challenge.requiredLetter, challenge.categoryId, usedSet);

  // ربات با احتمال ۸۲٪ (در صورت وجود کلمه) کلمه معتبر می‌گوید
  if (matches.length > 0 && Math.random() < 0.82) {
    const picked = matches[Math.floor(Math.random() * matches.length)];
    return { success: true, word: picked };
  }

  return {
    success: false,
    reason: `کلمه‌ای با حرف «${challenge.requiredLetter}» پیدا نکرد!`
  };
}