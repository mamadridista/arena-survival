// ==================== مدیریت راندها، چیدمان تصادفی نوبت در هر راند و چرخه حذفی ====================
import {
  ROUND_BOMB_SECONDS,
  BOMB_LOW_THRESHOLD_SEC,
  BOMB_MIN_TURN_SEC,
  START_COUNTDOWN_SEC,
  ROUND_END_COUNTDOWN_SEC,
  VICTORY_COUNTDOWN_SEC,
  WORD_MAX_LIVES
} from '../config.js';
import { state } from '../state.js';
import { getSyncedNow } from './timer.js';
import { calculateMatchStandings } from './scoring.js';

// درهم‌سازی استاندارد Fisher-Yates برای ترتیب تصادفی بازیکنان در ابتدای هر راند
export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ساخت ساختار بازیکنان در شروع یک مسابقه جدید
export function buildInitialMatchPlayers(rawPlayers) {
  return (rawPlayers || []).map((p, idx) => ({
    id: p.id || p.uid || `p_${idx + 1}`,
    uid: p.uid || p.id || `p_${idx + 1}`,
    name: String(p.name || `بازیکن ${idx + 1}`).trim(),
    avatar: p.avatar || '🦁',
    isBot: Boolean(p.isBot),
    alive: true,
    eliminatedOrder: null,
    correctCount: 0,
    passUsed: false,
    hintUsed: false,
    sessionScore: Number(p.sessionScore || 0)
  }));
}

// ساخت وضعیت اولیه شروع مسابقه (فاز شمارش معکوس ۴ ثانیه‌ای)
export function createStartingMatchPayload({ game, rawPlayers, isOnline = false }) {
  const now = getSyncedNow();
  const players = buildInitialMatchPlayers(rawPlayers);
  const randomizedOrder = shuffleArray(players.map((p) => p.id));

  return {
    active: true,
    isOnline: Boolean(isOnline),
    game: game || 'quiz',
    phase: 'starting',
    round: 1,
    players,
    turnOrder: randomizedOrder,
    turnCursor: 0,
    roundEndsAt: 0,
    countdownEndsAt: now + START_COUNTDOWN_SEC * 1000,
    currentChallenge: null,
    usedQuizIndices: [],
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    mathLevel: 1,
    mathInput: '',
    lastElimination: null,
    victoryResults: null
  };
}

// آماده‌سازی شروع یک راند فعال با ترتیب نوبت تصادفی جدید و تایمر ۳۰ ثانیه‌ای
export function buildActiveRoundPayload(matchSnapshot, { isFirstRound = false, initialChallenge = null } = {}) {
  const now = getSyncedNow();
  const players = (matchSnapshot.players || []).map((p) => ({ ...p }));
  const aliveIds = players.filter((p) => p.alive).map((p) => p.id);

  // رندوم‌سازی مجدد نوبت‌ها در ابتدای هر راند
  const randomizedTurnOrder = shuffleArray(aliveIds);
  const nextRound = isFirstRound ? 1 : Number(matchSnapshot.round || 1) + 1;

  return {
    ...matchSnapshot,
    active: true,
    phase: 'playing',
    round: nextRound,
    players,
    turnOrder: randomizedTurnOrder,
    turnCursor: 0,
    roundEndsAt: now + ROUND_BOMB_SECONDS * 1000,
    countdownEndsAt: 0,
    currentChallenge: initialChallenge,
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    mathLevel: nextRound,
    mathInput: '',
    lastElimination: null
  };
}

// پیدا کردن اندیس بازیکن زنده بعدی در آرایه turnOrder
export function findNextAliveCursor(turnOrder, players, currentCursor) {
  const len = Array.isArray(turnOrder) ? turnOrder.length : 0;
  if (len === 0) return 0;

  const aliveSet = new Set((players || []).filter((p) => p.alive).map((p) => p.id));
  if (aliveSet.size === 0) return 0;

  for (let step = 1; step <= len; step++) {
    const candidateIdx = (currentCursor + step) % len;
    if (aliveSet.has(turnOrder[candidateIdx])) {
      return candidateIdx;
    }
  }
  return currentCursor % len;
}

// محاسبه انتقال نوبت پس از پاسخ صحیح یا استفاده از «پاس بمب»
// اگر کمتر از ۳ ثانیه باقی مانده باشد، زمان نفر بعدی به ۳ ثانیه افزایش می‌یابد
export function computeNextTurnTransition(
  matchSnapshot,
  {
    incrementCorrectForId = null,
    markPassUsedForId = null,
    nextChallenge = null
  } = {}
) {
  const now = getSyncedNow();
  const players = (matchSnapshot.players || []).map((p) => {
    const updated = { ...p };
    if (incrementCorrectForId && p.id === incrementCorrectForId) {
      updated.correctCount = Number(updated.correctCount || 0) + 1;
    }
    if (markPassUsedForId && p.id === markPassUsedForId) {
      updated.passUsed = true;
    }
    return updated;
  });

  const turnOrder = Array.isArray(matchSnapshot.turnOrder) ? [...matchSnapshot.turnOrder] : [];
  const nextCursor = findNextAliveCursor(turnOrder, players, Number(matchSnapshot.turnCursor || 0));

  const prevEndsAt = Number(matchSnapshot.roundEndsAt || 0);
  const remMs = Math.max(0, prevEndsAt - now);
  let nextRoundEndsAt = prevEndsAt;
  let bonusApplied = false;

  if (remMs > 0 && remMs < BOMB_LOW_THRESHOLD_SEC * 1000) {
    nextRoundEndsAt = now + BOMB_MIN_TURN_SEC * 1000;
    bonusApplied = true;
  }

  const nextPlayerId = turnOrder[nextCursor];
  const nextPlayer = players.find((p) => p.id === nextPlayerId) || null;

  return {
    match: {
      ...matchSnapshot,
      players,
      turnCursor: nextCursor,
      roundEndsAt: nextRoundEndsAt,
      currentChallenge: nextChallenge !== null ? nextChallenge : matchSnapshot.currentChallenge,
      mathInput: ''
    },
    bonusApplied,
    nextPlayer
  };
}

// ثبت حذف بازیکن در پایان راند و بررسی رسیدن به فینال (باقی ماندن ۱ نفر)
export function resolveEliminationPayload(
  matchSnapshot,
  {
    playerId,
    reason = 'زمان تمام شد!',
    correctAnswer = ''
  } = {}
) {
  const now = getSyncedNow();
  const prevPlayers = matchSnapshot.players || [];
  const alreadyEliminatedCount = prevPlayers.filter((p) => !p.alive).length;

  let eliminatedPlayer = null;
  const players = prevPlayers.map((p) => {
    if (p.id === playerId && p.alive) {
      eliminatedPlayer = {
        ...p,
        alive: false,
        eliminatedOrder: alreadyEliminatedCount + 1
      };
      return eliminatedPlayer;
    }
    return { ...p };
  });

  if (!eliminatedPlayer) {
    const fallback = players.find((p) => p.alive);
    if (fallback) {
      fallback.alive = false;
      fallback.eliminatedOrder = alreadyEliminatedCount + 1;
      eliminatedPlayer = { ...fallback };
    }
  }

  const aliveSurvivors = players.filter((p) => p.alive);

  if (aliveSurvivors.length <= 1) {
    const champion = aliveSurvivors[0] || eliminatedPlayer;
    const standings = calculateMatchStandings(players, champion?.id);

    const updatedPlayersWithScores = players.map((p) => {
      const st = standings.find((item) => item.id === p.id);
      return st ? { ...p, sessionScore: st.sessionScore } : p;
    });

    return {
      isMatchOver: true,
      match: {
        ...matchSnapshot,
        phase: 'victory',
        players: updatedPlayersWithScores,
        roundEndsAt: 0,
        countdownEndsAt: now + VICTORY_COUNTDOWN_SEC * 1000,
        lastElimination: eliminatedPlayer
          ? {
              id: eliminatedPlayer.id,
              name: eliminatedPlayer.name,
              avatar: eliminatedPlayer.avatar,
              reason,
              correctAnswer
            }
          : null,
        victoryResults: {
          winner: standings[0] || null,
          standings
        }
      }
    };
  }

  return {
    isMatchOver: false,
    match: {
      ...matchSnapshot,
      phase: 'round_end',
      players,
      roundEndsAt: 0,
      countdownEndsAt: now + ROUND_END_COUNTDOWN_SEC * 1000,
      lastElimination: eliminatedPlayer
        ? {
            id: eliminatedPlayer.id,
            name: eliminatedPlayer.name,
            avatar: eliminatedPlayer.avatar,
            reason,
            correctAnswer
          }
        : null
    }
  };
}

// اعمال وضعیت دریافت‌شده روی state محلی برنامه
export function applyMatchSnapshotToState(matchSnapshot) {
  if (!matchSnapshot) return;
  Object.assign(state.match, {
    active: Boolean(matchSnapshot.active),
    isOnline: Boolean(matchSnapshot.isOnline),
    game: matchSnapshot.game || state.match.game,
    phase: matchSnapshot.phase || 'idle',
    round: Number(matchSnapshot.round || 1),
    players: Array.isArray(matchSnapshot.players) ? matchSnapshot.players : [],
    turnOrder: Array.isArray(matchSnapshot.turnOrder) ? matchSnapshot.turnOrder : [],
    turnCursor: Number(matchSnapshot.turnCursor || 0),
    roundEndsAt: Number(matchSnapshot.roundEndsAt || 0),
    countdownEndsAt: Number(matchSnapshot.countdownEndsAt || 0),
    currentChallenge: matchSnapshot.currentChallenge || null,
    usedQuizIndices: Array.isArray(matchSnapshot.usedQuizIndices) ? matchSnapshot.usedQuizIndices : [],
    usedWords: Array.isArray(matchSnapshot.usedWords) ? matchSnapshot.usedWords : [],
    wordChain: Array.isArray(matchSnapshot.wordChain) ? matchSnapshot.wordChain : [],
    wordLives: matchSnapshot.wordLives !== undefined ? Number(matchSnapshot.wordLives) : WORD_MAX_LIVES,
    mathLevel: Number(matchSnapshot.mathLevel || 1),
    mathInput: typeof matchSnapshot.mathInput === 'string' ? matchSnapshot.mathInput : '',
    lastElimination: matchSnapshot.lastElimination || null,
    victoryResults: matchSnapshot.victoryResults || null
  });
}