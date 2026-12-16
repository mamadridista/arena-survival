// ==================== مدیریت جابه‌جایی بین صفحات اصلی، توست بازخورد و رابط لابی ====================
import {
  GAME_MODES,
  AVATARS,
  BOT_NAMES,
  MIN_PLAYERS,
  MAX_PLAYERS,
  toPersianDigits,
  escapeHtml
} from '../config.js';
import {
  state,
  saveProfileToStorage,
  saveLocalScoresToStorage
} from '../state.js';
import { haptic, syncTelegramBackButton } from '../telegram.js';
import { sfx } from '../audio.js';
import {
  resetLocalSessionScores,
  updateLobbyScoreBadge
} from '../core/scoring.js';
import { syncReactionsBarVisibility } from '../online/reactions.js';

const SCREEN_IDS = {
  lobby: 'lobby-screen',
  online_room: 'online-room-screen',
  game: 'game-screen',
  victory: 'victory-screen'
};

// ==================== مخفی‌سازی صفحه لودینگ اولیه (Splash) ====================
export function hideSplashScreen() {
  const splash = document.getElementById('splash-screen');
  if (!splash) return;
  splash.classList.add('splash-hidden');
  setTimeout(() => {
    if (splash.parentNode) {
      splash.parentNode.removeChild(splash);
    }
  }, 350);
}

// ==================== جابه‌جایی یکپارچه بین ۴ صفحه اصلی ====================
export function showScreen(screenName) {
  const targetId = SCREEN_IDS[screenName] || SCREEN_IDS.lobby;
  state.screen = SCREEN_IDS[screenName] ? screenName : 'lobby';

  Object.values(SCREEN_IDS).forEach((elId) => {
    const el = document.getElementById(elId);
    if (!el) return;
    if (elId === targetId) {
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // همگام‌سازی دکمه بازگشت بومی تلگرام (در لابی مخفی و در سایر صفحات فعال)
  syncTelegramBackButton(state.screen !== 'lobby');

  // همگام‌سازی نوار واکنش‌های تماشاگران
  syncReactionsBarVisibility();
}

// ==================== نمایش توست بازخورد سریع بالای صفحه ====================
export function showFeedbackToast(text, type = 'success') {
  const toast = document.getElementById('feedback-toast');
  const label = document.getElementById('feedback-toast-text');
  if (!toast || !label || !text) return;

  if (state.timers.toastTimeout) {
    clearTimeout(state.timers.toastTimeout);
    state.timers.toastTimeout = null;
  }

  let palette = 'bg-emerald-500 text-slate-950 shadow-emerald-500/30';
  if (type === 'error') {
    palette = 'bg-rose-500 text-white shadow-rose-500/30';
  } else if (type === 'warning') {
    palette = 'bg-amber-400 text-slate-950 shadow-amber-500/30';
  } else if (type === 'info') {
    palette = 'bg-cyan-400 text-slate-950 shadow-cyan-500/30';
  }

  toast.className = `fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl font-black text-xs shadow-xl flex items-center gap-1.5 whitespace-nowrap animate-pop ${palette}`;
  label.textContent = text;

  state.timers.toastTimeout = setTimeout(() => {
    toast.classList.add('hidden');
  }, 2300);
}

// ==================== تغییر تب آنلاین / تک‌گوشی در لابی ====================
export function setLobbyPlayMode(mode) {
  const isOnline = mode === 'online';
  state.playMode = isOnline ? 'online' : 'local';

  const onlineTab = document.getElementById('mode-tab-online');
  const localTab = document.getElementById('mode-tab-local');
  const onlinePanel = document.getElementById('online-lobby-panel');
  const localPanel = document.getElementById('local-lobby-panel');
  const localStartWrap = document.getElementById('local-start-wrapper');

  if (onlineTab) {
    onlineTab.className = isOnline
      ? 'py-2.5 rounded-xl text-xs font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 transition'
      : 'py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition';
  }

  if (localTab) {
    localTab.className = !isOnline
      ? 'py-2.5 rounded-xl text-xs font-black bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 transition'
      : 'py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition';
  }

  if (onlinePanel) onlinePanel.classList.toggle('hidden', !isOnline);
  if (localPanel) localPanel.classList.toggle('hidden', isOnline);
  if (localStartWrap) localStartWrap.classList.toggle('hidden', isOnline);

  if (!isOnline) {
    renderLocalPlayersSetup();
  }
}

// ==================== انتخاب نوع بازی در لابی ====================
export function setLobbySelectedGame(gameId) {
  if (!GAME_MODES[gameId]) return;
  state.selectedGame = gameId;
  const meta = GAME_MODES[gameId];

  document.querySelectorAll('#game-selector-grid .game-mode-card').forEach((card) => {
    const active = card.dataset.game === gameId;
    card.className = active
      ? 'game-mode-card p-3.5 rounded-2xl border-2 border-cyan-400 bg-cyan-500/15 flex items-center gap-3 transition active:scale-[0.98]'
      : 'game-mode-card p-3.5 rounded-2xl border border-slate-800 bg-slate-900/80 flex items-center gap-3 transition active:scale-[0.98]';
  });

  const createLabel = document.getElementById('create-room-btn-label');
  const startLabel = document.getElementById('start-btn-label');
  if (createLabel) createLabel.textContent = `ساخت اتاق ${meta.name}`;
  if (startLabel) startLabel.textContent = `شروع ${meta.name}`;
}

// ==================== همگام‌سازی نام و آواتار کاربر در لابی آنلاین ====================
export function syncOnlineProfileInputs() {
  const avatarBtn = document.getElementById('online-my-avatar-btn');
  const nameInput = document.getElementById('online-my-name-input');
  if (avatarBtn) avatarBtn.textContent = state.myAvatar || '🦁';
  if (nameInput && document.activeElement !== nameInput) {
    nameInput.value = state.myName || '';
  }
}

// ==================== رندر لیست بازیکنان حالت تک‌گوشی / آفلاین ====================
export function renderLocalPlayersSetup() {
  const listEl = document.getElementById('players-setup-list');
  const countLabel = document.getElementById('player-count-label');
  const decBtn = document.getElementById('dec-players-btn');
  const incBtn = document.getElementById('inc-players-btn');
  const resetBtn = document.getElementById('local-reset-scores-btn');

  const count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Number(state.localPlayersCount || 4)));
  state.localPlayersCount = count;

  while (state.localSetupPlayers.length < count) {
    const idx = state.localSetupPlayers.length;
    state.localSetupPlayers.push({
      id: `local_p_${idx + 1}`,
      name: BOT_NAMES[(idx - 1 + BOT_NAMES.length) % BOT_NAMES.length],
      avatar: AVATARS[(idx + 2) % AVATARS.length],
      isBot: true,
      sessionScore: 0
    });
  }

  if (countLabel) countLabel.textContent = `${toPersianDigits(count)} نفر`;
  if (decBtn) decBtn.disabled = count <= MIN_PLAYERS;
  if (incBtn) incBtn.disabled = count >= MAX_PLAYERS;

  const activeSlice = state.localSetupPlayers.slice(0, count);
  const hasAnyScore = activeSlice.some((p) => Number(p.sessionScore || 0) > 0);
  if (resetBtn) {
    resetBtn.classList.toggle('hidden', !hasAnyScore);
  }

  if (!listEl) return;

  listEl.innerHTML = activeSlice
    .map((player, idx) => {
      const score = Number(player.sessionScore || 0);
      const scoreTag = score > 0
        ? `<span class="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[10px] font-black text-amber-300 shrink-0">${toPersianDigits(score)}</span>`
        : '';

      const roleBtnCls = player.isBot
        ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
        : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300';

      return `
        <div class="flex items-center gap-2 bg-slate-950/85 border border-slate-800/90 rounded-xl p-1.5">
          <button
            type="button"
            data-local-avatar="${idx}"
            class="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-lg shrink-0 transition active:scale-90"
          >${escapeHtml(player.avatar)}</button>

          <input
            type="text"
            data-local-name="${idx}"
            maxlength="16"
            value="${escapeHtml(player.name)}"
            class="flex-1 min-w-0 bg-transparent border border-transparent focus:border-cyan-400/60 rounded-lg px-2 py-1 text-xs font-bold text-white outline-none"
          />

          ${scoreTag}

          <button
            type="button"
            data-local-toggle-bot="${idx}"
            class="px-2 py-1 rounded-lg border text-[10px] font-black shrink-0 transition active:scale-95 ${roleBtnCls}"
          >${player.isBot ? '🤖 ربات' : '👤 بازیکن'}</button>
        </div>
      `;
    })
    .join('');
}

// ==================== رندر لیست اتاق‌های آنلاین باز در لابی ====================
export function renderOpenRoomsList(rooms = []) {
  const wrapper = document.getElementById('open-rooms-wrapper');
  const listEl = document.getElementById('open-rooms-list');
  if (!wrapper || !listEl) return;

  if (!Array.isArray(rooms) || rooms.length === 0) {
    wrapper.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  wrapper.classList.remove('hidden');
  listEl.innerHTML = rooms
    .map((room) => {
      const gameMeta = GAME_MODES[room.game] || GAME_MODES.quiz;
      const playersCount = Array.isArray(room.players) ? room.players.length : 1;
      const hostName = room.players?.[0]?.name || 'میزبان';

      return `
        <div class="flex items-center justify-between gap-2 bg-slate-950/85 border border-slate-800 rounded-xl px-2.5 py-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="text-base shrink-0">${gameMeta.icon}</span>
            <div class="min-w-0">
              <div class="text-xs font-black text-white truncate">${escapeHtml(hostName)}</div>
              <div class="text-[10px] text-slate-400">${gameMeta.name} • ${toPersianDigits(playersCount)}/${toPersianDigits(MAX_PLAYERS)}</div>
            </div>
          </div>
          <button
            type="button"
            data-quick-join-code="${escapeHtml(room.code)}"
            class="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-300 text-[11px] font-black shrink-0 transition active:scale-95"
          >ورود</button>
        </div>
      `;
    })
    .join('');
}

// ==================== اتصال تمام رویدادهای صفحه لابی ====================
export function bindLobbyEvents({ onCreateRoom, onJoinRoom, onStartLocalGame } = {}) {
  // تب‌های آنلاین / آفلاین
  document.getElementById('mode-tab-online')?.addEventListener('click', () => {
    sfx.click();
    haptic('light');
    setLobbyPlayMode('online');
  });

  document.getElementById('mode-tab-local')?.addEventListener('click', () => {
    sfx.click();
    haptic('light');
    setLobbyPlayMode('local');
  });

  // انتخاب یکی از ۴ بازی
  document.getElementById('game-selector-grid')?.addEventListener('click', (e) => {
    const card = e.target.closest('.game-mode-card');
    if (!card || !card.dataset.game) return;
    sfx.click();
    haptic('light');
    setLobbySelectedGame(card.dataset.game);
  });

  // تغییر آواتار و نام پروفایل در پنل آنلاین
  document.getElementById('online-my-avatar-btn')?.addEventListener('click', () => {
    const curIdx = AVATARS.indexOf(state.myAvatar);
    const nextAvatar = AVATARS[(curIdx + 1) % AVATARS.length];
    state.myAvatar = nextAvatar;
    if (state.localSetupPlayers[0]) {
      state.localSetupPlayers[0].avatar = nextAvatar;
    }
    saveProfileToStorage();
    syncOnlineProfileInputs();
    sfx.click();
    haptic('light');
  });

  document.getElementById('online-my-name-input')?.addEventListener('input', (e) => {
    const val = String(e.target.value || '').slice(0, 16);
    state.myName = val.trim() || 'بازیکن';
    if (state.localSetupPlayers[0]) {
      state.localSetupPlayers[0].name = state.myName;
    }
    saveProfileToStorage();
  });

  // ساخت اتاق آنلاین
  document.getElementById('create-room-btn')?.addEventListener('click', () => {
    sfx.click();
    haptic('medium');
    if (typeof onCreateRoom === 'function') {
      onCreateRoom(state.selectedGame);
    }
  });

  // ورود به اتاق با کد ۵ حرفی
  document.getElementById('join-room-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('join-room-code-input');
    const code = String(input?.value || '').trim().toUpperCase();
    if (!code) return;
    sfx.click();
    haptic('medium');
    if (typeof onJoinRoom === 'function') {
      onJoinRoom(code);
    }
  });

  // ورود سریع از لیست اتاق‌های باز
  document.getElementById('open-rooms-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-quick-join-code]');
    if (!btn) return;
    const code = btn.dataset.quickJoinCode;
    if (!code) return;
    sfx.click();
    haptic('medium');
    if (typeof onJoinRoom === 'function') {
      onJoinRoom(code);
    }
  });

  // کنترل تعداد بازیکنان حالت تک‌گوشی
  document.getElementById('dec-players-btn')?.addEventListener('click', () => {
    if (state.localPlayersCount <= MIN_PLAYERS) return;
    state.localPlayersCount--;
    sfx.click();
    haptic('light');
    renderLocalPlayersSetup();
  });

  document.getElementById('inc-players-btn')?.addEventListener('click', () => {
    if (state.localPlayersCount >= MAX_PLAYERS) return;
    state.localPlayersCount++;
    sfx.click();
    haptic('light');
    renderLocalPlayersSetup();
  });

  // ریست امتیازات حالت تک‌گوشی
  document.getElementById('local-reset-scores-btn')?.addEventListener('click', () => {
    resetLocalSessionScores();
    renderLocalPlayersSetup();
    sfx.click();
    haptic('warning');
    showFeedbackToast('امتیاز بازیکنان صفر شد', 'info');
  });

  // ویرایش آواتار، نام و ربات/انسان در لیست تک‌گوشی
  const setupList = document.getElementById('players-setup-list');
  if (setupList) {
    setupList.addEventListener('click', (e) => {
      const avatarBtn = e.target.closest('button[data-local-avatar]');
      if (avatarBtn) {
        const idx = Number(avatarBtn.dataset.localAvatar);
        const player = state.localSetupPlayers[idx];
        if (!player) return;
        const curIdx = AVATARS.indexOf(player.avatar);
        player.avatar = AVATARS[(curIdx + 1) % AVATARS.length];
        if (idx === 0) {
          state.myAvatar = player.avatar;
          saveProfileToStorage();
          syncOnlineProfileInputs();
        }
        sfx.click();
        haptic('light');
        renderLocalPlayersSetup();
        return;
      }

      const toggleBtn = e.target.closest('button[data-local-toggle-bot]');
      if (toggleBtn) {
        const idx = Number(toggleBtn.dataset.localToggleBot);
        const player = state.localSetupPlayers[idx];
        if (!player) return;
        player.isBot = !player.isBot;
        sfx.click();
        haptic('light');
        renderLocalPlayersSetup();
      }
    });

    setupList.addEventListener('input', (e) => {
      const nameInput = e.target.closest('input[data-local-name]');
      if (!nameInput) return;
      const idx = Number(nameInput.dataset.localName);
      const player = state.localSetupPlayers[idx];
      if (!player) return;
      const val = String(nameInput.value || '').slice(0, 16);
      player.name = val.trim() || `بازیکن ${idx + 1}`;
      if (idx === 0) {
        state.myName = player.name;
        saveProfileToStorage();
        syncOnlineProfileInputs();
      }
      saveLocalScoresToStorage();
    });
  }

  // شروع مسابقه حالت تک‌گوشی
  document.getElementById('start-game-btn')?.addEventListener('click', () => {
    sfx.click();
    haptic('medium');
    if (typeof onStartLocalGame === 'function') {
      const activePlayers = state.localSetupPlayers.slice(0, state.localPlayersCount);
      onStartLocalGame(state.selectedGame, activePlayers);
    }
  });

  // بستن بنر دعوت دوستان
  document.getElementById('close-referral-banner')?.addEventListener('click', () => {
    document.getElementById('referral-banner')?.classList.add('hidden');
  });

  updateLobbyScoreBadge();
}