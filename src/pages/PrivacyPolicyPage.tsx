import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export const PrivacyPolicyPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="w-full max-w-4xl mx-auto min-w-0 py-2 sm:py-4 space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[#E8E3D5] bg-white text-[#18221E] hover:bg-[#EFECE2] transition-colors shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="fluid-page-title font-extrabold tracking-tight text-[#18221E]">{t('nav.privacy')}</h1>
      </div>

      <div className="bg-white border border-[#E8E3D5] rounded-3xl p-6 shadow-[0_2px_12px_rgba(11,83,69,0.04)] space-y-6 text-sm text-[#394640] leading-relaxed">
        <section className="space-y-2">
          <h2 className="text-base font-bold text-[#0B5345]">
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
