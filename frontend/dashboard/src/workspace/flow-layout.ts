import type { GraphNode } from '../common/finance';
import { roomyCard } from './canvas-geometry';

// Centered each financial stage on a shared axis so routes fanned out evenly from cash to their destinations.
export function flowGroupLayout(nodes: GraphNode[], origin = { x: 0, y: 0 }) {
  const order = ['EXPENSE', 'DEBT', 'SAVINGS', 'INVESTMENT', 'ASSET'];
  const center = nodes.find((node) => node.layoutCenter);
  const centered = (node: GraphNode) =>
    center ? node.id === center.id : node.nodeType === 'CHECKING';
  const upstream = (node: GraphNode) =>
    !centered(node) && (node.nodeType === 'INCOME' || (center && node.nodeType === 'CHECKING'));
  const columns = [
    nodes.filter(upstream),
    nodes.filter(centered),
    nodes
      .filter((node) => !centered(node) && !upstream(node))
      .sort((a, b) => order.indexOf(a.nodeType) - order.indexOf(b.nodeType)),
  ];
  const rows = Math.max(1, ...columns.map((column) => column.length));
  const positions = new Map<string, { x: number; y: number }>();
  columns.forEach((column, index) => {
    const offset = ((rows - column.length) * 140) / 2;
    column.forEach((node, row) => {
      // Fanned destinations along a gentle arc instead of stacking every branch on a rigid vertical rail.
      const spread = column.length > 1 ? Math.abs((2 * row) / (column.length - 1) - 1) : 0;
      const arc = index === 2 ? Math.round((1 - spread) * 50) : 0;
      positions.set(node.id, { x: origin.x + index * 420 + arc, y: origin.y + offset + row * 140 });
    });
  });
  return { positions, height: (rows - 1) * 140 + roomyCard.height };
}
