import React, { useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { X, Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { CircleLoader } from './CircleLoader';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import type { ReportReason, ReportTargetType } from '../types';

interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  targetOwnerId?: string;
}

const REASONS: ReportReason[] = ['spam', 'sexual_content', 'scam_illegal', 'harassment', 'other'];

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  onClose,
  targetType,
  targetId,
  targetOwnerId,
}) => {
  const { t } = useTranslation();
  const { firebaseUser } = useAuth();
  const [reason, setReason] = useState<ReportReason>('spam');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSubmitting(true);
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: firebaseUser.uid,
        targetType,
        targetId,
        targetKey: `${targetType}_${targetId}`,
        targetOwnerId: targetOwnerId || '',
        reason,
        note: note.trim().slice(0, 500),
        status: 'open',
        createdAt: serverTimestamp(),
      });
      setDone(true);
      setTimeout(() => {
        setDone(false);
        setNote('');
        onClose();
      }, 1300);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'reports');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm p-0 md:p-4">
      <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-white border border-[#E4E8E5] p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#E4E8E5]">
          <div className="flex items-center gap-2 text-[#111916] font-semibold">
            <Flag className="w-4 h-4 text-[#B91C1C]" />
            <span>{t('report.title')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#F7F8F6]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="py-8 text-center text-sm font-medium text-[#0B5D46]">
            {t('report.submitted')}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label className="block text-sm font-medium text-[#111916] mb-2">
                {t('report.reasonLabel')}
              </label>
              <div className="space-y-2">
                {REASONS.map((r) => (
                  <label
                    key={r}
                    className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      reason === r
                        ? 'border-[#0B5D46] bg-[#0B5D46]/5'
                        : 'border-[#E4E8E5] hover:bg-[#F7F8F6]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="reportReason"
                      value={r}
                      checked={reason === r}
                      onChange={() => setReason(r)}
                      className="accent-[#0B5D46]"
                    />
                    <span className="text-sm text-[#111916]">{t(`report.reasons.${r}`)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#111916] mb-1.5">
                {t('report.noteLabel')} ({t('common.optional')})
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('report.notePlaceholder')}
                className="w-full rounded-xl border border-[#D4DCD7] px-3.5 py-2.5 text-sm text-[#111916] focus:outline-none focus:border-[#0B5D46]"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl border border-[#D4DCD7] text-sm font-medium text-[#5C6963] hover:bg-[#F7F8F6] min-h-[44px]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-medium hover:bg-[#991B1B] disabled:opacity-50 min-h-[44px] flex items-center justify-center"
              >
                {submitting ? <CircleLoader size="sm" tone="light" /> : t('common.submit')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
