// ==================== نقطه ورود اصلی برنامه، هماهنگی ماژول‌ها، موتور ۶ بازی و ربات‌ها ====================
import {
  BOT_DELAY_MIN_MS,
  BOT_DELAY_MAX_MS
} from './config.js';
import {
  state,
  getAlivePlayers,
  getCurrentTurnPlayer,
  isMyOnlineTurn,
  amIOnlineHost,
  clearMatchTimers,
  resetMatchState
} from './state.js';
import {
  initTelegram,
  haptic,
  setupTelegramBackButton,
  parseStartPayload
} from './telegram.js';
import { sfx, syncSoundButtons, toggleSound } from './audio.js';
import {
  getRemainingMs,
  showBonusTimeEffect,
  stopBombTimer,
  startRoundBombTimer,
  stopOverlayCountdown
} from './core/timer.js';
import {
  createStartingMatchPayload,
  buildActiveRoundPayload,
  computeNextTurnTransition,
  resolveEliminationPayload,
  applyMatchSnapshotToState
} from './core/RoundManager.js';
import {
  loadLocalLeaderboard,
  recordMatchResults,
  resetLocalSessionScores,
  updateLobbyScoreBadge
} from './core/scoring.js';
import { initFirebase } from './online/firebase.js';
import {
  setRoomCallbacks,
  createOnlineRoom,
  joinOnlineRoom,
  leaveOnlineRoom,
  resetOnlineRoomScores,
  startOnlineMatch,
  commitOnlineMatchTransaction,
  returnOnlineRoomToWaiting,
  subscribeOpenRooms
} from './online/roomService.js';
import {
  sendLiveReaction,
  handleIncomingRoomReaction
} from './online/reactions.js';
import {
  ensureQuizDataLoaded,
  createQuizChallenge,
  bindQuizEvents,
  pickQuizBotAnswer
} from './games/quiz.js';
import {
  ensureWordsDataLoaded,
  createInitialWordChallenge,
  createNextWordChallenge,
  hideWordInlineAlert,
  bindWordsEvents,
  pickWordBotMove
} from './games/words.js';
import {
  createMathChallenge,
  bindMathEvents,
  pickMathBotAnswer
} from './games/math.js';
import {
  createStroopChallenge,
  bindStroopEvents,
  pickStroopBotAnswer
} from './games/stroop.js';
import {
  createSpyChallenge,
  bindSpyEvents,
  pickSpyBotAnswer
} from './games/spy.js';
import {
  createPatternChallenge,
  bindPatternEvents,
  pickPatternBotAnswer
} from './games/pattern.js';
import {
  hideSplashScreen,
  showScreen,
  showFeedbackToast,
  setLobbyPlayMode,
  setLobbySelectedGame,
  syncOnlineProfileInputs,
  renderLocalPlayersSetup,
  renderOpenRoomsList,
  bindLobbyEvents
} from './ui/screens.js';
import {
  renderOnlineRoomView,
  bindRoomViewEvents
} from './ui/roomView.js';
import {
  renderGameHUD,
  renderActiveChallengeView,
  hideStartCountdownOverlay,
  showStartCountdownOverlay,
  hideRoundEndModal,
  showRoundEndModal,
  stopVictoryConfetti,
  showVictoryScreen,
  bindGameViewEvents
} from './ui/gameView.js';
import {
  isAnyModalOpen,
  closeAllModals,
  openConfirmModal,
  bindModalEvents
} from './ui/modals.js';

let lastPhaseSignature = '';
let lastVictoryRecordedSignature = '';
let lastRoundEndsAtObserved = 0;
let lastWordsStateSignature = '';

// ==================== ساخت چالش جدید متناسب با نوع بازی (هر ۶ بازی) ====================
async function generateChallengeForMatch(matchSnapshot, { isRoundStart = false, acceptedWord = '' } = {}) {
  const game = matchSnapshot.game || 'quiz';

  if (game === 'quiz') {
    const used = Array.isArray(matchSnapshot.usedQuizIndices)
      ? [...matchSnapshot.usedQuizIndices]
      : [];
    const challenge = await createQuizChallenge(used);
    return { challenge, updatedUsedQuizIndices: used };
  }

  if (game === 'words') {
    if (isRoundStart) {
      const challenge = await createInitialWordChallenge();
      return {
        challenge,
        initialWordChain: challenge.seedWord ? [challenge.seedWord] : []
      };
    }
    const usedWords = Array.isArray(matchSnapshot.usedWords) ? matchSnapshot.usedWords : [];
    const challenge = await createNextWordChallenge(acceptedWord, usedWords);
    return { challenge };
  }

  if (game === 'math') {
    const level = Math.max(1, Number(matchSnapshot.mathLevel || 1));
    return { challenge: createMathChallenge(level) };
  }

  if (game === 'spy') {
    return { challenge: createSpyChallenge() };
  }

  if (game === 'pattern') {
    const roundNum = Math.max(1, Number(matchSnapshot.round || 1));
    return { challenge: createPatternChallenge(roundNum) };
  }

  return { challenge: createStroopChallenge() };
}

// پیش‌بارگذاری داده‌های بازی در طول شمارش معکوس ۴ ثانیه‌ای شروع
async function preloadGameAssets(game) {
  if (game === 'quiz') {
    await ensureQuizDataLoaded();
  } else if (game === 'words') {
    await ensureWordsDataLoaded();
  }
}

// ==================== مدیریت هوشمند نوبت ربات‌ها برای هر ۶ بازی ====================
function cancelBotTurn() {
  if (state.timers.botTimeout) {
    clearTimeout(state.timers.botTimeout);
    state.timers.botTimeout = null;
  }
}

function scheduleBotTurnIfNeeded() {
  cancelBotTurn();

  if (!state.match.active || state.match.phase !== 'playing') return;
  if (state.match.isOnline && !amIOnlineHost()) return;

  const current = getCurrentTurnPlayer();
  if (!current || !current.isBot) return;

  const remMs = getRemainingMs(state.match.roundEndsAt);
  if (remMs <= 350) return;

  const extraPatternDelay = state.match.game === 'pattern' ? 1300 : 0;
  const rawDelay =
    extraPatternDelay +
    BOT_DELAY_MIN_MS +
    Math.floor(Math.random() * (BOT_DELAY_MAX_MS - BOT_DELAY_MIN_MS));
  const delay = Math.min(rawDelay, Math.max(450, remMs - 250));
  const expectedRound = state.match.round;
  const expectedTurnCursor = state.match.turnCursor;
  const expectedBotId = current.id;

  state.timers.botTimeout = setTimeout(async () => {
    state.timers.botTimeout = null;

    if (!state.match.active || state.match.phase !== 'playing') return;
    if (state.match.round !== expectedRound || state.match.turnCursor !== expectedTurnCursor) return;
    if (state.match.isOnline && !amIOnlineHost()) return;

    const botNow = getCurrentTurnPlayer();
    if (!botNow || botNow.id !== expectedBotId || !botNow.isBot) return;

    const challenge = state.match.currentChallenge;
    if (!challenge) return;

    const game = state.match.game;

    if (game === 'quiz') {
      const chosenIdx = pickQuizBotAnswer(challenge);
      const isCorrect = chosenIdx === challenge.correctIndex;
      if (isCorrect) {
        sfx.success();
        await handleCorrectTurnMove();
      } else {
        sfx.error();
        await handleEliminationMove({
          reason: `${botNow.name} پاسخ اشتباه داد!`,
          correctAnswer: challenge.correctAnswer
        });
      }
      return;
    }

    if (game === 'words') {
      const move = await pickWordBotMove(challenge, state.match.usedWords);
      if (move.success && move.word) {
        sfx.success();
        await handleCorrectTurnMove({ acceptedWord: move.word });
      } else {
        sfx.error();
        await handleEliminationMove({
          reason: `${botNow.name} ${move.reason || 'کلمه‌ای پیدا نکرد!'}`,
          correctAnswer: ''
        });
      }
      return;
    }

    if (game === 'math') {
      const res = pickMathBotAnswer(challenge);
      if (res.isCorrect) {
        sfx.success();
        await handleCorrectTurnMove();
      } else {
        sfx.error();
        await handleEliminationMove({
          reason: `${botNow.name} پاسخ اشتباه داد!`,
          correctAnswer: challenge.correctAnswer
        });
      }
      return;
    }

    if (game === 'stroop') {
      const chosenColorId = pickStroopBotAnswer(challenge);
      const isCorrect = chosenColorId === challenge.correctColorId;
      if (isCorrect) {
        sfx.success();
        await handleCorrectTurnMove();
      } else {
        sfx.error();
        await handleEliminationMove({
          reason: `${botNow.name} رنگ اشتباه زد!`,
          correctAnswer: challenge.correctAnswer
        });
      }
      return;
    }

    if (game === 'spy') {
      const chosenIdx = pickSpyBotAnswer(challenge);
      const isCorrect = chosenIdx === challenge.spyIndex;
      if (isCorrect) {
        sfx.success();
        await handleCorrectTurnMove();
      } else {
        sfx.error();
        await handleEliminationMove({
          reason: `${botNow.name} جاسوس را اشتباه حدس زد!`,
          correctAnswer: challenge.correctAnswer
        });
      }
      return;
    }

    if (game === 'pattern') {
      const isCorrect = pickPatternBotAnswer();
      if (isCorrect) {
        sfx.success();
        await handleCorrectTurnMove();
      } else {
        sfx.error();
        await handleEliminationMove({
          reason: `${botNow.name} ترتیب الگو را اشتباه زد!`,
          correctAnswer: challenge.correctAnswer
        });
      }
    }
  }, delay);
}

// ==================== مدیریت تایمر ۳۰ ثانیه‌ای راند و انقضای زمان ====================
function beginBombLoopForCurrentMatch() {
  startRoundBombTimer({
    onExpire: async () => {
      try {
        if (!state.match.active || state.match.phase !== 'playing') return;
        const victim = getCurrentTurnPlayer();
        const correctAns = state.match.currentChallenge?.correctAnswer || '';

        if (!state.match.isOnline || amIOnlineHost()) {
          await handleEliminationMove({
            playerId: victim?.id,
            reason: 'زمان بمب تمام شد!',
            correctAnswer: correctAns
          });
          return;
        }

        setTimeout(async () => {
          try {
            if (!state.match.active || state.match.phase !== 'playing') return;
            if (getRemainingMs(state.match.roundEndsAt) > 0) return;

            await handleEliminationMove({
              playerId: getCurrentTurnPlayer()?.id,
              reason: 'زمان بمب تمام شد!',
              correctAnswer: state.match.currentChallenge?.correctAnswer || ''
            });
          } catch (err) {
            console.error('Fallback expiration error:', err);
          }
        }, 1500);
      } catch (err) {
        console.error('Bomb expiration error:', err);
      }
    }
  });
}

// ==================== ثبت حرکت صحیح / پاس بمب و انتقال نوبت (تنظیم روی ۳ ثانیه در زمان زیر ۳ ثانیه) ====================
async function handleCorrectTurnMove({ acceptedWord = '', isPass = false } = {}) {
  if (!state.match.active || state.match.phase !== 'playing') return;
  cancelBotTurn();

  const current = getCurrentTurnPlayer();
  if (!current) return;

  const isWords = state.match.game === 'words';
  const isMath = state.match.game === 'math';

  const prevUsedWords = Array.isArray(state.match.usedWords) ? [...state.match.usedWords] : [];
  const prevWordChain = Array.isArray(state.match.wordChain) ? [...state.match.wordChain] : [];
  if (isWords && acceptedWord) {
    prevUsedWords.push(acceptedWord);
    prevWordChain.push(acceptedWord);
  }

  const playersList = Array.isArray(state.match.players) ? state.match.players : [];
  const totalCorrectSoFar = playersList.reduce(
    (sum, p) => sum + Number(p.correctCount || 0),
    0
  );
  const nextMathLevel = isMath
    ? 1 + Math.floor((totalCorrectSoFar + (isPass ? 0 : 1)) / 3)
    : state.match.mathLevel;

  const tempSnapshot = {
    ...state.match,
    usedWords: prevUsedWords,
    wordChain: prevWordChain,
    mathLevel: nextMathLevel
  };

  const { challenge, updatedUsedQuizIndices } = await generateChallengeForMatch(tempSnapshot, {
    isRoundStart: false,
    acceptedWord
  });

  if (!state.match.isOnline) {
    const transition = computeNextTurnTransition(tempSnapshot, {
      incrementCorrectForId: isPass ? null : current.id,
      markPassUsedForId: isPass ? current.id : null,
      nextChallenge: challenge
    });

    const nextMatch = {
      ...transition.match,
      usedQuizIndices: updatedUsedQuizIndices || tempSnapshot.usedQuizIndices
    };

    applyMatchSnapshotToState(nextMatch);
    hideWordInlineAlert();

    if (transition.bonusApplied) {
      showBonusTimeEffect();
    } else if (isPass) {
      showFeedbackToast(`⚡ بمب به ${transition.nextPlayer?.name || 'نفر بعدی'} پاس داده شد!`, 'warning');
    }

    renderGameHUD();
    renderActiveChallengeView();
    scheduleBotTurnIfNeeded();
    return;
  }

  const expectedRound = state.match.round;
  const expectedCursor = state.match.turnCursor;

  await commitOnlineMatchTransaction((remoteMatch) => {
    if (
      !remoteMatch ||
      remoteMatch.phase !== 'playing' ||
      remoteMatch.round !== expectedRound ||
      remoteMatch.turnCursor !== expectedCursor
    ) {
      return null;
    }

    const mergedSnapshot = {
      ...remoteMatch,
      usedWords: isWords && acceptedWord ? [...(remoteMatch.usedWords || []), acceptedWord] : remoteMatch.usedWords,
      wordChain: isWords && acceptedWord ? [...(remoteMatch.wordChain || []), acceptedWord] : remoteMatch.wordChain,
      mathLevel: nextMathLevel
    };

    const transition = computeNextTurnTransition(mergedSnapshot, {
      incrementCorrectForId: isPass ? null : current.id,
      markPassUsedForId: isPass ? current.id : null,
      nextChallenge: challenge
    });

    return {
      ...transition.match,
      usedQuizIndices: updatedUsedQuizIndices || remoteMatch.usedQuizIndices
    };
  });
}

// ==================== ثبت حذف بازیکن در پایان راند یا پایان مسابقه ====================
async function handleEliminationMove({ playerId = null, reason = 'زمان تمام شد!', correctAnswer = '' } = {}) {
  if (!state.match.active || state.match.phase !== 'playing') return;
  cancelBotTurn();
  stopBombTimer();

  const targetId = playerId || getCurrentTurnPlayer()?.id;
  if (!targetId) return;

  if (!state.match.isOnline) {
    const resolved = resolveEliminationPayload(state.match, {
      playerId: targetId,
      reason,
      correctAnswer
    });
    applyMatchSnapshotToState(resolved.match);
    sfx.boom();
    haptic('heavy');
    syncUIWithMatchPhase(true);
    return;
  }

  const expectedRound = state.match.round;
  await commitOnlineMatchTransaction((remoteMatch) => {
    if (!remoteMatch || remoteMatch.phase !== 'playing' || remoteMatch.round !== expectedRound) {
      return null;
    }
    const resolved = resolveEliminationPayload(remoteMatch, {
      playerId: targetId,
      reason,
      correctAnswer
    });
    return resolved.match;
  });
}

// ==================== شروع راند جدید (راند ۱ پس از ۴ ثانیه، یا راند بعدی پس از ۶ ثانیه) ====================
async function startNextActiveRound({ isFirstRound = false } = {}) {
  if (!state.match.active) return;

  const { challenge, updatedUsedQuizIndices, initialWordChain } = await generateChallengeForMatch(
    state.match,
    { isRoundStart: true }
  );

  if (!state.match.isOnline) {
    const nextMatch = buildActiveRoundPayload(state.match, {
      isFirstRound,
      initialChallenge: challenge
    });
    if (updatedUsedQuizIndices) nextMatch.usedQuizIndices = updatedUsedQuizIndices;
    if (initialWordChain) {
      nextMatch.usedWords = [...initialWordChain];
      nextMatch.wordChain = [...initialWordChain];
    }

    applyMatchSnapshotToState(nextMatch);
    syncUIWithMatchPhase(true);
    return;
  }

  const expectedPhase = isFirstRound ? 'starting' : 'round_end';
  const expectedRound = state.match.round;

  await commitOnlineMatchTransaction((remoteMatch) => {
    if (
      !remoteMatch ||
      remoteMatch.phase !== expectedPhase ||
      remoteMatch.round !== expectedRound
    ) {
      return null;
    }

    const nextMatch = buildActiveRoundPayload(remoteMatch, {
      isFirstRound,
      initialChallenge: challenge
    });
    if (updatedUsedQuizIndices) nextMatch.usedQuizIndices = updatedUsedQuizIndices;
    if (initialWordChain) {
      nextMatch.usedWords = [...initialWordChain];
      nextMatch.wordChain = [...initialWordChain];
    }
    return nextMatch;
  });
}

// ==================== هماهنگ‌سازی کامل رابط کاربری با فاز فعلی مسابقه ====================
function syncUIWithMatchPhase(forceTransition = false) {
  const match = state.match;
  if (!match.active) return;

  const turnOrderStr = Array.isArray(match.turnOrder) ? match.turnOrder.join(',') : '';
  const signature = `${match.phase}_${match.round}_${match.turnCursor}_${turnOrderStr}`;
  const isNewPhaseOrTurn = forceTransition || signature !== lastPhaseSignature;

  if (
    match.isOnline &&
    match.phase === 'playing' &&
    lastRoundEndsAtObserved > 0 &&
    Number(match.roundEndsAt) > lastRoundEndsAtObserved + 350
  ) {
    showBonusTimeEffect();
  }
  lastRoundEndsAtObserved = Number(match.roundEndsAt || 0);

  if (!isNewPhaseOrTurn) {
    if (match.phase === 'playing') {
      renderGameHUD();
      const wordsSig = `${match.wordLives}_${(match.wordChain || []).length}`;
      if (match.game === 'words' && wordsSig !== lastWordsStateSignature) {
        lastWordsStateSignature = wordsSig;
        renderActiveChallengeView();
      }
    }
    return;
  }

  lastPhaseSignature = signature;
  lastWordsStateSignature = `${match.wordLives}_${(match.wordChain || []).length}`;

  if (match.phase === 'starting') {
    stopBombTimer();
    hideRoundEndModal();
    stopVictoryConfetti();
    showScreen('game');
    renderGameHUD();
    preloadGameAssets(match.game);

    showStartCountdownOverlay({
      endsAt: match.countdownEndsAt,
      onComplete: () => {
        if (!state.match.active || state.match.phase !== 'starting') return;
        if (!state.match.isOnline || amIOnlineHost()) {
          startNextActiveRound({ isFirstRound: true });
        } else {
          setTimeout(() => {
            if (state.match.active && state.match.phase === 'starting') {
              startNextActiveRound({ isFirstRound: true });
            }
          }, 1200);
        }
      }
    });
    return;
  }

  if (match.phase === 'playing') {
    stopOverlayCountdown();
    hideStartCountdownOverlay();
    hideRoundEndModal();
    stopVictoryConfetti();
    showScreen('game');
    hideWordInlineAlert();

    renderGameHUD();
    renderActiveChallengeView();
    beginBombLoopForCurrentMatch();
    scheduleBotTurnIfNeeded();
    return;
  }

  if (match.phase === 'round_end') {
    cancelBotTurn();
    stopBombTimer();
    hideStartCountdownOverlay();
    showScreen('game');
    renderGameHUD();
    sfx.boom();
    haptic('heavy');

    const roundAtEnd = match.round;
    showRoundEndModal({
      endsAt: match.countdownEndsAt,
      onComplete: () => {
        if (!state.match.active || state.match.phase !== 'round_end') return;
        if (!state.match.isOnline || amIOnlineHost()) {
          startNextActiveRound({ isFirstRound: false });
        } else {
          setTimeout(() => {
            if (
              state.match.active &&
              state.match.phase === 'round_end' &&
              state.match.round === roundAtEnd
            ) {
              startNextActiveRound({ isFirstRound: false });
            }
          }, 1200);
        }
      }
    });
    return;
  }

  if (match.phase === 'victory') {
    cancelBotTurn();
    stopBombTimer();
    hideStartCountdownOverlay();
    hideRoundEndModal();

    const standings = match.victoryResults?.standings || [];
    const victorySig = `${match.round}_${standings.map((s) => `${s.id}:${s.rank}`).join('|')}`;
    if (victorySig && victorySig !== lastVictoryRecordedSignature) {
      lastVictoryRecordedSignature = victorySig;
      recordMatchResults({
        standings,
        game: match.game,
        isOnline: match.isOnline
      });
    }

    showVictoryScreen({
      endsAt: match.countdownEndsAt,
      onComplete: () => {
        handleReturnAfterVictory();
      }
    });
  }
}

// ==================== بازگشت به اتاق انتظار یا لابی پس از پایان بازی ====================
async function handleReturnAfterVictory() {
  stopOverlayCountdown();
  stopVictoryConfetti();
  lastPhaseSignature = '';
  lastRoundEndsAtObserved = 0;

  if (state.match.isOnline) {
    resetMatchState();
    await returnOnlineRoomToWaiting();
    if (state.online.roomData) {
      showScreen('online_room');
      renderOnlineRoomView(state.online.roomData);
    } else {
      showScreen('lobby');
    }
  } else {
    resetMatchState();
    renderLocalPlayersSetup();
    showScreen('lobby');
  }
}

// ==================== شروع مسابقه در حالت تک‌گوشی و حالت آنلاین ====================
function startLocalMatchFlow(gameId, activePlayers) {
  lastPhaseSignature = '';
  lastVictoryRecordedSignature = '';
  lastRoundEndsAtObserved = 0;

  const startingPayload = createStartingMatchPayload({
    game: gameId,
    rawPlayers: activePlayers,
    isOnline: false
  });

  applyMatchSnapshotToState(startingPayload);
  syncUIWithMatchPhase(true);
}

async function startOnlineMatchFlow() {
  const room = state.online.roomData;
  if (!room || room.hostUid !== state.myUid) return;

  const players = Array.isArray(room.players) ? room.players : [];
  if (players.length < 2) {
    showFeedbackToast('حداقل ۲ بازیکن لازم است', 'warning');
    return;
  }

  lastPhaseSignature = '';
  lastVictoryRecordedSignature = '';
  lastRoundEndsAtObserved = 0;

  const startingPayload = createStartingMatchPayload({
    game: room.game || 'quiz',
    rawPlayers: players,
    isOnline: true
  });

  await startOnlineMatch(startingPayload);
}

// ==================== دریافت به‌روزرسانی‌های زنده اتاق آنلاین از Firestore ====================
function handleOnlineRoomUpdate(roomData) {
  if (!roomData) return;

  handleIncomingRoomReaction(roomData);

  if (roomData.status === 'playing' && roomData.match) {
    applyMatchSnapshotToState(roomData.match);
    syncUIWithMatchPhase(false);
    return;
  }

  if (state.match.active) {
    clearMatchTimers();
    stopOverlayCountdown();
    hideStartCountdownOverlay();
    hideRoundEndModal();
    stopVictoryConfetti();
    resetMatchState();
    lastPhaseSignature = '';
    lastRoundEndsAtObserved = 0;
  }

  if (state.screen !== 'online_room') {
    showScreen('online_room');
  }
  renderOnlineRoomView(roomData);
}

function handleOnlineRoomRemoved(reason) {
  clearMatchTimers();
  stopOverlayCountdown();
  hideStartCountdownOverlay();
  hideRoundEndModal();
  stopVictoryConfetti();
  resetMatchState();
  lastPhaseSignature = '';
  lastRoundEndsAtObserved = 0;

  showScreen('lobby');
  if (reason === 'kicked') {
    showFeedbackToast('میزبان شما را از اتاق خارج کرد', 'warning');
  } else {
    showFeedbackToast('اتاق بسته شد', 'info');
  }
}

// ==================== اتصال رویدادهای هر ۶ بازی و کنترل‌های مسابقه ====================
function bindAllGameplayEvents() {
  // ۱. کوییز
  bindQuizEvents(async ({ isCorrect, correctAnswer }) => {
    if (state.match.isOnline && !isMyOnlineTurn()) return;
    if (isCorrect) {
      await handleCorrectTurnMove();
    } else {
      await handleEliminationMove({
        reason: 'پاسخ اشتباه!',
        correctAnswer
      });
    }
  });

  // ۲. کلمات
  bindWordsEvents({
    onSuccess: async (cleanWord) => {
      if (state.match.isOnline && !isMyOnlineTurn()) return;
      await handleCorrectTurnMove({ acceptedWord: cleanWord });
    },
    onMistake: async ({ remainingLives, newRoundEndsAt }) => {
      if (state.match.isOnline && isMyOnlineTurn()) {
        const expectedRound = state.match.round;
        const expectedCursor = state.match.turnCursor;
        await commitOnlineMatchTransaction((remoteMatch) => {
          if (
            !remoteMatch ||
            remoteMatch.phase !== 'playing' ||
            remoteMatch.round !== expectedRound ||
            remoteMatch.turnCursor !== expectedCursor
          ) {
            return null;
          }
          return {
            ...remoteMatch,
            wordLives: remainingLives,
            roundEndsAt: newRoundEndsAt
          };
        });
      }
    },
    onOutOfLives: async (reason) => {
      if (state.match.isOnline && !isMyOnlineTurn()) return;
      await handleEliminationMove({
        reason: reason || 'تمام ۳ جان تمام شد!',
        correctAnswer: ''
      });
    }
  });

  // ۳. ریاضی
  bindMathEvents(async ({ isCorrect, correctAnswer }) => {
    if (state.match.isOnline && !isMyOnlineTurn()) return;
    if (isCorrect) {
      await handleCorrectTurnMove();
    } else {
      await handleEliminationMove({
        reason: 'پاسخ ریاضی اشتباه بود!',
        correctAnswer
      });
    }
  });

  // ۴. تله رنگ‌ها
  bindStroopEvents(async ({ isCorrect, correctAnswer }) => {
    if (state.match.isOnline && !isMyOnlineTurn()) return;
    if (isCorrect) {
      await handleCorrectTurnMove();
    } else {
      await handleEliminationMove({
        reason: 'رنگ اشتباه انتخاب شد!',
        correctAnswer
      });
    }
  });

  // ۵. جاسوس کلمات
  bindSpyEvents(async ({ isCorrect, correctAnswer }) => {
    if (state.match.isOnline && !isMyOnlineTurn()) return;
    if (isCorrect) {
      await handleCorrectTurnMove();
    } else {
      await handleEliminationMove({
        reason: 'جاسوس را اشتباه حدس زدید!',
        correctAnswer
      });
    }
  });

  // ۶. الگو نوری
  bindPatternEvents(async ({ isCorrect, correctAnswer }) => {
    if (state.match.isOnline && !isMyOnlineTurn()) return;
    if (isCorrect) {
      await handleCorrectTurnMove();
    } else {
      await handleEliminationMove({
        reason: 'ترتیب الگو اشتباه بود!',
        correctAnswer
      });
    }
  });

  document.getElementById('reactions-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-reaction]');
    if (!btn) return;
    sendLiveReaction(btn.dataset.reaction);
  });

  bindGameViewEvents({
    onPassBomb: async () => {
      if (!state.match.active || state.match.phase !== 'playing') return;
      if (state.match.isOnline && !isMyOnlineTurn()) return;
      const current = getCurrentTurnPlayer();
      if (!current || current.passUsed || getAlivePlayers().length <= 1) return;

      await handleCorrectTurnMove({ isPass: true });
    },
    onQuitGame: () => {
      openConfirmModal({
        icon: '🚪',
        title: 'خروج از بازی',
        desc: state.match.isOnline
          ? 'با خروج از بازی، از دور رقابت این دست حذف می‌شوید و بازی بقیه ادامه می‌یابد.'
          : 'مسابقه فعلی متوقف می‌شود.',
        onConfirm: async () => {
          clearMatchTimers();
          stopOverlayCountdown();
          hideStartCountdownOverlay();
          hideRoundEndModal();
          stopVictoryConfetti();
          resetMatchState();
          lastPhaseSignature = '';
          lastRoundEndsAtObserved = 0;

          if (state.online.roomCode) {
            await leaveOnlineRoom();
          }
          showScreen('lobby');
        }
      });
    },
    onReturnFromVictory: () => {
      handleReturnAfterVictory();
    },
    onResetScoresFromVictory: () => {
      openConfirmModal({
        icon: '🔄',
        title: 'ریست امتیازات',
        desc: 'امتیاز همه بازیکنان صفر می‌شود.',
        onConfirm: async () => {
          if (state.match.isOnline) {
            await resetOnlineRoomScores();
          } else {
            resetLocalSessionScores();
            renderLocalPlayersSetup();
          }
          if (state.match.victoryResults?.standings) {
            state.match.victoryResults.standings.forEach((s) => {
              s.sessionScore = 0;
            });
            showVictoryScreen({ endsAt: state.match.countdownEndsAt });
          }
          showFeedbackToast('امتیازات صفر شد', 'info');
        }
      });
    }
  });
}

// ==================== مدیریت دکمه بازگشت بومی تلگرام (tg.BackButton) ====================
function handleTelegramBackNavigation() {
  if (isAnyModalOpen()) {
    closeAllModals();
    return;
  }

  if (state.screen === 'game' || state.screen === 'victory') {
    document.getElementById('quit-game-btn')?.click();
    return;
  }

  if (state.screen === 'online_room') {
    document.getElementById('room-leave-btn')?.click();
  }
}

// ==================== نقطه شروع و راه‌اندازی کامل برنامه ====================
async function bootstrapApp() {
  window.__ARENA_BOOTED__ = true;

  try {
    initTelegram();
    setupTelegramBackButton(handleTelegramBackNavigation);
    syncSoundButtons();
    loadLocalLeaderboard();
    updateLobbyScoreBadge();

    syncOnlineProfileInputs();
    setLobbyPlayMode('online');
    setLobbySelectedGame('quiz');
    renderLocalPlayersSetup();

    document.getElementById('lobby-sound-btn')?.addEventListener('click', toggleSound);
    document.getElementById('game-sound-btn')?.addEventListener('click', toggleSound);

    bindModalEvents();
    bindAllGameplayEvents();

    setRoomCallbacks({
      onRoomUpdate: handleOnlineRoomUpdate,
      onRoomRemoved: handleOnlineRoomRemoved
    });

    bindRoomViewEvents({
      onStartOnlineMatch: startOnlineMatchFlow,
      onConfirm: openConfirmModal
    });

    bindLobbyEvents({
      onCreateRoom: async (gameType) => {
        try {
          await createOnlineRoom(gameType);
          showScreen('online_room');
          if (state.online.roomData) {
            renderOnlineRoomView(state.online.roomData);
          }
        } catch (err) {
          showFeedbackToast('خطا در ساخت اتاق آنلاین', 'error');
        }
      },
      onJoinRoom: async (code) => {
        try {
          await joinOnlineRoom(code);
          showScreen('online_room');
          if (state.online.roomData) {
            renderOnlineRoomView(state.online.roomData);
          }
        } catch (err) {
          const msgMap = {
            ROOM_NOT_FOUND: 'اتاقی با این کد پیدا نشد!',
            ROOM_ALREADY_STARTED: 'بازی این اتاق قبلاً شروع شده است!',
            ROOM_FULL: 'ظرفیت اتاق تکمیل است!',
            INVALID_CODE: 'کد اتاق معتبر نیست!'
          };
          showFeedbackToast(msgMap[err?.message] || 'خطا در ورود به اتاق', 'error');
        }
      },
      onStartLocalGame: (gameId, activePlayers) => {
        startLocalMatchFlow(gameId, activePlayers);
      }
    });

    const payload = parseStartPayload();
    if (payload?.type === 'invite') {
      state.inviterInfo = payload;
      const banner = document.getElementById('referral-banner');
      const nameEl = document.getElementById('referral-inviter-name');
      if (nameEl) nameEl.textContent = payload.inviterName || 'دوست';
      if (banner) banner.classList.remove('hidden');
    }
  } catch (bootErr) {
    console.error('Bootstrap UI error:', bootErr);
  } finally {
    showScreen('lobby');
    hideSplashScreen();
  }

  // اتصال آنلاین به Firebase در پس‌زمینه
  try {
    const fbOk = await initFirebase();
    if (fbOk) {
      subscribeOpenRooms((rooms) => {
        renderOpenRoomsList(rooms);
      });

      const payload = parseStartPayload();
      if (payload?.type === 'room' && payload.roomCode) {
        try {
          await joinOnlineRoom(payload.roomCode);
          showScreen('online_room');
          if (state.online.roomData) {
            renderOnlineRoomView(state.online.roomData);
          }
          showFeedbackToast(`وارد اتاق ${payload.roomCode} شدید!`, 'success');
        } catch (err) {
          const msgMap = {
            ROOM_NOT_FOUND: 'این اتاق بسته شده یا وجود ندارد',
            ROOM_ALREADY_STARTED: 'بازی این اتاق شروع شده است',
            ROOM_FULL: 'ظرفیت اتاق تکمیل است'
          };
          showFeedbackToast(msgMap[err?.message] || 'ورود خودکار به اتاق ناموفق بود', 'warning');
        }
      }
    }
  } catch (fbErr) {
    console.error('Firebase init error:', fbErr);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}