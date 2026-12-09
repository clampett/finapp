import { useCurrency } from '../common/CurrencyContext';
import * as d3 from 'd3';
import { useEffect, useRef, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { CanvasIcon } from './CanvasIcon';
import { arrangeCashFlowGroups } from './cash-flow-groups';
import { roomyCard, compactCard } from './canvas-geometry';
import { selectionEdgePan, selectionRectangle } from './box-selection';
import { middlePan } from './canvas-gestures';
import type { CanvasTool } from './graph-workspace';
import { additiveSelection, canvasWheelAction, shortcuts } from '../common/ui-platform';
import { colors, nodeDisplayAmount, typeLabel, types } from '../common/finance';
import type { GraphData, GraphNode } from '../common/finance';

export function Canvas({
  focusRevision = 0,
  graph,
  selected,
  search,
  onSelect,
  onToggleSelection,
  onEdgeSelect,
  onMove,
  compact,
  toolbar,
  panel,
  connecting,
  onConnect,
  feedback,
  onViewportCenter,
  tool,
  selectionIds,
  edgeSelectionIds,
  onGroupSelect,
}: {
  focusRevision?: number;
  graph: GraphData;
  selected?: string;
  search: string;
  onSelect: (n: GraphNode) => void;
  onToggleSelection: (id: string) => void;
  onEdgeSelect: (id: string, additive?: boolean) => void;
  onMove: (positions: Record<string, { x: number; y: number }>) => void;
  compact: boolean;
  toolbar: ReactNode;
  panel: ReactNode;
  connecting: boolean;
  onConnect: (source: string, target: string) => void;
  feedback?: string;
  onViewportCenter: (center: { x: number; y: number }) => void;
  tool: CanvasTool;
  selectionIds: string[];
  edgeSelectionIds: string[];
  onGroupSelect: (ids: string[]) => void;
}) {
  const { money } = useCurrency();
  // Kept D3 rendering inside one SVG subtree; React retained responsibility for
  // workspace state, controls, forms, and the selected account.
  const ref = useRef<SVGSVGElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const canvasFullscreen = fullscreen || expanded;
  useEffect(() => {
    if (!expanded) return;
    // Filled the browser viewport when native fullscreen was unavailable;
    // restored page scrolling and kept Escape available on every browser.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const exit = (event: KeyboardEvent) => {
      // Kept the expanded canvas open when Escape dismissed its simulation dialog first.
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !host.current?.querySelector('[role="dialog"]')
      )
        setExpanded(false);
    };
    window.addEventListener('keydown', exit);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', exit);
    };
  }, [expanded]);
  useEffect(() => {
    const changed = () => setFullscreen(document.fullscreenElement === host.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const fitRef = useRef<(readable?: boolean) => void>(() => {});
  const zoomRef = useRef<(factor: number) => void>(() => {});
  const transformRef = useRef(d3.zoomIdentity);
  const lastClick = useRef<{ id: string; time: number } | null>(null);
  const initialized = useRef(false);
  const sizeRef = useRef({ width: 0, height: 0 });
  const moveRef = useRef(onMove);
  const connectRef = useRef(onConnect);
  useEffect(() => {
    moveRef.current = onMove;
    connectRef.current = onConnect;
  }, [onMove, onConnect]);
  const markerId = `flow-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  useEffect(() => {
    if (!ref.current || !host.current) return;
    const hostElement = host.current;
    const svg = d3.select(ref.current);
    svg.selectAll('*').remove();
    const defs = svg.append('defs');
    defs
      .append('marker')
      .attr('id', markerId)
      .attr('viewBox', '0 -5 10 10')
      .attr('refX', 10)
      .attr('markerWidth', 6)
      .attr('markerHeight', 6)
      .attr('markerUnits', 'userSpaceOnUse')
      .attr('orient', 'auto')
      .append('path')
      .attr('d', 'M0,-5L10,0L0,5')
      .attr('fill', 'var(--ui-paint-52637a)');
    const g = svg.append('g');
    const marquee = svg
      .append('rect')
      .attr('class', 'canvas-marquee')
      .attr('pointer-events', 'none')
      .style('display', 'none');
    let marqueeActive = false;
    const positions = new Map<
      string,
      {
        x: number;
        y: number;
      }
    >();
    const { width: cardWidth, height: cardHeight } = compact ? compactCard : roomyCard;
    // Copied stored coordinates before a gesture so previews could not mutate
    // React history in place and make a real group move appear to be a no-op.
    const defaults = arrangeCashFlowGroups({
      ...graph,
      nodes: graph.nodes.map((node) => ({ ...node, disabled: false })),
    });
    graph.nodes.forEach((node) => {
      positions.set(node.id, {
        ...(node.position ?? defaults.nodes.find((n) => n.id === node.id)!.position!),
      });
    });
    const paths = g
      .append('g')
      .selectAll('path')
      .data(graph.edges)
      .join('path')
      .attr('fill', 'none')
      .attr('stroke', (edge) => {
        const src = graph.nodes.find((node) => node.id === edge.sourceNodeId);
        const tgt = graph.nodes.find((node) => node.id === edge.targetNodeId);
        if (src?.disabled || tgt?.disabled) return 'var(--color-subtle)';
        return colors[tgt!.nodeType];
      })
      .attr('stroke-opacity', (edge) => {
        const src = graph.nodes.find((node) => node.id === edge.sourceNodeId);
        const tgt = graph.nodes.find((node) => node.id === edge.targetNodeId);
        return src?.disabled || tgt?.disabled ? 0.25 : 0.6;
      })
      .attr('stroke-dasharray', (edge) => {
        const src = graph.nodes.find((node) => node.id === edge.sourceNodeId);
        const tgt = graph.nodes.find((node) => node.id === edge.targetNodeId);
        return src?.disabled || tgt?.disabled ? '4 4' : null;
      })
      .attr('stroke-width', (edge) =>
        Math.min(6, 1.5 + Math.log1p(edge.monthlyFixedFlow ?? edge.percentageFlow ?? 0) / 2),
      )
      .attr('marker-end', (edge) => {
        const src = graph.nodes.find((node) => node.id === edge.sourceNodeId);
        const tgt = graph.nodes.find((node) => node.id === edge.targetNodeId);
        return src?.disabled || tgt?.disabled ? 'none' : `url(#${markerId})`;
      })
      .attr('class', 'canvas-edge')
      .classed('edge-selected', (edge) => edgeSelectionIds.includes(edge.id))
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr(
        'aria-label',
        (edge) =>
          `Edit connection from ${graph.nodes.find((node) => node.id === edge.sourceNodeId)?.name} to ${graph.nodes.find((node) => node.id === edge.targetNodeId)?.name}`,
      )
      .on('click', (event, edge) => {
        if (tool === 'pan') return;
        event.stopPropagation();
        onEdgeSelect(edge.id, additiveSelection(event));
      })
      .on('keydown', (event, edge) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onEdgeSelect(edge.id, additiveSelection(event));
        }
      });
    const labels = g
      .append('g')
      .selectAll('text')
      .data(graph.edges)
      .join('text')
      .attr('fill', 'var(--ui-paint-91a0b7)')
      .attr('font-size', 10)
      .attr('text-anchor', 'middle')
      .attr('paint-order', 'stroke')
      .attr('stroke', 'var(--ui-paint-0e131d)')
      .attr('stroke-width', 5)
      .attr('class', 'canvas-edge-label')
      .on('click', (event, edge) => {
        if (tool === 'pan') return;
        event.stopPropagation();
        onEdgeSelect(edge.id, additiveSelection(event));
      })
      .text((e) =>
        e.monthlyFixedFlow != null ? `${money(e.monthlyFixedFlow)}/mo` : `${e.percentageFlow}%`,
      );
    const cards = g
      .append('g')
      .selectAll<SVGGElement, GraphNode>('g')
      .data(graph.nodes)
      .join('g')
      .attr('class', 'canvas-node')
      .classed('is-selected', (node) => selectionIds.includes(node.id))
      .classed('is-disabled', (node) => !!node.disabled)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr(
        'aria-label',
        (n) =>
          `${n.disabled ? '[Turned Off] ' : ''}Select ${n.name}, ${money(nodeDisplayAmount(n, graph))}`,
      )
      .attr('opacity', (n) => {
        const matches = !search || n.name.toLowerCase().includes(search.toLowerCase());
        if (!matches) return 0.2;
        return n.disabled ? 0.5 : 1;
      })
      .on('click', (event, n) => {
        if (event.defaultPrevented) return;
        // Stopped background deselection after React rebuilt the clicked SVG elements during a selection update.
        event.stopPropagation();
        if (tool === 'pan') return;
        if (tool === 'box') {
          onToggleSelection(n.id);
          return;
        }
        if (connecting) chooseEndpoint(n.id);
        else if (additiveSelection(event)) {
          lastClick.current = null;
          onToggleSelection(n.id);
        } else {
          // Retained double-click intent across SVG rebuilds, which otherwise replaced the browser's original click target.
          const now = performance.now();
          const repeat = lastClick.current?.id === n.id && now - lastClick.current.time < 350;
          lastClick.current = { id: n.id, time: now };
          if (event.detail > 1 || repeat) {
            lastClick.current = null;
            onSelect(n);
          } else onGroupSelect([n.id]);
        }
      })
      .on('dblclick', (event, node) => {
        // Kept editing deliberate so a plain selection click never opened an inspector over neighboring nodes.
        if (tool !== 'select' || connecting || additiveSelection(event)) return;
        event.preventDefault();
        event.stopPropagation();
        onSelect(node);
      })
      .on('keydown', (event, node) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (connecting) chooseEndpoint(node.id);
        else if (additiveSelection(event)) onToggleSelection(node.id);
        else if (event.key === 'Enter') onSelect(node);
        else onGroupSelect([node.id]);
      });
    cards
      .append('rect')
      .attr('width', cardWidth)
      .attr('height', cardHeight)
      .attr('rx', 12)
      .attr('fill', (n) => (n.disabled ? 'var(--color-raised)' : 'var(--ui-paint-171f2e)'))
      .attr('stroke', (n) =>
        n.disabled
          ? 'var(--color-subtle)'
          : n.id === selected
            ? 'var(--ui-paint-e0e7ff)'
            : colors[n.nodeType],
      )
      .attr('stroke-opacity', (n) => (n.disabled ? 0.45 : n.id === selected ? 1 : 0.6))
      .attr('stroke-width', (n) => (n.id === selected ? 2.5 : 1))
      .attr('stroke-dasharray', (n) => (n.disabled ? '5 4' : null));
    cards
      .append('circle')
      .attr('cx', 15)
      .attr('cy', 17)
      .attr('r', 3)
      .attr('fill', (n) => (n.disabled ? 'var(--color-muted)' : colors[n.nodeType]));
    cards
      .append('text')
      .attr('x', 25)
      .attr('y', 21)
      .attr('fill', (n) => (n.disabled ? 'var(--color-muted)' : 'var(--ui-paint-9caec7)'))
      .attr('font-size', 9)
      .attr('letter-spacing', '1px')
      .text((n) =>
        n.disabled
          ? `${n.nodeType} · OFF`
          : `${n.nodeType}${n.scenarioKind === 'what-if' ? ' · WHAT-IF' : ''}${n.layoutCenter ? ' · CENTER' : ''}`,
      );

    const offBadges = cards
      .filter((n) => !!n.disabled)
      .append('g')
      .attr('class', 'node-off-badge')
      .attr('transform', `translate(${cardWidth - 44}, 9)`);
    offBadges
      .append('rect')
      .attr('width', 32)
      .attr('height', 15)
      .attr('rx', 4)
      .attr('fill', 'var(--color-raised)')
      .attr('stroke', 'var(--color-coral)')
      .attr('stroke-width', 1);
    offBadges
      .append('text')
      .attr('x', 16)
      .attr('y', 11)
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--color-coral)')
      .attr('font-size', 8.5)
      .attr('font-weight', 700)
      .attr('letter-spacing', '0.5px')
      .text('OFF');

    cards
      .append('text')
      .attr('x', 14)
      .attr('class', 'node-name')
      .attr('y', compact ? 42 : 45)
      .attr('fill', (n) => (n.disabled ? 'var(--color-muted)' : 'var(--ui-paint-e7edf8)'))
      .attr('font-size', 14)
      .text((n) => {
        const max = compact ? 24 : 28;
        return n.name.length > max ? `${n.name.slice(0, max - 1)}…` : n.name;
      });

    cards
      .filter((n) => !!n.disabled)
      .append('line')
      .attr('x1', 14)
      .attr('x2', (n) => Math.min(cardWidth - 50, 14 + Math.min(n.name.length, 22) * 7.2))
      .attr('y1', compact ? 38 : 41)
      .attr('y2', compact ? 38 : 41)
      .attr('stroke', 'var(--color-subtle)')
      .attr('stroke-width', 1.5);

    cards
      .append('text')
      .attr('x', 14)
      .attr('class', 'node-value')
      .attr('y', compact ? 67 : 73)
      .attr('fill', (n) => (n.disabled ? 'var(--color-muted)' : colors[n.nodeType]))
      .attr('font-size', 18)
      .attr('font-weight', 650)
      .text(
        (n) =>
          `${money(nodeDisplayAmount(n, graph))}${['INCOME', 'EXPENSE'].includes(n.nodeType) ? ' /mo' : ''}`,
      );
    cards
      .append('text')
      .attr('x', 14)
      .attr('class', 'node-detail')
      .attr('y', compact ? 88 : 98)
      .attr('fill', (n) => (n.disabled ? 'var(--color-muted)' : 'var(--ui-paint-96a9c2)'))
      .attr('font-size', 10)
      .text((node) =>
        node.disabled
          ? 'Turned off · double-click to edit'
          : selectionIds.includes(node.id)
            ? '✓ SELECTED FOR SIMULATION'
            : node.nodeType === 'DEBT'
              ? `${node.interestRateApr}% APR · double-click to edit`
              : node.nodeType === 'ASSET'
                ? `${node.assetGrowthRate ?? 0}% annual growth · illiquid`
                : node.nodeType === 'INVESTMENT'
                  ? 'Market-linked asset · double-click to edit'
                  : `Double-click to edit · ${shortcuts.select}`,
      );
    cards
      .append('title')
      .text(
        (n) =>
          `${n.disabled ? '[Turned Off] ' : ''}${n.name}\n${typeLabel(n.nodeType)} · ${money(nodeDisplayAmount(n, graph))}\nClick to select · Double-click or Enter to edit`,
      );
    // Added dedicated ports with a live, snapped connector preview; kept link
    // gestures separate from card dragging and committed only valid destinations.
    let sourceId: string | null = null;
    const preview = g
      .append('path')
      .attr('class', 'connector-preview')
      .attr('fill', 'none')
      .attr('pointer-events', 'none');
    function chooseEndpoint(id: string) {
      // Excluded balance-only property from connector gestures.
      if (
        tool === 'pan' ||
        tool === 'box' ||
        graph.nodes.find((n) => n.id === id)?.nodeType === 'ASSET'
      )
        return;
      if (!sourceId) {
        sourceId = id;
        cards.classed('connection-source', (node) => node.id === id);
      } else if (sourceId !== id) {
        const start = sourceId;
        sourceId = null;
        cards.classed('connection-source', false);
        connectRef.current(start, id);
      } else {
        sourceId = null;
        cards.classed('connection-source', false);
      }
    }
    cards
      .filter((n) => n.nodeType !== 'ASSET')
      .append('circle')
      .attr('class', 'node-port node-port-in')
      .attr('cx', 0)
      .attr('cy', cardHeight / 2)
      .attr('r', 5)
      .attr('opacity', (node) => (node.disabled ? 0.2 : null))
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', (node) => `Connect to ${node.name}`)
      .on('click', (event, node) => {
        event.stopPropagation();
        chooseEndpoint(node.id);
      })
      .on('keydown', (event, node) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.stopPropagation();
          event.preventDefault();
          chooseEndpoint(node.id);
        }
      });
    const ports = cards
      .filter((n) => n.nodeType !== 'ASSET')
      .append('circle')
      .attr('class', 'node-port node-port-out')
      .attr('cx', cardWidth)
      .attr('cy', cardHeight / 2)
      .attr('r', 6)
      .attr('opacity', (node) => (node.disabled ? 0.2 : null))
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', (node) => `Connect from ${node.name}`)
      .on('click', (event, node) => {
        event.stopPropagation();
        if (!event.defaultPrevented) chooseEndpoint(node.id);
      })
      .on('keydown', (event, node) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.stopPropagation();
          event.preventDefault();
          chooseEndpoint(node.id);
        }
      });
    let dropTarget: string | null = null;
    let portStart = { x: 0, y: 0 };
    let cancelled = false;
    const cancelConnector = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      cancelled = true;
      sourceId = null;
      dropTarget = null;
      preview.style('display', 'none');
      cards.classed('connection-target', false).classed('connection-source', false);
      hostElement.classList.remove('is-linking');
      // Left box cancellation to its own handler so Escape could restore the committed selection before clearing gesture state.
    };
    window.addEventListener('keydown', cancelConnector);
    function destination(x: number, y: number, source: string) {
      return graph.nodes.find((node) => {
        const position = positions.get(node.id)!;
        return (
          node.nodeType !== 'ASSET' &&
          node.id !== source &&
          x >= position.x - 20 &&
          x <= position.x + cardWidth + 20 &&
          y >= position.y - 12 &&
          y <= position.y + cardHeight + 12
        );
      });
    }
    function connectorDrag<ElementType extends SVGElement>() {
      return d3
        .drag<ElementType, GraphNode>()
        .filter(
          (event, node) =>
            node.nodeType !== 'ASSET' &&
            (tool === 'select' || tool === 'connect') &&
            !additiveSelection(event) &&
            !event.button,
        )
        .clickDistance(6)
        .container(() => g.node()!)
        .subject((event) => ({ x: event.x, y: event.y }))
        .on('start', (event) => {
          cancelled = false;
          event.sourceEvent.stopPropagation();
          portStart = { x: event.x, y: event.y };
          dropTarget = null;
          preview.attr('d', null).style('display', null);
          hostElement.classList.add('is-linking');
        })
        .on('drag', (event, node) => {
          if (cancelled) return;
          if (Math.hypot(event.x - portStart.x, event.y - portStart.y) * transformRef.current.k < 6)
            return;
          sourceId = null;
          cards.classed('connection-source', false);
          const from = positions.get(node.id)!;
          const target = destination(event.x, event.y, node.id);
          dropTarget = target?.id ?? null;
          const to = target
            ? { x: positions.get(target.id)!.x, y: positions.get(target.id)!.y + cardHeight / 2 }
            : { x: event.x, y: event.y };
          const startX = from.x + cardWidth,
            startY = from.y + cardHeight / 2;
          const bend = Math.max(60, Math.abs(to.x - startX) / 2);
          preview.attr(
            'd',
            `M${startX},${startY} C${startX + bend},${startY} ${to.x - bend},${to.y} ${to.x},${to.y}`,
          );
          cards.classed('connection-target', (item) => item.id === dropTarget);
        })
        .on('end', (_event, node) => {
          preview.style('display', 'none');
          hostElement.classList.remove('is-linking');
          cards.classed('connection-target', false);
          if (dropTarget) connectRef.current(node.id, dropTarget);
          dropTarget = null;
        });
    }
    ports.call(connectorDrag<SVGCircleElement>());
    function draw() {
      cards.attr('transform', (n) => {
        const p = positions.get(n.id)!;
        return `translate(${p.x},${p.y})`;
      });
      paths.attr('d', (e) => {
        const a = positions.get(e.sourceNodeId)!,
          b = positions.get(e.targetNodeId)!;
        const x1 = a.x + cardWidth,
          x2 = b.x,
          y1 = a.y + cardHeight / 2,
          y2 = b.y + cardHeight / 2;
        const bend = Math.max(60, Math.abs(x2 - x1) / 2);
        return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
      });
      labels
        .attr(
          'x',
          (e) =>
            (positions.get(e.sourceNodeId)!.x + positions.get(e.targetNodeId)!.x + cardWidth) / 2,
        )
        .attr(
          'y',
          (e) => (positions.get(e.sourceNodeId)!.y + positions.get(e.targetNodeId)!.y) / 2 + 29,
        );
    }
    let dragged = false;
    let dragStart = { x: 0, y: 0 };
    let dragIds: string[] = [];
    let groupStarts = new Map<string, { x: number; y: number }>();
    cards.call(
      d3
        .drag<SVGGElement, GraphNode>()
        .clickDistance(6)
        .filter(
          (event, node) =>
            (tool === 'select' ||
              ((tool === 'pan' || tool === 'box') && selectionIds.includes(node.id))) &&
            !event.target.closest('.node-port') &&
            !additiveSelection(event) &&
            !event.button,
        )
        .on('start', (event, node) => {
          dragged = false;
          dragStart = { x: event.x, y: event.y };
          dragIds = selectionIds.includes(node.id) ? selectionIds : [node.id];
          groupStarts = new Map(
            dragIds.filter((id) => positions.has(id)).map((id) => [id, { ...positions.get(id)! }]),
          );
        })
        .on('drag', (event) => {
          const dx = event.x - dragStart.x,
            dy = event.y - dragStart.y;
          if (!dragged && Math.hypot(dx, dy) * transformRef.current.k < 6) return;
          lastClick.current = null;
          dragged = true;
          for (const [id, start] of groupStarts) {
            const position = positions.get(id)!;
            position.x = start.x + dx;
            position.y = start.y + dy;
          }
          draw();
        })
        .on('end', (event) => {
          if (!event.active && dragged)
            moveRef.current(
              Object.fromEntries(
                [...groupStarts.keys()].map((id) => [id, { ...positions.get(id)! }]),
              ),
            );
        }),
    );
    draw();
    if (connecting) cards.call(connectorDrag<SVGGElement>());
    // Anchored the box in graph space so edge panning could extend selection beyond the current viewport.
    let boxAnchor = { x: 0, y: 0 };
    let boxStartScreen = { x: 0, y: 0 };
    let boxPointer = { x: 0, y: 0 };
    let boxBase: string[] = [];
    let boxed: string[] = [];
    let boxPending = false;
    let boxFrame = 0;
    let boxTime = 0;
    function drawBox() {
      const pointer = {
        x: Math.max(0, Math.min(hostElement.clientWidth, boxPointer.x)),
        y: Math.max(0, Math.min(hostElement.clientHeight, boxPointer.y)),
      };
      const { world, screen } = selectionRectangle(boxAnchor, pointer, transformRef.current);
      marquee
        .attr('x', screen.x)
        .attr('y', screen.y)
        .attr('width', screen.width)
        .attr('height', screen.height);
      const hit = graph.nodes
        .filter((node) => {
          const p = positions.get(node.id)!;
          return (
            p.x < world.right &&
            p.x + cardWidth > world.left &&
            p.y < world.bottom &&
            p.y + cardHeight > world.top
          );
        })
        .map((node) => node.id);
      boxed = [...new Set([...boxBase, ...hit])];
      cards.classed('is-selected', (node) => boxed.includes(node.id));
    }
    function advanceBox(now: number) {
      if (!marqueeActive) return;
      const pan = selectionEdgePan(
        boxPointer,
        hostElement.clientWidth,
        hostElement.clientHeight,
        now - boxTime,
      );
      boxTime = now;
      if (pan.x || pan.y) {
        svg.call(zoom.translateBy, pan.x / transformRef.current.k, pan.y / transformRef.current.k);
        drawBox();
      }
      boxFrame = requestAnimationFrame(advanceBox);
    }
    function cancelBox() {
      boxPending = false;
      marqueeActive = false;
      hostElement.classList.remove('is-box-selecting');
      cancelAnimationFrame(boxFrame);
      marquee.style('display', 'none');
      cards.classed('is-selected', (node) => selectionIds.includes(node.id));
    }
    const cancelBoxKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (marqueeActive || boxPending)) {
        if (marqueeActive) event.preventDefault();
        cancelBox();
      }
    };
    const hideBox = () => {
      if (document.hidden) cancelBox();
    };
    window.addEventListener('keydown', cancelBoxKey);
    window.addEventListener('blur', cancelBox);
    document.addEventListener('visibilitychange', hideBox);
    svg.call(
      d3
        .drag<SVGSVGElement, unknown>()
        .container(() => svg.node()!)
        .filter(
          (event) =>
            tool === 'box' &&
            !event.button &&
            !(
              event.target instanceof Element &&
              (event.target.closest('.node-port,.canvas-edge,.canvas-edge-label') ||
                (!additiveSelection(event) && event.target.closest('.canvas-node.is-selected')))
            ),
        )
        .clickDistance(6)
        .on('start', (event) => {
          // Deferred marquee activation past clickDistance so clicking an unselected node toggles it cleanly.
          boxPending = true;
          boxStartScreen = { x: event.x, y: event.y };
          boxPointer = { x: event.x, y: event.y };
          const anchor = transformRef.current.invert([event.x, event.y]);
          boxAnchor = { x: anchor[0], y: anchor[1] };
          boxBase = additiveSelection(event.sourceEvent) ? [...selectionIds] : [];
          boxed = [...boxBase];
        })
        .on('drag', (event) => {
          if (!boxPending && !marqueeActive) return;
          if (!marqueeActive) {
            // Matched d3-drag's strict > clickDistance threshold so a 6 px move never commits a box while letting click fire.
            if (Math.hypot(event.x - boxStartScreen.x, event.y - boxStartScreen.y) <= 6) return;
            boxPending = false;
            marqueeActive = true;
            hostElement.classList.add('is-box-selecting');
            marquee.style('display', null);
            boxTime = performance.now();
            boxFrame = requestAnimationFrame(advanceBox);
          }
          boxPointer = { x: event.x, y: event.y };
          drawBox();
        })
        .on('end', () => {
          boxPending = false;
          if (!marqueeActive) return;
          drawBox();
          marqueeActive = false;
          hostElement.classList.remove('is-box-selecting');
          cancelAnimationFrame(boxFrame);
          marquee.style('display', 'none');
          onGroupSelect(boxed);
        }),
    );
    svg.on('click.selection', (event) => {
      if (
        (tool === 'select' || tool === 'box') &&
        !event.defaultPrevented &&
        !additiveSelection(event) &&
        !(
          event.target instanceof Element &&
          event.target.closest('.canvas-node,.canvas-edge,.canvas-edge-label,.node-port')
        )
      )
        onGroupSelect([]);
    });
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      // Restricted panning to empty canvas in move mode; ignored nodes, ports,
      // and routes so a connection click could never begin a viewport gesture.
      .filter((event) => {
        // Accepted middle-button movement before mode checks; active drawing gestures stayed exclusive.
        if (middlePan(event, marqueeActive || hostElement.classList.contains('is-linking')))
          return true;
        const drawing = marqueeActive || hostElement.classList.contains('is-linking');
        if (event.type === 'wheel') return canvasWheelAction(drawing) === 'zoom';
        if (connecting || drawing) return false;
        return (
          tool === 'pan' &&
          !event.button &&
          !event.ctrlKey &&
          !event.metaKey &&
          !(event.target instanceof Element && event.target.closest('.node-port'))
        );
      })
      .clickDistance(6)
      .scaleExtent([0.15, 2.5])
      .on('start', (event) => {
        if (event.sourceEvent?.button === 1) hostElement.classList.add('is-middle-panning');
      })
      .on('end', () => hostElement.classList.remove('is-middle-panning'))
      .on('zoom', (event) => {
        transformRef.current = event.transform;
        g.attr('transform', event.transform);
        // Prioritized names and balances when zoomed out, reducing visual noise from tiny instructional text.
        g.classed('zoom-overview', event.transform.k < 0.6);
        const [x, y] = event.transform.invert([
          hostElement.clientWidth / 2,
          hostElement.clientHeight / 2,
        ]);
        onViewportCenter({ x, y });
      });
    svg.call(zoom).on('dblclick.zoom', null);
    // Suppressed browser autoscroll only inside the graph while preserving regular page scrolling.
    svg.on(
      'mousedown.middle',
      (event: MouseEvent) => {
        if (event.button === 1) event.preventDefault();
      },
      { capture: true },
    );
    svg.on('auxclick.middle', (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault();
    });
    // Prevented the page from scrolling during an active drawing gesture; D3 handled wheel zoom in every idle tool.
    svg.on(
      'wheel.guard',
      (event: WheelEvent) => {
        if (
          canvasWheelAction(marqueeActive || hostElement.classList.contains('is-linking')) ===
          'block'
        )
          event.preventDefault();
      },
      { passive: false },
    );
    function fit(readable = false) {
      // Framed the selected nodes without losing the rest of the workspace or changing saved positions.
      const focused = graph.nodes.filter((n) => selectionIds.includes(n.id));
      const x = focused.map((n) => positions.get(n.id)!.x),
        y = focused.map((n) => positions.get(n.id)!.y);
      const bounds = focused.length
        ? {
            x: Math.min(...x),
            y: Math.min(...y),
            width: Math.max(...x) - Math.min(...x) + cardWidth,
            height: Math.max(...y) - Math.min(...y) + cardHeight,
          }
        : g.node()?.getBBox();
      if (!bounds || !bounds.width) return;
      const w = host.current!.clientWidth,
        h = host.current!.clientHeight;
      const scale = Math.min(1.15, (w - 56) / bounds.width, (h - 70) / bounds.height);
      svg.call(
        zoom.transform,
        d3.zoomIdentity
          .translate(w / 2, h / 2)
          // Kept automatic framing legible for large workspaces; the explicit Fit button still showed the complete selection.
          .scale(Math.max(readable ? 0.6 : 0.15, scale))
          .translate(-bounds.x - bounds.width / 2, -bounds.y - bounds.height / 2),
      );
    }
    fitRef.current = fit;
    zoomRef.current = (factor) => svg.transition().duration(180).call(zoom.scaleBy, factor);
    const observer = new ResizeObserver(() => {
      const width = host.current?.clientWidth ?? 0,
        height = host.current?.clientHeight ?? 0;
      if (width !== sizeRef.current.width || height !== sizeRef.current.height) {
        const previous = sizeRef.current;
        sizeRef.current = { width, height };
        if (!previous.width || !previous.height) fit(graph.nodes.length > 20);
        else {
          // Preserved the viewed center and zoom during resizing instead of shrinking the entire workspace again.
          const center = transformRef.current.invert([previous.width / 2, previous.height / 2]);
          svg.call(
            zoom.transform,
            d3.zoomIdentity
              .translate(width / 2, height / 2)
              .scale(transformRef.current.k)
              .translate(-center[0], -center[1]),
          );
        }
      }
    });
    // Refitted the graph when its host resized and removed the observer and
    // zoom listeners when React replaced or unmounted this canvas.
    observer.observe(host.current);
    if (!initialized.current) {
      fit(graph.nodes.length > 20);
      initialized.current = true;
    } else svg.call(zoom.transform, transformRef.current);
    return () => {
      cancelBox();
      window.removeEventListener('keydown', cancelBoxKey);
      window.removeEventListener('blur', cancelBox);
      document.removeEventListener('visibilitychange', hideBox);
      window.removeEventListener('keydown', cancelConnector);
      hostElement.classList.remove('is-linking');
      hostElement.classList.remove('is-middle-panning');
      observer.disconnect();
      svg.on('.zoom', null);
      svg.on('.middle', null);
      svg.on('.guard', null);
      svg.on('.drag', null).on('.selection', null);
      svg.interrupt();
    };
  }, [
    graph,
    selected,
    search,
    onSelect,
    onToggleSelection,
    onEdgeSelect,
    markerId,
    compact,
    connecting,
    onViewportCenter,
    selectionIds,
    edgeSelectionIds,
    onGroupSelect,
    tool,
    money,
  ]);
  useEffect(() => {
    // Reframed explicit group selections after D3 refreshed its positions and selection bounds.
    if (focusRevision > 0) fitRef.current(true);
  }, [focusRevision]);
  return (
    <div
      // Selected one frame geometry so normal sizing could not override the fullscreen fallback.
      className={`canvas-host overflow-hidden isolate ${expanded ? 'fixed inset-0 w-screen h-dvh min-h-0 max-h-none border-0 rounded-none z-1000' : 'relative border border-(--ui-border-2a3448) rounded-xl h-[clamp(510px,62vh,760px)] min-h-127.5'} fullscreen:w-screen fullscreen:h-dvh fullscreen:min-h-0 fullscreen:max-h-none fullscreen:border-0 fullscreen:rounded-none tool-${tool}${connecting ? ' connect-mode' : ''}`}
      ref={host}
      data-canvas-expanded={expanded || undefined}
      tabIndex={0}
      onPointerDown={(event) => {
        if (!(
          event.target instanceof Element &&
          event.target.closest('input,textarea,select,button,summary,[data-editor-panel]')
        ))
          host.current?.focus({ preventScroll: true });
      }}
    >
      <div className="absolute top-3.5 left-3.5 z-12 max-xs:max-w-[calc(100%-77px)] max-xs:left-2.5">
        {toolbar}
      </div>
      <button
        className="w-11 h-11 absolute top-3.5 right-3.5 z-12 bg-(--ui-surface-152031ed) border border-(--ui-border-34485c) rounded-xl shadow-[0_8px_25px_var(--ui-shadow-0004)] grid place-items-center cursor-pointer text-(--ui-text-a8bbd2) hover:bg-(--ui-surface-hover-2b3d52) hover:text-(--ui-text-f0f7ff) max-xs:right-2.5 max-xs:w-7.25 max-xs:h-8"
        aria-label={canvasFullscreen ? 'Exit canvas fullscreen' : 'Enter canvas fullscreen'}
        title={canvasFullscreen ? 'Exit fullscreen · Esc' : 'Fullscreen canvas'}
        onClick={async () => {
          try {
            if (expanded) setExpanded(false);
            else if (document.fullscreenElement === host.current) await document.exitFullscreen();
            else if (host.current?.requestFullscreen) await host.current.requestFullscreen();
            else setExpanded(true);
          } catch {
            setExpanded(true);
          }
        }}
      >
        <CanvasIcon name={canvasFullscreen ? 'collapse' : 'expand'} />
      </button>
      <div className="absolute top-18.5 left-5 max-xs:top-26.25 text-[8px] text-(--ui-text-7d95b0) flex items-center gap-1.5 pointer-events-none z-10">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-(--ui-surface-73d9af) align-middle mr-1" />{' '}
        {connecting
          ? 'CONNECT MODE'
          : tool === 'pan'
            ? 'PAN MODE'
            : tool === 'box'
              ? 'BOX SELECT'
              : 'SELECT MODE'}{' '}
        <span className="text-(--ui-text-687e98) text-[10px] max-xs:hidden">
          {connecting
            ? 'Choose a source, then a destination · scroll to zoom'
            : tool === 'pan'
              ? 'Drag background to pan · selected nodes to move · scroll to zoom'
              : tool === 'box'
                ? 'Drag around nodes · hold near an edge to keep selecting · scroll to zoom'
                : `Click to select · ${shortcuts.select} for multiple · double-click to edit`}
        </span>
      </div>
      <svg
        ref={ref}
        aria-label="Financial account connections"
        className="financial-canvas w-full h-full block"
      />
      {(selectionIds.length > 0 || edgeSelectionIds.length > 0) && (
        <div
          className="absolute bottom-16 left-5 px-3 py-2 border border-(--ui-border-386051) rounded-lg text-(--ui-text-a2ead4) bg-(--ui-surface-132c29ed) text-[11px] pointer-events-none"
          role="status"
        >
          {selectionIds.length} nodes · {edgeSelectionIds.length} lines selected{' '}
          {selectionIds.length === 1 && (
            <button
              className="pointer-events-auto ml-3 rounded border border-mint/40 px-2 py-1 text-text cursor-pointer hover:bg-mint/10"
              onClick={() => {
                const node = graph.nodes.find((item) => item.id === selectionIds[0]);
                if (node) onSelect(node);
              }}
            >
              Edit node
            </button>
          )}
          <span className="ml-3.5 text-(--ui-text-91a7bd) max-md:hidden">
            {shortcuts.remove} to remove · {shortcuts.undo} to restore
          </span>
        </div>
      )}
      {panel && (
        <div
          data-editor-panel="true"
          className="absolute top-3.5 right-17 max-w-[calc(100%-28px)] w-95 max-h-[calc(100%-28px)] z-15 overflow-y-auto border border-(--ui-border-3a4f68) rounded-[14px] bg-(--ui-surface-131e2ef5) backdrop-blur-[18px] shadow-[0_14px_45px_var(--ui-shadow-0008)] max-xs:top-17 max-xs:right-2.5 max-xs:left-2.5 max-xs:w-[calc(100%-20px)] max-xs:max-w-[calc(100%-20px)]"
        >
          {panel}
        </div>
      )}
      {feedback && (
        <div
          className="absolute bottom-16.25 left-5 right-5 text-xs text-(--ui-text-f8cd91) pointer-events-none"
          role="status"
        >
          {feedback}
        </div>
      )}
      {!graph.nodes.length && (
        <div className="absolute inset-0 flex flex-col justify-center items-center pointer-events-none p-12.5 text-center gap-2">
          <h3 className="text-[15px] font-semibold text-text m-0">Start with your first node</h3>
          <p className="text-(--ui-text-7b8ea8) text-xs m-0">
            Add nodes for income, accounts, debts, and expenses to build your scenario.
          </p>
        </div>
      )}
      <div className="absolute right-4 bottom-4 flex bg-(--ui-surface-172030) border border-(--ui-border-354056) rounded-[7px] overflow-hidden">
        <button
          className="border-0 border-r border-(--ui-border-354056) bg-transparent px-2.75 py-1.75 text-[16px] text-(--ui-text-a8bbd2) hover:bg-(--ui-surface-hover-2a3750) cursor-pointer grid place-items-center"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => zoomRef.current(1.25)}
        >
          <CanvasIcon name="plus" />
        </button>
        <button
          className="border-0 border-r border-(--ui-border-354056) bg-transparent px-2.75 py-1.75 text-[16px] text-(--ui-text-a8bbd2) hover:bg-(--ui-surface-hover-2a3750) cursor-pointer grid place-items-center"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => zoomRef.current(0.8)}
        >
          <CanvasIcon name="minus" />
        </button>
        <button
          className="border-0 bg-transparent px-2.75 py-1.75 text-[11px] text-(--ui-text-a8bbd2) hover:bg-(--ui-surface-hover-2a3750) cursor-pointer grid place-items-center"
          aria-label="Fit canvas to nodes"
          title={selectionIds.length ? 'Fit selection' : 'Fit all nodes'}
          onClick={() => fitRef.current()}
        >
          <CanvasIcon name="fit" />
        </button>
      </div>
      <div className="absolute left-5 bottom-5 flex gap-3 flex-wrap pointer-events-none max-md:gap-2 max-md:left-3.5 max-md:bottom-14">
        {types.map((t) => (
          <span
            key={t}
            className="inline-flex gap-1.5 items-center text-[9px] text-(--ui-text-96a7bf) max-md:text-[8px]"
          >
            <i
              className="w-1.5 h-1.5 rounded-full inline-block"
              style={{ background: colors[t] }}
            />
            {typeLabel(t)}
          </span>
        ))}
      </div>
    </div>
  );
}
