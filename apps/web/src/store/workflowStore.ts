import { create } from 'zustand';
import {
  Workflow,
  WorkflowNode,
  WorkflowEdge,
  WorkflowGraph,
  NodeDefinitionMeta,
  Execution,
  ExecutionLog,
} from '@autozure/types';
import { applyNodeChanges, applyEdgeChanges, NodeChange, EdgeChange, Connection, addEdge, MarkerType } from '@xyflow/react';

interface GraphSnapshot {
  nodes: any[];
  edges: any[];
}

interface WorkflowState {
  // Workflow metadata
  workflow: Workflow | null;
  isDirty: boolean;
  isLoading: boolean;
  isSaving: boolean;

  // React Flow graph
  nodes: any[];
  edges: any[];
  historyPast: GraphSnapshot[];
  historyFuture: GraphSnapshot[];

  // Selection
  selectedNodeId: string | null;
  selectedNode: WorkflowNode | null;

  // Node Registry definitions
  nodeDefinitions: NodeDefinitionMeta[];

  // Active execution state
  activeExecution: Execution | null;
  executionLogs: ExecutionLog[];
  isExecuting: boolean;

  // Actions
  setWorkflow: (workflow: Workflow) => void;
  setNodes: (nodes: any[]) => void;
  setEdges: (edges: any[]) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  undo: () => void;
  redo: () => void;

  addNode: (nodeType: string, position: { x: number; y: number }) => void;
  duplicateNode: (nodeId: string) => void;
  selectNode: (nodeId: string | null) => void;
  updateNodeParameters: (nodeId: string, parameters: Record<string, unknown>) => void;
  updateNodeData: (nodeId: string, data: Partial<any>) => void;
  updateNodeLabel: (nodeId: string, label: string) => void;
  toggleNodeDisabled: (nodeId: string) => void;
  deleteNode: (nodeId: string) => void;
  deleteEdge: (edgeId: string) => void;

  setNodeDefinitions: (defs: NodeDefinitionMeta[]) => void;
  setActiveExecution: (exec: Execution | null) => void;
  addExecutionLog: (log: ExecutionLog) => void;
  setIsExecuting: (val: boolean) => void;
  setIsSaving: (val: boolean) => void;
  setIsDirty: (val: boolean) => void;
  getGraph: () => WorkflowGraph;
}

const cloneGraph = (nodes: any[], edges: any[]): GraphSnapshot => ({
  nodes: JSON.parse(JSON.stringify(nodes)),
  edges: JSON.parse(JSON.stringify(edges)),
});

const pushSnapshot = (state: WorkflowState): GraphSnapshot[] =>
  [...state.historyPast, cloneGraph(state.nodes, state.edges)].slice(-30);

export const useWorkflowStore = create<WorkflowState>((set, get) => ({
  workflow: null,
  isDirty: false,
  isLoading: false,
  isSaving: false,
  nodes: [],
  edges: [],
  historyPast: [],
  historyFuture: [],
  selectedNodeId: null,
  selectedNode: null,
  nodeDefinitions: [],
  activeExecution: null,
  executionLogs: [],
  isExecuting: false,

  setWorkflow: (workflow) => {
    const defs = get().nodeDefinitions;
    const rawNodes = (workflow.graph?.nodes || []).map((n) => {
      const def = defs.find((d) => d.type === (n.data?.type || n.type));
      return {
        ...n,
        type: 'custom',
        data: {
          ...n.data,
          type: n.data?.type || n.type,
          label: n.data?.label || def?.label || n.type,
          category: n.data?.category || def?.category || 'actions',
          icon: n.data?.icon || def?.icon || 'Box',
          inputs: n.data?.inputs || def?.inputs || (n.data?.type?.startsWith('trigger.') ? [] : [{ name: 'input', label: 'Input' }]),
          outputs: n.data?.outputs || def?.outputs || [{ name: 'output', label: 'Output' }],
          parameters: n.data?.parameters || {},
        },
      };
    });
    const rawEdges = (workflow.graph?.edges || []).map((e) => ({
      ...e,
      type: e.type || 'smoothstep',
      animated: e.animated !== undefined ? e.animated : true,
      style: e.style || { stroke: '#d4d4d8', strokeWidth: 2 },
      markerEnd: e.markerEnd || {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: '#d4d4d8',
      },
    }));
    set({
      workflow,
      nodes: rawNodes,
      edges: rawEdges,
      historyPast: [],
      historyFuture: [],
      isDirty: false,
      selectedNodeId: null,
      selectedNode: null,
    });
  },

  setNodes: (nodes) => set((s) => ({
    historyPast: pushSnapshot(s),
    historyFuture: [],
    nodes,
    isDirty: true,
  })),
  setEdges: (edges) => set((s) => ({
    historyPast: pushSnapshot(s),
    historyFuture: [],
    edges,
    isDirty: true,
  })),

  onNodesChange: (changes) => {
    const hasStructural = changes.some((c) => c.type === 'remove');
    set((s) => ({
      ...(hasStructural ? { historyPast: pushSnapshot(s), historyFuture: [] } : {}),
      nodes: applyNodeChanges(changes, s.nodes),
      isDirty: changes.some((c) => c.type !== 'select') ? true : s.isDirty,
    }));
  },

  onEdgesChange: (changes) => {
    const hasStructural = changes.some((c) => c.type === 'remove');
    set((s) => ({
      ...(hasStructural ? { historyPast: pushSnapshot(s), historyFuture: [] } : {}),
      edges: applyEdgeChanges(changes, s.edges),
      isDirty: changes.some((c) => c.type !== 'select') ? true : s.isDirty,
    }));
  },

  onConnect: (connection) => {
    set((s) => ({
      historyPast: pushSnapshot(s),
      historyFuture: [],
      edges: addEdge(
        {
          ...connection,
          type: 'smoothstep',
          animated: true,
          style: { stroke: '#d4d4d8', strokeWidth: 2 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 16,
            height: 16,
            color: '#d4d4d8',
          },
        },
        s.edges
      ),
      isDirty: true,
    }));
  },

  undo: () => {
    const s = get();
    if (s.historyPast.length === 0) return;
    const prev = s.historyPast[s.historyPast.length - 1];
    set({
      historyPast: s.historyPast.slice(0, -1),
      historyFuture: [cloneGraph(s.nodes, s.edges), ...s.historyFuture].slice(0, 30),
      nodes: prev.nodes,
      edges: prev.edges,
      selectedNodeId: null,
      selectedNode: null,
      isDirty: true,
    });
  },

  redo: () => {
    const s = get();
    if (s.historyFuture.length === 0) return;
    const next = s.historyFuture[0];
    set({
      historyPast: [...s.historyPast, cloneGraph(s.nodes, s.edges)].slice(-30),
      historyFuture: s.historyFuture.slice(1),
      nodes: next.nodes,
      edges: next.edges,
      selectedNodeId: null,
      selectedNode: null,
      isDirty: true,
    });
  },

  addNode: (nodeType, position) => {
    const def = get().nodeDefinitions.find((d) => d.type === nodeType);
    const id = `node_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

    // Default parameters from definition
    const defaultParams: Record<string, unknown> = {};
    if (def?.parameters) {
      for (const param of def.parameters) {
        if (param.default !== undefined) {
          defaultParams[param.name] = param.default;
        }
      }
    }

    const newNode = {
      id,
      type: 'custom',
      position,
      data: {
        type: nodeType,
        label: def?.label || nodeType,
        category: def?.category || 'actions',
        icon: def?.icon || 'Box',
        color: '#ffffff',
        inputs: def?.inputs || (nodeType.startsWith('trigger.') ? [] : [{ name: 'input', label: 'Input' }]),
        outputs: def?.outputs || [{ name: 'output', label: 'Output' }],
        parameters: defaultParams,
      },
    };

    set((s) => ({
      historyPast: pushSnapshot(s),
      historyFuture: [],
      nodes: [...s.nodes, newNode],
      selectedNodeId: id,
      selectedNode: newNode as unknown as WorkflowNode,
      isDirty: true,
    }));
  },

  duplicateNode: (nodeId) => {
    const s = get();
    const original = s.nodes.find((n) => n.id === nodeId);
    if (!original) return;
    const id = `node_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const cloned = {
      ...JSON.parse(JSON.stringify(original)),
      id,
      selected: false,
      position: {
        x: (original.position?.x || 100) + 60,
        y: (original.position?.y || 100) + 60,
      },
      data: {
        ...JSON.parse(JSON.stringify(original.data)),
        label: `${original.data?.label || 'Node'} (Copy)`,
      },
    };
    set({
      historyPast: pushSnapshot(s),
      historyFuture: [],
      nodes: [...s.nodes, cloned],
      selectedNodeId: id,
      selectedNode: cloned as unknown as WorkflowNode,
      isDirty: true,
    });
  },

  selectNode: (nodeId) => {
    if (!nodeId) {
      set({ selectedNodeId: null, selectedNode: null });
      return;
    }
    const node = get().nodes.find((n) => n.id === nodeId);
    set({
      selectedNodeId: nodeId,
      selectedNode: node as unknown as WorkflowNode,
    });
  },

  updateNodeParameters: (nodeId, parameters) => {
    const nodes = get().nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          data: {
            ...node.data,
            parameters: { ...node.data.parameters, ...parameters },
          },
        };
      }
      return node;
    });

    const updatedSelected = nodes.find((n) => n.id === nodeId);
    set({
      nodes,
      selectedNode: updatedSelected as unknown as WorkflowNode,
      isDirty: true,
    });
  },

  updateNodeData: (nodeId, data) => {
    const nodes = get().nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          data: {
            ...node.data,
            ...data,
          },
        };
      }
      return node;
    });

    const updatedSelected = nodes.find((n) => n.id === nodeId);
    set({
      nodes,
      selectedNode: updatedSelected as unknown as WorkflowNode,
      isDirty: true,
    });
  },

  updateNodeLabel: (nodeId, label) => {
    const nodes = get().nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          data: { ...node.data, label },
        };
      }
      return node;
    });
    const updatedSelected = nodes.find((n) => n.id === nodeId);
    set({
      nodes,
      selectedNode: updatedSelected as unknown as WorkflowNode,
      isDirty: true,
    });
  },

  toggleNodeDisabled: (nodeId) => {
    const nodes = get().nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          data: {
            ...node.data,
            disabled: !node.data.disabled,
          },
        };
      }
      return node;
    });
    const updatedSelected = nodes.find((n) => n.id === nodeId);
    set({
      nodes,
      selectedNode: updatedSelected as unknown as WorkflowNode,
      isDirty: true,
    });
  },

  deleteNode: (nodeId) => {
    set((s) => ({
      historyPast: pushSnapshot(s),
      historyFuture: [],
      nodes: s.nodes.filter((n) => n.id !== nodeId),
      edges: s.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      selectedNodeId: s.selectedNodeId === nodeId ? null : s.selectedNodeId,
      selectedNode: s.selectedNodeId === nodeId ? null : s.selectedNode,
      isDirty: true,
    }));
  },

  deleteEdge: (edgeId) => {
    set((s) => ({
      historyPast: pushSnapshot(s),
      historyFuture: [],
      edges: s.edges.filter((e) => e.id !== edgeId),
      isDirty: true,
    }));
  },

  setNodeDefinitions: (nodeDefinitions) => {
    const currentNodes = get().nodes.map((n) => {
      const def = nodeDefinitions.find((d) => d.type === (n.data?.type || n.type));
      if (!def) return n;
      return {
        ...n,
        data: {
          ...n.data,
          label: n.data?.label || def.label,
          category: n.data?.category || def.category,
          icon: n.data?.icon || def.icon,
          inputs: n.data?.inputs || def.inputs || (n.data?.type?.startsWith('trigger.') ? [] : [{ name: 'input', label: 'Input' }]),
          outputs: n.data?.outputs || def.outputs || [{ name: 'output', label: 'Output' }],
        },
      };
    });
    set({ nodeDefinitions, nodes: currentNodes });
  },
  setActiveExecution: (activeExecution) => set({ activeExecution }),
  addExecutionLog: (log) => set({ executionLogs: [log, ...get().executionLogs] }),
  setIsExecuting: (isExecuting) => set({ isExecuting }),
  setIsSaving: (isSaving) => set({ isSaving }),
  setIsDirty: (isDirty) => set({ isDirty }),

  getGraph: (): WorkflowGraph => {
    const state = get();
    return {
      nodes: state.nodes.map((n) => ({
        id: n.id,
        type: n.data.type,
        position: n.position,
        data: {
          type: n.data.type,
          label: n.data.label,
          parameters: n.data.parameters || {},
          disabled: n.data.disabled,
          notes: n.data.notes,
        },
      })),
      edges: state.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        label: e.label,
      })),
    };
  },
}));
