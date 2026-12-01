import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { visibleNavGroups } from "../navigation";
import Breadcrumbs from "./Breadcrumbs";
import GlobalSearch from "./GlobalSearch";
import GlobalStatusBar from "./GlobalStatusBar";
import HelpDialog, { HelpButton } from "./HelpDialog";
import NotificationBell from "./NotificationBell";
import PreferencesMenu from "./PreferencesMenu";
import ScopeSelector from "./ScopeSelector";

export default function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const mainRef = useRef<HTMLElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const isClientPortal = user?.role === "client_user";
  const homePath = isClientPortal ? "/telemetry" : "/fleet";
  const groups = visibleNavGroups(user?.role);
  const closeNav = useCallback(() => setNavOpen(false), []);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 });
    window.scrollTo({ top: 0, left: 0 });
  }, [pathname]);

  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    if (!isDesktop && !navOpen) sidebar.setAttribute("inert", "");
    else sidebar.removeAttribute("inert");
  }, [isDesktop, navOpen]);

  useFocusTrap(!isDesktop && navOpen, sidebarRef, {
    initialFocusRef: closeButtonRef,
    returnFocusRef: menuButtonRef,
    onEscape: closeNav,
  });

  return (
    <div className="min-h-screen flex flex-col lg:h-screen lg:flex-row lg:overflow-hidden bg-base-950">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded focus:bg-amber-400 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#070B14]"
      >
        Skip to content
      </a>

      {/* Mobile Top Bar */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-base-900 border-b border-base-700 shrink-0 sticky top-0 z-20">
        <Link
          to={homePath}
          className="flex items-center gap-3"
          aria-label="Go to dashboard"
        >
          <div className="font-display font-semibold text-base leading-tight text-ink-100">
            Fleet <span className="text-brand">Management System</span>
          </div>
        </Link>
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setNavOpen((open) => !open)}
          className="p-2 text-ink-300 hover:text-ink-100 hover:bg-base-800 rounded-md transition-colors"
          aria-label={navOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={navOpen}
          aria-controls="primary-navigation"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            {navOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
      </header>

      {/* Mobile Drawer Backdrop */}
      {navOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={closeNav}
        />
      )}

      {/* Navigation Sidebar Drawer */}
      <aside
        id="primary-navigation"
        ref={sidebarRef}
        tabIndex={-1}
        role={isDesktop ? undefined : "dialog"}
        aria-modal={isDesktop ? undefined : true}
        aria-label="Primary navigation"
        aria-hidden={!isDesktop && !navOpen ? true : undefined}
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-base-700 bg-base-900 flex flex-col transform transition-transform duration-200 ease-in-out lg:static lg:h-full lg:translate-x-0 ${
          navOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="px-5 py-5 border-b border-base-700 flex items-center justify-between">
          <Link
            to={homePath}
            onClick={closeNav}
            className="block transition-opacity hover:opacity-90"
            aria-label="Go to dashboard"
          >
            <div className="font-display font-semibold text-lg leading-tight text-ink-100">Fleet</div>
            <div className="font-display font-semibold text-lg leading-tight text-brand">Management System</div>
            <div className="text-[11px] uppercase tracking-widest text-ink-500 mt-1">Intelligence Platform</div>
          </Link>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeNav}
            className="lg:hidden text-ink-400 hover:text-ink-100 p-1"
            aria-label="Close navigation menu"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <nav aria-label="Sections" className="flex-1 min-h-0 overflow-y-auto py-3">
          {groups.map((group) => (
            <div key={group.title} className="mb-4">
              <div className="px-5 mb-1 text-[11px] uppercase tracking-widest text-ink-500 font-medium">{group.title}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={closeNav}
                  className={({ isActive }) =>
                    `flex items-center px-5 py-2 text-sm border-l-2 transition-colors ${
                      isActive
                        ? "border-brand text-ink-100 bg-base-800"
                        : "border-transparent text-ink-300 hover:bg-base-800 hover:text-ink-100"
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="px-5 py-4 border-t border-base-700">
          <div className="text-sm text-ink-100">{user?.fullName}</div>
          <div className="text-xs text-ink-500 mb-3 capitalize">{user?.role?.replace(/_/g, " ")}</div>
          <button
            className="btn-ghost text-xs w-full justify-start px-0"
            onClick={() => {
              closeNav();
              logout();
              navigate("/login");
            }}
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main ref={mainRef} className="flex-1 min-w-0 overflow-y-auto">
        <div className="sticky top-0 z-20 border-b border-base-700 bg-base-950/95 backdrop-blur">
          <div className="max-w-[1400px] mx-auto px-4 lg:px-8 py-3 flex items-center gap-3">
            <Breadcrumbs role={user?.role} />
            <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-none">
              <GlobalSearch />
              <NotificationBell />
              <ScopeSelector />
              <HelpButton />
              <PreferencesMenu />
            </div>
          </div>
          <div className="border-t border-base-700/60">
            <div className="max-w-[1400px] mx-auto px-4 lg:px-8">
              <GlobalStatusBar />
            </div>
          </div>
        </div>
        <div id="main-content" tabIndex={-1} className="max-w-[1400px] mx-auto p-4 outline-none lg:p-8">
          <Outlet />
        </div>
      </main>
      <HelpDialog />
    </div>
  );
}
