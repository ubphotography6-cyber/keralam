import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Lock,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DailyTaskItem } from '../constants/dailyTasks';
import { CircleLoader } from './CircleLoader';
import {
  fireVastTrackingUrls,
  resolveVastAd,
  type ResolvedVastAd,
} from '../utils/vastParser';

interface VastVideoAdModalProps {
  isOpen: boolean;
  task: DailyTaskItem | null;
  vastTagUrl: string;
  getIdToken: () => Promise<string | null>;
  onCompleted: (taskId: string) => Promise<void>;
  onClose: () => void;
}

type ModalStatus = 'loading' | 'playing' | 'completing' | 'error';

export const VastVideoAdModal: React.FC<VastVideoAdModalProps> = ({
  isOpen,
  task,
  vastTagUrl,
  getIdToken,
  onCompleted,
  onClose,
}) => {
  const { t } = useTranslation();

  const [status, setStatus] = useState<ModalStatus>('loading');
  const [ad, setAd] = useState<ResolvedVastAd | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [muted, setMuted] = useState<boolean>(false);
  const [needsTapToPlay, setNeedsTapToPlay] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [attemptCount, setAttemptCount] = useState<number>(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const firedEventsRef = useRef<Set<string>>(new Set());
  const maxWatchedRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);

  const canCloseSafely = status === 'error' || status === 'loading';

  const fireOnce = useCallback((eventKey: string, urls: string[]) => {
    if (firedEventsRef.current.has(eventKey)) return;
    firedEventsRef.current.add(eventKey);
    fireVastTrackingUrls(urls);
  }, []);

  // Load and parse VAST XML whenever modal opens or user clicks Retry
  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;

    setStatus('loading');
    setAd(null);
    setErrorMessage('');
    setMuted(false);
    setNeedsTapToPlay(false);
    setCurrentTime(0);
    setDuration(0);
    firedEventsRef.current = new Set();
    maxWatchedRef.current = 0;
    completedRef.current = false;

    resolveVastAd(vastTagUrl, getIdToken).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setStatus('error');
        setErrorMessage(
          res.reason === 'no_fill'
            ? t('dailyTasks.vastNoFillError')
            : res.reason === 'cors_or_network'
              ? t('dailyTasks.vastNetworkError')
              : res.reason === 'unsupported_media'
                ? t('dailyTasks.vastUnsupportedError')
                : res.message || t('dailyTasks.vastGenericError')
        );
        return;
      }

      setAd(res.ad);
      setDuration(res.ad.durationSeconds || 0);
      setStatus('playing');
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, task, vastTagUrl, getIdToken, attemptCount, t]);

  // Lock Escape key while ad is actively playing so user cannot dismiss prematurely
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && canCloseSafely) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, canCloseSafely, onClose]);

  // Attempt playback once <video> mounts with resolved mediaUrl
  useEffect(() => {
    if (status !== 'playing' || !ad || !videoRef.current) return;
    const video = videoRef.current;
    let cancelled = false;

    const tryStart = async () => {
      try {
        video.muted = false;
        await video.play();
        if (!cancelled) {
          setMuted(false);
          setNeedsTapToPlay(false);
        }
      } catch {
        // Fallback: retry muted autoplay if browser blocked unmuted playback
        try {
          video.muted = true;
          await video.play();
          if (!cancelled) {
            setMuted(true);
            setNeedsTapToPlay(false);
          }
        } catch {
          if (!cancelled) {
            setNeedsTapToPlay(true);
          }
        }
      }
    };

    void tryStart();
    return () => {
      cancelled = true;
    };
  }, [status, ad]);

  if (!isOpen || !task) return null;

  const effectiveDuration =
    duration > 0 ? duration : ad?.durationSeconds && ad.durationSeconds > 0 ? ad.durationSeconds : 0;
  const remainingSeconds =
    effectiveDuration > 0 ? Math.max(0, Math.ceil(effectiveDuration - currentTime)) : null;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100)) : 0;

  const handleToggleMute = () => {
    const video = videoRef.current;
    if (!video || !ad) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setMuted(nextMuted);
    fireVastTrackingUrls(nextMuted ? ad.tracking.mute : ad.tracking.unmute);
  };

  const handleManualPlayTap = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      await video.play();
      setNeedsTapToPlay(false);
    } catch {
      try {
        video.muted = true;
        setMuted(true);
        await video.play();
        setNeedsTapToPlay(false);
      } catch {
        setStatus('error');
        setErrorMessage(t('dailyTasks.vastPlaybackError'));
      }
    }
  };

  const handleVideoLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setDuration(video.duration);
    }
  };

  const handleVideoPlay = () => {
    if (!ad) return;
    fireOnce('impression', ad.impressions);
    fireOnce('creativeView', ad.tracking.creativeView);
    fireOnce('start', ad.tracking.start);
  };

  const handleVideoTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !ad) return;

    // Prevent skipping ahead via keyboard or browser controls
    if (video.currentTime > maxWatchedRef.current + 1.5) {
      video.currentTime = maxWatchedRef.current;
      return;
    }
    if (video.currentTime > maxWatchedRef.current) {
      maxWatchedRef.current = video.currentTime;
    }

    setCurrentTime(video.currentTime);
    const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : ad.durationSeconds;
    if (total > 0) {
      const ratio = video.currentTime / total;
      if (ratio >= 0.25) fireOnce('firstQuartile', ad.tracking.firstQuartile);
      if (ratio >= 0.5) fireOnce('midpoint', ad.tracking.midpoint);
      if (ratio >= 0.75) fireOnce('thirdQuartile', ad.tracking.thirdQuartile);
    }
  };

  const handleVideoSeeking = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.currentTime > maxWatchedRef.current + 1) {
      video.currentTime = maxWatchedRef.current;
    }
  };

  const handleVideoEnded = async () => {
    if (completedRef.current || !task) return;
    completedRef.current = true;
    setStatus('completing');
    if (ad) {
      fireOnce('complete', ad.tracking.complete);
    }
    await onCompleted(task.id);
    onClose();
  };

  const handleVideoError = () => {
    if (ad?.errorUrls?.length) {
      fireOnce('error', ad.errorUrls);
    }
    setStatus('error');
    setErrorMessage(t('dailyTasks.vastPlaybackError'));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={() => {
        if (canCloseSafely) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vast-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-white border border-[#E4E8E5] overflow-hidden shadow-2xl"
      >
        {/* Modal Header */}
        <div className="px-4 py-3.5 border-b border-[#F1F4F2] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-mono-tabular font-semibold text-[#0B5D46]">
              {task.order} · {t('dailyTasks.videoAdBadge')}
            </p>
            <h3 id="vast-modal-title" className="text-sm font-bold text-[#111916] truncate">
              {task.title}
            </h3>
          </div>

          {canCloseSafely ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-[#E4E8E5] text-[#5C6963] hover:text-[#111916] hover:bg-[#F7F8F6] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F7F8F6] border border-[#E4E8E5] text-xs font-mono-tabular font-semibold text-[#111916] shrink-0">
              <Lock className="w-3.5 h-3.5 text-[#0B5D46]" />
              <span>
                {remainingSeconds !== null
                  ? t('dailyTasks.vastRemainingSeconds', { seconds: remainingSeconds })
                  : t('dailyTasks.vastWatchFullNotice')}
              </span>
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-4 space-y-3.5">
          {status === 'loading' && (
            <div className="aspect-video w-full rounded-xl bg-[#111916] text-white flex flex-col items-center justify-center gap-3 p-6 text-center">
              <CircleLoader size="md" tone="light" />
              <p className="text-xs font-medium text-white/85">{t('dailyTasks.vastLoading')}</p>
            </div>
          )}

          {(status === 'playing' || status === 'completing') && ad && (
            <div className="space-y-3">
              <div className="relative aspect-video w-full rounded-xl bg-black overflow-hidden">
                <video
                  ref={videoRef}
                  src={ad.mediaUrl}
                  playsInline
                  muted={muted}
                  controls={false}
                  disablePictureInPicture
                  controlsList="nodownload noplaybackrate nofullscreen"
                  onLoadedMetadata={handleVideoLoadedMetadata}
                  onPlay={handleVideoPlay}
                  onTimeUpdate={handleVideoTimeUpdate}
                  onSeeking={handleVideoSeeking}
                  onEnded={() => void handleVideoEnded()}
                  onError={handleVideoError}
                  className="w-full h-full object-contain"
                />

                {needsTapToPlay && status === 'playing' && (
                  <button
                    type="button"
                    onClick={() => void handleManualPlayTap()}
                    className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 text-white"
                  >
                    <span className="w-12 h-12 rounded-full bg-[#0B5D46] flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                    <span className="text-xs font-semibold">{t('dailyTasks.vastTapToPlay')}</span>
                  </button>
                )}

                {status === 'completing' && (
                  <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center gap-2 text-white">
                    <CircleLoader size="md" tone="light" />
                    <span className="text-xs font-semibold">{t('dailyTasks.claiming')}</span>
                  </div>
                )}
              </div>

              {/* Non-skippable progress bar + mute + optional ClickThrough */}
              <div className="space-y-2">
                <div className="w-full h-1.5 rounded-full bg-[#F1F4F2] overflow-hidden">
                  <div
                    className="h-full bg-[#0B5D46] transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 text-xs text-[#5C6963]">
                  <span>{t('dailyTasks.vastNoSkipHint')}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {ad.clickThrough && (
                      <a
                        href={ad.clickThrough}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => fireVastTrackingUrls(ad.clickTracking)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E8E5] text-xs font-medium text-[#111916] hover:bg-[#F7F8F6] min-h-[34px]"
                      >
                        <span>{t('dailyTasks.vastVisitSponsor')}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#E4E8E5] text-[#111916] hover:bg-[#F7F8F6]"
                    >
                      {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="rounded-xl bg-[#F7F8F6] border border-[#E4E8E5] p-6 text-center space-y-4">
              <div className="w-11 h-11 rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#111916]">
                  {t('dailyTasks.vastUnavailableTitle')}
                </p>
                <p className="text-xs text-[#5C6963] leading-relaxed max-w-sm mx-auto">
                  {errorMessage}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setAttemptCount((c) => c + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-semibold hover:bg-[#094B38] min-h-[40px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('dailyTasks.vastRetry')}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-[#D4DCD7] bg-white text-xs font-semibold text-[#111916] hover:bg-[#F7F8F6] min-h-[40px]"
                >
                  {t('common.close')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
