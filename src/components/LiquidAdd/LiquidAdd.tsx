/* Liquid add — Figma "Admin" 9672:1879. A plus circle that pours a dropdown
   out of itself.

   The liquid itself — goo, seam, stretch, flights — is the SHELL's
   (liquid/LiquidAnchor.tsx); this file is the shell's first tenant: the
   PlayStation rows, their selection washes and glyph morphs, the travelling
   hover, the entry stagger, and the row-hue answers the seam asks for. */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";

import { ICON_PATHS, PlusIcon } from "../LiquidMenu/icons";
import { SHAPE_HUES, motifHue, neonGlow, seamHue } from "../liquid/hues";
import type { SeamJoint } from "../liquid/seam";
import { IconMorph } from "../liquid/IconMorph";
import { RowHover } from "../liquid/RowHover";
import { rowSelectionStyle } from "../liquid/select";
import { gooSfx } from "../liquid/sfx";
import { useLiquidTheme } from "../liquid/theme";
import { SelectionBurst } from "../liquid/SelectionBurst";
import {
  solveAnchorGeometry,
  type LiquidAnchorPlacement,
} from "../liquid/anchor-geometry";
import { LiquidAnchor, type LiquidAnchorHandle } from "../liquid/LiquidAnchor";
import styles from "./LiquidAdd.module.css";

gsap.registerPlugin(CustomEase);

const OUT_STRONG = CustomEase.create("liquidAddOutStrong", "0.23,1,0.32,1");
const BACK_OUT = CustomEase.create("liquidAddBackOut", "0.34,1.6,0.64,1");

const BUTTON_SIZE = 32;
const PANEL_WIDTH = 141;
const PANEL_HEIGHT = 134; /* 2×7 padding + 4 rows × 30 */
const PANEL_GAP = 14;
const PANEL_PADDING = 7;
const ROW_HEIGHT = 30;

/* The PlayStation four — circle, cross, triangle, square — each wearing its
   button's hue (liquid/hues.ts), the same language the speed dial's
   satellites speak: which shape the finger has reached is the one thing the
   light is for. */
const ITEMS = [
  { id: "add-circle", label: "Circle", path: ICON_PATHS.circle, hue: SHAPE_HUES.circle },
  { id: "add-cross", label: "Cross", path: ICON_PATHS.cross, hue: SHAPE_HUES.cross },
  { id: "add-triangle", label: "Triangle", path: ICON_PATHS.triangle, hue: SHAPE_HUES.triangle },
  { id: "add-square", label: "Square", path: ICON_PATHS.square, hue: SHAPE_HUES.square },
] as const;

/* Which row a joint belongs to: the one whose center is nearest the contact
   point, in the PANEL-LOCAL coordinates the shell reports. Rows are
   full-width, so their vertical centers are the whole difference — a touch
   along the panel's bottom edge lands on the last row, a touch climbing a
   side edge walks up through the stack. The panel only ever TRANSLATES while
   a grab is live, and its lean tops out around 6px — less than a quarter of
   a row — so the resting geometry is close enough to name the row without
   chasing the transform. */
function nearestRow(y: number) {
  const first = PANEL_PADDING + ROW_HEIGHT / 2;
  return Math.min(ITEMS.length - 1, Math.max(0, Math.round((y - first) / ROW_HEIGHT)));
}

export function LiquidAdd({ placement = "top-center" }: { placement?: LiquidAnchorPlacement }) {
  const theme = useLiquidTheme();
  const anchorRef = useRef<LiquidAnchorHandle>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /* The rows' CONTENT (icon + label), animated separately from the rows: the
     entry stagger rides these, while the buttons — and the selection washes
     drawn on them — stay put inside the panel and scale with it as ONE mass.
     Staggering the buttons themselves tore a full-height selection run into
     four pieces with gaps between them for the length of every bounce. */
  const itemInnerRefs = useRef<(HTMLSpanElement | null)[]>([]);
  /* Which row's glyph is lit — so styles are written only on a change. */
  const litRowRef = useRef<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  /* Multi-select: which rows are ticked. Persists across open/close — a
     selection is a state, not a gesture. */
  const [selected, setSelected] = useState<boolean[]>(() => ITEMS.map(() => false));
  /* Which row the pointer is on — the travelling hover's only input. */
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);
  /* Each row's motif hue on the frame we are standing on — null on the
     light frame, which carries no PlayStation colour. */
  const rowHues = ITEMS.map((item) => motifHue(item.hue, theme));

  /* Entry state: the rows wait dark until the first open's stagger. */
  useEffect(() => {
    gsap.set(itemInnerRefs.current, { autoAlpha: 0 });
  }, []);

  /* The joint takes the hue of the ROW nearest the touch — the dropdown's
     reading of the dial's satellite colours. On the light frame there is no
     motif, and null hands the shell its own uniform seam colour. */
  const handleSeamHue = (at: { x: number; y: number }) => {
    const hue = motifHue(ITEMS[nearestRow(at.y)].hue, theme);
    return hue === null ? null : seamHue(hue, theme);
  };

  /* Neon rows. A touch shows ONLY the border gradient. Once the merge
     completes (the engine's `joined`), the nearest row catches its own hue
     with a soft bloom — glyph and label together, since a row IS its label.
     Styles are written only on a state change; the CSS transition breathes. */
  const handleSeamJoints = (joints: SeamJoint[]) => {
    let lit: number | null = null;
    joints.forEach((joint) => {
      if (!joint.joined) {
        return;
      }
      /* A fully swallowed contact reports no position — the light stays on
         whatever row it last named, through the deepest point of the merge. */
      lit = joint.y !== undefined ? nearestRow(joint.y) : litRowRef.current;
    });

    if (lit === litRowRef.current) {
      return;
    }
    litRowRef.current = lit;
    itemRefs.current.forEach((item, index) => {
      if (!item) {
        return;
      }
      /* No motif on the light frame: a merge shows in the border alone. */
      const hue = motifHue(ITEMS[index].hue, theme);
      const on = hue !== null && index === lit;
      item.style.color = on ? hue : "";
      item.style.filter = on && hue ? neonGlow(hue) : "";
    });
  };

  /* The neon catch, cleared: a row lit by a completed merge lets go the
     moment the picture is no longer the gesture's. */
  const handleReset = () => {
    litRowRef.current = null;
    itemRefs.current.forEach((item) => {
      if (item) {
        item.style.color = "";
        item.style.filter = "";
      }
    });
  };

  const handleOpenFlight = (tl: gsap.core.Timeline) => {
    /* A run that was already ticked waits for its panel to ARRIVE. Lighting
       it from the first frame means the wash rides the whole pour — stretched
       and skewed with the shape it is painted on — and the panel appears to
       open already-used. It comes up once the shape has landed, so what you
       see is the dropdown, and then what is in it. */
    tl.call(() => rowsRef.current?.setAttribute("data-wash", ""), undefined, 0);
    tl.set(rowsRef.current, { "--sel-alpha": 0 }, 0);
    tl.to(rowsRef.current, { "--sel-alpha": 1, duration: 0.22, ease: "power2.out" }, 0.2);
    tl.call(() => rowsRef.current?.removeAttribute("data-wash"), undefined, 0.44);

    /* Rows condense bottom-up — the direction the drop grew. */
    /* The rows RISE only when they are actually away. A hard fromTo blanks
       them first, and on a reopen that interrupts a close — the rows still
       half on screen — that reads as the panel opening EMPTY and standing
       there until the entry beat comes round. Cold open: they are at nothing
       anyway, so the authored rise is unchanged. Warm: they simply finish
       coming up from wherever the interrupted close left them. */
    if (Number(gsap.getProperty(itemInnerRefs.current[0], "opacity")) < 0.05) {
      tl.set(itemInnerRefs.current, { autoAlpha: 0, y: 12 }, 0);
    }
    tl.to(
      itemInnerRefs.current,
      {
        autoAlpha: 1,
        y: 0,
        duration: 0.19,
        ease: BACK_OUT,
        stagger: { each: 0.03, from: "end" },
      },
      0.2,
    );
  };

  const handleCloseFlight = (tl: gsap.core.Timeline) => {
    /* The selection wash goes out FIRST — the panel must be plain before it
       folds into the circle. */
    tl.call(() => rowsRef.current?.setAttribute("data-wash", ""), undefined, 0);
    tl.to(rowsRef.current, { "--sel-alpha": 0, duration: 0.11, ease: "power2.in" }, 0);
    tl.to(
      itemInnerRefs.current,
      { autoAlpha: 0, y: 4, duration: 0.05, ease: "power1.in", stagger: 0.005 },
      0,
    );
  };

  /* A grab landed mid-flight: walk the rows to the settled state on the
     shell's settle timeline, alongside its own pieces. */
  const handleFlightInterrupt = (tl: gsap.core.Timeline, settledOpen: boolean) => {
    tl.to(
      itemInnerRefs.current,
      { autoAlpha: settledOpen ? 1 : 0, y: 0, duration: 0.12, ease: OUT_STRONG, overwrite: "auto" },
      0,
    );
  };

  const handleStaticState = (open: boolean) => {
    gsap.set(itemInnerRefs.current, { autoAlpha: open ? 1 : 0, y: 0 });
    rowsRef.current?.removeAttribute("data-wash");
    gsap.set(rowsRef.current, { "--sel-alpha": 1 });
  };

  const handleItemPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) {
      return;
    }
    const anchor = anchorRef.current;
    if (!anchor) {
      return;
    }
    anchor.pressPanel();
    /* The window backstop, not the row: the release must land wherever the
       pointer lets go, even far outside the button. */
    const release = () => anchor.releasePanelPress();
    window.addEventListener("pointerup", release, { once: true });
    window.addEventListener("pointercancel", release, { once: true });
  }, []);

  /* A row click TOGGLES its tick — the menu stays up: multi-select means
     the conversation is not over after one answer. Outside click and Escape
     still close. */
  const handleItemClick = useCallback(
    (index: number) => {
      if (anchorRef.current?.consumeClick()) {
        return;
      }
      gooSfx.play("tick", { frame: theme });
      setSelected((prev) => prev.map((on, at) => (at === index ? !on : on)));
    },
    [theme],
  );

  /* A panel can open UNDER a cursor that never moves — no enter event is
     ever fired, so the travelling pill would sit dark under a row whose
     glyph is already lit by CSS :hover. The DOM knows who is hovered; ask
     it once, the moment the rows exist. */
  useEffect(() => {
    if (!isOpen) {
      setHoveredRow(null);
      return;
    }
    const row = rowsRef.current?.querySelector<HTMLElement>('[role="menuitemcheckbox"]:hover');
    if (row?.dataset.rowIndex) {
      setHoveredRow(Number(row.dataset.rowIndex));
    }
  }, [isOpen]);

  /* The burst leaps from behind the panel — it needs the panel's box, which
     is the placement's. Same solver the shell uses, same answer. */
  const { panelLeft } = solveAnchorGeometry({
    buttonWidth: BUTTON_SIZE,
    buttonHeight: BUTTON_SIZE,
    panelWidth: PANEL_WIDTH,
    panelHeight: PANEL_HEIGHT,
    gap: PANEL_GAP,
    placement,
  });

  return (
    <LiquidAnchor
      ref={anchorRef}
      placement={placement}
      buttonSize={BUTTON_SIZE}
      panelWidth={PANEL_WIDTH}
      panelHeight={PANEL_HEIGHT}
      gap={PANEL_GAP}
      triggerIcon={<PlusIcon />}
      triggerLabel="Add shape"
      /* The plus spins itself into an × while the menu is up. */
      iconSpin={135}
      backdrop={
        <SelectionBurst
          active={selected.every(Boolean)}
          open={isOpen}
          panel={{
            left: panelLeft,
            bottom: BUTTON_SIZE + PANEL_GAP,
            width: PANEL_WIDTH,
            height: PANEL_HEIGHT,
          }}
        />
      }
      onOpenChange={setIsOpen}
      onOpenFlight={handleOpenFlight}
      onCloseFlight={handleCloseFlight}
      onFlightInterrupt={handleFlightInterrupt}
      onStaticState={handleStaticState}
      onReset={handleReset}
      seamHueAt={handleSeamHue}
      onSeamJoints={handleSeamJoints}
    >
      <div
        ref={rowsRef}
        className={styles.rows}
        role="menu"
        aria-label="Shapes menu"
        onPointerLeave={() => setHoveredRow(null)}
      >
        {/* The hover travels UNDER the rows — one highlight for the list, not
            a state painted on each row. */}
        <RowHover index={hoveredRow} rowHeight={ROW_HEIGHT} inset={PANEL_PADDING} />

        {ITEMS.map((item, index) => (
          <button
            key={item.id}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role="menuitemcheckbox"
            aria-checked={selected[index]}
            data-selected={selected[index] ? "" : undefined}
            className={styles.item}
            style={rowSelectionStyle(selected, index, rowHues)}
            data-row-index={index}
            onClick={() => handleItemClick(index)}
            onPointerDown={handleItemPointerDown}
            onPointerEnter={() => setHoveredRow(index)}
            /* Enter alone is not enough: a pointer that never crossed a
               boundary (it was already here, or it came back from a drag)
               fires none. Setting the same index again is free — React
               bails on an unchanged value. */
            onPointerMove={() => setHoveredRow(index)}
          >
            {/* The content rides its own wrapper: the entry stagger animates
                THIS, never the button — the selection wash lives on the
                button and must stay one piece with its neighbours. */}
            <span
              ref={(el) => {
                itemInnerRefs.current[index] = el;
              }}
              className={styles.itemInner}
            >
              <IconMorph shape={item.path} checked={selected[index]} className={styles.itemIcon} />
              <span className={styles.itemLabel}>{item.label}</span>
            </span>
          </button>
        ))}
      </div>
    </LiquidAnchor>
  );
}
