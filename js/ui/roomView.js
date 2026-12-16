// ==================== رندر اتاق انتظار آنلاین: آماده‌باش، ویرایش پروفایل داخل اتاق، وضعیت اتصال، اخراج و مدیریت میزبان ====================
import {
  AVATARS,
  GAME_MODES,
  MAX_PLAYERS,
  RECONNECT_GRACE_MS,
  OFFLINE_TIMEOUT_MS,
  toPersianDigits,
  escapeHtml
} from '../config.js';
import { state } from '../state.js';
import { getSyncedNow } from '../core/timer.js';
import {
  leaveOnlineRoom,
  deleteOnlineRoomByHost,
  kickPlayerFromRoom,
  addBotToOnlineRoom,
  updateOnlineRoomGame,
  resetOnlineRoomScores,
  togglePlayerReadyInRoom,
  updateMyProfileInRoom
} from '../online/roomService.js';
import {
  haptic,
  getRoomInviteLink,
  shareRoomToTelegram,
  copyTextToClipboard
} from '../telegram.js';
import { sfx } from '../audio.js';
import { showFeedbackToast, showScreen } from './screens.js';

let roomHandlers = {
  onStartOnlineMatch: null,
  onConfirm: null
};

let lastSeenRoomNoticeAt = 0;

// ==================== رندر کامل نمای اتاق انتظار آنلاین ====================
export function renderOnlineRoomView(roomData) {
  const room = roomData || state.online.roomData;
  if (!room) return;

  const isHost = room.hostUid === state.myUid;
  state.online.isHost = isHost;

  const players = Array.isArray(room.players) ? room.players : [];
  const me = players.find((p) => p.uid === state.myUid) || null;
  const gameMeta = GAME_MODES[room.game] || GAME_MODES.quiz;
  const now = getSyncedNow();

  // نمایش پیام رویدادهای اتاق (ورود، خروج، انتقال میزبانی، اخراج)
  if (room.roomNotice && room.roomNotice.text && Number(room.roomNotice.at || 0) > lastSeenRoomNoticeAt) {
    lastSeenRoomNoticeAt = Number(room.roomNotice.at);
    showFeedbackToast(room.roomNotice.text, 'info');
  }

  // ۱. کد اتاق و دکمه حذف اتاق (فقط برای میزبان)
  const codeEl = document.getElementById('room-code-display');
  if (codeEl) codeEl.textContent = room.code || state.online.roomCode || '-----';

  const deleteBtn = document.getElementById('room-delete-btn');
  if (deleteBtn) {
    deleteBtn.classList.toggle('hidden', !isHost);
  }

  // ۲. انتخاب بازی (میزبان می‌تواند از بین ۶ بازی انتخاب کند)
  const hostPicker = document.getElementById('room-host-game-picker');
  const guestBadge = document.getElementById('room-game-badge');

  if (hostPicker && guestBadge) {
    if (isHost) {
      hostPicker.classList.remove('hidden');
      guestBadge.classList.add('hidden');

      hostPicker.querySelectorAll('.room-game-btn').forEach((btn) => {
        const gId = btn.dataset.roomGame;
        const gInfo = GAME_MODES[gId] || GAME_MODES.quiz;
        const active = gId === room.game;
        btn.textContent = `${gInfo.icon} ${gInfo.name}`;
        btn.className = active
          ? 'room-game-btn py-2 px-1.5 rounded-xl text-[11px] font-black border border-cyan-400 bg-cyan-500/20 text-cyan-200 transition truncate'
          : 'room-game-btn py-2 px-1.5 rounded-xl text-[11px] font-bold border border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700 transition truncate';
      });
    } else {
      hostPicker.classList.add('hidden');
      guestBadge.classList.remove('hidden');
      guestBadge.innerHTML = `
        <span class="font-black text-cyan-300">${gameMeta.icon} ${gameMeta.name}</span>
        <span class="text-[11px] font-medium text-slate-400 mr-1.5">(${gameMeta.subtitle})</span>
      `;
    }
  }

  // ۳. نوار پروفایل سریع داخل اتاق (تغییر آواتار و اسم بدون برگشت به لابی)
  const roomMyAvatarBtn = document.getElementById('room-my-avatar-btn');
  const roomMyNameInput = document.getElementById('room-my-name-input');
  if (roomMyAvatarBtn) {
    roomMyAvatarBtn.textContent = (me && me.avatar) || state.myAvatar || '🦁';
  }
  if (roomMyNameInput && document.activeElement !== roomMyNameInput) {
    roomMyNameInput.value = (me && me.name) || state.myName || '';
  }

  // ۴. شمارنده اعضا و دکمه ریست امتیازات (فقط میزبان)
  const countEl = document.getElementById('room-players-count');
  const readyHumansCount = players.filter((p) => !p.isBot && (p.isHost || p.isReady)).length;
  const totalHumansCount = players.filter((p) => !p.isBot).length;

  if (countEl) {
    const maxP = Number(room.maxPlayers || MAX_PLAYERS);
    const readyHint =
      totalHumansCount > 1
        ? ` • ${toPersianDigits(readyHumansCount)}/${toPersianDigits(totalHumansCount)} آماده`
        : '';
    countEl.textContent = `بازیکنان (${toPersianDigits(players.length)}/${toPersianDigits(maxP)})${readyHint}`;
  }

  const resetScoresBtn = document.getElementById('room-reset-scores-btn');
  if (resetScoresBtn) {
    const hasAnyScore = players.some((p) => Number(p.sessionScore || 0) > 0);
    resetScoresBtn.classList.toggle('hidden', !isHost || !hasAnyScore);
  }

  // ۵. رندر لیست بازیکنان اتاق + وضعیت آنلاین + آماده‌باش + امتیاز تجمعی (همیشه با عدد ۰ برای بدون امتیازها) + اخراج
  const listEl = document.getElementById('online-room-players-list');
  if (listEl) {
    listEl.innerHTML = players
      .map((p) => {
        const isMe = p.uid === state.myUid;
        const memberIsHost = p.uid === room.hostUid;
        const score = Math.max(0, Number(p.sessionScore || 0));
        const lastSeen = Number(p.lastSeen || now);
        const ageMs = Math.max(0, now - lastSeen);

        // تشخیص وضعیت اتصال زنده
        let connBadgeHtml = '';
        if (!p.isBot) {
          if (ageMs <= RECONNECT_GRACE_MS) {
            connBadgeHtml = '<span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="آنلاین"></span>';
          } else if (ageMs <= OFFLINE_TIMEOUT_MS) {
            connBadgeHtml =
              '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 animate-pulse">🟡 اتصال مجدد...</span>';
          } else {
            connBadgeHtml =
              '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-300">🔴 آفلاین</span>';
          }
        }

        // نشان نقش و وضعیت آماده‌باش
        let roleBadge = '';
        if (memberIsHost) {
          roleBadge = '<span class="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300">👑 میزبان</span>';
        } else if (p.isBot) {
          roleBadge = '<span class="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300">🤖 ربات</span>';
        } else if (p.isReady) {
          roleBadge = '<span class="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300">✅ آماده</span>';
        } else {
          roleBadge = '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-400">⏳ در انتظار</span>';
        }

        // نمایش همیشگی امتیاز حتی وقتی ۰ است
        const scoreBadge =
          score > 0
            ? `<span class="text-[11px] font-black px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">${toPersianDigits(score)} امتیاز</span>`
            : `<span class="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-900 text-slate-400 border border-slate-800">۰ امتیاز</span>`;

        const kickBtnHtml =
          isHost && !isMe
            ? `<button type="button" data-kick-uid="${escapeHtml(p.uid)}" data-kick-name="${escapeHtml(p.name)}" class="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-black flex items-center justify-center shrink-0 transition active:scale-90" title="اخراج">✕</button>`
            : '';

        const rowBorder = isMe ? 'border-cyan-400/50 bg-cyan-500/10' : 'border-slate-800/90 bg-slate-950/75';

        return `
          <div class="flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 ${rowBorder}">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="relative shrink-0">
                <span class="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-xl">${escapeHtml(p.avatar || '🦁')}</span>
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  ${connBadgeHtml}
                  <span class="text-xs font-black text-white truncate max-w-[115px]">${escapeHtml(p.name)}</span>
                  ${roleBadge}
                </div>
                <div class="mt-1">${scoreBadge}</div>
              </div>
            </div>
            ${kickBtnHtml}
          </div>
        `;
      })
      .join('');
  }

  // ۶. کنترل‌های پایین صفحه (میزبان: افزودن ربات + شروع بازی | مهمان: دکمه آماده‌باش + پیام انتظار)
  const hostControls = document.getElementById('room-host-controls');
  const guestWaiting = document.getElementById('room-guest-waiting-msg');
  const addBotBtn = document.getElementById('room-add-bot-btn');
  const startGameBtn = document.getElementById('room-start-game-btn');
  const guestReadyBtn = document.getElementById('room-guest-ready-btn');

  if (hostControls && guestWaiting) {
    if (isHost) {
      hostControls.classList.remove('hidden');
      guestWaiting.classList.add('hidden');

      if (addBotBtn) {
        const isFull = players.length >= Number(room.maxPlayers || MAX_PLAYERS);
        addBotBtn.disabled = isFull;
        addBotBtn.classList.toggle('opacity-40', isFull);
      }

      if (startGameBtn) {
        const canStart = players.length >= 2;
        startGameBtn.disabled = !canStart;
        const unreadyCount = players.filter((p) => !p.isBot && !p.isHost && !p.isReady).length;
        if (!canStart) {
          startGameBtn.textContent = 'حداقل ۲ بازیکن لازم است';
        } else if (unreadyCount > 0) {
          startGameBtn.textContent = `🚀 شروع بازی (${toPersianDigits(unreadyCount)} نفر هنوز آماده نیست)`;
        } else {
          startGameBtn.textContent = '🚀 شروع بازی (همه آماده‌اند!)';
        }
      }
    } else {
      hostControls.classList.add('hidden');
      guestWaiting.classList.remove('hidden');

      if (guestReadyBtn && me) {
        const amIReady = Boolean(me.isReady);
        guestReadyBtn.textContent = amIReady ? '✅ آماده‌ام (لغو آمادگی)' : '✋ اعلام آمادگی';
        guestReadyBtn.className = amIReady
          ? 'w-full py-3.5 px-4 rounded-2xl bg-emerald-500/20 border-2 border-emerald-400 text-emerald-200 font-black text-sm transition active:scale-[0.98]'
          : 'w-full py-3.5 px-4 rounded-2xl bg-gradient-to-l from-emerald-500 to-cyan-500 text-slate-950 font-black text-sm shadow-lg shadow-emerald-500/20 transition active:scale-[0.98]';
      }
    }
  }
}

// ==================== اتصال رویدادهای اتاق انتظار آنلاین ====================
export function bindRoomViewEvents({ onStartOnlineMatch, onConfirm } = {}) {
  roomHandlers.onStartOnlineMatch =
    typeof onStartOnlineMatch === 'function' ? onStartOnlineMatch : null;
  roomHandlers.onConfirm = typeof onConfirm === 'function' ? onConfirm : null;

  // کپی کد اتاق
  document.getElementById('room-copy-code-btn')?.addEventListener('click', async () => {
    const code = state.online.roomCode || '';
    if (!code) return;
    const ok = await copyTextToClipboard(code);
    sfx.click();
    haptic('light');
    if (ok) showFeedbackToast(`کد اتاق ${code} کپی شد`, 'info');
  });

  // کپی لینک ورود مستقیم به اتاق
  document.getElementById('room-copy-link-btn')?.addEventListener('click', async () => {
    const code = state.online.roomCode || '';
    if (!code) return;
    const link = getRoomInviteLink(code);
    const ok = await copyTextToClipboard(link);
    sfx.click();
    haptic('light');
    if (ok) showFeedbackToast('لینک ورود مستقیم به اتاق کپی شد', 'info');
  });

  // اشتراک‌گذاری مستقیم اتاق در گروه تلگرام
  document.getElementById('room-share-tg-btn')?.addEventListener('click', () => {
    const room = state.online.roomData;
    const code = state.online.roomCode || room?.code;
    if (!code) return;
    const gameName = GAME_MODES[room?.game]?.name || 'آرنا بقا';
    sfx.click();
    haptic('medium');
    shareRoomToTelegram(code, gameName);
  });

  // تغییر آواتار داخل اتاق
  document.getElementById('room-my-avatar-btn')?.addEventListener('click', async () => {
    const curIdx = AVATARS.indexOf(state.myAvatar);
    const nextAvatar = AVATARS[(curIdx + 1) % AVATARS.length];
    sfx.click();
    haptic('light');
    await updateMyProfileInRoom({ avatar: nextAvatar });
  });

  // تغییر نام داخل اتاق (هنگام تایپ با تأخیر کوتاه ذخیره می‌شود)
  let roomNameSaveTimer = null;
  document.getElementById('room-my-name-input')?.addEventListener('input', (e) => {
    clearTimeout(roomNameSaveTimer);
    const val = e.target.value;
    roomNameSaveTimer = setTimeout(() => {
      updateMyProfileInRoom({ name: val });
    }, 450);
  });

  // دکمه اعلام آمادگی مهمان
  document.getElementById('room-guest-ready-btn')?.addEventListener('click', async () => {
    sfx.click();
    haptic('medium');
    await togglePlayerReadyInRoom();
  });

  // انتخاب بازی توسط میزبان
  document.getElementById('room-host-game-picker')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-room-game]');
    if (!btn || !state.online.isHost) return;
    const gameId = btn.dataset.roomGame;
    sfx.click();
    haptic('light');
    await updateOnlineRoomGame(gameId);
  });

  // افزودن ربات توسط میزبان
  document.getElementById('room-add-bot-btn')?.addEventListener('click', async () => {
    if (!state.online.isHost) return;
    sfx.click();
    haptic('light');
    await addBotToOnlineRoom();
  });

  // صفر کردن امتیازات اتاق توسط میزبان
  document.getElementById('room-reset-scores-btn')?.addEventListener('click', () => {
    if (!state.online.isHost) return;
    sfx.click();
    haptic('warning');
    const runReset = async () => {
      await resetOnlineRoomScores();
      showFeedbackToast('امتیازات اتاق صفر شد', 'info');
    };
    if (roomHandlers.onConfirm) {
      roomHandlers.onConfirm({
        icon: '🔄',
        title: 'ریست امتیاز اتاق',
        desc: 'امتیاز همه اعضای این اتاق صفر می‌شود.',
        onConfirm: runReset
      });
    } else {
      runReset();
    }
  });

  // اخراج بازیکن با کلیک روی دکمه ✕
  document.getElementById('online-room-players-list')?.addEventListener('click', (e) => {
    const kickBtn = e.target.closest('button[data-kick-uid]');
    if (!kickBtn || !state.online.isHost) return;

    const targetUid = kickBtn.dataset.kickUid;
    const targetName = kickBtn.dataset.kickName || 'بازیکن';
    sfx.click();
    haptic('warning');

    const runKick = async () => {
      await kickPlayerFromRoom(targetUid);
      showFeedbackToast(`${targetName} از اتاق خارج شد`, 'info');
    };

    if (roomHandlers.onConfirm) {
      roomHandlers.onConfirm({
        icon: '🚫',
        title: 'اخراج عضو',
        desc: `«${targetName}» از اتاق حذف شود؟`,
        onConfirm: runKick
      });
    } else {
      runKick();
    }
  });

  // خروج خودکار عضو از اتاق
  document.getElementById('room-leave-btn')?.addEventListener('click', async () => {
    sfx.click();
    haptic('light');
    await leaveOnlineRoom();
    showScreen('lobby');
  });

  // حذف کامل اتاق توسط میزبان
  document.getElementById('room-delete-btn')?.addEventListener('click', () => {
    if (!state.online.isHost) return;
    sfx.click();
    haptic('warning');

    const runDelete = async () => {
      await deleteOnlineRoomByHost();
      showScreen('lobby');
      showFeedbackToast('اتاق حذف شد', 'info');
    };

    if (roomHandlers.onConfirm) {
      roomHandlers.onConfirm({
        icon: '🗑️',
        title: 'حذف اتاق',
        desc: 'اتاق برای همه اعضا بسته می‌شود.',
        onConfirm: runDelete
      });
    } else {
      runDelete();
    }
  });

  // شروع مسابقه آنلاین توسط میزبان
  document.getElementById('room-start-game-btn')?.addEventListener('click', () => {
    if (!state.online.isHost) return;
    sfx.click();
    haptic('medium');
    if (roomHandlers.onStartOnlineMatch) {
      roomHandlers.onStartOnlineMatch();
    }
  });
}