// ==================== هسته مدیریت راندها، نوبت تصادفی، حذف بازیکن و محاسبه رده‌بندی ====================
import {
  ROUND_DURATION,
  WORD_MAX_LIVES,
  START_COUNTDOWN_SEC,
  ROUND_END_WAIT_SEC,
  VICTORY_WAIT_SEC,
  REWARDS_LARGE_MATCH,
  REWARDS_SMALL_MATCH
} from '../config.js';
import { state } from '../state.js';
import { getSyncedNow, computeNextTurnTimer } from './timer.js';

// ==================== درهم‌سازی تصادفی Fisher-Yates ====================
export function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ==================== ساخت لیست بازیکنان مسابقه از اتاق آنلاین یا لابی تک‌گوشی ====================
export function buildInitialMatchPlayers(rawPlayers) {
  return (rawPlayers || []).map((p, idx) => ({
    id: p.id || p.uid || `p_${idx + 1}`,
    uid: p.uid || p.id || `p_${idx + 1}`,
    name: String(p.name || `بازیکن ${idx + 1}`).trim(),
    avatar: p.avatar || '🦁',
    isBot: Boolean(p.isBot),
    alive: true,
    eliminatedRound: null,
    eliminatedOrder: 0,
    correctCount: 0,
    passUsed: false,
    hintUsed: false,
    sessionScore: Number(p.sessionScore || 0)
  }));
}

// ==================== تولید ترتیب تصادفی نوبت‌ها در ابتدای هر راند (بند ۱۱) ====================
export function generateRandomTurnOrder(players) {
  const aliveIds = (players || [])
    .filter((p) => p.alive)
    .map((p) => p.id);

  if (aliveIds.length <= 1) return aliveIds;
  return shuffleArray(aliveIds);
}

// ==================== ساخت وضعیت اولیه مسابقه هنگام زدن دکمه شروع (شمارش ۴ ثانیه‌ای) ====================
export function createStartingMatchPayload({ game, rawPlayers, isOnline = false }) {
  const now = getSyncedNow();
  const players = buildInitialMatchPlayers(rawPlayers);
  const turnOrder = generateRandomTurnOrder(players);

  return {
    active: true,
    isOnline: Boolean(isOnline),
    game: game || 'quiz',
    phase: 'starting',
    round: 1,
    totalPlayersAtStart: players.length,
    players,
    turnOrder,
    turnCursor: 0,
    roundEndsAt: 0,
    remainingSec: ROUND_DURATION,
    countdownEndsAt: now + START_COUNTDOWN_SEC * 1000,
    currentChallenge: null,
    usedQuizIndices: [],
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    lastRejectedWord: null,
    mathLevel: 1,
    mathInput: '',
    lastElimination: null,
    victoryResults: null
  };
}

// ==================== آماده‌سازی شروع یک راند جدید (راند ۱ یا راندهای بعدی با نوبت رندوم جدید) ====================
export function buildActiveRoundPayload(matchSnapshot, { isFirstRound = false, initialChallenge = null } = {}) {
  const now = getSyncedNow();
  const nextRoundNumber = isFirstRound ? 1 : Number(matchSnapshot.round || 1) + 1;

  // طبق بند ۱۱: در ابتدای هر راند، ترتیب نوبت بازیکنان زنده دوباره کاملاً رندوم می‌شود
  const newTurnOrder = generateRandomTurnOrder(matchSnapshot.players);

  return {
    ...matchSnapshot,
    active: true,
    phase: 'playing',
    round: nextRoundNumber,
    turnOrder: newTurnOrder,
    turnCursor: 0,
    roundEndsAt: now + ROUND_DURATION * 1000,
    remainingSec: ROUND_DURATION,
    countdownEndsAt: 0,
    currentChallenge: initialChallenge !== undefined ? initialChallenge : matchSnapshot.currentChallenge,
    usedWords: [],
    wordChain: [],
    wordLives: WORD_MAX_LIVES,
    lastRejectedWord: null,
    mathInput: '',
    lastElimination: null
  };
}

// ==================== پیدا کردن نفر زنده بعدی و اعمال قانون +۳ ثانیه زیر ۵ ثانیه (بند ۱) ====================
export function computeNextTurnTransition(matchSnapshot, { incrementCorrectForId = null, markPassUsedForId = null, nextChallenge = undefined } = {}) {
  const players = (matchSnapshot.players || []).map((p) => {
    const updated = { ...p };
    if (incrementCorrectForId && updated.id === incrementCorrectForId) {
      updated.correctCount = Number(updated.correctCount || 0) + 1;
    }
    if (markPassUsedForId && updated.id === markPassUsedForId) {
      updated.passUsed = true;
    }
    return updated;
  });

  const turnOrder = matchSnapshot.turnOrder || [];
  const totalInOrder = turnOrder.length;
  let nextCursor = Number(matchSnapshot.turnCursor || 0);
  let nextPlayer = null;

  if (totalInOrder > 0) {
    for (let step = 1; step <= totalInOrder; step++) {
      const candidateCursor = (nextCursor + step) % totalInOrder;
      const candidateId = turnOrder[candidateCursor];
      const found = players.find((p) => p.id === candidateId && p.alive);
      if (found) {
        nextCursor = candidateCursor;
        nextPlayer = found;
        break;
      }
    }
  }

  // قانون بند ۱: اگر تایم باقیمانده کمتر از ۵ ثانیه باشد، با تغییر نوبت ۳ ثانیه اضافه می‌شود
  const timerUpdate = computeNextTurnTimer(matchSnapshot.roundEndsAt);
  const newRemainingSec = Math.max(0, Math.ceil((timerUpdate.roundEndsAt - getSyncedNow()) / 1000));

  const nextMatch = {
    ...matchSnapshot,
    players,
    turnCursor: nextCursor,
    roundEndsAt: timerUpdate.roundEndsAt,
    remainingSec: newRemainingSec,
    wordLives: WORD_MAX_LIVES,
    lastRejectedWord: null,
    mathInput: '',
    currentChallenge: nextChallenge !== undefined ? nextChallenge : matchSnapshot.currentChallenge
  };

  return {
    match: nextMatch,
    nextPlayer,
    bonusApplied: timerUpdate.bonusApplied
  };
}

// ==================== محاسبه رده‌بندی نهایی و امتیازدهی هر دست (بند ۱۲) ====================
export function computeFinalStandings(players, totalPlayersAtStart) {
  const count = Number(totalPlayersAtStart || players.length || 0);
  // ۴ نفر به بالا: اول ۱۰۰، دوم ۵۰، سوم ۳۰ | ۲ یا ۳ نفره: فقط نفر اول ۱۰۰ و بقیه ۰
  const rewardTable = count >= 4 ? REWARDS_LARGE_MATCH : REWARDS_SMALL_MATCH;

  const sorted = [...players].sort((a, b) => {
    if (a.alive && !b.alive) return -1;
    if (!a.alive && b.alive) return 1;
    return Number(b.eliminatedOrder || 0) - Number(a.eliminatedOrder || 0);
  });

  return sorted.map((p, idx) => {
    const rank = idx + 1;
    const earnedPoints = Number(rewardTable[rank] || 0);
    const totalSessionScore = Number(p.sessionScore || 0) + earnedPoints;

    return {
      ...p,
      rank,
      earnedPoints,
      sessionScore: totalSessionScore
    };
  });
}

// ==================== حذف بازیکن در پایان راند و تعیین رفتن به راند بعد یا پایان بازی ====================
export function resolveEliminationPayload(matchSnapshot, { playerId, reason = 'زمان تمام شد!', correctAnswer = '' }) {
  const now = getSyncedNow();
  const prevElimCount = (matchSnapshot.players || []).filter((p) => !p.alive).length;
  const newElimOrder = prevElimCount + 1;

  let eliminatedPlayer = null;
  const updatedPlayers = (matchSnapshot.players || []).map((p) => {
    if (p.id === playerId && p.alive) {
      eliminatedPlayer = {
        ...p,
        alive: false,
        eliminatedRound: Number(matchSnapshot.round || 1),
        eliminatedOrder: newElimOrder
      };
      return eliminatedPlayer;
    }
    return { ...p };
  });

  if (!eliminatedPlayer) {
    const fallback = updatedPlayers.find((p) => p.alive);
    if (fallback) {
      fallback.alive = false;
      fallback.eliminatedRound = Number(matchSnapshot.round || 1);
      fallback.eliminatedOrder = newElimOrder;
      eliminatedPlayer = { ...fallback };
    }
  }

  const survivors = updatedPlayers.filter((p) => p.alive);
  const eliminationInfo = {
    playerId: eliminatedPlayer?.id || playerId,
    name: eliminatedPlayer?.name || 'بازیکن',
    avatar: eliminatedPlayer?.avatar || '💥',
    reason,
    correctAnswer: String(correctAnswer || ''),
    round: Number(matchSnapshot.round || 1)
  };

  // اگر فقط ۱ نفر زنده مانده باشد => پایان مسابقه و محاسبه امتیازات (شمارش معکوس ۲۰ ثانیه‌ای)
  if (survivors.length <= 1) {
    const standings = computeFinalStandings(updatedPlayers, matchSnapshot.totalPlayersAtStart);
    const playersWithNewScores = updatedPlayers.map((p) => {
      const st = standings.find((item) => item.id === p.id);
      return st ? { ...p, sessionScore: st.sessionScore } : p;
    });

    return {
      isVictory: true,
      match: {
        ...matchSnapshot,
        active: true,
        phase: 'victory',
        players: playersWithNewScores,
        roundEndsAt: 0,
        remainingSec: 0,
        countdownEndsAt: now + VICTORY_WAIT_SEC * 1000,
        lastElimination: eliminationInfo,
        victoryResults: {
          standings,
          winner: standings[0] || null,
          totalRounds: Number(matchSnapshot.round || 1),
          game: matchSnapshot.game
        }
      }
    };
  }

  // در غیر این صورت => پایان راند و شمارش معکوس ۶ ثانیه‌ای خودکار برای راند بعد
  return {
    isVictory: false,
    match: {
      ...matchSnapshot,
      active: true,
      phase: 'round_end',
      players: updatedPlayers,
      roundEndsAt: 0,
      remainingSec: 0,
      countdownEndsAt: now + ROUND_END_WAIT_SEC * 1000,
      lastElimination: eliminationInfo
    }
  };
}

// ==================== اعمال مستقیم وضعیت جدید روی state.match محلی ====================
export function applyMatchSnapshotToState(nextMatch) {
  Object.assign(state.match, nextMatch);
  return state.match;
}