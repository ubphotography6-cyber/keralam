import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  Home,
  ListChecks,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { isProfileComplete } from './CompleteProfileForm';
import { OfflineIndicator, PWAInstallButton, usePWAInstallBannerVisible } from './PWAInstallButton';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation();
  const {
    profile,
    isAdmin,
    announcements,
    branding,
    unreadNotifications,
    unreadPrivateChats,
    unreadGroupChats,
    chatHeader,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const groupMenuRef = useRef<HTMLDivElement | null>(null);
  const installBannerVisible = usePWAInstallBannerVisible();

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);
  const isFullHeightChat =
    isProfileComplete(profile) &&
    (location.pathname === '/group-chat' || /^\/chats\/.+/.test(location.pathname));

  useEffect(() => {
    setGroupMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!groupMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (groupMenuRef.current && !groupMenuRef.current.contains(e.target as Node)) {
        setGroupMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGroupMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [groupMenuOpen]);

  return (
    <div
      className={`${
        isFullHeightChat ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } w-full max-w-full overflow-x-clip flex flex-col bg-[#F7F8F6] text-[#111916]`}
    >
      {/* Desktop & Mobile Top Navigation */}
      <header className="sticky top-0 z-30 pt-safe bg-white/95 backdrop-blur-md border-b border-[#E4E8E5]">
        <div className="max-w-6xl mx-auto h-14 md:h-16 px-3 sm:px-4 md:px-6 flex items-center justify-between gap-2 sm:gap-4 md:gap-8">
          {/* Zone 1: Chat Header Name (in chat) or Brand Wordmark */}
          {isFullHeightChat && chatHeader ? (
            <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial">
              {chatHeader.backTo ? (
                <button
                  type="button"
                  onClick={() => navigate(chatHeader.backTo!)}
                  aria-label="Back"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[#111916] hover:bg-[#F7F8F6] shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              ) : (
                <img
                  src={branding.logoUrl}
                  alt={branding.siteName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-[#E4E8E5] bg-white shrink-0"
                />
              )}
              {chatHeader.to ? (
                <Link to={chatHeader.to} className="min-w-0">
                  <p className="text-sm font-bold text-[#111916] truncate leading-tight">
                    {chatHeader.title}
                  </p>
                  {chatHeader.subtitle && (
                    <p className="text-[11px] text-[#5C6963] truncate leading-tight">
                      {chatHeader.subtitle}
                    </p>
                  )}
                </Link>
              ) : (
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111916] truncate leading-tight">
                    {chatHeader.title}
                  </p>
                  {chatHeader.subtitle && (
                    <p className="text-[11px] text-[#5C6963] truncate leading-tight">
                      {chatHeader.subtitle}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/"
              className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0B5D46] whitespace-nowrap shrink-0 min-w-0"
            >
              <img
                src={branding.logoUrl}
                alt={branding.siteName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 md:w-9 md:h-9 rounded-full object-cover border border-[#E4E8E5] bg-white shrink-0"
              />
              <span className="truncate">{branding.siteName}</span>
            </Link>
          )}

          {/* Zone 2: Desktop Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5C6963]">
            <Link
              to="/"
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0B5D46] ${
                isActive('/') ? 'text-[#0B5D46] font-semibold' : ''
              }`}
            >
              {t('nav.home')}
            </Link>
            <Link
              to="/chats"
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-[#0B5D46] ${
                isActive('/chats') ? 'text-[#0B5D46] font-semibold' : ''
              }`}
            >
              <span>{t('nav.chats')}</span>
              {unreadPrivateChats > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-bold font-mono-tabular leading-none">
                  {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
                </span>
              )}
            </Link>
            <Link
              to="/group-chat"
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-[#0B5D46] ${
                isActive('/group-chat') ? 'text-[#0B5D46] font-semibold' : ''
              }`}
            >
              <span>{t('nav.groupChat')}</span>
              {unreadGroupChats > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-bold font-mono-tabular leading-none">
                  {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
                </span>
              )}
            </Link>
            <Link
              to="/daily-tasks"
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0B5D46] ${
                isActive('/daily-tasks') ? 'text-[#0B5D46] font-semibold' : ''
              }`}
            >
              {t('nav.dailyTasks')}
            </Link>
            <Link
              to="/profile"
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0B5D46] ${
                isActive('/profile') ? 'text-[#0B5D46] font-semibold' : ''
              }`}
            >
              {t('nav.profile')}
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0B5D46] ${
                  isActive('/admin') ? 'text-[#0B5D46] font-semibold' : ''
                }`}
              >
                {t('nav.admin')}
              </Link>
            )}
          </nav>

          {/* Zone 3: Install + Chat Home + Settings + Primary Action */}
          <div className="flex items-center gap-1.5 md:gap-2.5 shrink-0">
            <div className="hidden md:block">
              <PWAInstallButton compact />
            </div>

            {isFullHeightChat && (
              <Link
                to="/"
                aria-label={t('nav.home')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916]"
              >
                <Home className="w-5 h-5" />
              </Link>
            )}

            <Link
              to="/settings"
              aria-label={t('nav.settings')}
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5C6963] hover:bg-[#F7F8F6] hover:text-[#111916]"
            >
              <Settings className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#B91C1C]" />
              )}
            </Link>

            <button
              type="button"
              onClick={() => navigate('/create')}
              className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D46] text-white text-xs font-medium hover:bg-[#094B38] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>{t('nav.create')}</span>
            </button>

            {isFullHeightChat && (
              <div ref={groupMenuRef} className="md:hidden relative">
                <button
                  type="button"
                  onClick={() => setGroupMenuOpen((prev) => !prev)}
                  aria-label="Menu"
                  aria-expanded={groupMenuOpen}
                  className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#111916] hover:bg-[#F7F8F6]"
                >
                  {groupMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                  {(unreadPrivateChats > 0 || unreadGroupChats > 0) && !groupMenuOpen && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#B91C1C]" />
                  )}
                </button>

                {groupMenuOpen && (
                  <div className="absolute right-0 top-12 w-56 rounded-2xl bg-white border border-[#E4E8E5] shadow-xl py-1.5 z-50">
                    <Link
                      to="/chats"
                      onClick={() => setGroupMenuOpen(false)}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                        isActive('/chats')
                          ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                          : 'text-[#111916] hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <MessageSquare className="w-4 h-4 shrink-0" />
                        <span>{t('nav.chats')}</span>
                      </span>
                      {unreadPrivateChats > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-bold font-mono-tabular flex items-center justify-center">
                          {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
                        </span>
                      )}
                    </Link>

                    <Link
                      to="/group-chat"
                      onClick={() => setGroupMenuOpen(false)}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                        isActive('/group-chat')
                          ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                          : 'text-[#111916] hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Users className="w-4 h-4 shrink-0" />
                        <span>{t('nav.groupChat')}</span>
                      </span>
                      {unreadGroupChats > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-bold font-mono-tabular flex items-center justify-center">
                          {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
                        </span>
                      )}
                    </Link>

                    <Link
                      to="/daily-tasks"
                      onClick={() => setGroupMenuOpen(false)}
                      className={`flex items-center gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                        isActive('/daily-tasks')
                          ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                          : 'text-[#111916] hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <ListChecks className="w-4 h-4 shrink-0" />
                      <span>{t('dailyTasks.title')}</span>
                    </Link>

                    <Link
                      to="/saved"
                      onClick={() => setGroupMenuOpen(false)}
                      className={`flex items-center gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                        isActive('/saved')
                          ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                          : 'text-[#111916] hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <Bookmark className="w-4 h-4 shrink-0" />
                      <span>{t('nav.saved')}</span>
                    </Link>

                    <Link
                      to="/profile"
                      onClick={() => setGroupMenuOpen(false)}
                      className={`flex items-center gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                        isActive('/profile')
                          ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                          : 'text-[#111916] hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <User className="w-4 h-4 shrink-0" />
                      <span>{t('nav.profile')}</span>
                    </Link>

                    {isAdmin && (
                      <Link
                        to="/admin"
                        onClick={() => setGroupMenuOpen(false)}
                        className={`flex items-center gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                          isActive('/admin')
                            ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                            : 'text-[#111916] hover:bg-[#F7F8F6]'
                        }`}
                      >
                        <Shield className="w-4 h-4 shrink-0" />
                        <span>{t('nav.admin')}</span>
                      </Link>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Active Admin Announcements */}
      {announcements.length > 0 && (
        <div className="bg-[#0B5D46] text-white">
          <div className="max-w-6xl mx-auto px-4 md:px-6 py-2.5 flex items-center gap-2.5 text-xs md:text-sm">
            <Megaphone className="w-4 h-4 shrink-0 text-[#F6C86E]" />
            <div className="truncate">
              <span className="font-semibold">{announcements[0].title}: </span>
              <span>{announcements[0].message}</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main
        className={
          isFullHeightChat
            ? 'flex-1 min-h-0 min-w-0 w-full max-w-6xl mx-auto flex flex-col p-0 md:px-6 md:py-4'
            : 'flex-1 min-w-0 w-full max-w-6xl mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-5 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-10'
        }
      >
        {children}
      </main>

      {/* Mobile Floating "+" Create Post Button (Home & Profile only) */}
      {profile &&
        (location.pathname === '/' ||
          location.pathname === '/profile' ||
          location.pathname === `/profile/${profile.uid}`) && (
          <button
            type="button"
            onClick={() => navigate('/create')}
            aria-label={t('nav.create')}
            className={`md:hidden fixed right-4 ${
              installBannerVisible
                ? 'bottom-[calc(9rem+env(safe-area-inset-bottom,0px))]'
                : 'bottom-[calc(5rem+env(safe-area-inset-bottom,0px))]'
            } z-40 w-14 h-14 rounded-2xl bg-[#0B5D46] text-white flex items-center justify-center shadow-lg shadow-[#0B5D46]/25 active:scale-95 transition-all`}
          >
            <Plus className="w-6 h-6" />
          </button>
        )}

      {/* Mobile Bottom Tab Bar (Thumb Zone) - Hidden inside Chat Rooms */}
      {!isFullHeightChat && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E4E8E5] pb-safe">
          <div className="grid grid-cols-5 h-16 items-center px-1">
            <Link
              to="/"
              className={`flex flex-col items-center justify-center min-h-[44px] ${
                isActive('/') ? 'text-[#0B5D46]' : 'text-[#5C6963]'
              }`}
            >
              <Home className="w-5 h-5" />
              <span className="text-[10px] font-medium mt-1 truncate max-w-[60px]">{t('nav.home')}</span>
            </Link>

            <Link
              to="/chats"
              className={`flex flex-col items-center justify-center min-h-[44px] ${
                isActive('/chats') ? 'text-[#0B5D46]' : 'text-[#5C6963]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <MessageSquare className="w-5 h-5" />
                {unreadPrivateChats > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#B91C1C] text-white text-[9px] font-bold font-mono-tabular leading-none flex items-center justify-center">
                    {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-medium mt-1 truncate max-w-[60px]">{t('nav.chats')}</span>
            </Link>

            <Link
              to="/group-chat"
              className={`flex flex-col items-center justify-center min-h-[44px] ${
                isActive('/group-chat') ? 'text-[#0B5D46]' : 'text-[#5C6963]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Users className="w-5 h-5" />
                {unreadGroupChats > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#B91C1C] text-white text-[9px] font-bold font-mono-tabular leading-none flex items-center justify-center">
                    {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-medium mt-1 truncate max-w-[60px]">{t('nav.groupChat')}</span>
            </Link>

            <Link
              to="/daily-tasks"
              className={`flex flex-col items-center justify-center min-h-[44px] ${
                isActive('/daily-tasks') ? 'text-[#0B5D46]' : 'text-[#5C6963]'
              }`}
            >
              <ListChecks className="w-5 h-5" />
              <span className="text-[10px] font-medium mt-1 truncate max-w-[60px]">{t('nav.dailyTasks')}</span>
            </Link>

            <Link
              to={isAdmin && location.pathname.startsWith('/profile') ? '/admin' : '/profile'}
              className={`flex flex-col items-center justify-center min-h-[44px] ${
                isActive('/profile') || isActive('/admin') ? 'text-[#0B5D46]' : 'text-[#5C6963]'
              }`}
            >
              {isAdmin && location.pathname.startsWith('/profile') ? (
                <Shield className="w-5 h-5" />
              ) : (
                <User className="w-5 h-5" />
              )}
              <span className="text-[10px] font-medium mt-1 truncate max-w-[60px]">
                {isAdmin && location.pathname.startsWith('/profile') ? t('nav.admin') : t('nav.profile')}
              </span>
            </Link>
          </div>
        </nav>
      )}

      <OfflineIndicator />
    </div>
  );
};
