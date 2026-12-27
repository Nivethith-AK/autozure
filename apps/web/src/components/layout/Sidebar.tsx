'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  GitFork,
  Activity,
  KeyRound,
  Settings,
  Layers,
  ChevronRight,
  LogOut,
  Server,
  Zap,
  Blocks,
  ShieldCheck,
  Check,
  Plus,
} from 'lucide-react';
import { authApi, workspaceApi } from '@/lib/api';
import { Workspace } from '@autozure/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const NAV_ITEMS = [
  { label: 'Workflows', href: '/', icon: GitFork, badge: null },
  { label: 'Executions', href: '/executions', icon: Activity, badge: 'Live', badgeVariant: 'info' as const },
  { label: 'Plugins & Connectors', href: '/plugins', icon: Blocks, badge: '93', badgeVariant: 'default' as const },
  { label: 'Credentials Vault', href: '/settings?tab=credentials', icon: KeyRound, badge: 'AES-256', badgeVariant: 'purple' as const },
  { label: 'System & Engine', href: '/settings?tab=system', icon: Settings, badge: null },
];

export function Sidebar() {
  const pathname = usePathname();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('ws-default-001');
  const [isNewWsOpen, setIsNewWsOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [isCreatingWs, setIsCreatingWs] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('autozure_workspace_id') || 'ws-default-001';
      setActiveWorkspaceId(saved);
    }
    workspaceApi.list().then(setWorkspaces).catch(() => {});
  }, []);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];

  const handleSelectWorkspace = (id: string) => {
    localStorage.setItem('autozure_workspace_id', id);
    setActiveWorkspaceId(id);
    window.location.reload();
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setIsCreatingWs(true);
    try {
      const created = await workspaceApi.create({ name: newWsName.trim() });
      localStorage.setItem('autozure_workspace_id', created.id);
      setIsNewWsOpen(false);
      setNewWsName('');
      window.location.reload();
    } catch (err) {
      console.error('Failed to create workspace:', err);
    } finally {
      setIsCreatingWs(false);
    }
  };

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Ignore
    } finally {
      localStorage.removeItem('autozure_token');
      localStorage.removeItem('autozure_refresh_token');
      window.location.href = '/login';
    }
  };

  return (
    <aside className="w-64 border-r border-border bg-zinc-950 flex flex-col justify-between select-none">
      <div>
        {/* Brand Header */}
        <div className="h-14 border-b border-border px-5 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center text-white font-black shadow-sm group-hover:border-white transition-colors">
              <Zap className="h-4 w-4 fill-white text-white" />
            </div>
            <div>
              <span className="text-sm font-extrabold tracking-tight text-zinc-100 group-hover:text-white transition-colors">
                AutoZure
              </span>
              <span className="block text-[10px] text-zinc-400 font-mono">Self-Hosted Enterprise</span>
            </div>
          </Link>

          <Badge variant="secondary" className="text-[10px] font-mono px-2 py-0 border-border bg-zinc-900 text-zinc-300">
            v1.0
          </Badge>
        </div>

        {/* Workspace Selector Bar */}
        <div className="p-3 border-b border-border/60">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="w-full text-left rounded-xl bg-zinc-900/60 border border-border p-2.5 flex items-center justify-between hover:border-zinc-700 cursor-pointer transition-colors group outline-none"
              >
                <div className="overflow-hidden">
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    <span className="block text-[10px] uppercase font-semibold text-zinc-400 tracking-wider">
                      Workspace
                    </span>
                  </div>
                  <span className="block text-xs font-semibold text-zinc-200 group-hover:text-white transition-colors truncate mt-0.5">
                    {activeWorkspace?.name || 'Production Cluster'}
                  </span>
                </div>
                <ChevronRight className="h-4 w-4 text-zinc-500 group-hover:text-zinc-300 transition-colors shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56 bg-zinc-950 border-zinc-800 text-zinc-200">
              <DropdownMenuLabel className="text-[10px] font-mono uppercase text-zinc-500">
                Switch Workspace
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {workspaces.map((ws) => (
                <DropdownMenuItem
                  key={ws.id}
                  onClick={() => handleSelectWorkspace(ws.id)}
                  className="flex items-center justify-between cursor-pointer text-xs text-zinc-200 hover:text-white"
                >
                  <span className="truncate">{ws.name}</span>
                  {ws.id === activeWorkspaceId && <Check className="h-3.5 w-3.5 text-white shrink-0" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setIsNewWsOpen(true)}
                className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-100"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Workspace</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Create Workspace Modal */}
        <Dialog open={isNewWsOpen} onOpenChange={setIsNewWsOpen}>
          <DialogContent className="max-w-sm bg-zinc-950 border-zinc-800 text-zinc-100 rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-zinc-100">Create Workspace</DialogTitle>
              <DialogDescription className="text-xs text-zinc-400">
                Isolate workflows, credentials, and execution logs inside a dedicated cluster.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateWorkspace} className="space-y-4 mt-1">
              <div>
                <label htmlFor="new-workspace-name" className="block text-xs font-medium text-zinc-300 mb-1">
                  Workspace Name
                </label>
                <Input
                  id="new-workspace-name"
                  name="new-workspace-name"
                  required
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder="e.g. Staging Cluster"
                  className="bg-zinc-900 border-zinc-800 text-xs text-zinc-100"
                />
              </div>
              <DialogFooter className="gap-2">
                <Button type="button" variant="secondary" onClick={() => setIsNewWsOpen(false)} className="rounded-xl text-xs">
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreatingWs} className="rounded-xl bg-white text-zinc-950 font-bold text-xs">
                  {isCreatingWs ? 'Creating...' : 'Create'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Navigation Items */}
        <nav className="p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/'
                ? pathname === '/'
                : item.href === '/executions'
                ? pathname.startsWith('/executions')
                : item.href === '/plugins'
                ? pathname.startsWith('/plugins')
                : item.href.startsWith('/settings')
                ? pathname.startsWith('/settings')
                : false;

            return (
              <Link
                key={item.label}
                href={item.href}
                className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs transition-all ${
                  isActive
                    ? 'bg-white text-zinc-950 font-bold border border-white shadow-sm'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-900 font-medium'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </div>

                {item.badge && (
                  <Badge
                    variant={isActive ? 'default' : 'secondary'}
                    className={`text-[9px] font-mono px-1.5 py-0 font-semibold ${
                      isActive ? 'bg-zinc-900 text-zinc-100 border-zinc-800' : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                    }`}
                  >
                    {item.badge}
                  </Badge>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Engine Status & Logout */}
      <div className="p-3 border-t border-border space-y-2">
        {/* Engine status indicator */}
        <div className="px-3 py-2 rounded-xl bg-zinc-900/60 border border-border flex items-center justify-between text-[11px] font-mono">
          <span className="text-zinc-400 flex items-center gap-1.5">
            <Server className="h-3.5 w-3.5 text-zinc-300" />
            Local Node Engine
          </span>
          <span className="flex items-center gap-1.5 text-zinc-200 font-semibold">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            93 Nodes
          </span>
        </div>

        <Button
          variant="ghost"
          onClick={handleLogout}
          className="w-full justify-start gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-zinc-400 hover:text-white hover:bg-zinc-900 h-auto"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </Button>
      </div>
    </aside>
  );
}
