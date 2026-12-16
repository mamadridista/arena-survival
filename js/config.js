// ==================== تنظیمات و ثابت‌های اصلی آرنا بقا ====================

export const APP_ID = typeof __app_id !== 'undefined' ? __app_id : 'arena-baqa-telegram';

// 👇 برای فعال‌سازی بازی آنلاین روی GitHub Pages، تنظیمات پروژه Firebase خود را جایگزین null کنید:
export const EXTERNAL_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDJPqm2rS8vaZRgpuOgMtVGpCt8B-WjIcE",
  authDomain: "arena-baqa.firebaseapp.com",
  projectId: "arena-baqa",
  storageBucket: "arena-baqa.firebasestorage.app",
  messagingSenderId: "645232865127",
  appId: "1:645232865127:web:2779e867cab45180b889c2",
  measurementId: "G-1P1P039P5H"
};
// مثال:
// export const EXTERNAL_FIREBASE_CONFIG = {
//   apiKey: "AIzaSy...",
//   authDomain: "your-app.firebaseapp.com",
//   projectId: "your-app",
//   storageBucket: "your-app.firebasestorage.app",
//   messagingSenderId: "123456789",
//   appId: "1:123456789:web:abcdef"
// };

export function getFirebaseConfig() {
  try {
    if (typeof __firebase_config !== 'undefined' && __firebase_config) {
      return typeof __firebase_config === 'string'
        ? JSON.parse(__firebase_config)
        : __firebase_config;
    }
  } catch (e) {}
  return EXTERNAL_FIREBASE_CONFIG;
}

// ==================== ثابت‌های زمانی و قوانین تورنمنت ====================
export const ROUND_DURATION = 30;       // تایمر ۳۰ ثانیه‌ای مشترک در هر راند
export const DANGER_THRESHOLD = 10;     // شروع هشدار قرمز در ۱۰ ثانیه پایانی
export const LOW_TIME_THRESHOLD = 5;    // اگر تایم کمتر از ۵ ثانیه باشد هنگام تغییر نوبت:
export const LOW_TIME_BONUS = 3;        // +۳ ثانیه افزایش زمان برای بازیکن بعدی

export const START_COUNTDOWN_SEC = 4;   // شمارش معکوس ۴ ثانیه‌ای شروع بازی
export const ROUND_END_WAIT_SEC = 6;    // شمارش معکوس ۶ ثانیه‌ای خودکار بین راندها
export const VICTORY_WAIT_SEC = 20;     // شمارش معکوس ۲۰ ثانیه‌ای خودکار پایان بازی

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export const HEARTBEAT_INTERVAL_MS = 5000; // ارسال پالس حضور آنلاین هر ۵ ثانیه
export const OFFLINE_TIMEOUT_MS = 14000;   // تشخیص خروج/قطع اتصال میزبان یا اعضا

// ==================== امتیازدهی هر دست (بند ۱۲) ====================
// ۴ نفر به بالا: نفر اول ۱۰۰، نفر دوم ۵۰، نفر سوم ۳۰
// ۲ یا ۳ نفره: فقط نفر اول ۱۰۰ و بقیه ۰
export const REWARDS_LARGE_MATCH = { 1: 100, 2: 50, 3: 30 };
export const REWARDS_SMALL_MATCH = { 1: 100 };

// ==================== مشخصات ۴ بازی آرنا ====================
export const GAME_MODES = {
  quiz: {
    id: 'quiz',
    name: 'کوییز',
    icon: '🧠',
    badge: '۵۰۰ سوال',
    totalParts: 5
  },
  words: {
    id: 'words',
    name: 'کلمات',
    icon: '🔤',
    badge: '۵ دسته'
  },
  math: {
    id: 'math',
    name: 'ریاضی',
    icon: '🔢',
    badge: 'سرعتی'
  },
  stroop: {
    id: 'stroop',
    name: 'رنگ‌ها',
    icon: '🎨',
    badge: 'کلمه و نقطه'
  }
};

// ==================== تنظیمات بازی تله رنگ‌ها (۴ گزینه - بند ۲ و ۶) ====================
export const STROOP_COLORS = [
  { id: 'red', name: 'قرمز', hex: '#ef4444', btnBg: 'bg-red-500/20', btnBorder: 'border-red-500/60', textCls: 'text-red-300' },
  { id: 'blue', name: 'آبی', hex: '#3b82f6', btnBg: 'bg-blue-500/20', btnBorder: 'border-blue-500/60', textCls: 'text-blue-300' },
  { id: 'green', name: 'سبز', hex: '#10b981', btnBg: 'bg-emerald-500/20', btnBorder: 'border-emerald-500/60', textCls: 'text-emerald-300' },
  { id: 'yellow', name: 'زرد', hex: '#facc15', btnBg: 'bg-yellow-400/20', btnBorder: 'border-yellow-400/60', textCls: 'text-yellow-200' }
];

export const STROOP_CHALLENGE_TYPES = {
  ink: {
    id: 'ink',
    label: '🎨 رنگ کلمه',
    badgeCls: 'bg-purple-500/20 text-purple-200 border-purple-400/45'
  },
  meaning: {
    id: 'meaning',
    label: '📝 معنی کلمه',
    badgeCls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/45'
  },
  dots: {
    id: 'dots',
    label: '🔵 رنگ نقطه‌ها',
    badgeCls: 'bg-amber-500/20 text-amber-200 border-amber-400/45'
  }
};

// ==================== تنظیمات بمب کلمات ====================
export const WORD_CATEGORIES = [
  { id: 'food', label: '🍎 میوه و غذا' },
  { id: 'animal', label: '🦁 حیوانات' },
  { id: 'place', label: '🌍 شهر و کشور' },
  { id: 'object', label: '🎒 اشیاء و وسایل' },
  { id: 'name', label: '👤 اسم' }
];

export const WORD_MAX_LIVES = 3;
export const WORD_ERROR_PENALTY_SEC = 2;

// ==================== آواتارها، ربات‌ها و کلیدهای ذخیره‌سازی ====================
export const AVATARS = [
  '🦁', '🐯', '🦊', '🐼', '🐨', '🐸', '🐵', '🦄',
  '🐲', '🐺', '🦅', '🦈', '🐙', '🤖', '👽', '👑'
];

export const BOT_NAMES = [
  'آلفا', 'توربو', 'نوا', 'سایبر', 'آرش', 'سارا', 'کیان', 'تارا'
];

export const BOT_DELAY_MIN_MS = 1100;
export const BOT_DELAY_MAX_MS = 2400;

export const STORAGE_KEYS = {
  BOT_CFG: 'arena_baqa_bot_cfg_v2',
  LEADERBOARD: 'arena_baqa_leaderboard_v2',
  PROFILE: 'arena_baqa_profile_v2',
  SOUND: 'arena_baqa_sound_v2',
  LOCAL_SCORES: 'arena_baqa_local_scores_v2'
};

export const DEFAULT_BOT_CONFIG = {
  botUsername: 'SurvivalArenaBot',
  appShortName: 'play'
};

export function getBotConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BOT_CFG);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        botUsername: (parsed.botUsername || DEFAULT_BOT_CONFIG.botUsername).replace(/^@/, '').trim(),
        appShortName: (parsed.appShortName || DEFAULT_BOT_CONFIG.appShortName).trim()
      };
    }
  } catch (e) {}
  return { ...DEFAULT_BOT_CONFIG };
}

export function saveBotConfig(botUsername, appShortName) {
  const clean = {
    botUsername: (botUsername || DEFAULT_BOT_CONFIG.botUsername).replace(/^@/, '').trim(),
    appShortName: (appShortName || DEFAULT_BOT_CONFIG.appShortName).trim()
  };
  try {
    localStorage.setItem(STORAGE_KEYS.BOT_CFG, JSON.stringify(clean));
  } catch (e) {}
  return clean;
}

// ==================== توابع کمکی مشترک ====================
const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(input) {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}