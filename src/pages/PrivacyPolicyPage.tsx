import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export const PrivacyPolicyPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="max-w-3xl mx-auto py-4 px-4 space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E4E8E5] bg-white"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold text-[#111916]">{t('nav.privacy')}</h1>
      </div>

      <div className="bg-white border border-[#E4E8E5] rounded-2xl p-6 space-y-6 text-sm text-[#36423D] leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-base font-bold text-[#0B5D46]">
            Privacy Policy &amp; Community Terms
          </h2>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong>Weekly Chat Auto-Deletion (7 Days):</strong> To protect member privacy, all private 1-to-1 chat messages and all community group chat messages are automatically deleted every 7 days.
            </li>
            <li>
              <strong>30-Day Post Retention:</strong> Community posts older than 30 days—along with their comments, likes, and hosted images—are automatically removed daily.
            </li>
            <li>
              <strong>6-Month Inactive Account Removal:</strong> Member profiles and private details that remain inactive for more than 6 months are automatically deleted.
            </li>
            <li>
              <strong>Automated Safety &amp; Flagged Review:</strong> Sexual content, illegal deals, drugs, alcohol sales, and scams are strictly prohibited. Automated filters block or remove violations and create a safety alert for admins on flagged chat messages only. Admins cannot browse unflagged private chats.
            </li>
            <li>
              <strong>Strike &amp; Suspension Policy:</strong> Severe violations result in an immediate ban; repeated violations automatically suspend the account once the strike threshold is reached.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
