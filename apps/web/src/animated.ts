/**
 * Scene nodes that move after the scene is built (gantry stage, spinning
 * Agrokruh arms, the crowd) carry `metadata.animated`. Static-mesh sealing
 * (frozen world matrix, sphere-only culling) skips anything under one.
 * Opt in at the animation site rather than guessing from names.
 */
type NodeLike = { metadata?: unknown; parent?: unknown };

export function markAnimated(node: NodeLike): void {
  const prev = node.metadata;
  node.metadata = {
    ...(prev && typeof prev === "object" ? (prev as Record<string, unknown>) : {}),
    animated: true,
  };
}

/** True when `node` or any ancestor is marked animated. */
export function isUnderAnimated(node: NodeLike | null | undefined): boolean {
  let cur: NodeLike | null | undefined = node;
  while (cur) {
    const meta = cur.metadata;
    if (meta && typeof meta === "object" && (meta as { animated?: boolean }).animated) return true;
    cur = cur.parent as NodeLike | null | undefined;
  }
  return false;
}
