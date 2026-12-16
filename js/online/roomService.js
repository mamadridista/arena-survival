// ==================== مدیریت اتاق آنلاین: ساخت، ورود تراکنشی، حذف، اخراج، انتقال خودکار میزبان و همگام‌سازی مسابقه ====================
import {
  MAX_PLAYERS,
  AVATARS,
  BOT_NAMES,
  HEARTBEAT_INTERVAL_MS,
  OFFLINE_TIMEOUT_MS
} from '../config.js';
import { state, resetMatchState } from '../state.js';
import {
  getRoomsCollectionRef,
  getRoomDocRef,
  deleteDoc,
  onSnapshot,
  runTransaction
} from './firebase.js';

let roomUpdateCallback = null;
let roomRemovedCallback = null;

// ثبت کالبک‌های واکنش به تغییرات اتاق برای لایه UI و موتور بازی
export function setRoomCallbacks({ onRoomUpdate, onRoomRemoved } = {}) {
  roomUpdateCallback = typeof onRoomUpdate === 'function' ? onRoomUpdate : null;
  roomRemovedCallback = typeof onRoomRemoved === 'function' ? onRoomRemoved : null;
}

// ==================== تولید کد ۵ کاراکتری خوانا برای اتاق ====================
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

// ==================== پاکسازی شنونده‌ها و تایمر حضور اتاق ====================
export function cleanupRoomListeners() {
  if (state.online.unsubRoom) {
    state.online.unsubRoom();
    state.online.unsubRoom = null;
  }
  stopRoomHeartbeat();
  state.online.roomCode = null;
  state.online.roomData = null;
  state.online.lastProcessedReactionId = null;
}

// ==================== پالس حضور آنلاین و انتقال خودکار میزبانی در صورت قطع میزبان (بند ۸) ====================
export function stopRoomHeartbeat() {
  if (state.online.heartbeatTimer) {
    clearInterval(state.online.heartbeatTimer);
    state.online.heartbeatTimer = null;
  }
}

export function startRoomHeartbeat(roomCode) {
  stopRoomHeartbeat();
  if (!roomCode) return;

  const beat = async () => {
    if (!state.fb.ready || !state.fb.db || state.online.roomCode !== roomCode) {
      stopRoomHeartbeat();
      return;
    }

    const roomRef = getRoomDocRef(roomCode);
    try {
      await runTransaction(state.fb.db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;

        const data = snap.data();
        const now = Date.now();
        const players = Array.isArray(data.players) ? [...data.players] : [];

        const meIdx = players.findIndex((p) => p.uid === state.myUid && !p.isBot);
        if (meIdx === -1) return;

        players[meIdx] = {
          ...players[meIdx],
          lastSeen: now
        };

        let nextHostUid = data.hostUid;
        const hostPlayer = players.find((p) => p.uid === data.hostUid && !p.isBot);
        const hostTimedOut =
          !hostPlayer ||
          (hostPlayer.lastSeen && now - Number(hostPlayer.lastSeen) > OFFLINE_TIMEOUT_MS);

        // اگر میزبان قطع اتصال شد، اولین بازیکن آنلاین بعدی میزبان می‌شود
        if (hostTimedOut) {
          const onlineHumans = players.filter(
            (p) => !p.isBot && (p.uid === state.myUid || now - Number(p.lastSeen || 0) <= OFFLINE_TIMEOUT_MS)
          );
          if (onlineHumans.length > 0) {
            nextHostUid = onlineHumans[0].uid;
          }
        }

        tx.update(roomRef, {
          players,
          hostUid: nextHostUid,
          updatedAt: now
        });
      });
    } catch (e) {}
  };

  beat();
  state.online.heartbeatTimer = setInterval(beat, HEARTBEAT_INTERVAL_MS);
}

// ==================== گوش دادن زنده (Real-Time) به وضعیت اتاق ====================
export function subscribeToRoom(roomCode) {
  if (state.online.unsubRoom) {
    state.online.unsubRoom();
    state.online.unsubRoom = null;
  }

  const code = String(roomCode).toUpperCase();
  state.online.roomCode = code;
  const roomRef = getRoomDocRef(code);

  state.online.unsubRoom = onSnapshot(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        cleanupRoomListeners();
        resetMatchState();
        if (roomRemovedCallback) {
          roomRemovedCallback('deleted');
        }
        return;
      }

      const data = snap.data();
      const players = Array.isArray(data.players) ? data.players : [];
      const stillInRoom = players.some((p) => p.uid === state.myUid && !p.isBot);

      // اگر کاربر توسط میزبان اخراج شده باشد
      if (!stillInRoom) {
        cleanupRoomListeners();
        resetMatchState();
        if (roomRemovedCallback) {
          roomRemovedCallback('kicked');
        }
        return;
      }

      state.online.roomData = data;
      if (roomUpdateCallback) {
        roomUpdateCallback(data);
      }
    },
    () => {}
  );

  startRoomHeartbeat(code);
}

// ==================== ۱. ساخت اتاق آنلاین جدید ====================
export async function createOnlineRoom(gameType = 'quiz') {
  if (!state.fb.ready || !state.fb.db) {
    throw new Error('FIREBASE_NOT_READY');
  }

  const cleanName = (state.myName || 'بازیکن').trim().slice(0, 16) || 'بازیکن';
  const avatar = state.myAvatar || '🦁';
  const now = Date.now();

  let createdCode = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateRoomCode();
    const roomRef = getRoomDocRef(candidate);

    try {
      await runTransaction(state.fb.db, async (tx) => {
        const existing = await tx.get(roomRef);
        if (existing.exists()) {
          throw new Error('CODE_COLLISION');
        }

        const initialRoom = {
          code: candidate,
          hostUid: state.myUid,
          game: gameType || 'quiz',
          status: 'waiting',
          createdAt: now,
          updatedAt: now,
          players: [
            {
              id: state.myUid,
              uid: state.myUid,
              name: cleanName,
              avatar,
              isBot: false,
              sessionScore: 0,
              joinedAt: now,
              lastSeen: now
            }
          ],
          match: null,
          reaction: null
        };

        tx.set(roomRef, initialRoom);
      });

      createdCode = candidate;
      break;
    } catch (err) {
      if (err?.message !== 'CODE_COLLISION') {
        throw err;
      }
    }
  }

  if (!createdCode) {
    throw new Error('CREATE_ROOM_FAILED');
  }

  subscribeToRoom(createdCode);
  return createdCode;
}

// ==================== ۲. ورود تراکنشی (بدون تداخل همزمان) به اتاق ====================
export async function joinOnlineRoom(rawCode) {
  if (!state.fb.ready || !state.fb.db) {
    throw new Error('FIREBASE_NOT_READY');
  }

  const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) {
    throw new Error('INVALID_CODE');
  }

  const cleanName = (state.myName || 'بازیکن').trim().slice(0, 16) || 'بازیکن';
  const avatar = state.myAvatar || '🦁';
  const roomRef = getRoomDocRef(code);

  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) {
      throw new Error('ROOM_NOT_FOUND');
    }

    const data = snap.data();
    const now = Date.now();
    const players = Array.isArray(data.players) ? [...data.players] : [];
    const existingIdx = players.findIndex((p) => p.uid === state.myUid && !p.isBot);

    if (existingIdx !== -1) {
      players[existingIdx] = {
        ...players[existingIdx],
        name: cleanName,
        avatar,
        lastSeen: now
      };
    } else {
      if (data.status !== 'waiting') {
        throw new Error('ROOM_ALREADY_STARTED');
      }
      if (players.length >= MAX_PLAYERS) {
        throw new Error('ROOM_FULL');
      }

      players.push({
        id: state.myUid,
        uid: state.myUid,
        name: cleanName,
        avatar,
        isBot: false,
        sessionScore: 0,
        joinedAt: now,
        lastSeen: now
      });
    }

    tx.update(roomRef, {
      players,
      updatedAt: now
    });
  });

  subscribeToRoom(code);
  return code;
}

// ==================== ۳. خروج از اتاق (همراه با انتقال خودکار میزبانی به نفر بعدی - بند ۸) ====================
export async function leaveOnlineRoom() {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) {
    cleanupRoomListeners();
    resetMatchState();
    return;
  }

  const roomRef = getRoomDocRef(code);
  cleanupRoomListeners();
  resetMatchState();

  try {
    await runTransaction(state.fb.db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;

      const data = snap.data();
      const players = Array.isArray(data.players) ? [...data.players] : [];
      const remaining = players.filter((p) => p.uid !== state.myUid);
      const remainingHumans = remaining.filter((p) => !p.isBot);

      // اگر هیچ بازیکن انسانی در اتاق نماند، اتاق حذف می‌شود
      if (remainingHumans.length === 0) {
        tx.delete(roomRef);
        return;
      }

      // انتقال خودکار میزبانی به اولین بازیکن آنلاین بعدی
      const nextHostUid =
        data.hostUid === state.myUid ? remainingHumans[0].uid : data.hostUid;

      tx.update(roomRef, {
        players: remaining,
        hostUid: nextHostUid,
        updatedAt: Date.now()
      });
    });
  } catch (e) {}
}

// ==================== ۴. حذف کامل اتاق توسط میزبان (بند ۸) ====================
export async function deleteOnlineRoom() {
  const code = state.online.roomCode;
  const data = state.online.roomData;
  if (!code || !data || data.hostUid !== state.myUid) return;

  const roomRef = getRoomDocRef(code);
  cleanupRoomListeners();
  resetMatchState();

  try {
    await deleteDoc(roomRef);
  } catch (e) {}
}

// ==================== ۵. اخراج بازیکن یا حذف ربات از اتاق توسط میزبان (بند ۸) ====================
export async function kickOnlinePlayer(targetPlayerId) {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid) return;
    if (targetPlayerId === state.myUid) return;

    const players = (data.players || []).filter(
      (p) => p.id !== targetPlayerId && p.uid !== targetPlayerId
    );

    tx.update(roomRef, {
      players,
      updatedAt: Date.now()
    });
  });
}

// ==================== ۶. افزودن ربات هوشمند به اتاق توسط میزبان ====================
export async function addBotToOnlineRoom() {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid) return;

    const players = Array.isArray(data.players) ? [...data.players] : [];
    if (players.length >= MAX_PLAYERS) return;

    const usedNames = new Set(players.map((p) => p.name));
    const availableName =
      BOT_NAMES.find((n) => !usedNames.has(n)) || `ربات ${players.length + 1}`;
    const avatar = AVATARS[(players.length + 4) % AVATARS.length];
    const botId = `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    players.push({
      id: botId,
      uid: botId,
      name: availableName,
      avatar,
      isBot: true,
      sessionScore: 0,
      joinedAt: Date.now(),
      lastSeen: Date.now()
    });

    tx.update(roomRef, {
      players,
      updatedAt: Date.now()
    });
  });
}

// ==================== ۷. تغییر نوع بازی اتاق توسط میزبان ====================
export async function changeOnlineRoomGame(newGame) {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid) return;

    tx.update(roomRef, {
      game: newGame,
      updatedAt: Date.now()
    });
  });
}

// ==================== ۸. ریست امتیاز تجمعی اعضای اتاق توسط میزبان (بند ۱۲) ====================
export async function resetOnlineRoomScores() {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid) return;

    const players = (data.players || []).map((p) => ({
      ...p,
      sessionScore: 0
    }));

    let updatedMatch = data.match;
    if (updatedMatch && Array.isArray(updatedMatch.players)) {
      updatedMatch = {
        ...updatedMatch,
        players: updatedMatch.players.map((p) => ({ ...p, sessionScore: 0 }))
      };
      if (updatedMatch.victoryResults?.standings) {
        updatedMatch.victoryResults = {
          ...updatedMatch.victoryResults,
          standings: updatedMatch.victoryResults.standings.map((s) => ({
            ...s,
            sessionScore: 0
          }))
        };
      }
    }

    tx.update(roomRef, {
      players,
      match: updatedMatch,
      updatedAt: Date.now()
    });
  });
}

// ==================== ۹. همگام‌سازی شروع و تغییرات مسابقه با تراکنش (ضد تداخل) ====================
export async function startOnlineMatch(startingMatchPayload) {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (data.hostUid !== state.myUid) return;

    tx.update(roomRef, {
      status: 'playing',
      match: startingMatchPayload,
      updatedAt: Date.now()
    });
  });
}

export async function commitOnlineMatchTransaction(mutatorFn) {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return null;

  const roomRef = getRoomDocRef(code);
  let resultMatch = null;

  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    if (!data.match) return;

    const nextMatch = mutatorFn(data.match, data);
    if (!nextMatch) return;

    resultMatch = nextMatch;
    tx.update(roomRef, {
      match: nextMatch,
      updatedAt: Date.now()
    });
  });

  return resultMatch;
}

// ==================== ۱۰. بازگشت خودکار یا دستی به اتاق انتظار + ذخیره امتیازات تجمعی (بند ۹ و ۱۲) ====================
export async function returnOnlineRoomToWaiting() {
  const code = state.online.roomCode;
  if (!code || !state.fb.ready || !state.fb.db) return;

  const roomRef = getRoomDocRef(code);
  await runTransaction(state.fb.db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();
    // اگر قبلاً به اتاق برگشته باشد، دوباره امتیازها را اعمال نکن
    if (data.status === 'waiting' && !data.match) return;

    const standings = data.match?.victoryResults?.standings || [];
    const updatedPlayers = (data.players || []).map((p) => {
      const found = standings.find((s) => s.id === p.id || s.uid === p.uid);
      return found
        ? { ...p, sessionScore: Number(found.sessionScore || 0) }
        : p;
    });

    tx.update(roomRef, {
      status: 'waiting',
      players: updatedPlayers,
      match: null,
      updatedAt: Date.now()
    });
  });
}

// ==================== ۱۱. لیست زنده اتاق‌های باز در لابی ====================
export function subscribeOpenRooms(onListUpdated) {
  if (!state.fb.ready || !state.fb.db) return;

  if (state.online.unsubOpenRooms) {
    state.online.unsubOpenRooms();
    state.online.unsubOpenRooms = null;
  }

  try {
    state.online.unsubOpenRooms = onSnapshot(
      getRoomsCollectionRef(),
      (snapshot) => {
        const now = Date.now();
        const open = [];

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (!data || data.status !== 'waiting') return;

          const players = Array.isArray(data.players) ? data.players : [];
          if (players.length === 0 || players.length >= MAX_PLAYERS) return;

          // فقط اتاق‌هایی که طی ۲ دقیقه اخیر فعال بوده‌اند
          if (now - Number(data.updatedAt || data.createdAt || 0) > 120000) return;

          open.push(data);
        });

        open.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        state.online.openRooms = open.slice(0, 8);

        if (typeof onListUpdated === 'function') {
          onListUpdated(state.online.openRooms);
        }
      },
      () => {}
    );
  } catch (e) {}
}

export function unsubscribeOpenRooms() {
  if (state.online.unsubOpenRooms) {
    state.online.unsubOpenRooms();
    state.online.unsubOpenRooms = null;
  }
}