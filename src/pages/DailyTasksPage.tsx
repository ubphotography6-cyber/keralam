import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  PlayCircle,
  Sparkles,
  TrendingUp,
  Video,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import {
  DAILY_TASKS,
  DAILY_TASK_VAST_TAG_URL,
  getLocalDateKey,
  rollDailyTaskXp,
  type DailyTaskItem,
} from '../constants/dailyTasks';
import { useAuth } from '../context/AuthContext';
import { CircleLoader } from '../components/CircleLoader';
import { VastVideoAdModal } from '../components/VastVideoAdModal';
import { calculateLevelFromXp } from '../utils/moderation';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { DailyTaskClaim } from '../types';

interface PendingVisitState {
  taskId: string;
  dateKey: string;
  startedAt: number;
}

const getPendingStorageKey = (uid: string) => `keralam_pending_daily_task_${uid}`;

export const DailyTasksPage: React.FC = () => {
  const { t } = useTranslation();
  const { firebaseUser, profile, gamification } = useAuth();

  const [todayKey, setTodayKey] = useState<string>(() => getLocalDateKey());
  const [claimsByTaskId, setClaimsByTaskId] = useState<Record<string, DailyTaskClaim>>({});
  const [loadingClaims, setLoadingClaims] = useState(true);
  const [pendingVisit, setPendingVisit] = useState<PendingVisitState | null>(null);
  const [manualClaimReadyTaskId, setManualClaimReadyTaskId] = useState<string | null>(null);
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);
  const [activeVideoTask, setActiveVideoTask] = useState<DailyTaskItem | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const pendingVisitRef = useRef<PendingVisitState | null>(null);
  const claimingTaskRef = useRef<string | null>(null);
  const leftPageRef = useRef<boolean>(false);
  const returnTimerRef = useRef<number | null>(null);
  const manualFallbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    pendingVisitRef.current = pendingVisit;
  }, [pendingVisit]);

  useEffect(() => {
    return () => {
      if (returnTimerRef.current) window.clearTimeout(returnTimerRef.current);
      if (manualFallbackTimerRef.current) window.clearTimeout(manualFallbackTimerRef.current);
    };
  }, []);

  // Keep date key fresh across midnight
  useEffect(() => {
    const syncDate = () => {
      const next = getLocalDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const intervalId = window.setInterval(syncDate, 60_000);
    window.addEventListener('focus', syncDate);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncDate);
    };
  }, []);

  // Live listener for today's completed tasks in Firestore
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    setLoadingClaims(true);

    const claimsQuery = query(
      collection(db, 'users', uid, 'dailyTaskClaims'),
      where('date', '==', todayKey),
      limit(20)
    );

    const unsub = onSnapshot(
      claimsQuery,
      (snap) => {
        const nextMap: Record<string, DailyTaskClaim> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<DailyTaskClaim, 'id'>;
          if (data.taskId) {
            nextMap[data.taskId] = { id: d.id, ...data };
          }
        });
        setClaimsByTaskId(nextMap);
        setLoadingClaims(false);
      },
      (err) => {
        setLoadingClaims(false);
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/dailyTaskClaims`);
      }
    );

    return unsub;
  }, [firebaseUser, todayKey]);

  const clearPendingVisit = useCallback(() => {
    if (returnTimerRef.current) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    if (manualFallbackTimerRef.current) {
      window.clearTimeout(manualFallbackTimerRef.current);
      manualFallbackTimerRef.current = null;
    }
    pendingVisitRef.current = null;
    leftPageRef.current = false;
    setPendingVisit(null);
    setManualClaimReadyTaskId(null);
    if (firebaseUser) {
      try {
        localStorage.removeItem(getPendingStorageKey(firebaseUser.uid));
      } catch {
        // Ignore storage error
      }
    }
  }, [firebaseUser]);

  const claimTaskXp = useCallback(
    async (taskId: string) => {
      if (!firebaseUser || !firebaseUser.emailVerified || !profile || profile.isBanned) return;
      if (claimingTaskRef.current === taskId) return;
      if (claimsByTaskId[taskId]) {
        clearPendingVisit();
        setFeedback({ type: 'info', text: t('dailyTasks.alreadyCompletedToday') });
        return;
      }

      const uid = firebaseUser.uid;
      claimingTaskRef.current = taskId;
      setClaimingTaskId(taskId);
      clearPendingVisit();

      const xpReward = rollDailyTaskXp();
      const claimId = `${todayKey}_${taskId}`;
      const claimRef = doc(db, 'users', uid, 'dailyTaskClaims', claimId);
      const userRef = doc(db, 'users', uid);

      try {
        const result = await runTransaction(db, async (tx) => {
          const existingClaim = await tx.get(claimRef);
          if (existingClaim.exists()) {
            return {
              alreadyClaimed: true,
              xpEarned: Number(existingClaim.data()?.xpEarned || 0),
              leveledUp: false,
              newLevel: profile.level || 1,
              levelLabel: '',
            };
          }

          const userSnap = await tx.get(userRef);
          const currentXp = Number(userSnap.data()?.xp ?? profile.xp ?? 0);
          const currentLevel = Number(userSnap.data()?.level ?? profile.level ?? 1);
          const nextXp = currentXp + xpReward;
          const nextLevelInfo = calculateLevelFromXp(
            nextXp,
            gamification.levelThresholds,
            currentLevel
          );

          tx.set(claimRef, {
            uid,
            date: todayKey,
            taskId,
            xpEarned: xpReward,
            createdAt: serverTimestamp(),
          });

          tx.update(userRef, {
            xp: nextXp,
            level: nextLevelInfo.level,
            isOnline: true,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          return {
            alreadyClaimed: false,
            xpEarned: xpReward,
            leveledUp: nextLevelInfo.level > currentLevel,
            newLevel: nextLevelInfo.level,
            levelLabel: nextLevelInfo.en,
          };
        });

        if (result.alreadyClaimed) {
          setFeedback({ type: 'info', text: t('dailyTasks.alreadyCompletedToday') });
        } else if (result.leveledUp) {
          setFeedback({
            type: 'success',
            text: t('dailyTasks.levelUpSuccess', {
              xp: result.xpEarned,
              level: result.newLevel,
              label: result.levelLabel,
            }),
          });
        } else {
          setFeedback({
            type: 'success',
            text: t('dailyTasks.rewardSuccess', { xp: result.xpEarned }),
          });
        }
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (code === 'already-exists' || msg.includes('already')) {
          setFeedback({ type: 'info', text: t('dailyTasks.alreadyCompletedToday') });
        } else if (code === 'permission-denied' || msg.includes('permission')) {
          setFeedback({ type: 'error', text: t('common.errorGeneric') });
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}/dailyTaskClaims/${claimId}`);
        } else {
          setFeedback({ type: 'error', text: t('common.errorGeneric') });
        }
      } finally {
        claimingTaskRef.current = null;
        setClaimingTaskId(null);
      }
    },
    [
      claimsByTaskId,
      clearPendingVisit,
      firebaseUser,
      gamification.levelThresholds,
      profile,
      t,
      todayKey,
    ]
  );

  // Restore pending visit from localStorage if tab was reloaded after returning from external link
  useEffect(() => {
    if (!firebaseUser || loadingClaims) return;
    const key = getPendingStorageKey(firebaseUser.uid);
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PendingVisitState>;
      if (
        !parsed.taskId ||
        parsed.dateKey !== todayKey ||
        typeof parsed.startedAt !== 'number'
      ) {
        localStorage.removeItem(key);
        return;
      }
      if (claimsByTaskId[parsed.taskId]) {
        localStorage.removeItem(key);
        return;
      }

      const elapsed = Date.now() - parsed.startedAt;
      if (elapsed >= 1500) {
        void claimTaskXp(parsed.taskId);
      } else {
        const restored: PendingVisitState = {
          taskId: parsed.taskId,
          dateKey: parsed.dateKey,
          startedAt: parsed.startedAt,
        };
        pendingVisitRef.current = restored;
        setPendingVisit(restored);
        leftPageRef.current = true;
        returnTimerRef.current = window.setTimeout(() => {
          void claimTaskXp(restored.taskId);
        }, Math.max(0, 1200 - elapsed));
      }
    } catch {
      // Ignore storage error
    }
  }, [firebaseUser, loadingClaims, todayKey, claimsByTaskId, claimTaskXp]);

  // Automatically award XP when user returns to the app/tab after clicking the link
  useEffect(() => {
    const handleBlur = () => {
      if (pendingVisitRef.current) {
        leftPageRef.current = true;
      }
    };

    const evaluateReturn = () => {
      const current = pendingVisitRef.current;
      if (!current) return;
      if (current.dateKey !== todayKey) {
        clearPendingVisit();
        return;
      }
      if (claimingTaskRef.current === current.taskId) return;

      const elapsed = Date.now() - current.startedAt;
      if (!leftPageRef.current && elapsed < 1500) return;

      if (elapsed >= 1200) {
        void claimTaskXp(current.taskId);
      } else if (!returnTimerRef.current) {
        returnTimerRef.current = window.setTimeout(() => {
          returnTimerRef.current = null;
          if (pendingVisitRef.current?.taskId === current.taskId) {
            void claimTaskXp(current.taskId);
          }
        }, 1200 - elapsed);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (pendingVisitRef.current) {
          leftPageRef.current = true;
        }
      } else if (document.visibilityState === 'visible') {
        evaluateReturn();
      }
    };

    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', evaluateReturn);
    window.addEventListener('pageshow', evaluateReturn);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', evaluateReturn);
      window.removeEventListener('pageshow', evaluateReturn);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [claimTaskXp, clearPendingVisit, todayKey]);

  const handleTaskLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, task: DailyTaskItem) => {
    if (!firebaseUser || claimsByTaskId[task.id] || claimingTaskId === task.id) {
      e.preventDefault();
      return;
    }

    if (returnTimerRef.current) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    if (manualFallbackTimerRef.current) {
      window.clearTimeout(manualFallbackTimerRef.current);
      manualFallbackTimerRef.current = null;
    }

    setFeedback(null);
    const nextPending: PendingVisitState = {
      taskId: task.id,
      dateKey: todayKey,
      startedAt: Date.now(),
    };
    leftPageRef.current = false;
    pendingVisitRef.current = nextPending;
    setPendingVisit(nextPending);
    setManualClaimReadyTaskId(null);

    try {
      localStorage.setItem(getPendingStorageKey(firebaseUser.uid), JSON.stringify(nextPending));
    } catch {
      // Ignore storage error
    }

    // Unlock manual Claim XP fallback button after 2s in case iframe/browser blocks focus events
    manualFallbackTimerRef.current = window.setTimeout(() => {
      if (pendingVisitRef.current?.taskId === task.id) {
        setManualClaimReadyTaskId(task.id);
      }
    }, 2000);
  };

  const getIdToken = useCallback(async () => {
    if (!firebaseUser) return null;
    try {
      return await firebaseUser.getIdToken();
    } catch {
      return null;
    }
  }, [firebaseUser]);

  const handleOpenVideoAdTask = (task: DailyTaskItem) => {
    if (!firebaseUser || claimsByTaskId[task.id] || claimingTaskId === task.id) return;
    setFeedback(null);
    setActiveVideoTask(task);
  };

  const completedCount = useMemo(() => {
    return DAILY_TASKS.filter((task) => Boolean(claimsByTaskId[task.id])).length;
  }, [claimsByTaskId]);

  const xpEarnedToday = useMemo(() => {
    return DAILY_TASKS.reduce(
      (sum, task) => sum + Number(claimsByTaskId[task.id]?.xpEarned || 0),
      0
    );
  }, [claimsByTaskId]);

  const levelInfo = calculateLevelFromXp(
    profile?.xp || 0,
    gamification.levelThresholds,
    profile?.level || 1
  );

  const currentFloorXp = useMemo(() => {
    const sorted = [...gamification.levelThresholds].sort((a, b) => a.minXp - b.minXp);
    const currentItem = sorted.find((item) => item.level === levelInfo.level);
    return currentItem?.minXp ?? 0;
  }, [gamification.levelThresholds, levelInfo.level]);

  const levelProgressPct = useMemo(() => {
    if (!levelInfo.nextLevelXp) return 100;
    const span = Math.max(1, levelInfo.nextLevelXp - currentFloorXp);
    const gained = Math.max(0, (profile?.xp || 0) - currentFloorXp);
    return Math.min(100, Math.round((gained / span) * 100));
  }, [currentFloorXp, levelInfo.nextLevelXp, profile?.xp]);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Top Level & Daily Progress Summary */}
      <section className="bg-white border border-[#E4E8E5] rounded-2xl p-5 md:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-[#5C6963]">
              <Clock className="w-3.5 h-3.5 text-[#0B5D46]" />
              <span>{t('dailyTasks.resetsDaily')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{todayKey}</span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-[#111916] tracking-tight">
              {t('dailyTasks.title')}
            </h1>
            <p className="text-sm text-[#5C6963] max-w-2xl leading-relaxed">
              {t('dailyTasks.subtitle')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 md:gap-6 shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-[#F1F4F2]">
            <div>
              <p className="text-xs text-[#5C6963]">{t('dailyTasks.completedToday')}</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#111916] mt-0.5">
                {completedCount}/{DAILY_TASKS.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5C6963]">{t('dailyTasks.xpEarnedToday')}</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#0B5D46] mt-0.5">
                +{xpEarnedToday} XP
              </p>
            </div>
          </div>
        </div>

        {/* Level Progress Strip */}
        {profile && (
          <div className="pt-4 border-t border-[#F1F4F2] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0B5D46]" />
                <span className="font-semibold text-[#111916]">
                  Lv{levelInfo.level} · {levelInfo.en}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono-tabular text-[#5C6963]">
                <span className="font-semibold text-[#111916]">{profile.xp || 0} XP</span>
                <span aria-hidden="true">·</span>
                <span>
                  {levelInfo.nextLevelXp
                    ? t('dailyTasks.xpToNextLevel', {
                        xp: Math.max(0, levelInfo.nextLevelXp - (profile.xp || 0)),
                        nextLevel: levelInfo.level + 1,
                      })
                    : t('dailyTasks.maxLevelReached')}
                </span>
              </div>
            </div>
            <div className="w-full h-2 rounded-full bg-[#F1F4F2] overflow-hidden">
              <div
                className="h-full bg-[#0B5D46] transition-all duration-300"
                style={{ width: `${levelProgressPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Live Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#0B5D46]'
              : feedback.type === 'error'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                : 'bg-white border-[#E4E8E5] text-[#111916]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold opacity-75 hover:opacity-100 shrink-0 px-2 py-1"
          >
            {t('common.close')}
          </button>
        </div>
      )}

      {/* All Completed Banner */}
      {!loadingClaims && completedCount === DAILY_TASKS.length && (
        <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-[#0B5D46]">
          <Award className="w-5 h-5 shrink-0" />
          <span>{t('dailyTasks.allDoneBanner')}</span>
        </div>
      )}

      {/* 10 Daily Tasks Grid */}
      {loadingClaims ? (
        <div className="bg-white border border-[#E4E8E5] rounded-2xl p-10 flex items-center justify-center">
          <CircleLoader size="md" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {DAILY_TASKS.map((task) => {
            const claim = claimsByTaskId[task.id];
            const isCompleted = Boolean(claim);
            const isVideoTask = task.taskType === 'video_ad';
            const isVisiting = !isVideoTask && pendingVisit?.taskId === task.id;
            const isClaiming = claimingTaskId === task.id;
            const showManualClaim = isVisiting && manualClaimReadyTaskId === task.id && !isClaiming;

            return (
              <div
                key={task.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                  isCompleted
                    ? 'bg-[#F7F8F6] border-[#E4E8E5]'
                    : isVisiting
                      ? 'bg-[#ECFDF5]/40 border-[#0B5D46]/40'
                      : 'bg-white border-[#E4E8E5]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5C6963]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-tabular font-semibold text-[#111916]">
                        {task.order}
                      </span>
                      {isVideoTask && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B5D46]/10 text-[#0B5D46] text-[11px] font-semibold whitespace-nowrap">
                          <Video className="w-3 h-3 shrink-0" />
                          <span>{t('dailyTasks.videoAdBadge')}</span>
                        </span>
                      )}
                    </div>
                    <span className="font-mono-tabular font-semibold text-[#0B5D46] shrink-0">
                      {isCompleted
                        ? t('dailyTasks.earnedBadge', { xp: claim.xpEarned })
                        : t('dailyTasks.xpRange')}
                    </span>
                  </div>

                  <h2 className="text-sm font-semibold text-[#111916]">{task.title}</h2>
                  <p className="text-xs text-[#5C6963] leading-relaxed">{task.description}</p>
                </div>

                <div className="pt-3 border-t border-[#F1F4F2] flex items-center justify-between gap-3">
                  {isCompleted ? (
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5D46]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{t('dailyTasks.completed')}</span>
                    </div>
                  ) : isClaiming ? (
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B5D46]">
                      <CircleLoader size="xs" />
                      <span>{t('dailyTasks.claiming')}</span>
                    </div>
                  ) : isVideoTask ? (
                    <>
                      <span className="text-xs text-[#5C6963] truncate">
                        {t('dailyTasks.vastSponsorLabel')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenVideoAdTask(task)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                      >
                        <PlayCircle className="w-4 h-4 shrink-0" />
                        <span>{t('dailyTasks.watchVideoAd')}</span>
                      </button>
                    </>
                  ) : isVisiting ? (
                    <div className="w-full flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#0B5D46]">
                        {t('dailyTasks.visitingHint')}
                      </span>
                      {showManualClaim && (
                        <button
                          type="button"
                          onClick={() => void claimTaskXp(task.id)}
                          className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] whitespace-nowrap shrink-0 min-h-[40px]"
                        >
                          {t('dailyTasks.claimXp')}
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <span className="text-xs text-[#5C6963] truncate">
                        affectionatestorage.com
                      </span>
                      <a
                        href={task.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => handleTaskLinkClick(e, task)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                      >
                        <span>{t('dailyTasks.openLink')}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <VastVideoAdModal
        isOpen={Boolean(activeVideoTask)}
        task={activeVideoTask}
        vastTagUrl={activeVideoTask?.vastTagUrl || DAILY_TASK_VAST_TAG_URL}
        getIdToken={getIdToken}
        onCompleted={claimTaskXp}
        onClose={() => setActiveVideoTask(null)}
      />
    </div>
  );
};
