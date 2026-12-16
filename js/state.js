// ==================== وضعیت متمرکز برنامه آرنا بقا ====================
import {
  AVATARS,
  BOT_NAMES,
  ROUND_DURATION,
  WORD_MAX_LIVES,
  STORAGE_KEYS
} from './config.js';

function loadSavedProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: (parsed.name || '').trim(),
        avatar: parsed.avatar || '🦁'
      };
    }
  } catch (e) {}
  return { name: '', avatar: '🦁' };
}

function loadLocalSessionScores() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_SCORES);
    if (raw) return JSON.parse(raw) || {};
  } catch (e) {}
  return {};
}

const savedProfile = loadSavedProfile();
const savedLocalScores = loadLocalSessionScores();

function createInitialLocalPlayers() {
  const list = [];
  for (let i = 0; i < 4; i++) {
    const isFirst = i === 0;
    const id = `local_p_${i + 1}`;
    const name = isFirst
      ? (savedProfile.name || 'بازیکن ۱')
      : BOT_NAMES[(i - 1) % BOT_NAMES.length];
    const avatar = isFirst
      ? (savedProfile.avatar || AVATARS[0])
      : AVATARS[(i + 2) % AVATARS.length];

    list.push({
      id,
      name,
      avatar,
      isBot: !isFirst,
      sessionScore: Number(savedLocalScores[id] || 0)
    });
  }
  return list;
}

export const state = {
  // وضعیت ناوبری و حالت بازی
  screen: 'lobby',          // 'lobby' | 'online_room' | 'game' | 'victory'
  playMode: 'online',       // 'online' | 'local'
  selectedGame: 'quiz',     // 'quiz' | 'words' | 'math' | 'stroop'

  // پروفایل بازیکن فعلی
  myUid: 'local_guest_' + Math.random().toString(36).slice(2, 8),
  myTgId: null,
  myName: savedProfile.name || 'بازیکن',
  myAvatar: savedProfile.avatar || '🦁',
  inviterInfo: null,

  // اتصال Firebase و همگام‌سازی ساعت سرور
  fb: {
    app: null,
    auth: null,
    db: null,
    ready: false,
    error: null,
    serverTimeOffsetMs: 0
  },

  // وضعیت اتاق آنلاین گروهی
  online: {
    roomCode: null,
    roomData: null,
    openRooms: [],
    unsubRoom: null,
    unsubOpenRooms: null,
    unsubLeaderboard: null,
    heartbeatTimer: null,
    lastProcessedReactionId: null
  },

  // تنظیمات بازیکنان در حالت تک‌گوشی / آفلاین
  localPlayersCount: 4,
  localSetupPlayers: createInitialLocalPlayers(),

  // داده‌های کش‌شده (سوالات کوییز و فرهنگ لغت)
  dataCache: {
    quizBank: [],           // آرایه سوالات لود شده از part1..part5
    quizLoadedParts: {},    // { 1: true, ... }
    wordsDict: null         // محتوای data/words.json
  },

  // وضعیت مسابقه فعال
  match: {
    active: false,
    isOnline: false,
    game: 'quiz',
    phase: 'idle',          // 'idle' | 'starting' | 'playing' | 'round_end' | 'victory'
    round: 1,
    totalPlayersAtStart: 0,

    // لیست کل بازیکنان حاضر در این دست
    players: [],

    // ترتیب تصادفی نوبت‌ها در راند جاری (در ابتدای هر راند رندوم می‌شود)
    turnOrder: [],
    turnCursor: 0,

    // تایمر ۳۰ ثانیه‌ای مشترک راند + زمان پایان شمارش معکوس‌ها
    roundEndsAt: 0,
    remainingSec: ROUND_DURATION,
    countdownEndsAt: 0,

    // چالش فعلی (سوال کوییز / کلمه / ریاضی / تله رنگ)
    currentChallenge: null,
    usedQuizIndices: [],

    // وضعیت اختصاصی بازی بمب کلمات
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    lastRejectedWord: null,

    // وضعیت اختصاصی بازی ریاضی
    mathLevel: 1,
    mathInput: '',

    // نتیجه آخرین حذف و نتیجه نهایی مسابقه
    lastElimination: null,
    victoryResults: null
  },

  // وضعیت جدول امتیازات
  leaderboard: {
    scope: 'global',        // 'global' | 'local'
    filter: 'all',          // 'all' | 'quiz' | 'words' | 'math' | 'stroop'
    globalEntries: [],
    localEntries: []
  },

  // شناسه تایمرها برای پاکسازی ایمن
  timers: {
    tickInterval: null,
    overlayInterval: null,
    botTimeout: null,
    toastTimeout: null,
    alertTimeout: null
  }
};

// ==================== توابع کمکی دسترسی به وضعیت ====================

export function saveProfileToStorage() {
  try {
    localStorage.setItem(
      STORAGE_KEYS.PROFILE,
      JSON.stringify({ name: state.myName, avatar: state.myAvatar })
    );
  } catch (e) {}
}

export function saveLocalScoresToStorage() {
  try {
    const map = {};
    state.localSetupPlayers.forEach((p) => {
      map[p.id] = Number(p.sessionScore || 0);
    });
    localStorage.setItem(STORAGE_KEYS.LOCAL_SCORES, JSON.stringify(map));
  } catch (e) {}
}

export function getAlivePlayers() {
  return state.match.players.filter((p) => p.alive);
}

export function getCurrentTurnPlayer() {
  const { turnOrder, turnCursor, players } = state.match;
  if (!turnOrder.length) return null;
  const activeId = turnOrder[turnCursor % turnOrder.length];
  return players.find((p) => p.id === activeId && p.alive) || null;
}

export function isMyOnlineTurn() {
  if (!state.match.isOnline) return true;
  const current = getCurrentTurnPlayer();
  if (!current || current.isBot) return false;
  return current.uid === state.myUid;
}

export function amIOnlineHost() {
  if (!state.match.isOnline && state.screen !== 'online_room') return true;
  const room = state.online.roomData;
  if (!room) return false;
  return room.hostUid === state.myUid;
}

export function clearMatchTimers() {
  if (state.timers.tickInterval) {
    clearInterval(state.timers.tickInterval);
    state.timers.tickInterval = null;
  }
  if (state.timers.overlayInterval) {
    clearInterval(state.timers.overlayInterval);
    state.timers.overlayInterval = null;
  }
  if (state.timers.botTimeout) {
    clearTimeout(state.timers.botTimeout);
    state.timers.botTimeout = null;
  }
}

export function resetMatchState() {
  clearMatchTimers();
  state.match.active = false;
  state.match.phase = 'idle';
  state.match.round = 1;
  state.match.totalPlayersAtStart = 0;
  state.match.players = [];
  state.match.turnOrder = [];
  state.match.turnCursor = 0;
  state.match.roundEndsAt = 0;
  state.match.remainingSec = ROUND_DURATION;
  state.match.countdownEndsAt = 0;
  state.match.currentChallenge = null;
  state.match.usedQuizIndices = [];
  state.match.usedWords = [];
  state.match.wordChain = [];
  state.match.wordLives = WORD_MAX_LIVES;
  state.match.lastRejectedWord = null;
  state.match.mathLevel = 1;
  state.match.mathInput = '';
  state.match.lastElimination = null;
  state.match.victoryResults = null;
}