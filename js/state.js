// ==================== وضعیت متمرکز برنامه، بازیکنان، اتاق آنلاین و مسابقه ====================
import {
  AVATARS,
  BOT_NAMES,
  MIN_PLAYERS,
  MAX_PLAYERS,
  DEFAULT_PLAYERS_COUNT,
  WORD_MAX_LIVES,
  STORAGE_KEYS
} from './config.js';

function loadSavedProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.profile);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: String(parsed?.name || '').trim().slice(0, 16),
        avatar: AVATARS.includes(parsed?.avatar) ? parsed.avatar : '🦁'
      };
    }
  } catch (e) {}
  return { name: '', avatar: '🦁' };
}

function loadSavedLocalScores() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.localScores);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function createDefaultLocalPlayers() {
  const savedProfile = loadSavedProfile();
  const savedScores = loadSavedLocalScores();

  return Array.from({ length: MAX_PLAYERS }, (_, idx) => {
    const id = `local_p_${idx + 1}`;
    const defaultName =
      idx === 0
        ? savedProfile.name || 'بازیکن ۱'
        : BOT_NAMES[(idx - 1) % BOT_NAMES.length] || `بازیکن ${idx + 1}`;
    const defaultAvatar =
      idx === 0
        ? savedProfile.avatar || '🦁'
        : AVATARS[idx % AVATARS.length];

    return {
      id,
      uid: id,
      name: defaultName,
      avatar: defaultAvatar,
      isBot: idx >= 2,
      sessionScore: Math.max(0, Number(savedScores[id] || 0))
    };
  });
}

const initialProfile = loadSavedProfile();

export const state = {
  screen: 'lobby',
  myUid: 'local_p_1',
  myName: initialProfile.name || 'بازیکن',
  myAvatar: initialProfile.avatar || '🦁',
  soundEnabled: localStorage.getItem(STORAGE_KEYS.sound) !== '0',
  inviterInfo: null,

  tg: {
    instance: null,
    isTelegram: false,
    user: null
  },

  fb: {
    app: null,
    auth: null,
    db: null,
    ready: false,
    error: null,
    serverTimeOffsetMs: 0
  },

  lobby: {
    playMode: 'online', // 'online' | 'local'
    selectedGame: 'quiz',
    localPlayersCount: DEFAULT_PLAYERS_COUNT
  },

  localSetupPlayers: createDefaultLocalPlayers(),

  online: {
    roomCode: null,
    roomData: null,
    isHost: false,
    unsubRoom: null,
    unsubOpenRooms: null,
    unsubLeaderboard: null
  },

  match: {
    active: false,
    isOnline: false,
    game: 'quiz',
    phase: 'idle', // 'idle' | 'starting' | 'playing' | 'round_end' | 'victory'
    round: 1,
    players: [],
    turnOrder: [],
    turnCursor: 0,
    roundEndsAt: 0,
    countdownEndsAt: 0,
    currentChallenge: null,
    usedQuizIndices: [],
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    mathLevel: 1,
    mathInput: '',
    lastElimination: null,
    victoryResults: null
  },

  leaderboard: {
    scope: 'global',
    filter: 'all',
    globalEntries: [],
    localEntries: []
  },

  dataCache: {
    quizBank: [],
    quizLoadedParts: {},
    wordsDict: null
  },

  timers: {
    bombInterval: null,
    overlayInterval: null,
    botTimeout: null,
    heartbeatInterval: null
  }
};

// ==================== ذخیره پروفایل و امتیازات محلی ====================
export function saveProfileToStorage() {
  try {
    localStorage.setItem(
      STORAGE_KEYS.profile,
      JSON.stringify({
        name: state.myName,
        avatar: state.myAvatar
      })
    );
  } catch (e) {}
}

export function saveLocalScoresToStorage() {
  try {
    const map = {};
    (state.localSetupPlayers || []).forEach((p) => {
      map[p.id] = Math.max(0, Number(p.sessionScore || 0));
    });
    localStorage.setItem(STORAGE_KEYS.localScores, JSON.stringify(map));
  } catch (e) {}
}

// ==================== تنظیم تعداد بازیکنان حالت تک‌گوشی ====================
export function setLocalPlayersCount(newCount) {
  const clamped = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Number(newCount) || DEFAULT_PLAYERS_COUNT));
  state.lobby.localPlayersCount = clamped;
  return clamped;
}

// ==================== توابع کمکی وضعیت مسابقه ====================
export function getAlivePlayers() {
  return (state.match.players || []).filter((p) => p.alive);
}

export function getCurrentTurnPlayer() {
  const order = Array.isArray(state.match.turnOrder) ? state.match.turnOrder : [];
  const cursor = Number(state.match.turnCursor || 0);
  const targetId = order[cursor];
  if (!targetId) {
    return getAlivePlayers()[0] || null;
  }
  return (state.match.players || []).find((p) => p.id === targetId) || getAlivePlayers()[0] || null;
}

export function isMyOnlineTurn() {
  if (!state.match.isOnline) return true;
  const current = getCurrentTurnPlayer();
  if (!current || current.isBot) return false;
  return String(current.uid || current.id) === String(state.myUid);
}

export function amIOnlineHost() {
  if (!state.match.isOnline) return true;
  return Boolean(
    state.online.isHost ||
      (state.online.roomData && String(state.online.roomData.hostUid) === String(state.myUid))
  );
}

export function clearMatchTimers() {
  if (state.timers.bombInterval) {
    clearInterval(state.timers.bombInterval);
    state.timers.bombInterval = null;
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
  Object.assign(state.match, {
    active: false,
    isOnline: false,
    phase: 'idle',
    round: 1,
    players: [],
    turnOrder: [],
    turnCursor: 0,
    roundEndsAt: 0,
    countdownEndsAt: 0,
    currentChallenge: null,
    usedQuizIndices: [],
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    mathLevel: 1,
    mathInput: '',
    lastElimination: null,
    victoryResults: null
  });
}