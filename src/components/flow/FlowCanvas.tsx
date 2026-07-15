import React, { useCallback, useEffect } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  useNodesState,
  useEdgesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AppConfig } from '../../types';
import { PipelineNode } from './PipelineNode';
import { buildNodes, buildEdges, LiveState, NodeKind, PipeNode } from './pipeline';

const nodeTypes = { pipeline: PipelineNode };

interface Props {
  config: AppConfig;
  live?: LiveState | null;
  mode?: 'edit' | 'view';
  /** Persisted positions (config.flow_layout) so a saved arrangement travels. */
  layout?: Partial<Record<NodeKind, { x: number; y: number }>>;
  onNodeClick?: (kind: NodeKind) => void;
  /** Fired on drag-stop with every node's current position (edit mode only). */
  onLayoutChange?: (layout: Record<NodeKind, { x: number; y: number }>) => void;
  /** The node whose inspector is open, so it can render as selected. */
  selectedId?: NodeKind | null;
  className?: string;
}

const FlowCanvasInner: React.FC<Props> = ({ config, live = null, mode = 'view', layout, selectedId = null, onNodeClick, onLayoutChange }) => {
  const editable = mode === 'edit';

  // Stamp per-render interaction hints onto node data (clickable in edit mode,
  // and which node's inspector is open) so PipelineNode can style them.
  const decorate = useCallback(
    (list: PipeNode[]): PipeNode[] =>
      list.map((n) => ({
        ...n,
        selectable: editable,
        data: { ...n.data, editable, selected: n.id === selectedId },
      })),
    [editable, selectedId],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(decorate(buildNodes(config, live, layout)));
  const [edges, setEdges, onEdgesChange] = useEdgesState(buildEdges(config, live));

  // Re-derive node data + edges when config, the live signal, or the selection
  // changes, but keep any positions the operator has dragged (edit mode).
  useEffect(() => {
    const fresh = decorate(buildNodes(config, live, layout));
    setNodes((prev) =>
      fresh.map((n) => {
        const existing = prev.find((p) => p.id === n.id);
        return existing ? { ...n, position: existing.position } : n;
      }),
    );
    setEdges(buildEdges(config, live));
  }, [config, live, layout, decorate, setNodes, setEdges]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={(_, node) => onNodeClick?.(node.id as NodeKind)}
      onNodeDragStop={() => {
        if (!onLayoutChange) return;
        const map = {} as Record<NodeKind, { x: number; y: number }>;
        for (const n of nodes) map[n.id as NodeKind] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
        onLayoutChange(map);
      }}
      nodeTypes={nodeTypes}
      fitView
      minZoom={0.4}
      proOptions={{ hideAttribution: true }}
      nodesDraggable={editable}
      nodesConnectable={false}
      elementsSelectable={editable}
      panOnDrag={editable}
      zoomOnScroll={editable}
      defaultEdgeOptions={{ style: { stroke: 'rgb(var(--border-strong))', strokeWidth: 1.5 } }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="rgb(var(--border))" />
      {editable && <Controls showInteractive={false} className="!border-line" />}
    </ReactFlow>
  );
};

export const FlowCanvas: React.FC<Props> = (props) => (
  <div className={`overflow-hidden rounded-card border border-line bg-canvas ${props.className ?? 'h-[440px] w-full'}`}>
    <ReactFlowProvider>
      <FlowCanvasInner {...props} />
    </ReactFlowProvider>
  </div>
);
