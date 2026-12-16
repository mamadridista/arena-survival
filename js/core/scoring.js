// ==================== مدیریت امتیازات تجمعی، رده‌بندی و ذخیره‌سازی ترکیبی (Local + Cloud) ====================
import {
  REWARDS_LARGE_MATCH,
  REWARDS_SMALL_MATCH,
  STORAGE_KEYS,
  toPersianDigits
} from '../config.js';
import { state, saveLocalScoresToStorage } from '../state.js';

let remoteScoreSyncHandler = null;

// اتصال تابع همگام‌سازی ابری (توسط firebase.js ثبت می‌شود تا وابستگی چرخشی ایجاد نشود)
export function setRemoteScoreSyncHandler(fn) {
  remoteScoreSyncHandler = typeof fn === 'function' ? fn : null;
}

// ==================== خواندن و ذخیره جدول امتیازات محلی در localStorage ====================
export function loadLocalLeaderboard() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LEADERBOARD);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        state.leaderboard.localEntries = parsed;
        return parsed;
      }
    }
  } catch (e) {}
  state.leaderboard.localEntries = [];
  return [];
}

function saveLocalLeaderboard(entries) {
  state.leaderboard.localEntries = entries;
  try {
    localStorage.setItem(STORAGE_KEYS.LEADERBOARD, JSON.stringify(entries));
  } catch (e) {}
}

// ==================== محاسبه امتیاز هر نفر در پایان یک دست (بند ۱۲) ====================
// ۴ نفر به بالا: اول ۱۰۰، دوم ۵۰، سوم ۳۰
// ۲ یا ۳ نفره: فقط نفر اول ۱۰۰ و بقیه ۰
export function getRewardForRank(rank, totalPlayersAtStart) {
  const table = Number(totalPlayersAtStart) >= 4 ? REWARDS_LARGE_MATCH : REWARDS_SMALL_MATCH;
  return Number(table[rank] || 0);
}

// ==================== ثبت نتایج پایان مسابقه در حافظه محلی و سرور ====================
export async function recordMatchResults({ standings = [], game = 'quiz', isOnline = false } = {}) {
  const entries = loadLocalLeaderboard();
  const now = Date.now();

  standings.forEach((player) => {
    const earned = Number(player.earnedPoints || 0);
    const isMe = isOnline
      ? player.uid === state.myUid
      : player.id === 'local_p_1' || player.uid === state.myUid;

    // به‌روزرسانی امتیاز تجمعی در لابی حالت تک‌گوشی
    if (!isOnline) {
      const setupSlot = state.localSetupPlayers.find((p) => p.id === player.id);
      if (setupSlot) {
        setupSlot.sessionScore = Number(setupSlot.sessionScore || 0) + earned;
      }
    }

    // فقط بازیکنان انسانی یا دارای امتیاز در جدول ذخیره شوند
    if (player.isBot && earned <= 0) return;

    const entryKey = isMe ? state.myUid : (player.uid || player.id);
    let existing = entries.find((item) => item.uid === entryKey);

    if (!existing) {
      existing = {
        uid: entryKey,
        name: isMe ? state.myName : player.name,
        avatar: isMe ? state.myAvatar : player.avatar,
        isBot: Boolean(player.isBot),
        totalScore: 0,
        wins: 0,
        matches: 0,
        byGame: { quiz: 0, words: 0, math: 0, stroop: 0 },
        updatedAt: now
      };
      entries.push(existing);
    }

    existing.name = isMe ? state.myName : player.name;
    existing.avatar = isMe ? state.myAvatar : player.avatar;
    existing.totalScore = Number(existing.totalScore || 0) + earned;
    existing.matches = Number(existing.matches || 0) + 1;
    if (player.rank === 1) {
      existing.wins = Number(existing.wins || 0) + 1;
    }
    if (!existing.byGame) {
      existing.byGame = { quiz: 0, words: 0, math: 0, stroop: 0 };
    }
    existing.byGame[game] = Number(existing.byGame[game] || 0) + earned;
    existing.updatedAt = now;

    // همگام‌سازی امتیاز کاربر فعلی با Firestore (جدول جهانی)
    if (isMe && remoteScoreSyncHandler) {
      remoteScoreSyncHandler({
        uid: state.myUid,
        name: state.myName,
        avatar: state.myAvatar,
        totalScore: existing.totalScore,
        wins: existing.wins,
        matches: existing.matches,
        byGame: { ...existing.byGame },
        updatedAt: now
      }).catch(() => {});
    }
  });

  if (!isOnline) {
    saveLocalScoresToStorage();
  }

  saveLocalLeaderboard(entries);
  updateLobbyScoreBadge();
}

// ==================== ریست امتیاز تجمعی بازیکنان در حالت تک‌گوشی ====================
export function resetLocalSessionScores() {
  state.localSetupPlayers.forEach((p) => {
    p.sessionScore = 0;
  });
  saveLocalScoresToStorage();
}

// ==================== پاکسازی کامل آمار جدول محلی ====================
export function clearLocalLeaderboard() {
  saveLocalLeaderboard([]);
  resetLocalSessionScores();
  updateLobbyScoreBadge();
}

// ==================== دریافت امتیاز کل کاربر فعلی و نمایش در هدر لابی ====================
export function getMyTotalScore() {
  const globalMe = state.leaderboard.globalEntries.find((e) => e.uid === state.myUid);
  const localMe = state.leaderboard.localEntries.find((e) => e.uid === state.myUid);
  const best = Math.max(
    Number(globalMe?.totalScore || 0),
    Number(localMe?.totalScore || 0)
  );
  return best;
}

export function updateLobbyScoreBadge() {
  const el = document.getElementById('lobby-my-rank-mini');
  if (!el) return;
  const score = getMyTotalScore();
  el.textContent = `${toPersianDigits(score)} امتیاز`;
}

// ==================== مرتب‌سازی جدول امتیازات بر اساس اسکوپ و فیلتر بازی ====================
export function getSortedLeaderboard(scope = 'global', filter = 'all') {
  const source =
    scope === 'global' && state.leaderboard.globalEntries.length > 0
      ? state.leaderboard.globalEntries
      : state.leaderboard.localEntries;

  return [...source]
    .map((item) => {
      const score =
        filter === 'all'
          ? Number(item.totalScore || 0)
          : Number(item.byGame?.[filter] || 0);
      return {
        ...item,
        displayScore: score
      };
    })
    .sort((a, b) => {
      if (b.displayScore !== a.displayScore) return b.displayScore - a.displayScore;
      return Number(b.wins || 0) - Number(a.wins || 0);
    });
}