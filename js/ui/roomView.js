// ==================== رندر و مدیریت اتاق انتظار آنلاین (میزبان، اخراج اعضا، حذف اتاق، ریست امتیاز) ====================
import {
  GAME_MODES,
  MIN_PLAYERS,
  MAX_PLAYERS,
  toPersianDigits,
  escapeHtml
} from '../config.js';
import { state } from '../state.js';
import { sfx } from '../audio.js';
import {
  haptic,
  getRoomLink,
  shareRoomToTelegram,
  copyTextToClipboard
} from '../telegram.js';
import {
  leaveOnlineRoom,
  deleteOnlineRoom,
  kickOnlinePlayer,
  addBotToOnlineRoom,
  changeOnlineRoomGame,
  resetOnlineRoomScores
} from '../online/roomService.js';
import { showScreen, showFeedbackToast } from './screens.js';

let roomViewHandlers = {
  onStartOnlineMatch: null,
  onConfirm: null
};

// ==================== رندر زنده وضعیت اتاق انتظار ====================
export function renderOnlineRoomView(roomData) {
  if (!roomData) return;

  const isHost = roomData.hostUid === state.myUid;
  const players = Array.isArray(roomData.players) ? roomData.players : [];
  const gameId = GAME_MODES[roomData.game] ? roomData.game : 'quiz';
  const gameMeta = GAME_MODES[gameId];

  // کد اتاق
  const codeEl = document.getElementById('room-code-display');
  if (codeEl) {
    codeEl.textContent = String(roomData.code || state.online.roomCode || '-----').toUpperCase();
  }

  // دکمه حذف اتاق (مخصوص میزبان - بند ۸)
  const deleteBtn = document.getElementById('room-delete-btn');
  if (deleteBtn) {
    deleteBtn.classList.toggle('hidden', !isHost);
  }

  // انتخاب بازی برای میزبان / نمایش نام بازی برای مهمان
  const hostPicker = document.getElementById('room-host-game-picker');
  const guestGameBadge = document.getElementById('room-game-badge');

  if (hostPicker) {
    hostPicker.classList.toggle('hidden', !isHost);
    hostPicker.querySelectorAll('.room-game-btn').forEach((btn) => {
      const active = btn.dataset.roomGame === gameId;
      btn.className = active
        ? 'room-game-btn py-2.5 rounded-xl text-xs font-black border border-cyan-400 bg-cyan-500/20 text-cyan-200 transition'
        : 'room-game-btn py-2.5 rounded-xl text-xs font-bold border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 transition';
    });
  }

  if (guestGameBadge) {
    guestGameBadge.classList.toggle('hidden', isHost);
    guestGameBadge.textContent = `${gameMeta.icon} ${gameMeta.name}`;
  }

  // شمارنده اعضا و دکمه ریست امتیاز اتاق (بند ۱۲)
  const countEl = document.getElementById('room-players-count');
  if (countEl) {
    countEl.textContent = `بازیکنان (${toPersianDigits(players.length)}/${toPersianDigits(MAX_PLAYERS)})`;
  }

  const resetScoresBtn = document.getElementById('room-reset-scores-btn');
  const hasAnyScore = players.some((p) => Number(p.sessionScore || 0) > 0);
  if (resetScoresBtn) {
    resetScoresBtn.classList.toggle('hidden', !(isHost && hasAnyScore));
  }

  // لیست اعضای اتاق + امتیاز تجمعی + دکمه اخراج توسط میزبان (بند ۸ و ۱۲)
  const listEl = document.getElementById('online-room-players-list');
  if (listEl) {
    listEl.innerHTML = players
      .map((p) => {
        const playerId = p.id || p.uid;
        const isMe = p.uid === state.myUid && !p.isBot;
        const isPlayerHost = p.uid === roomData.hostUid && !p.isBot;
        const score = Number(p.sessionScore || 0);

        const roleBadge = isPlayerHost
          ? '<span class="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-black shrink-0">👑 میزبان</span>'
          : p.isBot
          ? '<span class="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 text-[10px] font-black shrink-0">🤖 ربات</span>'
          : '';

        const scoreBadge =
          score > 0
            ? `<span class="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-black shrink-0">${toPersianDigits(score)} امتیاز</span>`
            : '';

        const kickBtn =
          isHost && !isMe
            ? `<button
                type="button"
                data-kick-id="${escapeHtml(playerId)}"
                data-kick-name="${escapeHtml(p.name)}"
                aria-label="اخراج"
                class="w-7 h-7 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-black flex items-center justify-center shrink-0 transition active:scale-90"
              >✕</button>`
            : '';

        const rowBorder = isMe
          ? 'border-cyan-400/45 bg-cyan-500/10'
          : 'border-slate-800/90 bg-slate-950/80';

        return `
          <div class="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${rowBorder}">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-lg shrink-0">${escapeHtml(p.avatar || '🦁')}</span>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="text-xs font-black text-white truncate">${escapeHtml(p.name || 'بازیکن')}</span>
                  ${isMe ? '<span class="text-[10px] font-bold text-cyan-300">(شما)</span>' : ''}
                </div>
                <div class="flex items-center gap-1 mt-0.5">
                  ${roleBadge}
                  ${scoreBadge}
                </div>
              </div>
            </div>
            ${kickBtn}
          </div>
        `;
      })
      .join('');
  }

  // کنترل‌های پایین صفحه (میزبان / مهمان)
  const hostControls = document.getElementById('room-host-controls');
  const guestMsg = document.getElementById('room-guest-waiting-msg');
  const addBotBtn = document.getElementById('room-add-bot-btn');
  const startBtn = document.getElementById('room-start-game-btn');

  if (hostControls) hostControls.classList.toggle('hidden', !isHost);
  if (guestMsg) guestMsg.classList.toggle('hidden', isHost);

  if (addBotBtn) {
    addBotBtn.disabled = players.length >= MAX_PLAYERS;
  }

  if (startBtn) {
    const canStart = players.length >= MIN_PLAYERS;
    startBtn.disabled = !canStart;
    startBtn.textContent = canStart
      ? `🚀 شروع ${gameMeta.name} (${toPersianDigits(players.length)} نفر)`
      : `🚀 شروع بازی (حداقل ${toPersianDigits(MIN_PLAYERS)} نفر)`;
  }
}

// ==================== اتصال تمام رویدادهای اتاق انتظار ====================
export function bindRoomViewEvents({ onStartOnlineMatch, onConfirm } = {}) {
  roomViewHandlers.onStartOnlineMatch =
    typeof onStartOnlineMatch === 'function' ? onStartOnlineMatch : null;
  roomViewHandlers.onConfirm = typeof onConfirm === 'function' ? onConfirm : null;

  // کپی کد اتاق
  document.getElementById('room-copy-code-btn')?.addEventListener('click', async () => {
    const code = state.online.roomCode;
    if (!code) return;
    const ok = await copyTextToClipboard(code);
    sfx.click();
    haptic('light');
    if (ok) showFeedbackToast(`کد ${code} کپی شد`, 'info');
  });

  // ارسال مستقیم لینک اتاق به گروه تلگرام
  document.getElementById('room-share-tg-btn')?.addEventListener('click', () => {
    const room = state.online.roomData;
    const code = room?.code || state.online.roomCode;
    if (!code) return;
    const gameMeta = GAME_MODES[room?.game] || GAME_MODES.quiz;
    sfx.click();
    haptic('medium');
    shareRoomToTelegram(code, gameMeta.name);
  });

  // کپی لینک ورود مستقیم به اتاق
  document.getElementById('room-copy-link-btn')?.addEventListener('click', async () => {
    const code = state.online.roomCode;
    if (!code) return;
    const link = getRoomLink(code);
    const ok = await copyTextToClipboard(link);
    sfx.click();
    haptic('light');
    if (ok) showFeedbackToast('لینک اتاق کپی شد', 'info');
  });

  // خروج از اتاق (اگر میزبان باشد، خودکار میزبانی به نفر بعدی منتقل می‌شود - بند ۸)
  document.getElementById('room-leave-btn')?.addEventListener('click', async () => {
    sfx.click();
    haptic('light');
    await leaveOnlineRoom();
    showScreen('lobby');
  });

  // حذف کامل اتاق توسط میزبان (بند ۸)
  document.getElementById('room-delete-btn')?.addEventListener('click', () => {
    sfx.click();
    haptic('warning');
    const executeDelete = async () => {
      await deleteOnlineRoom();
      showScreen('lobby');
      showFeedbackToast('اتاق حذف شد', 'info');
    };

    if (roomViewHandlers.onConfirm) {
      roomViewHandlers.onConfirm({
        icon: '🗑️',
        title: 'حذف اتاق',
        desc: 'اتاق برای همه اعضا بسته می‌شود.',
        onConfirm: executeDelete
      });
    } else {
      executeDelete();
    }
  });

  // تغییر بازی اتاق توسط میزبان
  document.getElementById('room-host-game-picker')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-room-game]');
    if (!btn) return;
    const nextGame = btn.dataset.roomGame;
    if (!GAME_MODES[nextGame]) return;
    sfx.click();
    haptic('light');
    await changeOnlineRoomGame(nextGame);
  });

  // اخراج بازیکن یا حذف ربات از اتاق توسط میزبان (بند ۸)
  document.getElementById('online-room-players-list')?.addEventListener('click', async (e) => {
    const kickBtn = e.target.closest('button[data-kick-id]');
    if (!kickBtn) return;
    const targetId = kickBtn.dataset.kickId;
    const targetName = kickBtn.dataset.kickName || 'بازیکن';
    if (!targetId) return;

    sfx.click();
    haptic('warning');
    await kickOnlinePlayer(targetId);
    showFeedbackToast(`${targetName} از اتاق خارج شد`, 'warning');
  });

  // ریست امتیاز تجمعی اعضای اتاق توسط میزبان (بند ۱۲)
  document.getElementById('room-reset-scores-btn')?.addEventListener('click', () => {
    sfx.click();
    haptic('warning');
    const executeReset = async () => {
      await resetOnlineRoomScores();
      showFeedbackToast('امتیاز اعضای اتاق صفر شد', 'info');
    };

    if (roomViewHandlers.onConfirm) {
      roomViewHandlers.onConfirm({
        icon: '🔄',
        title: 'ریست امتیاز اتاق',
        desc: 'امتیاز همه بازیکنان اتاق صفر می‌شود.',
        onConfirm: executeReset
      });
    } else {
      executeReset();
    }
  });

  // افزودن ربات هوشمند به اتاق
  document.getElementById('room-add-bot-btn')?.addEventListener('click', async () => {
    sfx.click();
    haptic('light');
    await addBotToOnlineRoom();
  });

  // شروع مسابقه آنلاین توسط میزبان
  document.getElementById('room-start-game-btn')?.addEventListener('click', () => {
    sfx.click();
    haptic('medium');
    if (roomViewHandlers.onStartOnlineMatch) {
      roomViewHandlers.onStartOnlineMatch();
    }
  });
}