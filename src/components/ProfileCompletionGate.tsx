import React from 'react';
import { useAuth } from '../context/AuthContext';
import { CompleteProfileForm, isProfileComplete } from './CompleteProfileForm';

interface ProfileCompletionGateProps {
  children: React.ReactNode;
}

export const ProfileCompletionGate: React.FC<ProfileCompletionGateProps> = ({ children }) => {
  const { profile } = useAuth();

  if (!isProfileComplete(profile)) {
    return (
      <div className="w-full py-2 pb-10 overflow-y-auto">
        <CompleteProfileForm />
      </div>
    );
  }

  return <>{children}</>;
};
