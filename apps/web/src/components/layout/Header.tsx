'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Moon, Sun, Search, User, ShieldCheck, LogOut, Settings, GitFork, ArrowRight } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { workflowApi } from '@/lib/api';
import { Workflow } from '@autozure/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const QUICK_ROUTES = [
  { label: 'Automation Workflows Dashboard', href: '/', tag: 'Page' },
  { label: 'Executions & Telemetry Logs', href: '/executions', tag: 'Page' },
  { label: 'Plugins & 93 Connectors Hub', href: '/plugins', tag: 'Page' },
  { label: 'AES-256 Credentials Vault', href: '/settings?tab=credentials', tag: 'Settings' },
  { label: 'System & Engine Diagnostics', href: '/settings?tab=system', tag: 'Settings' },
];

export function Header() {
  const router = useRouter();
  const [isDark, setIsDark] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsSearchOpen(true);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  const loadWorkflowsForSearch = () => {
    if (workflows.length === 0) {
      workflowApi.list().then(setWorkflows).catch(() => {});
    }
  };

  const toggleTheme = () => {
    setIsDark(!isDark);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark');
    }
  };

  const matchingWorkflows = workflows.filter((w) =>
    w.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (w.description || '').toLowerCase().includes(searchQuery.toLowerCase())
  ).slice(0, 5);

  const matchingRoutes = QUICK_ROUTES.filter((r) =>
    r.label.toLowerCase().includes(searchQuery.toLowerCase())
  ).slice(0, 3);

  return (
    <header className="h-14 border-b border-border bg-zinc-950/90 backdrop-blur-md px-6 flex items-center justify-between select-none z-20">
      {/* Quick Command Search */}
      <div className="flex items-center gap-3">
        <div ref={searchBoxRef} className="relative w-72 sm:w-80">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500 pointer-events-none" />
          <Input
            ref={inputRef}
            type="text"
            id="global-search"
            name="global-search"
            value={searchQuery}
            onFocus={() => {
              loadWorkflowsForSearch();
              setIsSearchOpen(true);
            }}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setIsSearchOpen(false);
                inputRef.current?.blur();
              } else if (e.key === 'Enter') {
                if (matchingWorkflows[0]) {
                  router.push(`/editor/${matchingWorkflows[0].id}`);
                  setIsSearchOpen(false);
                } else if (matchingRoutes[0]) {
                  router.push(matchingRoutes[0].href);
                  setIsSearchOpen(false);
                }
              }
            }}
            placeholder="Search workflows, pages... (Ctrl+K)"
            className="pl-9 pr-14 h-9 bg-zinc-900 border-zinc-800 text-xs rounded-xl focus-visible:ring-white"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-2 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400 border border-zinc-700">
            ⌘K
          </kbd>

          {isSearchOpen && (
            <div className="absolute left-0 right-0 top-11 z-50 rounded-xl border border-zinc-800 bg-zinc-950/98 backdrop-blur-xl shadow-2xl p-1.5 space-y-1">
              {matchingWorkflows.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[10px] font-mono uppercase text-zinc-500">Workflows</div>
                  {matchingWorkflows.map((wf) => (
                    <button
                      key={wf.id}
                      type="button"
                      onClick={() => {
                        router.push(`/editor/${wf.id}`);
                        setIsSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors text-left"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <GitFork className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                        <span className="truncate font-medium">{wf.name}</span>
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500 uppercase">{wf.status}</span>
                    </button>
                  ))}
                </div>
              )}

              {matchingRoutes.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[10px] font-mono uppercase text-zinc-500">Navigation</div>
                  {matchingRoutes.map((route) => (
                    <button
                      key={route.href}
                      type="button"
                      onClick={() => {
                        router.push(route.href);
                        setIsSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors text-left"
                    >
                      <span className="truncate">{route.label}</span>
                      <ArrowRight className="h-3 w-3 text-zinc-500" />
                    </button>
                  ))}
                </div>
              )}

              {matchingWorkflows.length === 0 && matchingRoutes.length === 0 && (
                <div className="px-3 py-4 text-center text-xs text-zinc-500">
                  No results matching &ldquo;{searchQuery}&rdquo;
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-3">
        {/* Dark / Light Toggle */}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggleTheme}
          className="rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900"
          title="Toggle theme"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        <div className="h-4 w-px bg-zinc-800" />

        {/* User Info with shadcn DropdownMenu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-zinc-900 transition-colors outline-none focus-visible:ring-1 focus-visible:ring-white">
              <div className="h-7 w-7 rounded-lg bg-zinc-850 border border-zinc-700 flex items-center justify-center text-xs font-bold text-white shadow-sm">
                A
              </div>
              <div className="text-left hidden sm:block">
                <span className="block text-xs font-semibold text-zinc-200">admin@autozure.local</span>
                <span className="block text-[10px] text-zinc-400 font-mono">Production Cluster</span>
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 bg-zinc-950 border-zinc-800 text-zinc-200">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-xs font-bold leading-none text-white">Administrator</p>
                <p className="text-[11px] leading-none text-zinc-400 font-mono">admin@autozure.local</p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings" className="flex items-center gap-2 cursor-pointer text-zinc-300 hover:text-white">
                <Settings className="h-4 w-4 text-zinc-400" />
                <span>Account & Vault</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/settings?tab=system" className="flex items-center gap-2 cursor-pointer text-zinc-300 hover:text-white">
                <ShieldCheck className="h-4 w-4 text-zinc-400" />
                <span>Cluster Security</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                localStorage.removeItem('autozure_token');
                localStorage.removeItem('autozure_refresh_token');
                window.location.href = '/login';
              }}
              className="text-zinc-300 hover:text-white focus:text-white flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Log out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
