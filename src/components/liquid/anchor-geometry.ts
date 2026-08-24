/* The anchored dropdown's SOLVED geometry — see LiquidAnchor.tsx, which is
   its only real caller; hosts import the solver when a decoration (a burst,
   a badge) needs the same answers. A separate module so the component file
   exports only the component (Fast Refresh preserves state that way). */

/* Headroom on every side of the goo canvas: the longest thing the liquid can
   do is a finger pulled the full GRAB_MAX (44) plus its head's radius
   (11 × 0.85 ≈ 9) plus the blur's tail (three σ, 15px) ≈ 68px measured from
   the mass's edge. The canvas is what the browser rasterizes into — anything
   past it is cut off with a straight edge and no rim. 72px, everywhere. */
const GOO_MARGIN = 72;

/* Which side of the button the panel hangs on, and which button edge it is
   flush with. "center" centers it; "right" grows rightward from the button's
   left edge; "left" grows leftward from its right edge. */
export type LiquidAnchorPlacement =
  | "top-center"
  | "top-right"
  | "top-left"
  | "bottom-center"
  | "bottom-right"
  | "bottom-left";

export interface LiquidAnchorGeometry {
  /* Panel's edges relative to the button's top-left, in anchor coordinates. */
  panelLeft: number;
  panelTop: number;
  side: "top" | "bottom";
  /* The close dive's little slump — TOWARD the button, whichever side the
     panel hangs on. */
  diveY: number;
  /* Button center in the panel's own coordinates — the transform origin the
     open/close springs pivot around: the drop grows out of the button. */
  originX: number;
  originY: number;
  /* The shrunk panel must hide inside the button: farthest corner from the
     origin × restScale stays a couple of px inside the short radius. */
  restScale: number;
  /* Goo canvas box and its CSS offsets off the anchor. */
  gooWidth: number;
  gooHeight: number;
  gooRight: number;
  gooBottom: number;
  /* Button and panel in goo-canvas coordinates. */
  triggerX: number;
  triggerY: number;
  triggerCX: number;
  triggerCY: number;
  panelGooX: number;
  panelGooY: number;
}

export function solveAnchorGeometry(opts: {
  /* The trigger's box — equal for the round lab button, wider for a labeled
     pill. Its corner radius is always half its height (circle or capsule). */
  buttonWidth: number;
  buttonHeight: number;
  panelWidth: number;
  panelHeight: number;
  gap: number;
  placement: LiquidAnchorPlacement;
}): LiquidAnchorGeometry {
  const { buttonWidth: BW, buttonHeight: BH, panelWidth: W, panelHeight: H, gap, placement } =
    opts;
  const side = placement.startsWith("top") ? "top" : "bottom";
  /* The placement's TWO decisions: which side of the button the panel hangs
     on, and where it sits along that edge. */
  const panelLeft = placement.endsWith("center")
    ? -(W - BW) / 2
    : placement.endsWith("right")
      ? 0
      : BW - W;
  const panelTop = side === "top" ? -(gap + H) : BH + gap;

  /* Canvas: the union of button and panel, plus headroom all round. Anchor
     coordinates put the button at [0, BW] × [0, BH]. */
  const canvasLeft = Math.min(0, panelLeft) - GOO_MARGIN;
  const canvasRight = Math.max(BW, panelLeft + W) + GOO_MARGIN;
  const canvasTop = Math.min(0, panelTop) - GOO_MARGIN;
  const canvasBottom = Math.max(BH, panelTop + H) + GOO_MARGIN;

  const originX = BW / 2 - panelLeft;
  const originY = BH / 2 - panelTop;
  /* Farthest panel corner from the origin — the origin sits off the panel on
     the button's side, so measure both ends of each axis. */
  const farthest = Math.hypot(
    Math.max(Math.abs(originX), Math.abs(W - originX)),
    Math.max(Math.abs(originY), Math.abs(H - originY)),
  );

  const triggerX = -canvasLeft;
  const triggerY = -canvasTop;

  return {
    panelLeft,
    panelTop,
    side,
    diveY: side === "top" ? 6 : -6,
    originX,
    originY,
    restScale: (Math.min(BW, BH) / 2 - 2) / farthest,
    gooWidth: canvasRight - canvasLeft,
    gooHeight: canvasBottom - canvasTop,
    gooRight: -(canvasRight - BW),
    gooBottom: -(canvasBottom - BH),
    triggerX,
    triggerY,
    triggerCX: triggerX + BW / 2,
    triggerCY: triggerY + BH / 2,
    panelGooX: triggerX + panelLeft,
    panelGooY: triggerY + panelTop,
  };
}
