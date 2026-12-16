// ==================== منطق بازی پنجم: جاسوس کلمات (کشف کلمه غریبه از بین ۴ گزینه) ====================
import { INPUT_GUARD_MS, escapeHtml } from '../config.js';
import { state } from '../state.js';
import { shuffleArray } from '../core/RoundManager.js';
import { sfx } from '../audio.js';
import { haptic } from '../telegram.js';

// بانک معماهای جاسوس کلمات: [رابطه پنهان، [۳ کلمه هم‌خانواده]، کلمه جاسوس (غریبه)]
const SPY_PUZZLES = [
  ['سیاره‌های منظومه شمسی', ['مریخ', 'زحل', 'مشتری'], 'ماه'],
  ['شاعران کلاسیک ایران', ['حافظ', 'سعدی', 'فردوسی'], 'ابن‌سینا'],
  ['فلزات', ['طلا', 'نقره', 'مس'], 'الماس'],
  ['پایتخت‌های اروپایی', ['پاریس', 'رم', 'برلین'], 'استانبول'],
  ['پستانداران دریایی', ['دلفین', 'نهنگ', 'فک'], 'کوسه'],
  ['سازهای زهی ایرانی', ['تار', 'سه‌تار', 'کمانچه'], 'نی'],
  ['اعداد اول', ['۷', '۱۱', '۱۳'], '۹'],
  ['فصل‌های سال', ['بهار', 'پاییز', 'زمستان'], 'مهر'],
  ['حیوانات بدون پا', ['مار', 'کرم', 'مارماهی'], 'مارمولک'],
  ['قاره‌های جهان', ['آسیا', 'اروپا', 'آفریقا'], 'گرینلند'],
  ['مرکبات', ['پرتقال', 'نارنگی', 'لیمو'], 'سیب'],
  ['نرم‌افزارهای مرورگر وب', ['کروم', 'فایرفاکس', 'سافاری'], 'تلگرام'],
  ['واحدهای اندازه‌گیری طول', ['متر', 'کیلومتر', 'سانتی‌متر'], 'کیلوگرم'],
  ['آثار معماری اصفهان', ['سی‌وسه‌پل', 'عالی‌قاپو', 'چهل‌ستون'], 'تخت جمشید'],
  ['گازهای تشکیل‌دهنده هوا', ['اکسیژن', 'نیتروژن', 'هلیوم'], 'جیوه'],
  ['زبان‌های برنامه‌نویسی', ['پایتون', 'جاوااسکریپت', 'کاتلین'], 'فتوشاپ'],
  ['جانوران شب‌زی', ['جغد', 'خفاش', 'جوجه‌تیغی'], 'عقاب'],
  ['ورزش‌های توپی', ['فوتبال', 'بسکتبال', 'والیبال'], 'کشتی'],
  ['نویسندگان جهان', ['داستایوفسکی', 'ویکتور هوگو', 'تولستوی'], 'بتهوون'],
  ['شهرهای ساحلی شمال ایران', ['رشت', 'ساری', 'انزلی'], 'شیراز'],
  ['رنگ‌های اصلی', ['قرمز', 'آبی', 'زرد'], 'سبز'],
  ['مهره‌های شطرنج', ['وزیر', 'رخ', 'فیل'], 'تاس'],
  ['اعضای دستگاه گوارش', ['معده', 'مری', 'روده'], 'ریه'],
  ['سلسله‌های ایرانی باستان', ['هخامنشیان', 'اشکانیان', 'ساسانیان'], 'صفویه'],
  ['واحدهای پول', ['یورو', 'دلار', 'ین'], 'وات'],
  ['دانشمندان فیزیک', ['اینشتین', 'نیوتن', 'تسلا'], 'پیکاسو'],
  ['پرندگان بدون پرواز', ['پنگوئن', 'شترمرغ', 'کیوی'], 'فلامینگو'],
  ['ادویه‌جات', ['زعفران', 'دارچین', 'زردچوبه'], 'کرفس'],
  ['وسیله‌های نقلیه ریلی', ['قطار', 'مترو', 'تراموا'], 'اتوبوس'],
  ['اجرام نورانی آسمان شب', ['ستاره', 'شهاب', 'دنباله‌دار'], 'سیاه‌چاله'],
  ['انواع نان سنتی ایرانی', ['سنگک', 'بربری', 'لواش'], 'باقلوا'],
  ['سیستم‌عامل‌های موبایل و کامپیوتر', ['اندروید', 'ویندوز', 'لینوکس'], 'اینستاگرام'],
  ['رودخانه‌های ایران', ['کارون', 'زاینده‌رود', 'سفیدرود'], 'نیل'],
  ['ویتامین‌های محلول در چربی', ['ویتامین A', 'ویتامین D', 'ویتامین E'], 'ویتامین C'],
  ['قهرمانان جام جهانی فوتبال', ['برزیل', 'آرژانتین', 'فرانسه'], 'هلند'],
  ['اشکال هندسی مسطح', ['مربع', 'مثلث', 'دایره'], 'مکعب'],
  ['حشرات', ['زنبور', 'مورچه', 'پروانه'], 'عنکبوت'],
  ['فیلم‌های اصغر فرهادی', ['جدایی نادر از سیمین', 'فروشنده', 'درباره الی'], 'بچه‌های آسمان'],
  ['ابزارهای نجاری', ['اره', 'چکش', 'رنده'], 'ملاقه'],
  ['دریاهای متصل به ایران', ['خلیج فارس', 'دریای عمان', 'دریای خزر'], 'دریای سرخ'],
  ['قمرهای منظومه شمسی', ['تیتان', 'گانیمد', 'اروپا'], 'عطارد'],
  ['سنگ‌های قیمتی', ['یاقوت', 'زمرد', 'فیروزه'], 'گرانیت'],
  ['نویسندگان معاصر ایران', ['سیمین دانشور', 'محمود دولت‌آبادی', 'صادق هدایت'], 'سهراب سپهری'],
  ['کلیدهای ترکیبی ویرایش متن', ['Ctrl+C', 'Ctrl+V', 'Ctrl+Z'], 'Alt+F4'],
  ['غذاهای سنتی ایران', ['قرمه‌سبزی', 'فسنجان', 'دیزی'], 'پیتزا'],
  ['کشورهای آسیای شرقی', ['ژاپن', 'کره جنوبی', 'چین'], 'نروژ'],
  ['حس‌های پنج‌گانه انسان', ['بینایی', 'شنوایی', 'بویایی'], 'تخیل'],
  ['مواد رسانا', ['مس', 'آلومینیوم', 'نقره'], 'شیشه'],
  ['کارگردانان سینما', ['کریستوفر نولان', 'استیون اسپیلبرگ', 'تارانتینو'], 'جانی دپ'],
  ['ماه‌های فصل بهار', ['فروردین', 'اردیبهشت', 'خرداد'], 'تیر']
];

let spyAnswerCallback = null;
let lastSpyIndex = -1;
let spyGuardUntil = 0;

// ==================== ساخت چالش جدید جاسوس کلمات ====================
export function createSpyChallenge() {
  let idx = Math.floor(Math.random() * SPY_PUZZLES.length);
  if (idx === lastSpyIndex && SPY_PUZZLES.length > 1) {
    idx = (idx + 1) % SPY_PUZZLES.length;
  }
  lastSpyIndex = idx;

  const [relation, trio, spyWord] = SPY_PUZZLES[idx];
  const options = shuffleArray([...trio, spyWord]);
  const spyIndex = options.indexOf(spyWord);

  return {
    type: 'spy',
    relation,
    options,
    spyIndex: spyIndex >= 0 ? spyIndex : 0,
    correctAnswer: `${spyWord} (بقیه: ${relation})`
  };
}

// ==================== رندر ۴ کارت کلمه در صفحه بازی ====================
export function renderSpyChallenge(
  challenge,
  { locked = false, selectedIndex = null, revealCorrect = false } = {}
) {
  if (!challenge) return;

  const hintEl = document.getElementById('spy-hint-badge');
  const gridEl = document.getElementById('spy-options-grid');
  if (!gridEl) return;

  if (!locked && !revealCorrect) {
    spyGuardUntil = Date.now() + INPUT_GUARD_MS;
  }

  if (hintEl) {
    hintEl.textContent = revealCorrect
      ? `وجه اشتراک: ${challenge.relation}`
      : 'کدام کلمه با ۳ تای دیگر هم‌خانواده نیست؟';
  }

  const options = Array.isArray(challenge.options) ? challenge.options.slice(0, 4) : [];

  gridEl.innerHTML = options
    .map((word, idx) => {
      const isSelected = selectedIndex === idx;
      const isSpy = idx === challenge.spyIndex;

      let cardStyle =
        'border-slate-700/90 bg-slate-900/90 hover:border-cyan-400/70 hover:bg-slate-800/90 text-white';
      let tagHtml = '';

      if (revealCorrect) {
        if (isSpy) {
          cardStyle = 'border-emerald-400 bg-emerald-500/20 text-emerald-100';
          tagHtml = '<span class="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-500 text-slate-950">🕵️ جاسوس</span>';
        } else if (isSelected && !isSpy) {
          cardStyle = 'border-rose-500 bg-rose-500/20 text-rose-100 animate-shake';
          tagHtml = '<span class="text-[10px] font-black px-2 py-0.5 rounded-md bg-rose-500 text-white">هم‌خانواده</span>';
        } else {
          cardStyle = 'border-slate-800/70 bg-slate-950/60 text-slate-500';
        }
      }

      const disabledAttr = locked || revealCorrect ? 'disabled' : '';
      const lockCls = locked && !revealCorrect ? 'spectator-locked' : '';

      return `
        <button
          type="button"
          data-spy-idx="${idx}"
          ${disabledAttr}
          class="option-btn ${lockCls} p-4 rounded-2xl border-2 ${cardStyle} flex flex-col items-center justify-center gap-1.5 min-h-[78px] text-center shadow-sm"
        >
          <span class="text-base sm:text-lg font-black leading-snug">${escapeHtml(word)}</span>
          ${tagHtml}
        </button>
      `;
    })
    .join('');
}

// ==================== اتصال رویداد کلیک کارت‌ها ====================
export function bindSpyEvents(onAnswerSubmit) {
  spyAnswerCallback = typeof onAnswerSubmit === 'function' ? onAnswerSubmit : null;

  const gridEl = document.getElementById('spy-options-grid');
  if (!gridEl) return;

  gridEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-spy-idx]');
    if (!btn || btn.disabled) return;
    if (Date.now() < spyGuardUntil) return;

    const chosenIdx = Number(btn.dataset.spyIdx);
    const challenge = state.match.currentChallenge;
    if (!challenge || challenge.type !== 'spy') return;

    const isCorrect = chosenIdx === challenge.spyIndex;

    renderSpyChallenge(challenge, {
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

    if (spyAnswerCallback) {
      spyAnswerCallback({
        isCorrect,
        chosenIndex: chosenIdx,
        correctAnswer: challenge.correctAnswer
      });
    }
  });
}

// ==================== تصمیم‌گیری ربات هوشمند در جاسوس کلمات ====================
export function pickSpyBotAnswer(challenge) {
  if (!challenge || !Array.isArray(challenge.options)) return 0;

  const hit = Math.random() < 0.76;
  if (hit) {
    return challenge.spyIndex;
  }

  const wrongIndices = [0, 1, 2, 3].filter((i) => i !== challenge.spyIndex);
  return wrongIndices[Math.floor(Math.random() * wrongIndices.length)] ?? 0;
}