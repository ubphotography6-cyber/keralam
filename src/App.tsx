import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { HomeFeedPage } from './pages/HomeFeedPage';
import { CreatePostPage } from './pages/CreatePostPage';
import { PostDetailPage } from './pages/PostDetailPage';
import { ProfilePage } from './pages/ProfilePage';
import { EditProfilePage } from './pages/EditProfilePage';
import { ChatListPage } from './pages/ChatListPage';
import { PrivateChatRoomPage } from './pages/PrivateChatRoomPage';
import { GroupChatPage } from './pages/GroupChatPage';
import { SavedPostsPage } from './pages/SavedPostsPage';
import { DailyTasksPage } from './pages/DailyTasksPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminPage } from './pages/AdminPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { CompleteProfilePage } from './pages/CompleteProfilePage';
import { ProfileCompletionGate } from './components/ProfileCompletionGate';
import { PWAInstallBanner } from './components/PWAInstallButton';
import { CircleLoader } from './components/CircleLoader';

const AppRoutes: React.FC = () => {
  const { firebaseUser, profile, authReady, profileLoaded } = useAuth();

  if (!authReady || (firebaseUser && firebaseUser.emailVerified && !profileLoaded)) {
    return <CircleLoader fullScreen size="lg" />;
  }

  // Unauthenticated, unverified, or banned users see Google Auth/Ban screen
  if (!firebaseUser || !firebaseUser.emailVerified || !profile) {
    return (
      <Routes>
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomeFeedPage />} />
        <Route path="/complete-profile" element={<CompleteProfilePage />} />
        <Route
          path="/create"
          element={
            <ProfileCompletionGate>
              <CreatePostPage />
            </ProfileCompletionGate>
          }
        />
        <Route
          path="/edit/:postId"
          element={
            <ProfileCompletionGate>
              <CreatePostPage />
            </ProfileCompletionGate>
          }
        />
        <Route path="/post/:postId" element={<PostDetailPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/edit" element={<EditProfilePage />} />
        <Route path="/profile/:uid" element={<ProfilePage />} />
        <Route
          path="/chats"
          element={
            <ProfileCompletionGate>
              <ChatListPage />
            </ProfileCompletionGate>
          }
        />
        <Route
          path="/chats/:chatId"
          element={
            <ProfileCompletionGate>
              <PrivateChatRoomPage />
            </ProfileCompletionGate>
          }
        />
        <Route
          path="/group-chat"
          element={
            <ProfileCompletionGate>
              <GroupChatPage />
            </ProfileCompletionGate>
          }
        />
        <Route path="/saved" element={<SavedPostsPage />} />
        <Route path="/daily-tasks" element={<DailyTasksPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
          <PWAInstallBanner />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
