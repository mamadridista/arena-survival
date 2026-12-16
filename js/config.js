// ==================== تنظیمات اصلی، ثابت‌های زمانی و پیکربندی Firebase و تلگرام ====================

export const APP_ID = 'arena-baqa-telegram';

// ⚠️ تنظیمات پروژه Firebase خود را اینجا قرار دهید:
export const EXTERNAL_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDJPqm2rS8vaZRgpuOgMtVGpCt8B-WjIcE",
  authDomain: "arena-baqa.firebaseapp.com",
  projectId: "arena-baqa",
  storageBucket: "arena-baqa.firebasestorage.app",
  messagingSenderId: "645232865127",
  appId: "1:645232865127:web:2779e867cab45180b889c2",
  measurementId: "G-1P1P039P5H"
};

// ⚠️ یوزرنیم ربات تلگرام (بدون @) و نام کوتاه مینی‌اپ در BotFather:
export const DEFAULT_BOT_CONFIG = {
  botUsername: 'SurvivalArenaBot',
  appShortName: 'play'
};

export const STORAGE_KEYS = {
  profile: 'arena_baqa_profile_v1',
  localScores: 'arena_baqa_local_scores_v1',
  leaderboard: 'arena_baqa_leaderboard_v1',
  sound: 'arena_baqa_sound_v1',
  botConfig: 'arena_baqa_bot_cfg_v1'
};

const BOT_CFG_STORAGE_KEY = STORAGE_KEYS.botConfig;

export function getFirebaseConfig() {
  if (typeof __firebase_config !== 'undefined' && __firebase_config) {
    try {
      return typeof __firebase_config === 'string'
        ? JSON.parse(__firebase_config)
        : __firebase_config;
    } catch (e) {}
  }
  return EXTERNAL_FIREBASE_CONFIG;
}

export function getBotConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(BOT_CFG_STORAGE_KEY) || 'null');
    if (saved && saved.botUsername) {
      return {
        botUsername: String(saved.botUsername).replace(/^@/, '').trim() || DEFAULT_BOT_CONFIG.botUsername,
        appShortName: String(saved.appShortName ?? DEFAULT_BOT_CONFIG.appShortName).trim()
      };
    }
  } catch (e) {}
  return { ...DEFAULT_BOT_CONFIG };
}

export function saveBotConfig(botUsername, appShortName) {
  const cleanBot = String(botUsername || '').replace(/^@/, '').trim() || DEFAULT_BOT_CONFIG.botUsername;
  const cleanApp = String(appShortName ?? '').trim();
  try {
    localStorage.setItem(
      BOT_CFG_STORAGE_KEY,
      JSON.stringify({ botUsername: cleanBot, appShortName: cleanApp })
    );
  } catch (e) {}
  return { botUsername: cleanBot, appShortName: cleanApp };
}

// ==================== ثابت‌های زمان‌بندی مسابقه ====================
export const ROUND_BOMB_SECONDS = 30;       // زمان کل بمب در هر راند (ثانیه)
export const ROUND_DURATION = ROUND_BOMB_SECONDS;
export const BOMB_LOW_THRESHOLD_SEC = 3;    // آستانه بحرانی (زیر ۳ ثانیه)
export const BOMB_MIN_TURN_SEC = 3;         // اگر هنگام تغییر نوبت زیر ۳ ثانیه مانده باشد، زمان به ۳ ثانیه تنظیم می‌شود

export const START_COUNTDOWN_SEC = 4;       // شمارش معکوس ۴ ثانیه‌ای شروع بازی
export const ROUND_END_COUNTDOWN_SEC = 6;   // شمارش معکوس ۶ ثانیه‌ای پایان هر راند
export const VICTORY_COUNTDOWN_SEC = 20;    // شمارش معکوس ۲۰ ثانیه‌ای صفحه قهرمانی (بی‌صدا)

export const INPUT_GUARD_MS = 260;          // قفل محافظ ۲۵۰ میلی‌ثانیه‌ای هنگام تغییر سوال برای جلوگیری از لمس تصادفی

export const HEARTBEAT_INTERVAL_MS = 5500;  // پالس حضور بهینه‌شده آنلاین
export const RECONNECT_GRACE_MS = 14000;    // مهلت اتصال مجدد در صورت افت لحظه‌ای اینترنت موبایل
export const OFFLINE_TIMEOUT_MS = 16000;    // زمان تشخیص قطع کامل میزبان برای انتقال خودکار میزبانی
export const STALE_ROOM_MS = 30 * 60 * 1000;// پاکسازی اتاق‌های رهاشده بیش از ۳۰ دقیقه

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const DEFAULT_PLAYERS_COUNT = 4;

export const REWARDS_LARGE_MATCH = { 1: 100, 2: 50, 3: 30 };
export const REWARDS_SMALL_MATCH = { 1: 100 };
export const RANK_POINTS = REWARDS_LARGE_MATCH;
export const PODIUM_POINTS = REWARDS_LARGE_MATCH;
export const SCORE_REWARDS = REWARDS_LARGE_MATCH;

// ==================== مشخصات ۶ بازی اصلی ====================
export const GAME_MODES = {
  quiz: {
    id: 'quiz',
    name: 'کوییز',
    subtitle: 'دانش و سرعت عمل',
    icon: '🧠',
    totalParts: 5
  },
  words: {
    id: 'words',
    name: 'کلمات',
    subtitle: 'زنجیره واژگان موضوعی',
    icon: '🔤'
  },
  math: {
    id: 'math',
    name: 'ریاضی',
    subtitle: 'محاسبات ذهنی سریع',
    icon: '🔢'
  },
  stroop: {
    id: 'stroop',
    name: 'رنگ‌ها',
    subtitle: 'تمرکز و تشخیص رنگ',
    icon: '🎨'
  },
  spy: {
    id: 'spy',
    name: 'جاسوس کلمات',
    subtitle: 'کشف کلمه غریبه',
    icon: '🕵️'
  },
  pattern: {
    id: 'pattern',
    name: 'الگو نوری',
    subtitle: 'حافظه و سرعت لمس',
    icon: '⚡'
  }
};

export const ALL_GAME_IDS = Object.keys(GAME_MODES);

// ==================== تنظیمات بازی بمب کلمات ====================
export const WORD_MAX_LIVES = 3;
export const WORD_ERROR_PENALTY_SEC = 2;

export const WORD_CATEGORIES = [
  { id: 'food', label: '🍎 میوه و غذا' },
  { id: 'animal', label: '🦁 حیوانات' },
  { id: 'place', label: '🌍 شهر و کشور' },
  { id: 'object', label: '🎒 اشیاء و وسایل' },
  { id: 'name', label: '👤 اسم انسان' }
];

// ==================== تنظیمات بازی تله رنگ‌ها (۴ گزینه) ====================
export const STROOP_COLORS = [
  { id: 'red', name: 'قرمز', hex: '#ef4444', btnBg: 'bg-rose-500/15', btnBorder: 'border-rose-400/50', textCls: 'text-rose-200' },
  { id: 'blue', name: 'آبی', hex: '#38bdf8', btnBg: 'bg-sky-500/15', btnBorder: 'border-sky-400/50', textCls: 'text-sky-200' },
  { id: 'green', name: 'سبز', hex: '#22c55e', btnBg: 'bg-emerald-500/15', btnBorder: 'border-emerald-400/50', textCls: 'text-emerald-200' },
  { id: 'yellow', name: 'زرد', hex: '#facc15', btnBg: 'bg-amber-400/15', btnBorder: 'border-amber-300/50', textCls: 'text-amber-200' }
];

export const STROOP_CHALLENGE_TYPES = {
  ink: { id: 'ink', label: '🖌️ رنگ خودِ کلمه', badgeCls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40' },
  meaning: { id: 'meaning', label: '📖 معنی کلمه', badgeCls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' },
  dots: { id: 'dots', label: '🔵 رنگ نقطه‌ها', badgeCls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/40' }
};

// ==================== آواتارها و نام‌های پیش‌فرض ربات‌ها ====================
export const AVATARS = ['🦁', '🐯', '🦊', '🐼', '🐨', '🐸', '🐙', '🦄', '🐲', '🐺', '🦅', '🦈'];

export const BOT_NAMES = [
  'آرش',
  'سارا',
  'کیان',
  'نرگس',
  'سهراب',
  'باران',
  'ماهان',
  'مهسا'
];

export const BOT_DELAY_MIN_MS = 1200;
export const BOT_DELAY_MAX_MS = 2700;

// ==================== توابع کمکی عمومی ====================
const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(input) {
  return String(input ?? '').replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}