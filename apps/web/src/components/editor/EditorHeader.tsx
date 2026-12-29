'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Play,
  Save,
  Plus,
  Loader2,
  Check,
  Globe,
  Copy,
  Layers,
  ExternalLink,
  Edit2,
  Download,
  Upload,
  ChevronRight,
  Clock,
  Trash2,
  History,
  Send,
  PlusCircle,
  Braces,
} from 'lucide-react';
import { useWorkflowStore } from '@/store/workflowStore';
import { workflowApi, triggerApi } from '@/lib/api';
import { WorkflowTrigger } from '@autozure/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

interface EditorHeaderProps {
  onToggleLibrary: () => void;
  isLibraryOpen: boolean;
}

export function EditorHeader({ onToggleLibrary, isLibraryOpen }: EditorHeaderProps) {
  const workflow = useWorkflowStore((s) => s.workflow);
  const isDirty = useWorkflowStore((s) => s.isDirty);
  const isSaving = useWorkflowStore((s) => s.isSaving);
  const isExecuting = useWorkflowStore((s) => s.isExecuting);
  const getGraph = useWorkflowStore((s) => s.getGraph);
  const setIsSaving = useWorkflowStore((s) => s.setIsSaving);
  const setIsDirty = useWorkflowStore((s) => s.setIsDirty);
  const setIsExecuting = useWorkflowStore((s) => s.setIsExecuting);
  const setActiveExecution = useWorkflowStore((s) => s.setActiveExecution);
  const addExecutionLog = useWorkflowStore((s) => s.addExecutionLog);
  const setWorkflow = useWorkflowStore((s) => s.setWorkflow);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(workflow?.name || 'Untitled Pipeline');
  const [isWebhookModalOpen, setIsWebhookModalOpen] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [triggers, setTriggers] = useState<WorkflowTrigger[]>([]);
  const [isLoadingTriggers, setIsLoadingTriggers] = useState(false);
  const [cronInput, setCronInput] = useState('*/15 * * * *');
  const [cronTimezone, setCronTimezone] = useState('UTC');
  const [triggerModalTab, setTriggerModalTab] = useState<'webhook' | 'schedule'>('webhook');
  const [webhookTestStatus, setWebhookTestStatus] = useState<string | null>(null);

  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<any[]>([]);
  const [isLoadingVersions, setIsLoadingVersions] = useState(false);

  const [isRunPayloadOpen, setIsRunPayloadOpen] = useState(false);
  const [customPayloadJson, setCustomPayloadJson] = useState('{\n  "source": "manual-test",\n  "tier": "enterprise"\n}');
  const [customPayloadError, setCustomPayloadError] = useState<string | null>(null);

  const activeWebhookTrigger = triggers.find((t) => t.type === 'webhook' && t.active) || triggers.find((t) => t.type === 'webhook');
  const scheduleTriggers = triggers.filter((t) => t.type === 'schedule');
  const webhookPath = activeWebhookTrigger?.webhookPath || workflow?.id || 'demo';
  const webhookUrl = `http://localhost:3001/webhooks/${webhookPath}`;

  useEffect(() => {
    if (isWebhookModalOpen && workflow?.id) {
      setIsLoadingTriggers(true);
      setWebhookTestStatus(null);
      triggerApi.list(workflow.id)
        .then(setTriggers)
        .catch(() => {})
        .finally(() => setIsLoadingTriggers(false));
    }
  }, [isWebhookModalOpen, workflow?.id]);

  useEffect(() => {
    if (isHistoryOpen && workflow?.id) {
      setIsLoadingVersions(true);
      workflowApi.getVersions(workflow.id)
        .then(setVersions)
        .catch(() => {})
        .finally(() => setIsLoadingVersions(false));
    }
  }, [isHistoryOpen, workflow?.id]);

  const handleCreateWebhookTrigger = async () => {
    if (!workflow) return;
    try {
      const created = await triggerApi.createWebhook(workflow.id, { method: 'POST', response: 'immediate' });
      setTriggers((prev) => [created, ...prev]);
    } catch (err) {
      console.error('Failed to create webhook trigger:', err);
    }
  };

  const handleCreateScheduleTrigger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workflow || !cronInput.trim()) return;
    try {
      const created = await triggerApi.createSchedule(workflow.id, {
        cron: cronInput.trim(),
        timezone: cronTimezone.trim() || 'UTC',
      });
      setTriggers((prev) => [created, ...prev]);
      setWebhookTestStatus(`Registered cron "${cronInput.trim()}"`);
    } catch (err: any) {
      setWebhookTestStatus(err.response?.data?.message || 'Invalid cron expression');
    }
  };

  const handleDeleteTrigger = async (triggerId: string) => {
    try {
      await triggerApi.delete(triggerId);
      setTriggers((prev) => prev.filter((t) => t.id !== triggerId));
    } catch (err) {
      console.error('Failed to delete trigger:', err);
    }
  };

  const handleTestWebhookCall = async () => {
    if (!workflow) return;
    setWebhookTestStatus('Sending test POST request...');
    try {
      // Ensure workflow is active first so webhook executes cleanly
      if (workflow.status !== 'active') {
        const updated = await workflowApi.update(workflow.id, { status: 'active' });
        setWorkflow({ ...workflow, status: updated.status, active: updated.active });
      }
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'webhook.test', timestamp: new Date().toISOString(), source: 'AutoZure UI' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setWebhookTestStatus(`Error ${res.status}: ${json.message || 'Failed'}`);
        return;
      }
      setWebhookTestStatus(`Accepted (Run: ${String(json.executionId || '').slice(0, 10)})`);
      if (json.executionId) {
        setActiveExecution({
          id: json.executionId,
          workflowId: workflow.id,
          workspaceId: workflow.workspaceId,
          status: 'running',
          triggerType: 'webhook',
          startedAt: new Date(),
        });
      }
    } catch (err: any) {
      setWebhookTestStatus(`Network error: ${err.message}`);
    }
  };

  const handleRestoreVersion = (ver: any) => {
    if (!workflow || !ver?.graph) return;
    setWorkflow({ ...workflow, graph: ver.graph });
    setIsDirty(true);
    setIsHistoryOpen(false);
  };

  // Keyboard shortcut Ctrl+S (Save) & Ctrl+Enter (Run)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleExecute();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [workflow, isDirty, isExecuting]);

  const handleTitleSubmit = async () => {
    setIsEditingTitle(false);
    if (!workflow || !titleValue.trim()) return;
    try {
      const updated = await workflowApi.update(workflow.id, { name: titleValue.trim() });
      setWorkflow({ ...workflow, name: updated.name });
    } catch (err) {
      console.error('Failed to update title:', err);
    }
  };

  const handleToggleStatus = async () => {
    if (!workflow) return;
    const nextStatus = workflow.status === 'active' ? 'draft' : 'active';
    try {
      const updated = await workflowApi.update(workflow.id, { status: nextStatus });
      setWorkflow({ ...workflow, status: updated.status, active: updated.active });
    } catch (err) {
      console.error('Failed to toggle status:', err);
    }
  };

  const handleSave = async () => {
    if (!workflow) return;
    setIsSaving(true);
    try {
      const graph = getGraph();
      await workflowApi.update(workflow.id, {
        name: workflow.name,
        graph,
      });
      setIsDirty(false);
    } catch (err) {
      console.error('Failed to save workflow:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecute = async (customData?: Record<string, unknown>) => {
    if (!workflow || isExecuting) return;
    setIsExecuting(true);
    try {
      if (isDirty) {
        await handleSave();
      }

      addExecutionLog({
        id: `log-${Date.now()}`,
        executionId: '',
        level: 'info',
        message: '⚡ Dispatching workflow execution to AutoZure engine...',
        timestamp: new Date(),
      });

      const res = await workflowApi.execute(workflow.id, customData);
      setActiveExecution({
        id: res.executionId,
        workflowId: workflow.id,
        workspaceId: workflow.workspaceId,
        status: 'running',
        triggerType: 'manual',
        startedAt: new Date(),
      });

      addExecutionLog({
        id: `log-${Date.now()}`,
        executionId: res.executionId,
        level: 'info',
        message: `Execution queued (ID: ${res.executionId.slice(0, 8)})`,
        timestamp: new Date(),
      });
    } catch (err: any) {
      addExecutionLog({
        id: `log-${Date.now()}`,
        executionId: '',
        level: 'error',
        message: err.response?.data?.message || err.message || 'Execution failed',
        timestamp: new Date(),
      });
      setIsExecuting(false);
    }
  };

  const handleRunWithCustomPayload = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomPayloadError(null);
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(customPayloadJson);
    } catch {
      setCustomPayloadError('Please enter valid JSON before running.');
      return;
    }
    setIsRunPayloadOpen(false);
    await handleExecute(parsed);
  };

  const handleExportJson = () => {
    if (!workflow) return;
    const fullData = {
      name: workflow.name,
      description: workflow.description,
      graph: getGraph(),
      exportedAt: new Date().toISOString(),
      version: '1.0.0',
    };
    const blob = new Blob([JSON.stringify(fullData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-workflow.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !workflow) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (parsed.graph && parsed.graph.nodes) {
          setWorkflow({
            ...workflow,
            name: parsed.name || workflow.name,
            graph: parsed.graph,
          });
          setIsDirty(true);
        }
      } catch (err) {
        alert('Invalid workflow JSON file format');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const sampleCurl = `curl -X POST ${webhookUrl} \\
  -H "Content-Type: application/json" \\
  -d '{"message": "Hello from external webhook!", "priority": "high"}'`;

  return (
    <>
      <header className="h-14 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur-md px-4 flex items-center justify-between z-30 select-none">
        {/* Left: Breadcrumbs & Workflow Title */}
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild className="text-zinc-400 hover:text-white rounded-xl">
            <Link href="/" className="flex items-center gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline font-medium">Workflows</span>
            </Link>
          </Button>

          <ChevronRight className="h-3.5 w-3.5 text-zinc-600 hidden sm:inline" />

          {/* Editable Title */}
          <div className="flex items-center gap-2">
            {isEditingTitle ? (
              <Input
                type="text"
                id="workflow-title-input"
                name="workflow-title-input"
                autoFocus
                value={titleValue}
                onChange={(e) => setTitleValue(e.target.value)}
                onBlur={handleTitleSubmit}
                onKeyDown={(e) => e.key === 'Enter' && handleTitleSubmit()}
                className="h-8 w-56 bg-zinc-900 border-zinc-700 text-xs font-semibold ring-1 ring-white/60 rounded-xl"
              />
            ) : (
              <div
                onClick={() => {
                  setTitleValue(workflow?.name || 'Untitled Pipeline');
                  setIsEditingTitle(true);
                }}
                className="group flex items-center gap-2 cursor-pointer rounded-xl px-2 py-1 hover:bg-zinc-900 transition-colors"
              >
                <h1 className="text-sm font-bold text-zinc-100 tracking-tight">
                  {workflow?.name || 'Untitled Pipeline'}
                </h1>
                <Edit2 className="h-3 w-3 text-zinc-500 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
            )}

            {/* Active / Draft Pill Switch with shadcn Badge */}
            {workflow && (
              <button
                onClick={handleToggleStatus}
                title="Toggle Active / Draft"
                className="focus:outline-none"
              >
                <Badge
                  variant={workflow.status === 'active' ? 'default' : 'secondary'}
                  className="cursor-pointer gap-1.5 uppercase font-mono text-[10px] py-0 px-2.5"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      workflow.status === 'active' ? 'bg-zinc-950 animate-pulse' : 'bg-zinc-500'
                    }`}
                  />
                  <span>{workflow.status}</span>
                </Badge>
              </button>
            )}

            {isDirty ? (
              <Badge variant="warning" className="font-mono text-[10px] py-0 px-2">
                ● Unsaved
              </Badge>
            ) : (
              <span className="text-[10px] text-zinc-400 font-mono hidden md:inline">
                Saved (Ctrl+S)
              </span>
            )}
          </div>
        </div>

        {/* Right Action Controls */}
        <div className="flex items-center gap-2">
          {/* Webhook / Triggers Modal Trigger */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsWebhookModalOpen(true)}
            className="rounded-xl text-zinc-300 hover:text-white border-zinc-800 gap-1.5 bg-zinc-900"
            title="Inbound Webhook URLs & Cron Schedules"
          >
            <Globe className="h-3.5 w-3.5 text-zinc-300" />
            <span className="hidden md:inline">Webhook</span>
          </Button>

          {/* Version History Modal Trigger */}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setIsHistoryOpen(true)}
            className="rounded-xl text-zinc-400 hover:text-white"
            title="Workflow Version History"
          >
            <History className="h-3.5 w-3.5" />
          </Button>

          {/* Export / Import Menu */}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={handleExportJson}
            className="rounded-xl text-zinc-400 hover:text-white"
            title="Export Workflow JSON"
          >
            <Download className="h-3.5 w-3.5" />
          </Button>

          <label
            htmlFor="import-workflow-json"
            className="inline-flex items-center justify-center rounded-xl h-7 w-7 text-xs text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Import Workflow JSON"
          >
            <Upload className="h-3.5 w-3.5" />
            <input id="import-workflow-json" name="import-workflow-json" type="file" accept=".json" onChange={handleImportJson} className="hidden" />
          </label>

          {/* Toggle Node Library */}
          <Button
            variant={isLibraryOpen ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleLibrary}
            className={`rounded-xl gap-1.5 transition-all ${
              isLibraryOpen
                ? 'bg-zinc-800 text-white border-zinc-700 shadow-sm'
                : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:text-white'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Node</span>
          </Button>

          {/* Save button */}
          <Button
            variant="outline"
            size="sm"
            onClick={handleSave}
            disabled={isSaving || !isDirty}
            className={`rounded-xl gap-1.5 transition-all ${
              isDirty
                ? 'bg-zinc-900 text-white border-zinc-700 shadow-sm hover:bg-zinc-800'
                : 'text-zinc-600 border-zinc-800/40 opacity-50 cursor-not-allowed'
            }`}
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Save</span>
          </Button>

          {/* Run with Custom Payload CTA */}
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => {
              setCustomPayloadError(null);
              setIsRunPayloadOpen(true);
            }}
            disabled={isExecuting}
            className="rounded-xl border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white"
            title="Run Workflow with Custom Trigger JSON"
            aria-label="Run with Custom JSON"
          >
            <Braces className="h-3.5 w-3.5" />
          </Button>

          {/* Execute / Run Workflow CTA */}
          <Button
            onClick={() => handleExecute()}
            disabled={isExecuting}
            className="rounded-xl font-bold gap-2 bg-white hover:bg-zinc-200 text-zinc-950 border border-white shadow-md active:bg-zinc-300"
          >
            {isExecuting ? (
              <Loader2 className="h-4 w-4 animate-spin text-zinc-950" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>Run Workflow</span>
            <kbd className="hidden sm:inline-block text-[10px] bg-zinc-200 px-1 rounded font-mono text-zinc-800">⌘↵</kbd>
          </Button>
        </div>
      </header>

      {/* Webhook & Schedule Triggers Dialog with shadcn Dialog */}
      <Dialog open={isWebhookModalOpen} onOpenChange={setIsWebhookModalOpen}>
        <DialogContent className="max-w-xl bg-zinc-950 border-zinc-800 text-zinc-100 rounded-2xl">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-200">
                <Globe className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-sm font-bold text-zinc-100">Inbound Webhook & Schedule Triggers</DialogTitle>
                <DialogDescription className="text-xs text-zinc-400">
                  Invoke this workflow over HTTP POST or run automatically on a cron schedule
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Tab Switcher */}
          <div className="flex gap-1.5 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
            <button
              type="button"
              onClick={() => setTriggerModalTab('webhook')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                triggerModalTab === 'webhook' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Webhook Endpoint
            </button>
            <button
              type="button"
              onClick={() => setTriggerModalTab('schedule')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                triggerModalTab === 'schedule' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Cron Schedules ({scheduleTriggers.length})
            </button>
          </div>

          {triggerModalTab === 'webhook' ? (
            <div className="mt-1 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="webhook-endpoint-url" className="text-[11px] font-semibold text-zinc-300 uppercase tracking-wider font-mono">
                    HTTP POST Endpoint URL
                  </label>
                  {!activeWebhookTrigger && (
                    <button
                      type="button"
                      onClick={handleCreateWebhookTrigger}
                      className="text-[10px] font-mono text-zinc-300 hover:text-white flex items-center gap-1 underline"
                    >
                      <PlusCircle className="h-3 w-3" /> Generate Unique Path & Secret
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    id="webhook-endpoint-url"
                    name="webhook-endpoint-url"
                    readOnly
                    value={webhookUrl}
                    className="font-mono text-zinc-100 text-xs bg-zinc-900 border-zinc-800"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(webhookUrl);
                      setCopiedWebhook(true);
                      setTimeout(() => setCopiedWebhook(false), 2000);
                    }}
                    className="bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-700 gap-1.5 shrink-0"
                  >
                    {copiedWebhook ? <Check className="h-3.5 w-3.5 text-white" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedWebhook ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>

              {activeWebhookTrigger?.webhookSecret && (
                <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-400 font-mono text-[10px] uppercase">Signing Secret:</span>
                  <code className="font-mono text-[11px] text-zinc-200 truncate">{activeWebhookTrigger.webhookSecret}</code>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-zinc-300 uppercase tracking-wider mb-1 font-mono">
                  Quick curl Test Command
                </label>
                <div className="relative">
                  <pre className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-zinc-200 overflow-x-auto leading-relaxed">
                    {sampleCurl}
                  </pre>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      navigator.clipboard.writeText(sampleCurl);
                      setCopiedCurl(true);
                      setTimeout(() => setCopiedCurl(false), 2000);
                    }}
                    className="absolute top-2 right-2 text-zinc-400 hover:text-white"
                    title="Copy curl"
                  >
                    {copiedCurl ? <Check className="h-3.5 w-3.5 text-white" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] font-mono text-zinc-400 truncate">
                  {webhookTestStatus || (workflow?.status !== 'active' ? 'Note: Testing auto-activates workflow' : 'Workflow active and listening')}
                </span>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleTestWebhookCall}
                  className="rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-bold text-xs gap-1.5 shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send Test Request
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-1 space-y-4">
              <form onSubmit={handleCreateScheduleTrigger} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label htmlFor="cron-expression-input" className="block text-[10px] font-mono uppercase text-zinc-400 mb-1">
                      Cron Expression
                    </label>
                    <Input
                      id="cron-expression-input"
                      name="cron-expression-input"
                      value={cronInput}
                      onChange={(e) => setCronInput(e.target.value)}
                      placeholder="*/15 * * * *"
                      className="h-8 bg-zinc-950 border-zinc-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="cron-timezone-input" className="block text-[10px] font-mono uppercase text-zinc-400 mb-1">
                      Timezone
                    </label>
                    <Input
                      id="cron-timezone-input"
                      name="cron-timezone-input"
                      value={cronTimezone}
                      onChange={(e) => setCronTimezone(e.target.value)}
                      placeholder="UTC"
                      className="h-8 bg-zinc-950 border-zinc-800 text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1.5 flex-wrap">
                    {['* * * * *', '*/5 * * * *', '0 * * * *', '0 9 * * 1'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCronInput(preset)}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-mono text-zinc-300"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <Button type="submit" size="sm" className="rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-bold text-xs">
                    Add Schedule
                  </Button>
                </div>
                {webhookTestStatus && <p className="text-[11px] font-mono text-zinc-300">{webhookTestStatus}</p>}
              </form>

              <div className="space-y-2 max-h-48 overflow-y-auto">
                {isLoadingTriggers ? (
                  <p className="text-xs text-zinc-500 text-center py-4">Loading schedules...</p>
                ) : scheduleTriggers.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-4 border border-dashed border-zinc-800 rounded-xl">
                    No cron schedules registered for this workflow.
                  </p>
                ) : (
                  scheduleTriggers.map((trig) => (
                    <div key={trig.id} className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
                      <div className="flex items-center gap-2 font-mono">
                        <Clock className="h-3.5 w-3.5 text-zinc-400" />
                        <span className="text-zinc-100 font-semibold">{String(trig.config?.cron || '')}</span>
                        <span className="text-zinc-500 text-[10px]">({String(trig.config?.timezone || 'UTC')})</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDeleteTrigger(trig.id)}
                        className="text-zinc-400 hover:text-white"
                        title="Delete schedule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          <DialogFooter className="mt-4">
            <Button
              variant="secondary"
              onClick={() => setIsWebhookModalOpen(false)}
              className="text-xs font-semibold rounded-xl"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Workflow Version History Dialog */}
      <Dialog open={isHistoryOpen} onOpenChange={setIsHistoryOpen}>
        <DialogContent className="max-w-lg bg-zinc-950 border-zinc-800 text-zinc-100 rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-zinc-100 flex items-center gap-2">
              <History className="h-4 w-4" />
              Version Snapshots
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-400">
              Every graph save creates a version snapshot you can restore onto the canvas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 max-h-72 overflow-y-auto mt-1">
            {isLoadingVersions ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
              </div>
            ) : versions.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-8 border border-dashed border-zinc-800 rounded-xl">
                No saved version snapshots yet. Save changes (Ctrl+S) to record a snapshot.
              </p>
            ) : (
              versions.map((ver) => (
                <div key={ver.id} className="flex items-center justify-between p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
                  <div>
                    <div className="font-mono font-bold text-zinc-100">Version v{ver.version}</div>
                    <div className="text-[11px] text-zinc-400 font-mono">
                      {(ver.graph?.nodes || []).length} nodes • {ver.createdAt ? new Date(ver.createdAt).toLocaleString() : 'Saved snapshot'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRestoreVersion(ver)}
                    className="rounded-xl text-xs bg-zinc-950 border-zinc-700 hover:bg-white hover:text-zinc-950"
                  >
                    Restore
                  </Button>
                </div>
              ))
            )}
          </div>

          <DialogFooter className="mt-3">
            <Button variant="secondary" onClick={() => setIsHistoryOpen(false)} className="text-xs rounded-xl">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Run With Custom Trigger JSON Dialog */}
      <Dialog open={isRunPayloadOpen} onOpenChange={setIsRunPayloadOpen}>
        <DialogContent className="max-w-md bg-zinc-950 border-zinc-800 text-zinc-100 rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-zinc-100 flex items-center gap-2">
              <Braces className="h-4 w-4" />
              Run Workflow with Custom Payload
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-400">
              Inject custom JSON trigger data accessible via {'{{$trigger.*}}'} and {'{{input.*}}'} across your DAG.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRunWithCustomPayload} className="space-y-3 mt-1">
            <div>
              <label htmlFor="custom-run-payload" className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                Trigger Input JSON
              </label>
              <Textarea
                id="custom-run-payload"
                name="custom-run-payload"
                rows={6}
                value={customPayloadJson}
                onChange={(e) => setCustomPayloadJson(e.target.value)}
                className="font-mono text-xs bg-zinc-900 border-zinc-800 text-zinc-100"
              />
            </div>
            {customPayloadError && (
              <p className="text-xs text-zinc-300 font-mono">{customPayloadError}</p>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="secondary" onClick={() => setIsRunPayloadOpen(false)} className="rounded-xl text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={isExecuting} className="rounded-xl bg-white text-zinc-950 font-bold text-xs gap-1.5">
                <Play className="h-3.5 w-3.5 fill-current" />
                Execute Pipeline
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
