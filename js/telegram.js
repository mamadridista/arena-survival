// ==================== اتصال به SDK رسمی تلگرام، دکمه بازگشت و اشتراک‌گذاری ====================
import { getBotConfig } from './config.js';
import { state, saveProfileToStorage } from './state.js';

let backButtonCallback = null;

function getTg() {
  try {
    return window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  } catch (e) {
    return null;
  }
}

export const tg = getTg();

export function canUseTgFeature(minVersion) {
  try {
    return Boolean(
      tg &&
      typeof tg.isVersionAtLeast === 'function' &&
      tg.isVersionAtLeast(minVersion)
    );
  } catch (e) {
    return false;
  }
}

// ==================== مقداردهی اولیه مینی‌اپ تلگرام ====================
export function initTelegram() {
  try {
    if (!tg) return;

    if (typeof tg.ready === 'function') tg.ready();
    if (typeof tg.expand === 'function') tg.expand();

    if (canUseTgFeature('6.1')) {
      if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#090e1a');
      if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#090e1a');
    }

    if (canUseTgFeature('7.7') && typeof tg.disableVerticalSwipes === 'function') {
      tg.disableVerticalSwipes();
    }

    // اعمال Safe Area گوشی‌های جدید روی متغیرهای CSS
    applySafeAreaVars();
    if (typeof tg.onEvent === 'function') {
      tg.onEvent('safeAreaChanged', applySafeAreaVars);
      tg.onEvent('contentSafeAreaChanged', applySafeAreaVars);
    }

    // دریافت اطلاعات کاربر تلگرام
    const user = tg.initDataUnsafe && tg.initDataUnsafe.user;
    if (user) {
      state.myTgId = String(user.id);
      const tgFullName = [user.first_name, user.last_name]
        .filter(Boolean)
        .join(' ')
        .trim()
        .slice(0, 16);

      if (tgFullName && (!state.myName || state.myName === 'بازیکن' || state.myName === 'بازیکن ۱')) {
        state.myName = tgFullName;
        if (state.localSetupPlayers[0]) {
          state.localSetupPlayers[0].name = tgFullName;
        }
        saveProfileToStorage();
      }
    }
  } catch (e) {}
}

function applySafeAreaVars() {
  try {
    if (!tg) return;
    const topInset = (tg.safeAreaInset?.top || 0) + (tg.contentSafeAreaInset?.top || 0);
    const bottomInset = (tg.safeAreaInset?.bottom || 0) + (tg.contentSafeAreaInset?.bottom || 0);
    document.documentElement.style.setProperty('--tg-safe-area-inset-top', `${topInset}px`);
    document.documentElement.style.setProperty('--tg-safe-area-inset-bottom', `${bottomInset}px`);
  } catch (e) {}
}

// ==================== بازخورد لمسی (Haptic Feedback) ====================
export function haptic(type = 'light') {
  try {
    if (!canUseTgFeature('6.1') || !tg.HapticFeedback) return;

    if (type === 'success' || type === 'error' || type === 'warning') {
      if (typeof tg.HapticFeedback.notificationOccurred === 'function') {
        tg.HapticFeedback.notificationOccurred(type);
      }
    } else if (type === 'heavy' || type === 'medium' || type === 'light') {
      if (typeof tg.HapticFeedback.impactOccurred === 'function') {
        tg.HapticFeedback.impactOccurred(type);
      }
    }
  } catch (e) {}
}

// ==================== دکمه بازگشت بومی تلگرام (tg.BackButton) ====================
export function setupTelegramBackButton(onBack) {
  backButtonCallback = onBack;
  try {
    if (!canUseTgFeature('6.1') || !tg.BackButton) return;
    tg.BackButton.onClick(() => {
      if (typeof backButtonCallback === 'function') {
        backButtonCallback();
      }
    });
  } catch (e) {}
}

export function syncTelegramBackButton(visible) {
  try {
    if (!canUseTgFeature('6.1') || !tg.BackButton) return;
    if (visible) {
      tg.BackButton.show();
    } else {
      tg.BackButton.hide();
    }
  } catch (e) {}
}

// ==================== پردازش پارامتر ورود (اتاق آنلاین یا دعوت دوستان) ====================
function encodeStartName(name) {
  try {
    const clean = String(name || '').trim().slice(0, 12);
    const bytes = new TextEncoder().encode(clean);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (e) {
    return '';
  }
}

function decodeStartName(b64url) {
  try {
    if (!b64url) return '';
    let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes).trim().slice(0, 16);
  } catch (e) {
    return '';
  }
}

export function parseStartPayload() {
  let rawParam = '';

  try {
    if (tg?.initDataUnsafe?.start_param) {
      rawParam = String(tg.initDataUnsafe.start_param).trim();
    }
  } catch (e) {}

  if (!rawParam) {
    try {
      const params = new URLSearchParams(window.location.search);
      rawParam = (
        params.get('tgWebAppStartParam') ||
        params.get('startapp') ||
        params.get('room') ||
        ''
      ).trim();
    } catch (e) {}
  }

  if (!rawParam) return null;

  if (rawParam.startsWith('room_')) {
    const code = rawParam.slice(5).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length >= 4) {
      return { type: 'room', roomCode: code };
    }
  }

  if (rawParam.startsWith('inv_')) {
    const rest = rawParam.slice(4);
    const sepIdx = rest.indexOf('_');
    const inviterUid = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
    const encodedName = sepIdx >= 0 ? rest.slice(sepIdx + 1) : '';
    const inviterName = decodeStartName(encodedName) || 'دوست';
    if (inviterUid && inviterUid !== state.myUid) {
      return { type: 'invite', inviterUid, inviterName };
    }
  }

  return null;
}

// ==================== ساخت لینک‌ها و اشتراک‌گذاری در تلگرام ====================
export function buildMiniAppLink(startParam = '') {
  const { botUsername, appShortName } = getBotConfig();
  const base = appShortName
    ? `https://t.me/${botUsername}/${appShortName}`
    : `https://t.me/${botUsername}`;

  if (!startParam) return base;
  // کاراکترهای مجاز startapp در تلگرام: A-Z, a-z, 0-9, _, - (حداکثر ۶۴ کاراکتر)
  const safeParam = String(startParam).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return `${base}?startapp=${safeParam}`;
}

export function getRoomLink(roomCode) {
  return buildMiniAppLink(`room_${String(roomCode).toUpperCase()}`);
}

export function getInviteLink() {
  const safeUid = String(state.myUid || 'guest').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24);
  const encodedName = encodeStartName(state.myName);
  const payload = encodedName ? `inv_${safeUid}_${encodedName}` : `inv_${safeUid}`;
  return buildMiniAppLink(payload);
}

function openTelegramShare(url, text) {
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  try {
    if (canUseTgFeature('6.1') && typeof tg.openTelegramLink === 'function') {
      tg.openTelegramLink(shareUrl);
      return;
    }
  } catch (e) {}
  window.open(shareUrl, '_blank', 'noopener,noreferrer');
}

export function shareRoomToTelegram(roomCode, gameTitle) {
  const link = getRoomLink(roomCode);
  const text = `💣 بیا داخل اتاق «آرنا بقا» (${gameTitle})!\n🔑 کد اتاق: ${roomCode}\n⏱️ تایمر ۳۰ ثانیه‌ای — آخرین نفر زنده برنده است!`;
  openTelegramShare(link, text);
}

export function shareInviteToTelegram() {
  const link = getInviteLink();
  const text = `💣 بیا با هم «آرنا بقا» بازی کنیم!\n🧠 کوییز • 🔤 کلمات • 🔢 ریاضی • 🎨 رنگ‌ها\nهمین الان وارد شو:`;
  openTelegramShare(link, text);
}

export function shareResultToTelegram(summaryText) {
  const link = getInviteLink();
  openTelegramShare(link, summaryText);
}

// ==================== کپی ایمن در کلیپ‌بورد (سازگار با WebView تلگرام) ====================
export async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (e) {
    return false;
  }
}