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

  const sidebarLinkClass = (active: boolean) =>
    `flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-full text-sm transition-all min-h-[44px] whitespace-nowrap ${
      active
        ? 'bg-[#0B5345] text-white font-semibold shadow-sm shadow-[#0B5345]/20'
        : 'text-[#5E6B65] hover:bg-[#EFECE2] hover:text-[#18221E] font-medium'
    }`;

  return (
    <div
      className={`${
        isFullHeightChat ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } w-full max-w-full overflow-x-clip flex flex-col lg:flex-row bg-[#FAF8F2] text-[#18221E]`}
    >
      {/* Desktop Left Sidebar Navigation (lg+ full-screen app shell) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[228px] xl:w-[252px] shrink-0 sticky top-0 h-[100dvh] border-r border-[#E8E3D5] bg-white/90 backdrop-blur-md z-30">
        <div className="px-5 pt-5 pb-4 flex items-center justify-between gap-2 border-b border-[#F0ECE0]">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-[#0B5345] whitespace-nowrap min-w-0"
          >
            <img
              src={branding.logoUrl}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full aspect-square object-cover ring-2 ring-[#D4AF37]/50 bg-[#085541] shrink-0 shadow-sm"
            />
            <span className="truncate">{branding.siteName}</span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <Link to="/" className={sidebarLinkClass(isActive('/'))}>
            <span className="flex items-center gap-3 min-w-0">
              <Home className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.home')}</span>
            </span>
          </Link>

          <Link to="/group-chat" className={sidebarLinkClass(isActive('/group-chat'))}>
            <span className="flex items-center gap-3 min-w-0">
              <Users className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.groupChat')}</span>
            </span>
            {unreadGroupChats > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#C69214] text-white text-[10px] font-bold font-mono-tabular leading-none shrink-0">
                {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
              </span>
            )}
          </Link>

          <Link to="/chats" className={sidebarLinkClass(isActive('/chats'))}>
            <span className="flex items-center gap-3 min-w-0">
              <MessageSquare className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.chats')}</span>
            </span>
            {unreadPrivateChats > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#C69214] text-white text-[10px] font-bold font-mono-tabular leading-none shrink-0">
                {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
              </span>
            )}
          </Link>

          <Link to="/daily-tasks" className={sidebarLinkClass(isActive('/daily-tasks'))}>
            <span className="flex items-center gap-3 min-w-0">
              <ListChecks className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.dailyTasks')}</span>
            </span>
          </Link>

          <Link to="/saved" className={sidebarLinkClass(isActive('/saved'))}>
            <span className="flex items-center gap-3 min-w-0">
              <Bookmark className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.saved')}</span>
            </span>
          </Link>

          <Link to="/profile" className={sidebarLinkClass(isActive('/profile'))}>
            <span className="flex items-center gap-3 min-w-0">
              <User className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.profile')}</span>
            </span>
          </Link>

          <Link to="/settings" className={sidebarLinkClass(isActive('/settings'))}>
            <span className="flex items-center gap-3 min-w-0">
              <Settings className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">{t('nav.settings')}</span>
            </span>
            {unreadNotifications > 0 && (
              <span className="w-2.5 h-2.5 rounded-full bg-[#C69214] shrink-0" />
            )}
          </Link>

          {isAdmin && (
            <Link to="/admin" className={sidebarLinkClass(isActive('/admin'))}>
              <span className="flex items-center gap-3 min-w-0">
                <Shield className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">{t('nav.admin')}</span>
              </span>
            </Link>
          )}
        </nav>

        <div className="p-3.5 border-t border-[#F0ECE0] space-y-2.5">
          <button
            type="button"
            onClick={() => navigate('/create')}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#0B5345] text-white text-sm font-semibold hover:bg-[#083F35] transition-colors whitespace-nowrap min-h-[44px] shadow-sm shadow-[#0B5345]/20"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t('nav.create')}</span>
          </button>
          <div className="flex justify-center">
            <PWAInstallButton compact />
          </div>
        </div>
      </aside>

      {/* Right App Workspace Column (Full-width across mobile, tablet, and desktop) */}
      <div
        className={`flex-1 min-w-0 w-full flex flex-col ${
          isFullHeightChat ? 'min-h-0 h-full overflow-hidden' : 'min-h-[100dvh]'
        }`}
      >
        {/* Mobile & Tablet Sticky Top Navigation (hidden on lg+ except inside chat rooms where chatHeader shows) */}
        <header
          className={`${
            isFullHeightChat && chatHeader ? 'block' : 'lg:hidden'
          } sticky top-0 z-30 shrink-0 pt-safe pl-safe pr-safe bg-[#FAF8F2]/92 backdrop-blur-md border-b border-[#E8E3D5]`}
        >
          <div className="w-full h-14 md:h-[60px] px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4">
            {/* Zone 1: Chat Header Name (in chat) or Brand Wordmark */}
            {isFullHeightChat && chatHeader ? (
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {chatHeader.backTo ? (
                  <button
                    type="button"
                    onClick={() => navigate(chatHeader.backTo!)}
                    aria-label="Back"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#18221E] hover:bg-[#EFECE2] transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                ) : (
                  <img
                    src={branding.logoUrl}
                    alt={branding.siteName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full aspect-square object-cover border-2 border-[#D4AF37]/50 bg-[#085541] shrink-0"
                  />
                )}
                {chatHeader.to ? (
                  <Link to={chatHeader.to} className="min-w-0">
                    <p className="text-sm font-bold text-[#18221E] truncate leading-tight">
                      {chatHeader.title}
                    </p>
                    {chatHeader.subtitle && (
                      <p className="text-[11px] font-medium text-[#117A65] truncate leading-tight">
                        {chatHeader.subtitle}
                      </p>
                    )}
                  </Link>
                ) : (
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#18221E] truncate leading-tight">
                      {chatHeader.title}
                    </p>
                    {chatHeader.subtitle && (
                      <p className="text-[11px] font-medium text-[#5E6B65] truncate leading-tight">
                        {chatHeader.subtitle}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <Link
                to="/"
                className="flex items-center gap-2 text-lg sm:text-xl font-extrabold tracking-tight text-[#0B5345] whitespace-nowrap shrink-0 min-w-0"
              >
                <img
                  src={branding.logoUrl}
                  alt={branding.siteName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full aspect-square object-cover ring-2 ring-[#D4AF37]/45 bg-[#085541] shrink-0 shadow-sm"
                />
                <span className="truncate max-w-[140px] sm:max-w-none">{branding.siteName}</span>
              </Link>
            )}

            {/* Zone 2: Tablet Single-Line Navigation Links (md to lg) */}
            {!isFullHeightChat && (
              <nav className="hidden md:flex lg:hidden items-center gap-1 text-xs font-medium text-[#5E6B65] overflow-x-auto no-scrollbar">
                <Link
                  to="/"
                  className={`px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all hover:text-[#0B5345] min-h-[36px] inline-flex items-center ${
                    isActive('/')
                      ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                      : 'hover:bg-[#EFECE2]/70'
                  }`}
                >
                  {t('nav.home')}
                </Link>
                <Link
                  to="/group-chat"
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all hover:text-[#0B5345] min-h-[36px] ${
                    isActive('/group-chat')
                      ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                      : 'hover:bg-[#EFECE2]/70'
                  }`}
                >
                  <span>{t('nav.groupChat')}</span>
                  {unreadGroupChats > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[#C69214] text-white text-[9px] font-bold font-mono-tabular leading-none">
                      {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
                    </span>
                  )}
                </Link>
                <Link
                  to="/chats"
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all hover:text-[#0B5345] min-h-[36px] ${
                    isActive('/chats')
                      ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                      : 'hover:bg-[#EFECE2]/70'
                  }`}
                >
                  <span>{t('nav.chats')}</span>
                  {unreadPrivateChats > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[#C69214] text-white text-[9px] font-bold font-mono-tabular leading-none">
                      {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
                    </span>
                  )}
                </Link>
                <Link
                  to="/daily-tasks"
                  className={`px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all hover:text-[#0B5345] min-h-[36px] inline-flex items-center ${
                    isActive('/daily-tasks')
                      ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                      : 'hover:bg-[#EFECE2]/70'
                  }`}
                >
                  {t('nav.dailyTasks')}
                </Link>
                <Link
                  to="/profile"
                  className={`px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all hover:text-[#0B5345] min-h-[36px] inline-flex items-center ${
                    isActive('/profile')
                      ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                      : 'hover:bg-[#EFECE2]/70'
                  }`}
                >
                  {t('nav.profile')}
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className={`px-3 py-1.5 rounded-full whitespace-nowrap shrink-0 transition-all hover:text-[#0B5345] min-h-[36px] inline-flex items-center ${
                      isActive('/admin')
                        ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                        : 'hover:bg-[#EFECE2]/70'
                    }`}
                  >
                    {t('nav.admin')}
                  </Link>
                )}
              </nav>
            )}

            {/* Zone 3: Quick Actions */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <div className="hidden md:block lg:hidden">
                <PWAInstallButton compact />
              </div>

              {!isFullHeightChat && (
                <button
                  type="button"
                  onClick={() => navigate('/create')}
                  aria-label={t('nav.create')}
                  className="md:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-[#18221E] hover:bg-[#EFECE2] transition-colors"
                >
                  <Plus className="w-5 h-5" />
                </button>
              )}

              {isFullHeightChat && (
                <Link
                  to="/"
                  aria-label={t('nav.home')}
                  className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#5E6B65] hover:bg-[#EFECE2] hover:text-[#18221E] transition-colors"
                >
                  <Home className="w-5 h-5" />
                </Link>
              )}

              <Link
                to="/settings"
                aria-label={t('nav.settings')}
                className="relative min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-[#5E6B65] hover:bg-[#EFECE2] hover:text-[#18221E] transition-colors"
              >
                <Settings className="w-5 h-5" />
                {unreadNotifications > 0 && (
                  <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#C69214] ring-2 ring-[#FAF8F2]" />
                )}
              </Link>

              <button
                type="button"
                onClick={() => navigate('/create')}
                className="hidden md:inline-flex lg:hidden items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#0B5345] text-white text-xs font-semibold hover:bg-[#083F35] transition-colors whitespace-nowrap shrink-0 min-h-[38px] shadow-sm shadow-[#0B5345]/20"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('nav.create')}</span>
              </button>

              {isFullHeightChat && (
                <div ref={groupMenuRef} className="lg:hidden relative">
                  <button
                    type="button"
                    onClick={() => setGroupMenuOpen((prev) => !prev)}
                    aria-label="Menu"
                    aria-expanded={groupMenuOpen}
                    className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#18221E] hover:bg-[#EFECE2] transition-colors"
                  >
                    {groupMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                    {(unreadPrivateChats > 0 || unreadGroupChats > 0) && !groupMenuOpen && (
                      <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#C69214] ring-2 ring-[#FAF8F2]" />
                    )}
                  </button>

                  {groupMenuOpen && (
                    <div className="absolute right-0 top-12 w-56 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E8E3D5] shadow-xl py-1.5 z-50">
                      <Link
                        to="/chats"
                        onClick={() => setGroupMenuOpen(false)}
                        className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                          isActive('/chats')
                            ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                            : 'text-[#18221E] hover:bg-[#FAF8F2]'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>{t('nav.chats')}</span>
                        </span>
                        {unreadPrivateChats > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#C69214] text-white text-[10px] font-bold font-mono-tabular flex items-center justify-center">
                            {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
                          </span>
                        )}
                      </Link>

                      <Link
                        to="/group-chat"
                        onClick={() => setGroupMenuOpen(false)}
                        className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                          isActive('/group-chat')
                            ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                            : 'text-[#18221E] hover:bg-[#FAF8F2]'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Users className="w-4 h-4 shrink-0" />
                          <span>{t('nav.groupChat')}</span>
                        </span>
                        {unreadGroupChats > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#C69214] text-white text-[10px] font-bold font-mono-tabular flex items-center justify-center">
                            {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
                          </span>
                        )}
                      </Link>

                      <Link
                        to="/daily-tasks"
                        onClick={() => setGroupMenuOpen(false)}
                        className={`flex items-center gap-3 px-4 py-2.5 text-sm min-h-[44px] transition-colors ${
                          isActive('/daily-tasks')
                            ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                            : 'text-[#18221E] hover:bg-[#FAF8F2]'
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
                            ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                            : 'text-[#18221E] hover:bg-[#FAF8F2]'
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
                            ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                            : 'text-[#18221E] hover:bg-[#FAF8F2]'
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
                              ? 'bg-[#0B5345]/10 text-[#0B5345] font-semibold'
                              : 'text-[#18221E] hover:bg-[#FAF8F2]'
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
          <div className="shrink-0 bg-gradient-to-r from-[#0B5345] via-[#117A65] to-[#0B5345] text-white border-b border-[#D4AF37]/30 px-safe">
            <div className="w-full px-3 sm:px-5 lg:px-6 py-2 flex items-center gap-2 text-xs md:text-sm">
              <Megaphone className="w-4 h-4 shrink-0 text-[#F2B632]" />
              <div className="truncate">
                <span className="font-semibold text-[#F2B632]">{announcements[0].title}: </span>
                <span>{announcements[0].message}</span>
              </div>
            </div>
          </div>
        )}

        {/* Fluid Edge-to-Edge Main Content Container */}
        <main
          className={
            isFullHeightChat
              ? 'flex-1 min-h-0 min-w-0 w-full flex flex-col p-0 md:p-3 lg:p-4 overflow-hidden'
              : 'flex-1 min-w-0 w-full px-3 sm:px-4 lg:px-6 pl-safe pr-safe py-2.5 sm:py-4 lg:py-5 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-8'
          }
        >
          {children}
        </main>
      </div>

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
                ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))]'
                : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]'
            } z-40 w-[52px] h-[52px] rounded-full bg-[#0B5345] text-white flex items-center justify-center shadow-lg shadow-[#0B5345]/30 ring-2 ring-[#D4AF37]/35 active:scale-95 transition-all`}
          >
            <Plus className="w-6 h-6" />
          </button>
        )}

      {/* Mobile Bottom Tab Bar (Thumb Zone) - Hidden inside Chat Rooms */}
      {!isFullHeightChat && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E8E3D5] pb-safe pl-safe pr-safe">
          <div className="grid grid-cols-5 h-16 items-center px-0.5 sm:px-1">
            <Link
              to="/"
              className={`flex flex-col items-center justify-center min-h-[44px] min-w-0 px-0.5 transition-colors ${
                isActive('/') ? 'text-[#0B5345] font-semibold' : 'text-[#5E6B65]'
              }`}
            >
              <Home className={`w-5 h-5 shrink-0 ${isActive('/') ? 'stroke-[2.25]' : ''}`} />
              <span className="text-[10px] font-medium mt-0.5 truncate max-w-full">{t('nav.home')}</span>
            </Link>

            <Link
              to="/group-chat"
              className={`flex flex-col items-center justify-center min-h-[44px] min-w-0 px-0.5 transition-colors ${
                isActive('/group-chat') ? 'text-[#0B5345] font-semibold' : 'text-[#5E6B65]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Users className={`w-5 h-5 shrink-0 ${isActive('/group-chat') ? 'stroke-[2.25]' : ''}`} />
                {unreadGroupChats > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C69214] text-white text-[9px] font-bold font-mono-tabular leading-none flex items-center justify-center">
                    {unreadGroupChats > 99 ? '99+' : unreadGroupChats}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-medium mt-0.5 truncate max-w-full">{t('nav.groupChat')}</span>
            </Link>

            <Link
              to="/chats"
              className={`flex flex-col items-center justify-center min-h-[44px] min-w-0 px-0.5 transition-colors ${
                isActive('/chats') ? 'text-[#0B5345] font-semibold' : 'text-[#5E6B65]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <MessageSquare className={`w-5 h-5 shrink-0 ${isActive('/chats') ? 'stroke-[2.25]' : ''}`} />
                {unreadPrivateChats > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C69214] text-white text-[9px] font-bold font-mono-tabular leading-none flex items-center justify-center">
                    {unreadPrivateChats > 99 ? '99+' : unreadPrivateChats}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-medium mt-0.5 truncate max-w-full">{t('nav.chats')}</span>
            </Link>

            <Link
              to="/daily-tasks"
              className={`flex flex-col items-center justify-center min-h-[44px] min-w-0 px-0.5 transition-colors ${
                isActive('/daily-tasks') ? 'text-[#0B5345] font-semibold' : 'text-[#5E6B65]'
              }`}
            >
              <ListChecks className={`w-5 h-5 shrink-0 ${isActive('/daily-tasks') ? 'stroke-[2.25]' : ''}`} />
              <span className="text-[10px] font-medium mt-0.5 truncate max-w-full">{t('nav.dailyTasks')}</span>
            </Link>

            <Link
              to={isAdmin && location.pathname.startsWith('/profile') ? '/admin' : '/profile'}
              className={`flex flex-col items-center justify-center min-h-[44px] min-w-0 px-0.5 transition-colors ${
                isActive('/profile') || isActive('/admin') ? 'text-[#0B5345] font-semibold' : 'text-[#5E6B65]'
              }`}
            >
              {isAdmin && location.pathname.startsWith('/profile') ? (
                <Shield className="w-5 h-5 shrink-0 stroke-[2.25]" />
              ) : (
                <User className={`w-5 h-5 shrink-0 ${isActive('/profile') ? 'stroke-[2.25]' : ''}`} />
              )}
              <span className="text-[10px] font-medium mt-0.5 truncate max-w-full">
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
