import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CompleteProfileForm } from '../components/CompleteProfileForm';

export const CompleteProfilePage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="py-2">
      <CompleteProfileForm onCompleted={() => navigate('/', { replace: true })} />
    </div>
  );
};
