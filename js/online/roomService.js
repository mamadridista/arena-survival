// ==================== مدیریت اتاق آنلاین با runTransaction، آماده‌باش، خروج ایمن وسط بازی و انتقال میزبانی ====================
import {
  AVATARS,
  BOT_NAMES,
  MAX_PLAYERS,
  HEARTBEAT_INTERVAL_MS,
  OFFLINE_TIMEOUT_MS,
  STALE_ROOM_MS
} from '../config.js';
import { state, saveProfileToStorage } from '../state.js';
import {
  getRoomsCollectionRef,
  getRoomDocRef,
  setDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  query,
  limit
} from './firebase.js';
import { getSyncedNow } from '../core/timer.js';
import { resolveEliminationPayload } from '../core/RoundManager.js';

let roomUpdateCallback = null;
let roomRemovedCallback = null;

export function setRoomCallbacks({ onRoomUpdate, onRoomRemoved } = {}) {
  roomUpdateCallback = typeof onRoomUpdate === 'function' ? onRoomUpdate : null;
  roomRemovedCallback = typeof onRoomRemoved === 'function' ? onRoomRemoved : null;
}

// تولید کد ۵ کاراکتری خوانا برای اتاق
export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

// پیدا کردن اولین بازیکن انسانی آنلاین بعدی برای انتقال میزبانی
function pickNextHumanHost(players, excludeUid) {
  const now = getSyncedNow();
  const humans = (players || []).filter(
    (p) => !p.isBot && p.uid !== excludeUid
  );
  if (humans.length === 0) return null;

  const onlineHuman = humans.find(
    (p) => now - Number(p.lastSeen || now) < OFFLINE_TIMEOUT_MS
  );
  return onlineHuman || humans[0];
}

// بررسی قطع شدن طولانی میزبان و انتقال خودکار میزبانی
async function checkAndMigrateOfflineHost(roomCode, roomData) {
  if (!roomData || !Array.isArray(roomData.players)) return;
  if (roomData.hostUid === state.myUid) return;

  const hostPlayer = roomData.players.find((p) => p.uid === roomData.hostUid);
  if (!hostPlayer) return;

  const now = getSyncedNow();
  const lastSeen = Number(hostPlayer.lastSeen || 0);
  if (!lastSeen || now - lastSeen < OFFLINE_TIMEOUT_MS) return;

  const candidate = pickNextHumanHost(roomData.players, roomData.hostUid);
  if (!candidate || candidate.uid !== state.myUid) return;

  try {
    const roomRef = getRoomDocRef(roomCode);
    await runTransaction(state.fb.db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const latest = snap.data();
      const latestHost = (latest.players || []).find((p) => p.uid === latest.hostUid);
      if (!latestHost) return;
      if (getSyncedNow() - Number(latestHost.lastSeen || 0) < OFFLINE_TIMEOUT_MS) return;

      const updatedPlayers = (latest.players || []).map((p) => ({
        ...p,
        isHost: p.uid === state.myUid,
        isReady: p.uid === state.myUid ? true : Boolean(p.isReady),
        lastSeen: p.uid === state.myUid ? getSyncedNow() : p.lastSeen
      }));

      tx.update(roomRef, {
        hostUid: state.myUid,
        hostName: state.myName,
        players: updatedPlayers,
        roomNotice: {
          text: `👑 میزبانی به ${state.myName} منتقل شد`,
          at: getSyncedNow()
        },
        updatedAt: serverTimestamp()
      });
    });
  } catch (e) {}
}

// ==================== مدیریت پالس حضور زنده (Heartbeat) ====================
export function stopRoomHeartbeat() {
  if (state.timers.heartbeatInterval) {
    clearInterval(state.timers.heartbeatInterval);
    state.timers.heartbeatInterval = null;
  }
}

export function startRoomHeartbeat(roomCode) {
  stopRoomHeartbeat();
  if (!roomCode) return;

  const sendPulse = async () => {
    if (!state.fb.ready || !state.online.roomCode || state.online.roomCode !== roomCode) {
      stopRoomHeartbeat();
      return;
    }

    try {
      const roomRef = getRoomDocRef(roomCode);
      await runTransaction(state.fb.db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;
        const data = snap.data();
        const players = Array.isArray(data.players) ? data.players : [];
        const meIdx = players.findIndex((p) => p.uid === state.myUid);
        if (meIdx === -1) return;

        const now = getSyncedNow();
        players[meIdx] = {
          ...players[meIdx],
          name: state.myName,
          avatar: state.myAvatar,
          lastSeen: now
        };
        tx.update(roomRef, { players });
      });
    } catch (e) {}
  };

  state.timers.heartbeatInterval = setInterval(sendPulse, HEARTBEAT_INTERVAL_MS);
}

// ==================== اشتراک زنده روی سند اتاق ====================
export function unsubscribeCurrentRoom() {
  stopRoomHeartbeat();
  if (state.online.unsubRoom) {
    state.online.unsubRoom();
    state.online.unsubRoom = null;
  }
  state.online.roomCode = null;
  state.online.roomData = null;
  state.online.isHost = false;
}

export function subscribeToRoom(roomCode) {
  unsubscribeCurrentRoom();
  const cleanCode = String(roomCode || '').trim().toUpperCase();
  if (!cleanCode || !state.fb.db) return;

  state.online.roomCode = cleanCode;
  const roomRef = getRoomDocRef(cleanCode);

  state.online.unsubRoom = onSnapshot(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        unsubscribeCurrentRoom();
        if (roomRemovedCallback) roomRemovedCallback('deleted');
        return;
      }

      const data = snap.data();
      const players = Array.isArray(data.players) ? data.players : [];
      const amIMember = players.some((p) => p.uid === state.myUid);

      if (!amIMember) {
        unsubscribeCurrentRoom();
        if (roomRemovedCallback) roomRemovedCallback('kicked');
        return;
      }

      state.online.roomData = { code: cleanCode, ...data };
      state.online.isHost = data.hostUid === state.myUid;

      checkAndMigrateOfflineHost(cleanCode, data);

      if (roomUpdateCallback) {
        roomUpdateCallback(state.online.roomData);
      }
    },
    (err) => {
      console.error('Room snapshot error:', err);
    }
  );

  startRoomHeartbeat(cleanCode);
}

// ==================== ساخت اتاق جدید ====================
export async function createOnlineRoom(gameType = 'quiz') {
  if (!state.fb.ready || !state.fb.db) {
    throw new Error('FIREBASE_NOT_READY');
  }

  let code = generateRoomCode();
  let roomRef = getRoomDocRef(code);

  for (let i = 0; i < 4; i++) {
    const existing = await runTransaction(state.fb.db, async (tx) => {
      const s = await tx.get(roomRef);
      return s.exists();
    });
    if (!existing) break;
    code = generateRoomCode();
    roomRef = getRoomDocRef(code);
  }

  const now = getSyncedNow();
  const hostPlayer = {
    id: state.myUid,
    uid: state.myUid,
    name: state.myName || 'میزبان',
    avatar: state.myAvatar || '🦁',
    isBot: false,
    isHost: true,
    isReady: true,
    sessionScore: 0,
    lastSeen: now
  };

  const payload = {
    code,
    game: gameType || 'quiz',
    status: 'waiting',
    hostUid: state.myUid,
    hostName: hostPlayer.name,
    maxPlayers: MAX_PLAYERS,
    players: [hostPlayer],
    match: null,
    lastReaction: null,
    roomNotice: {
      text: `✨ اتاق با میزبانی ${hostPlayer.name} ساخته شد`,
      at: now
    },
    createdAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await setDoc(roomRef, payload);
  state.online.roomData = payload;
  state.online.isHost = true;
  subscribeToRoom(code);
  return payload;
}

// ==================== ورود اتمیک به اتاق با runTransaction ====================
export async function joinOnlineRoom(roomCode) {
  if (!state.fb.ready || !state.fb.db) {
    throw new Error('FIREBASE_NOT_READY');
  }

  const cleanCode = String(roomCode || '').trim().toUpperCase();
  if (cleanCode.length < 4) {
    throw new Error('INVALID_CODE');
  }

  const roomRef = getRoomDocRef(cleanCode);
  const now = getSyncedNow();

  const joinedRoom = await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) {
      throw new Error('ROOM_NOT_FOUND');
    }

    const data = snap.data();
    const players = Array.isArray(data.players) ? [...data.players] : [];
    const existingIdx = players.findIndex((p) => p.uid === state.myUid);

    if (existingIdx !== -1) {
      players[existingIdx] = {
        ...players[existingIdx],
        name: state.myName || players[existingIdx].name,
        avatar: state.myAvatar || players[existingIdx].avatar,
        lastSeen: now
      };
      tx.update(roomRef, { players, updatedAt: serverTimestamp() });
      return { code: cleanCode, ...data, players };
    }

    if (data.status === 'playing') {
      throw new Error('ROOM_ALREADY_STARTED');
    }

    if (players.length >= Number(data.maxPlayers || MAX_PLAYERS)) {
      throw new Error('ROOM_FULL');
    }

    const joinerName = state.myName || 'بازیکن';
    const newMember = {
      id: state.myUid,
      uid: state.myUid,
      name: joinerName,
      avatar: state.myAvatar || '🦁',
      isBot: false,
      isHost: false,
      isReady: false,
      sessionScore: 0,
      lastSeen: now
    };

    players.push(newMember);
    tx.update(roomRef, {
      players,
      roomNotice: {
        text: `👋 ${joinerName} وارد اتاق شد`,
        at: now
      },
      updatedAt: serverTimestamp()
    });
    return { code: cleanCode, ...data, players };
  });

  state.online.roomData = joinedRoom;
  state.online.isHost = joinedRoom.hostUid === state.myUid;
  subscribeToRoom(cleanCode);
  return joinedRoom;
}

// ==================== تغییر وضعیت آماده‌باش بازیکن در اتاق انتظار ====================
export async function togglePlayerReadyInRoom() {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.status !== 'waiting') return;

    const players = (data.players || []).map((p) => {
      if (p.uid !== state.myUid) return p;
      return {
        ...p,
        isReady: !p.isReady,
        lastSeen: getSyncedNow()
      };
    });

    tx.update(roomRef, { players, updatedAt: serverTimestamp() });
  });
}

// ==================== ویرایش نام و آواتار بازیکن داخل اتاق انتظار ====================
export async function updateMyProfileInRoom({ name, avatar } = {}) {
  const cleanName = String(name ?? state.myName).trim().slice(0, 16) || 'بازیکن';
  const cleanAvatar = avatar || state.myAvatar || '🦁';

  state.myName = cleanName;
  state.myAvatar = cleanAvatar;
  saveProfileToStorage();

  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data();
    const players = (data.players || []).map((p) => {
      if (p.uid !== state.myUid) return p;
      return {
        ...p,
        name: cleanName,
        avatar: cleanAvatar,
        lastSeen: getSyncedNow()
      };
    });

    const updates = { players, updatedAt: serverTimestamp() };
    if (data.hostUid === state.myUid) {
      updates.hostName = cleanName;
    }
    tx.update(roomRef, updates);
  });
}

// ==================== خروج ایمن از اتاق (در اتاق انتظار یا وسط بازی بدون قفل شدن بازی بقیه) ====================
export async function leaveOnlineRoom() {
  const code = state.online.roomCode;
  const myUid = state.myUid;
  const myName = state.myName || 'بازیکن';
  unsubscribeCurrentRoom();

  if (!code || !state.fb.db) return;

  try {
    const roomRef = getRoomDocRef(code);
    await runTransaction(state.fb.db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;

      const data = snap.data();
      const remaining = (data.players || []).filter((p) => p.uid !== myUid);
      const remainingHumans = remaining.filter((p) => !p.isBot);

      if (remainingHumans.length === 0) {
        tx.delete(roomRef);
        return;
      }

      const nextHost =
        data.hostUid === myUid
          ? pickNextHumanHost(remaining, myUid) || remainingHumans[0]
          : remaining.find((p) => p.uid === data.hostUid) || remainingHumans[0];

      const updatedPlayers = remaining.map((p) => ({
        ...p,
        isHost: p.uid === nextHost.uid,
        isReady: p.uid === nextHost.uid ? true : Boolean(p.isReady)
      }));

      let updatedMatch = data.match || null;
      let updatedStatus = data.status;

      // اگر وسط بازی در حال اجرا خارج شد، به‌جای قفل شدن بازی، همان لحظه حذف می‌شود تا بقیه ادامه دهند
      if (data.status === 'playing' && updatedMatch && Array.isArray(updatedMatch.players)) {
        const meInMatch = updatedMatch.players.find((mp) => mp.uid === myUid || mp.id === myUid);
        if (meInMatch && meInMatch.alive && updatedMatch.phase !== 'victory') {
          const resolved = resolveEliminationPayload(updatedMatch, {
            playerId: meInMatch.id,
            reason: `${myName} از بازی خارج شد!`,
            correctAnswer: updatedMatch.currentChallenge?.correctAnswer || ''
          });
          updatedMatch = resolved.match;
        }
      }

      const noticeText =
        data.hostUid === myUid
          ? `🚪 ${myName} خارج شد • 👑 ${nextHost.name} میزبان شد`
          : `🚪 ${myName} از اتاق خارج شد`;

      tx.update(roomRef, {
        status: updatedStatus,
        hostUid: nextHost.uid,
        hostName: nextHost.name,
        players: updatedPlayers,
        match: updatedMatch,
        roomNotice: {
          text: noticeText,
          at: getSyncedNow()
        },
        updatedAt: serverTimestamp()
      });
    });
  } catch (e) {}
}

// ==================== حذف کامل اتاق توسط میزبان ====================
export async function deleteOnlineRoomByHost() {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  try {
    const roomRef = getRoomDocRef(code);
    await deleteDoc(roomRef);
  } finally {
    unsubscribeCurrentRoom();
  }
}

// ==================== اخراج یک عضو توسط میزبان ====================
export async function kickPlayerFromRoom(targetUid) {
  const code = state.online.roomCode;
  if (!code || !state.fb.db || !targetUid || targetUid === state.myUid) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid) return;

    const target = (data.players || []).find((p) => p.uid === targetUid);
    const updatedPlayers = (data.players || []).filter((p) => p.uid !== targetUid);

    tx.update(roomRef, {
      players: updatedPlayers,
      roomNotice: target
        ? { text: `🚫 ${target.name} از اتاق اخراج شد`, at: getSyncedNow() }
        : data.roomNotice || null,
      updatedAt: serverTimestamp()
    });
  });
}

// ==================== افزودن ربات به اتاق آنلاین توسط میزبان ====================
export async function addBotToOnlineRoom() {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid || data.status !== 'waiting') return;

    const players = Array.isArray(data.players) ? [...data.players] : [];
    if (players.length >= Number(data.maxPlayers || MAX_PLAYERS)) return;

    const usedNames = new Set(players.map((p) => p.name));
    const botName =
      BOT_NAMES.find((n) => !usedNames.has(n)) || `ربات ${players.length + 1}`;
    const botAvatar = AVATARS[(players.length + 2) % AVATARS.length];
    const botId = `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    players.push({
      id: botId,
      uid: botId,
      name: botName,
      avatar: botAvatar,
      isBot: true,
      isHost: false,
      isReady: true,
      sessionScore: 0,
      lastSeen: getSyncedNow()
    });

    tx.update(roomRef, {
      players,
      updatedAt: serverTimestamp()
    });
  });
}

// ==================== تغییر بازی انتخاب‌شده در اتاق توسط میزبان ====================
export async function updateOnlineRoomGame(gameType) {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.hostUid !== state.myUid || data.status !== 'waiting') return;
    tx.update(roomRef, {
      game: gameType,
      updatedAt: serverTimestamp()
    });
  });
}

// ==================== صفر کردن امتیازات تجمعی اتاق توسط میزبان ====================
export async function resetOnlineRoomScores() {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.hostUid !== state.myUid) return;

    const resetPlayers = (data.players || []).map((p) => ({
      ...p,
      sessionScore: 0
    }));

    const updates = {
      players: resetPlayers,
      roomNotice: {
        text: '🔄 امتیازات اتاق صفر شد',
        at: getSyncedNow()
      },
      updatedAt: serverTimestamp()
    };

    if (data.match && Array.isArray(data.match.players)) {
      updates['match.players'] = data.match.players.map((mp) => ({
        ...mp,
        sessionScore: 0
      }));
    }

    tx.update(roomRef, updates);
  });
}

// ==================== شروع مسابقه آنلاین ====================
export async function startOnlineMatch(initialMatchPayload) {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const data = snap.data();
    if (data.hostUid !== state.myUid) return;
    if ((data.players || []).length < 2) return;

    tx.update(roomRef, {
      status: 'playing',
      match: initialMatchPayload,
      updatedAt: serverTimestamp()
    });
  });
}

// ==================== به‌روزرسانی اتمیک وضعیت مسابقه آنلاین ====================
export async function commitOnlineMatchTransaction(mutatorFn) {
  const code = state.online.roomCode;
  if (!code || !state.fb.db || typeof mutatorFn !== 'function') return null;

  const roomRef = getRoomDocRef(code);
  try {
    return await runTransaction(state.fb.db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;

      const data = snap.data();
      if (data.status !== 'playing' || !data.match) return null;

      const nextMatch = mutatorFn(data.match, data);
      if (!nextMatch) return null;

      const updates = {
        match: nextMatch,
        updatedAt: serverTimestamp()
      };

      if (nextMatch.phase === 'victory' && Array.isArray(nextMatch.players)) {
        const scoreMap = new Map(
          nextMatch.players.map((mp) => [mp.uid || mp.id, Number(mp.sessionScore || 0)])
        );
        updates.players = (data.players || []).map((rp) => ({
          ...rp,
          sessionScore: scoreMap.has(rp.uid) ? scoreMap.get(rp.uid) : Number(rp.sessionScore || 0)
        }));
      }

      tx.update(roomRef, updates);
      return nextMatch;
    });
  } catch (e) {
    console.warn('Match transaction skipped:', e?.message || e);
    return null;
  }
}

// ==================== بازگرداندن اتاق به حالت انتظار پس از پایان دست ====================
export async function returnOnlineRoomToWaiting() {
  const code = state.online.roomCode;
  if (!code || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  try {
    await runTransaction(state.fb.db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.status === 'waiting') return;

      const now = getSyncedNow();
      const refreshedPlayers = (data.players || []).map((p) => ({
        ...p,
        isReady: p.isHost || p.isBot ? true : false,
        lastSeen: p.uid === state.myUid ? now : p.lastSeen
      }));

      tx.update(roomRef, {
        status: 'waiting',
        players: refreshedPlayers,
        match: null,
        updatedAt: serverTimestamp()
      });
    });
  } catch (e) {}
}

// ==================== اشتراک لیست اتاق‌های باز در لابی (همراه با فیلتر اتاق‌های رهاشده) ====================
export function subscribeOpenRooms(onListUpdate) {
  if (!state.fb.db) return;

  if (state.online.unsubOpenRooms) {
    state.online.unsubOpenRooms();
    state.online.unsubOpenRooms = null;
  }

  try {
    const q = query(getRoomsCollectionRef(), limit(20));
    state.online.unsubOpenRooms = onSnapshot(
      q,
      (snapshot) => {
        const now = getSyncedNow();
        const openRooms = [];

        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (!d || d.status !== 'waiting') return;

          const createdMs = Number(d.createdAtMs || 0);
          const count = Array.isArray(d.players) ? d.players.length : 0;
          if (count <= 0 || count >= Number(d.maxPlayers || MAX_PLAYERS)) return;

          // پاکسازی پس‌زمینه اتاق‌های رهاشده بیش از ۳۰ دقیقه
          if (createdMs > 0 && now - createdMs > STALE_ROOM_MS) {
            deleteDoc(getRoomDocRef(docSnap.id)).catch(() => {});
            return;
          }

          openRooms.push({
            code: docSnap.id,
            game: d.game || 'quiz',
            hostName: d.hostName || 'میزبان',
            playersCount: count,
            maxPlayers: Number(d.maxPlayers || MAX_PLAYERS)
          });
        });

        if (typeof onListUpdate === 'function') {
          onListUpdate(openRooms);
        }
      },
      () => {}
    );
  } catch (e) {}
}