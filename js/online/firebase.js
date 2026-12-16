// ==================== اتصال به Firebase، احراز هویت، همگام‌سازی ساعت سرور و جدول جهانی ====================
import {
  initializeApp,
  getApps,
  getApp
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import {
  getAuth,
  signInAnonymously,
  signInWithCustomToken
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  collection,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  limit,
  arrayUnion,
  increment
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import { APP_ID, getFirebaseConfig } from '../config.js';
import { state } from '../state.js';
import {
  setRemoteScoreSyncHandler,
  updateLobbyScoreBadge
} from '../core/scoring.js';

export {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  collection,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  limit,
  arrayUnion,
  increment
};

export function getRoomsCollectionRef() {
  return collection(state.fb.db, 'artifacts', APP_ID, 'public', 'data', 'rooms');
}

export function getRoomDocRef(roomCode) {
  return doc(
    state.fb.db,
    'artifacts',
    APP_ID,
    'public',
    'data',
    'rooms',
    String(roomCode).toUpperCase()
  );
}

export function getLeaderboardCollectionRef() {
  return collection(state.fb.db, 'artifacts', APP_ID, 'public', 'data', 'leaderboard');
}

export function getLeaderboardDocRef(uid) {
  return doc(
    state.fb.db,
    'artifacts',
    APP_ID,
    'public',
    'data',
    'leaderboard',
    String(uid)
  );
}

export function getWordSuggestionsCollectionRef() {
  return collection(state.fb.db, 'artifacts', APP_ID, 'public', 'data', 'word_suggestions');
}

function formatFirebaseErrorReason(err) {
  const code = String(err?.code || err?.message || '');
  if (code.includes('unauthorized-domain')) {
    return 'دامنه مجاز نیست (با localhost یا گیت‌هاب باز کنید)';
  }
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted-operation')) {
    return 'ورود Anonymous در Firebase فعال نیست';
  }
  if (code.includes('api-key-not-valid') || code.includes('invalid-api-key')) {
    return 'مقدار apiKey در تنظیمات نامعتبر است';
  }
  if (code.includes('network-request-failed')) {
    return 'خطای شبکه/فیلترشکن (برای تلاش مجدد بزنید)';
  }
  return code ? `خطای اتصال (${code})` : 'خطا در اتصال آنلاین';
}

function setOnlineConnectionUI(status, text, showConfigWarning = false) {
  const dot = document.getElementById('online-status-dot');
  const label = document.getElementById('online-status-text');
  const warnBox = document.getElementById('online-config-warning');
  const createBtn = document.getElementById('create-room-btn');
  const joinBtn = document.getElementById('join-room-btn');

  if (dot) {
    if (status === 'connected') {
      dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400';
    } else if (status === 'error' || status === 'missing') {
      dot.className = 'w-2.5 h-2.5 rounded-full bg-rose-500';
    } else {
      dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse';
    }
  }

  if (label) {
    label.textContent = text;
    if (status === 'error') {
      label.className = 'text-xs font-bold text-rose-300 cursor-pointer underline decoration-dotted';
      label.onclick = () => initFirebase();
    } else {
      label.className = 'text-xs font-bold text-slate-300';
      label.onclick = null;
    }
  }

  if (warnBox) {
    warnBox.classList.toggle('hidden', !showConfigWarning);
  }

  const isReady = status === 'connected';
  if (createBtn) createBtn.disabled = !isReady;
  if (joinBtn) joinBtn.disabled = !isReady;
}

async function syncServerClock(uid) {
  try {
    const clockRef = doc(state.fb.db, 'artifacts', APP_ID, 'users', uid, 'meta', 'clock');
    const t0 = Date.now();
    await setDoc(clockRef, { pingAt: serverTimestamp() }, { merge: true });
    const snap = await getDoc(clockRef);
    const t1 = Date.now();

    const serverTs = snap.data()?.pingAt;
    if (serverTs && typeof serverTs.toMillis === 'function') {
      const serverMs = serverTs.toMillis();
      const rtt = Math.max(0, t1 - t0);
      const estimatedServerNow = serverMs + rtt / 2;
      state.fb.serverTimeOffsetMs = Math.round(estimatedServerNow - t1);
    }
  } catch (e) {
    state.fb.serverTimeOffsetMs = 0;
  }
}

function subscribeGlobalLeaderboard() {
  if (!state.fb.db) return;

  if (state.online.unsubLeaderboard) {
    state.online.unsubLeaderboard();
    state.online.unsubLeaderboard = null;
  }

  try {
    const lbQuery = query(
      getLeaderboardCollectionRef(),
      orderBy('totalScore', 'desc'),
      limit(50)
    );

    state.online.unsubLeaderboard = onSnapshot(
      lbQuery,
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data) {
            list.push({
              uid: docSnap.id,
              ...data
            });
          }
        });
        state.leaderboard.globalEntries = list;
        updateLobbyScoreBadge();
      },
      () => {}
    );
  } catch (e) {}

  setRemoteScoreSyncHandler(async (payload) => {
    if (!state.fb.ready || !state.fb.db || !payload?.uid) return;
    const ref = getLeaderboardDocRef(payload.uid);
    await setDoc(
      ref,
      {
        uid: payload.uid,
        name: payload.name || state.myName,
        avatar: payload.avatar || state.myAvatar,
        totalScore: Number(payload.totalScore || 0),
        wins: Number(payload.wins || 0),
        matches: Number(payload.matches || 0),
        byGame: payload.byGame || {
          quiz: 0,
          words: 0,
          math: 0,
          stroop: 0,
          spy: 0,
          pattern: 0
        },
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  });
}

export async function initFirebase() {
  const cfg = getFirebaseConfig();

  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    state.fb.ready = false;
    state.fb.error = 'MISSING_CONFIG';
    setOnlineConnectionUI('missing', 'تنظیمات آنلاین وارد نشده است', true);
    return false;
  }

  try {
    setOnlineConnectionUI('connecting', 'در حال اتصال...', false);

    const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
    const auth = getAuth(app);
    const db = getFirestore(app);

    state.fb.app = app;
    state.fb.auth = auth;
    state.fb.db = db;

    let userCredential;
    if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
      userCredential = await signInWithCustomToken(auth, __initial_auth_token);
    } else {
      userCredential = await signInAnonymously(auth);
    }

    const uid = userCredential?.user?.uid;
    if (!uid) {
      throw new Error('AUTH_UID_MISSING');
    }

    state.myUid = uid;
    if (state.localSetupPlayers[0]) {
      state.localSetupPlayers[0].uid = uid;
    }

    syncServerClock(uid);

    state.fb.ready = true;
    state.fb.error = null;
    setOnlineConnectionUI('connected', 'متصل به سرور آنلاین', false);

    subscribeGlobalLeaderboard();
    return true;
  } catch (err) {
    console.error('Firebase init error:', err);
    state.fb.ready = false;
    state.fb.error = err?.code || err?.message || 'FIREBASE_INIT_ERROR';
    setOnlineConnectionUI('error', formatFirebaseErrorReason(err), false);
    return false;
  }
}