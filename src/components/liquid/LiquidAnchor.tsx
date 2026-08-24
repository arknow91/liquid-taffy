/* LiquidAnchor — the anchored dropdown's SHELL, content-free.

   A round trigger button that pours a fixed-size panel out of itself, hangs
   it over its own top edge, and drinks it back in; the panel can be grabbed
   and stretched like the rest of the family. Everything liquid lives here:
   the goo canvas and its filters, the crisp bodies, the seam engine, the
   stretch engine, the open/close flights, outside-click and Escape.

   What the panel IS — rows, a form, a confirm — is the host's, passed as
   children into the positioned panel box. The host can decorate the flights
   (entry staggers, washes) through the onOpenFlight/onCloseFlight hooks and
   colour the seam per contact through seamHueAt; a host that passes none of
   them still gets the full interaction with a plain panel.

   Geometry is SOLVED, not tabled: give it a button size, a panel box, a gap
   and a placement, and solveAnchorGeometry derives the transform origin, the
   rest scale and a goo canvas with the finger-and-blur headroom every side
   needs. All of it is read ONCE per mount — the engines are built once — so
   a live placement or size change needs a remount (key it). */

"use client";

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type PointerEvent as ReactPointerEvent,
} from "react";
import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";

import { GOO_RIM_THRESHOLDS, gooThreshold, setGooBlur } from "./goo";
import { prefersReducedMotion } from "./motion";
import { createLiquidSeam, type LiquidSeam, type SeamJoint } from "./seam";
import { HOUSE_SPRING_POINTS, POP_SPRING_POINTS, springEase } from "./springs";
import { gooSfx } from "./sfx";
import { useLiquidTheme, useLiquidThemeRef } from "./theme";
import { squirclePath } from "./squircle";
import { GRAB_CHAIN, createLiquidStretch, type LiquidStretch } from "./stretch";
import { solveAnchorGeometry, type LiquidAnchorPlacement } from "./anchor-geometry";
import styles from "./dropdown.module.css";

export type { LiquidAnchorGeometry, LiquidAnchorPlacement } from "./anchor-geometry";

gsap.registerPlugin(CustomEase);

const SPRING = springEase("liquidAnchorSpring", HOUSE_SPRING_POINTS);
const POP = springEase("liquidAnchorPop", POP_SPRING_POINTS);
const OUT_STRONG = CustomEase.create("liquidAnchorOutStrong", "0.23,1,0.32,1");
const MORPH = CustomEase.create("liquidAnchorMorph", "0.5,0,0.1,1");

/* Blur discipline. The dropdown grows out of (and dives into) the button it
   overlaps — one mass, no far necks — so a light blur carries the look.
   The grab sits at the same σ as the speed dial's: its chain overlaps
   geometrically, so it needs no more blur than this to read as liquid, and
   less blur is less curvature shrink on the circle while it is only held. */
const GOO_BLUR_ACTIVE = 5;
const GOO_BLUR_REST = 1;
const GOO_BLUR_GRAB = 5;

/* The lit stretch of border at rest — the engine drives the real one. */
const SEAM_RADIUS = 20;

/* Two layers are enough here: only one pair exists (trigger|panel), so the
   second is the spare that lets a re-contact light up while the previous
   light is still dying. */
const SEAM_LAYERS = [0, 1];

export interface LiquidAnchorHandle {
  /* The whole liquid mass gives under a press inside the panel and springs
     back on release — hosts wire these to their own pressable content. */
  pressPanel(): void;
  releasePanelPress(): void;
  /* True exactly once after a grab: the click that ends a drag is the drag's,
     not the content's — hosts check this before acting on a click. */
  consumeClick(): boolean;
  close(): void;
  isOpen(): boolean;
}

export interface LiquidAnchorProps {
  triggerIcon: ReactNode;
  triggerLabel: string;
  panelWidth: number;
  panelHeight: number;
  placement?: LiquidAnchorPlacement;
  /* The trigger's height; its corner radius is always half of it. */
  buttonSize?: number;
  /* Wider than tall makes the trigger a labeled capsule — pass the label
     (icon + text) as triggerIcon. Defaults to buttonSize: a circle. */
  buttonWidth?: number;
  gap?: number;
  panelRadius?: number;
  /* Degrees the trigger icon turns while open (the plus → × spin is 135). */
  iconSpin?: number;
  /* Rendered BEFORE the bodies — behind everything, for effects that leap
     from behind the panel (the demo's selection burst). */
  backdrop?: ReactNode;
  /* Grabs never start from elements matching this — their pointerdown is
     THEIR gesture (a row press, a text caret), and the pointer capture a grab
     takes would steal the click. The panel's own padding still grabs. */
  grabExclude?: string;
  /* An outside pointerdown inside an element matching this does NOT close
     the panel — for content that portals out of the anchor (a nested
     dropdown's floating list) yet still belongs to the conversation. */
  outsideIgnore?: string;
  children: ReactNode;
  onOpenChange?(open: boolean): void;
  /* Decorate the open/close timelines with content beats (entry staggers,
     washes). The panel lands ~0.46s into the open flight and dives within
     the first 0.17s of the close. Absolute positions compose safely. */
  onOpenFlight?(tl: gsap.core.Timeline): void;
  onCloseFlight?(tl: gsap.core.Timeline): void;
  /* A grab landed mid-flight: the shell walks its pieces to the settled
     state on this timeline — walk your content there too. */
  onFlightInterrupt?(tl: gsap.core.Timeline, settledOpen: boolean): void;
  /* Reduced motion (or any instant path): snap content to this state. */
  onStaticState?(open: boolean): void;
  /* The gesture's picture was handed back — clear any feedback lit by it. */
  onReset?(): void;
  /* The seam's colour for a contact at this point, in PANEL-LOCAL
     coordinates (0,0 = panel's top-left). Return null for the default. */
  seamHueAt?(at: { x: number; y: number }): string | null;
  /* Live joints, coordinates panel-local where present — for feedback beyond
     the border (the demo's row neon). */
  onSeamJoints?(joints: SeamJoint[]): void;
  ref?: Ref<LiquidAnchorHandle>;
}

export function LiquidAnchor({
  triggerIcon,
  triggerLabel,
  panelWidth,
  panelHeight,
  placement = "top-center",
  buttonSize = 32,
  buttonWidth = buttonSize,
  gap = 14,
  panelRadius = 16,
  iconSpin = 0,
  backdrop,
  grabExclude = "button, a, input, textarea, select, [data-liquid-no-grab]",
  outsideIgnore,
  children,
  onOpenChange,
  onOpenFlight,
  onCloseFlight,
  onFlightInterrupt,
  onStaticState,
  onReset,
  seamHueAt,
  onSeamJoints,
  ref,
}: LiquidAnchorProps) {
  const geo = useMemo(
    () =>
      solveAnchorGeometry({
        buttonWidth,
        buttonHeight: buttonSize,
        panelWidth,
        panelHeight,
        gap,
        placement,
      }),
    [buttonWidth, buttonSize, panelWidth, panelHeight, gap, placement],
  );
  /* The engines are created ONCE and live in refs, so anything handed to
     them directly would be frozen at the first render. These refs are
     reassigned EVERY render, and the engines call through them, so the
     newest props always answer. */
  const hostRef = useRef({
    onOpenFlight,
    onCloseFlight,
    onFlightInterrupt,
    onStaticState,
    onReset,
    seamHueAt,
    onSeamJoints,
    onOpenChange,
  });
  hostRef.current = {
    onOpenFlight,
    onCloseFlight,
    onFlightInterrupt,
    onStaticState,
    onReset,
    seamHueAt,
    onSeamJoints,
    onOpenChange,
  };

  /* The frame this drop is standing on — the STAGE's, read from context. It
     only swaps which colours the palette hands over; every spring, blur and
     threshold is the same one on both frames. */
  const theme = useLiquidTheme();
  const themeRef = useLiquidThemeRef();
  const panelId = useId();
  const gooId = `liquid-anchor-goo-${useId().replace(/:/g, "")}`;
  /* The seam's three parts: a filter that keeps ONLY the rim, a mask made of
     it, and the gradient the rim is repainted with through the joint. */
  const blobsId = `${gooId}-blobs`;
  const rimOnlyId = `${gooId}-rim`;
  const rimMaskId = `${gooId}-mask`;
  const seamGradientId = `${gooId}-seam`;
  const rootRef = useRef<HTMLDivElement>(null);
  const gooRef = useRef<SVGSVGElement>(null);
  const bodiesRef = useRef<HTMLDivElement>(null);
  /* Circle or capsule rect, depending on the button's box. */
  const blobTriggerRef = useRef<SVGGraphicsElement | null>(null);
  const blobPanelRef = useRef<SVGPathElement>(null);
  const grabChainRefs = useRef<(SVGCircleElement | null)[]>([]);
  const triggerBodyRef = useRef<HTMLDivElement>(null);
  const panelBodyRef = useRef<SVGSVGElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const blurRef = useRef<SVGFEGaussianBlurElement>(null);
  const rimEdgeRef = useRef<SVGFEColorMatrixElement>(null);
  const innerEdgeRef = useRef<SVGFEColorMatrixElement>(null);
  const maskBlurRef = useRef<SVGFEGaussianBlurElement>(null);
  const maskRimEdgeRef = useRef<SVGFEColorMatrixElement>(null);
  const maskInnerEdgeRef = useRef<SVGFEColorMatrixElement>(null);
  const seamGradientRefs = useRef<(SVGRadialGradientElement | null)[]>([]);
  const seamPaintRefs = useRef<(SVGRectElement | null)[]>([]);
  const seamStopRefs = useRef<(SVGStopElement | null)[][]>([]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const iconRef = useRef<HTMLSpanElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  /* The panel-press squish, kept on a handle. It tweens the SAME property the
     open and close runs do (the panel's scale) and rings for half a second,
     so left loose it can still be writing while a toggle is trying to pour
     or collapse — two owners, one property, and whichever ticks last wins
     the frame. */
  const pressTweenRef = useRef<gsap.core.Tween | null>(null);
  const stretchRef = useRef<LiquidStretch | null>(null);
  const seamRef = useRef<LiquidSeam | null>(null);
  /* Whose border the grab is currently stretching — the finger's beads belong
     to it, so they cannot light a joint against their own body. */
  const grabbedOwnerRef = useRef("trigger");
  /* What each seam layer is painted with, so stops are written only when the
     answer genuinely changes — a colour snap is visible, and it should land
     exactly where the host's answer changes and nowhere else. */
  const layerPaintRef = useRef<(string | null)[]>([]);
  /* Mirrors isOpen for the engines' host callbacks, which are created once
     and must not close over a stale render's state. */
  const isOpenRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);

  const setOpen = useCallback((open: boolean) => {
    isOpenRef.current = open;
    setIsOpen(open);
    hostRef.current.onOpenChange?.(open);
  }, []);

  const getTriggerBits = useCallback(
    () => [blobTriggerRef.current, triggerBodyRef.current, iconRef.current],
    [],
  );

  const getPanelTrio = useCallback(
    () => [blobPanelRef.current, panelBodyRef.current, panelRef.current],
    [],
  );

  /* Blur + rim thresholds are ONE setting — see liquid/goo.ts. The mask
     carves its rim out of the same blur with the same pair of thresholds — a
     mask one setting behind would let the colour slip off the border it is
     supposed to be painted on. */
  const applyGooBlur = useCallback((blur: number, tl?: gsap.core.Timeline, at = 0) => {
    setGooBlur(
      { blur: blurRef.current, rim: rimEdgeRef.current, inner: innerEdgeRef.current },
      blur,
      tl,
      at,
    );
    setGooBlur(
      { blur: maskBlurRef.current, rim: maskRimEdgeRef.current, inner: maskInnerEdgeRef.current },
      blur,
      tl,
      at,
    );
  }, []);

  /* Exactly ONE shadow at any moment — the speed dial's rule. The goo casts
     its own while it owns the picture; the crisp bodies carry theirs on their
     container. At a handoff the bodies snap visible UNDER the still-opaque
     goo, so for the goo's fade both would cast — a doubled shadow that pulses
     dark. The goo's shadow switches off in the SAME frame the bodies snap on. */
  const setGooShadow = useCallback((on: boolean) => {
    if (gooRef.current) {
      gooRef.current.style.filter = on ? "var(--liquid-goo-shadow)" : "none";
    }
  }, []);

  const liquidOn = useCallback(
    (blur: number) => {
      setGooShadow(true);
      gsap.set(gooRef.current, { autoAlpha: 1 });
      gsap.set(bodiesRef.current, { autoAlpha: 0 });
      applyGooBlur(blur);
      rootRef.current?.setAttribute("data-liquid", "");
    },
    [applyGooBlur, setGooShadow],
  );

  useEffect(() => {
    gsap.set(getPanelTrio(), {
      scale: geo.restScale,
      rotation: -3,
      transformOrigin: `${geo.originX}px ${geo.originY}px`,
    });
    gsap.set([panelBodyRef.current, panelRef.current], { autoAlpha: 0 });
    gsap.set(blobTriggerRef.current, { transformOrigin: "50% 50%" });
    gsap.set(grabChainRefs.current, { scale: 0, transformOrigin: "50% 50%" });
    gsap.set(gooRef.current, { autoAlpha: 0 });
    gsap.set(bodiesRef.current, { autoAlpha: 1 });

    /* The engine runs on BOTH frames — see the speed dial for why: its
       report is not only paint, and the light frame hides the wash in the
       stylesheet rather than by going blind. */
    seamRef.current?.start();

    return () => {
      timelineRef.current?.kill();
      pressTweenRef.current?.kill();
      stretchRef.current?.kill();
      seamRef.current?.kill();
    };
    /* Mount only — see the speed dial: a re-run re-parks the panel at rest
       while `isOpen` still says open. `geo` is memoized on props that must
       not change over a mount, so it never retriggers this in practice. */
  }, [geo, getPanelTrio]);

  const setStaticState = useCallback(
    (open: boolean) => {
      gsap.set(getPanelTrio(), {
        scale: open ? 1 : geo.restScale,
        rotation: open ? 0 : -3,
        x: 0,
        y: 0,
      });
      gsap.set([panelBodyRef.current, panelRef.current], { autoAlpha: open ? 1 : 0 });
      gsap.set(blobPanelRef.current, { autoAlpha: 1 });
      gsap.set(getTriggerBits(), { scale: 1, x: 0, y: 0 });
      gsap.set(iconRef.current, { rotation: open ? iconSpin : 0 });
      gsap.set(gooRef.current, { autoAlpha: 0 });
      gsap.set(bodiesRef.current, { autoAlpha: 1 });
      hostRef.current.onReset?.();
      hostRef.current.onStaticState?.(open);
      rootRef.current?.removeAttribute("data-liquid");
      rootRef.current?.removeAttribute("data-grab");
    },
    [geo, getPanelTrio, getTriggerBits, iconSpin],
  );

  const clearInlineFills = useCallback(() => {
    [blobTriggerRef.current, blobPanelRef.current, ...grabChainRefs.current].forEach((blob) =>
      blob?.removeAttribute("fill"),
    );
  }, []);

  /* The grab is the family's ONE shared gesture (liquid/stretch.ts) — the
     speed dial's, verbatim. This component only tells the engine which pieces
     make up its picture and how to switch its goo on and hand it back off. */
  if (stretchRef.current === null) {
    stretchRef.current = createLiquidStretch({
      buttonSize,
      buttonWidth,
      auxLean: 0.14,
      anchor: () => rootRef.current,
      triggerBits: getTriggerBits,
      triggerStretchBits: () => [blobTriggerRef.current, triggerBodyRef.current],
      triggerIcon: () => iconRef.current,
      chain: () => grabChainRefs.current,
      auxTrio: () => getPanelTrio(),
      liquidOn: (target) => {
        grabbedOwnerRef.current = target === "trigger" ? "trigger" : "panel";
        liquidOn(GOO_BLUR_GRAB);
        /* data-grab gates the seam: this light is a gesture's feedback, not a
           state the component wears at rest. */
        rootRef.current?.setAttribute("data-grab", "");
        gooSfx.play("grab", { frame: themeRef.current });

        /* A grab that lands MID-FLIGHT takes the picture over: the open/close
           run would otherwise hand the picture back to the crisp bodies a few
           hundred milliseconds into the gesture and take the liquid with it.
           Killed, then walked to wherever it was heading, so nothing is
           stranded half-open. */
        if (timelineRef.current?.isActive()) {
          timelineRef.current.kill();
          const settled = isOpenRef.current;
          /* ON the component's own timeline, not as loose tweens. openMenu and
             closeMenu begin by killing exactly this reference; tweens started
             outside it survive that kill and keep writing toward the state the
             interrupted run was heading for — which is how a click that
             reopened mid-close ended with the panel set visible and then
             dragged back to nothing a tenth of a second later. */
          const settle = gsap.timeline();
          timelineRef.current = settle;
          settle.to(
            getPanelTrio(),
            {
              scale: settled ? 1 : geo.restScale,
              rotation: settled ? 0 : -3,
              duration: 0.16,
              ease: OUT_STRONG,
              overwrite: "auto",
            },
            0,
          );
          settle.to(
            [panelBodyRef.current, panelRef.current],
            { autoAlpha: settled ? 1 : 0, duration: 0.12, ease: OUT_STRONG, overwrite: "auto" },
            0,
          );
          settle.to(
            iconRef.current,
            { rotation: settled ? iconSpin : 0, duration: 0.16, ease: OUT_STRONG, overwrite: "auto" },
            0,
          );
          hostRef.current.onFlightInterrupt?.(settle, settled);
        }
        /* The shrunk panel parks INSIDE the circle while the menu is closed —
           and it must sit the grab out: it cannot ride the trigger's lean, so
           left in the goo it pokes out of the moving silhouette as a hump.
           openMenu/closeMenu re-arm the alpha. */
        gsap.set(blobPanelRef.current, {
          autoAlpha: target === "trigger" && !isOpenRef.current ? 0 : 1,
        });
      },
      handoff: (tl, at) => {
        gooSfx.play("release", { frame: themeRef.current });
        /* The crisp bodies SNAP on underneath the still-opaque goo — the two
           pictures are identical, so nothing changes on screen — and only the
           goo fades. The goo's shadow hands over to the bodies' in the same
           frame, so the shadow never doubles during the fade. */
        tl.set(bodiesRef.current, { autoAlpha: 1 }, at);
        tl.call(() => setGooShadow(false), undefined, at);
        tl.to(gooRef.current, { autoAlpha: 0, duration: 0.15, ease: "power1.out" }, at);
        applyGooBlur(GOO_BLUR_REST, tl, at + 0.16);
        tl.call(() => setGooShadow(true), undefined, at + 0.16);
        tl.call(
          () => {
            rootRef.current?.removeAttribute("data-liquid");
            rootRef.current?.removeAttribute("data-grab");
            clearInlineFills();
            hostRef.current.onReset?.();
          },
          undefined,
          at + 0.15,
        );
      },
    });
  }
  const stretch = stretchRef.current;

  if (seamRef.current === null) {
    /* The joint's colour is the host's answer for the contact point, asked in
       the panel's own coordinates; layers only rewrite their stops when that
       answer changes, so the snap lands exactly at the host's boundary. */
    const paintLayer = (index: number, at: { x: number; y: number }) => {
      const stops = seamStopRefs.current[index];
      if (!stops) {
        return;
      }
      const local = { x: at.x - geo.panelGooX, y: at.y - geo.panelGooY };
      const paint = hostRef.current.seamHueAt?.(local) ?? "var(--liquid-seam)";
      layerPaintRef.current[index] = paint;
      stops.forEach((stop) => stop?.setAttribute("stop-color", paint));
    };
    seamRef.current = createLiquidSeam({
      anchor: () => rootRef.current,
      parts: () => [
        /* A round trigger is measured as the disc it is; a capsule hands the
           engine its rounded wall, same as the panel's. */
        buttonWidth === buttonSize
          ? { blob: blobTriggerRef.current, owner: "trigger" }
          : {
              blob: blobTriggerRef.current,
              owner: "trigger",
              rect: {
                x: geo.triggerX,
                y: geo.triggerY,
                width: buttonWidth,
                height: buttonSize,
                radius: buttonSize / 2,
              },
            },
        {
          blob: blobPanelRef.current,
          owner: "panel",
          rect: {
            x: geo.panelGooX,
            y: geo.panelGooY,
            width: panelWidth,
            height: panelHeight,
            radius: panelRadius,
          },
        },
        ...grabChainRefs.current.map((blob) => ({ blob, owner: grabbedOwnerRef.current })),
      ],
      layers: () =>
        SEAM_LAYERS.map((_, index) => ({
          gradient: seamGradientRefs.current[index] ?? null,
          paint: seamPaintRefs.current[index] ?? null,
        })),
      paint: (index, _owner, at) => paintLayer(index, at),
      repaint: (index, _owner, at) => {
        const local = { x: at.x - geo.panelGooX, y: at.y - geo.panelGooY };
        const paint = hostRef.current.seamHueAt?.(local) ?? "var(--liquid-seam)";
        if (paint !== layerPaintRef.current[index]) {
          paintLayer(index, at);
        }
      },
      joints: (joints) => {
        if (!hostRef.current.onSeamJoints) {
          return;
        }
        hostRef.current.onSeamJoints(
          joints.map((joint) =>
            joint.x === undefined || joint.y === undefined
              ? joint
              : { ...joint, x: joint.x - geo.panelGooX, y: joint.y - geo.panelGooY },
          ),
        );
      },
    });
  }

  /* A press inside the panel is felt by the WHOLE dropdown: the liquid mass
     gives a touch — sinking toward the button it hangs from — and springs
     back to its own shape the moment the finger lets go. Crisp transforms,
     no goo: the deformation is a couple of percent, and the border under it
     never changes. */
  const pressPanel = useCallback(() => {
    if (prefersReducedMotion()) {
      return;
    }
    pressTweenRef.current?.kill();
    pressTweenRef.current = gsap.to(getPanelTrio(), {
      scaleX: 0.985,
      scaleY: 0.96,
      duration: 0.12,
      ease: OUT_STRONG,
      overwrite: "auto",
    });
  }, [getPanelTrio]);

  const releasePanelPress = useCallback(() => {
    if (prefersReducedMotion()) {
      return;
    }
    pressTweenRef.current?.kill();
    pressTweenRef.current = gsap.to(getPanelTrio(), {
      scaleX: 1,
      scaleY: 1,
      duration: 0.55,
      ease: SPRING,
      overwrite: "auto",
    });
  }, [getPanelTrio]);

  const openMenu = useCallback(() => {
    timelineRef.current?.kill();
    pressTweenRef.current?.kill();
    stretch.kill();
    setOpen(true);

    if (prefersReducedMotion()) {
      setStaticState(true);
      return;
    }

    clearInlineFills();
    hostRef.current.onReset?.();
    gooSfx.play("open", { frame: themeRef.current });
    liquidOn(GOO_BLUR_ACTIVE);
    rootRef.current?.removeAttribute("data-grab");
    const triggerBits = getTriggerBits();
    const tl = gsap.timeline();
    timelineRef.current = tl;

    tl.set([panelBodyRef.current, panelRef.current], { autoAlpha: 1 }, 0);
    /* Re-arm the panel blob a closed-state grab may have hidden. */
    tl.set(blobPanelRef.current, { autoAlpha: 1 }, 0);
    tl.set(getPanelTrio(), { x: 0, y: 0 }, 0);
    tl.set([blobTriggerRef.current, triggerBodyRef.current], { rotation: 0 }, 0);
    tl.to(
      grabChainRefs.current,
      { x: 0, y: 0, scale: 0, duration: 0.14, ease: OUT_STRONG, overwrite: "auto" },
      0,
    );

    /* The button swells as the drop gathers, then shakes it off... */
    tl.to(triggerBits, { x: 0, y: 0, scale: 1.16, duration: 0.13, ease: OUT_STRONG }, 0);
    tl.to(triggerBits, { scale: 1, duration: 0.34, ease: SPRING }, 0.15);
    /* ...the icon turns itself over on the house spring... */
    tl.to(iconRef.current, { rotation: iconSpin, duration: 0.34, ease: SPRING }, 0.02);

    /* ...and the dropdown oozes out, then fires on the pop spring — swinging
       upright from its resting tilt, jelly phase-lag included. */
    const trio = getPanelTrio();
    tl.to(trio, { scale: 0.42, duration: 0.14, ease: "power1.inOut" }, 0.03);
    tl.to(trio, { scaleY: 1, rotation: 0, duration: 0.26, ease: POP }, 0.17);
    tl.to(trio, { scaleX: 1, duration: 0.26, ease: POP }, 0.2);

    /* The host's content beats ride the same clock. */
    hostRef.current.onOpenFlight?.(tl);

    /* Hand back to the crisp picture at full blur — no rim thinning. The
       bodies snap on UNDER the still-opaque goo; the shadow changes hands in
       the same frame (see setGooShadow). */
    tl.set(bodiesRef.current, { autoAlpha: 1 }, 0.47);
    tl.call(() => setGooShadow(false), undefined, 0.47);
    tl.to(gooRef.current, { autoAlpha: 0, duration: 0.16, ease: "power1.out" }, 0.47);
    applyGooBlur(GOO_BLUR_REST, tl, 0.64);
    tl.call(() => setGooShadow(true), undefined, 0.64);
    tl.call(() => rootRef.current?.removeAttribute("data-liquid"), undefined, 0.63);
  }, [applyGooBlur, clearInlineFills, getPanelTrio, getTriggerBits, iconSpin, liquidOn, setGooShadow, setOpen, setStaticState, stretch, themeRef]);

  const closeMenu = useCallback(
    (fromTrigger: boolean) => {
      timelineRef.current?.kill();
      pressTweenRef.current?.kill();
      stretch.kill();
      setOpen(false);

      if (prefersReducedMotion()) {
        setStaticState(false);
        return;
      }

      clearInlineFills();
      hostRef.current.onReset?.();
      gooSfx.play("close", { frame: themeRef.current });
      liquidOn(GOO_BLUR_ACTIVE);
      rootRef.current?.removeAttribute("data-grab");
      const triggerBits = getTriggerBits();
      const tl = gsap.timeline();
      timelineRef.current = tl;

      /* Re-arm the panel blob a closed-state grab may have hidden. */
      tl.set(blobPanelRef.current, { autoAlpha: 1 }, 0);
      tl.to(iconRef.current, { rotation: 0, duration: 0.22, ease: SPRING }, 0);
      tl.set([blobTriggerRef.current, triggerBodyRef.current], { rotation: 0 }, 0);
      tl.to(triggerBits, { x: 0, y: 0, duration: 0.1, ease: OUT_STRONG }, 0);
      tl.to(
        grabChainRefs.current,
        { x: 0, y: 0, scale: 0, duration: 0.1, ease: OUT_STRONG, overwrite: "auto" },
        0,
      );

      /* One fast dive: the drop crashes ONTO the button (a flash of merged
         mass around 90ms), gets drunk in immediately, and the splat carries
         the rest of the story. */
      const trio = getPanelTrio();
      tl.to(trio, { x: 0, y: 0, duration: 0.1, ease: OUT_STRONG }, 0);
      tl.to(trio, { scaleX: 0.35, duration: 0.08, ease: MORPH }, 0);
      tl.to(trio, { scaleY: 0.35, rotation: -3, duration: 0.08, ease: MORPH }, 0.015);
      tl.to(trio, { scale: geo.restScale, y: geo.diveY, duration: 0.06, ease: "power2.in" }, 0.1);
      tl.set(trio, { y: 0 }, 0.17);
      tl.set([panelBodyRef.current, panelRef.current], { autoAlpha: 0 }, 0.17);

      /* The host's content goes out on the same dive. */
      hostRef.current.onCloseFlight?.(tl);

      if (fromTrigger) {
        tl.to(triggerBits, { scale: 1, duration: 0.1, ease: SPRING }, 0);
      }

      tl.to(
        triggerBits,
        {
          keyframes: [
            { scaleX: 1.18, scaleY: 0.84, duration: 0.05, ease: "power2.out" },
            { scaleX: 0.95, scaleY: 1.06, duration: 0.07, ease: "power1.inOut" },
            { scaleX: 1, scaleY: 1, duration: 0.24, ease: SPRING },
          ],
          overwrite: "auto",
        },
        0.14,
      );

      tl.set(bodiesRef.current, { autoAlpha: 1 }, 0.22);
      tl.call(() => setGooShadow(false), undefined, 0.22);
      tl.to(gooRef.current, { autoAlpha: 0, duration: 0.1, ease: "power1.out" }, 0.22);
      applyGooBlur(GOO_BLUR_REST, tl, 0.33);
      tl.call(() => setGooShadow(true), undefined, 0.33);
      tl.call(() => rootRef.current?.removeAttribute("data-liquid"), undefined, 0.32);
    },
    [applyGooBlur, clearInlineFills, geo, getPanelTrio, getTriggerBits, liquidOn, setGooShadow, setOpen, setStaticState, stretch, themeRef],
  );

  const toggleMenu = useCallback(() => {
    if (stretch.consumeClick()) {
      return;
    }
    if (isOpenRef.current) {
      closeMenu(true);
    } else {
      openMenu();
    }
  }, [closeMenu, openMenu, stretch]);

  useImperativeHandle(
    ref,
    () => ({
      pressPanel,
      releasePanelPress,
      consumeClick: () => stretch.consumeClick(),
      close: () => closeMenu(false),
      isOpen: () => isOpenRef.current,
    }),
    [closeMenu, pressPanel, releasePanelPress, stretch],
  );

  /* The gesture itself lives in the shared engine — these are just the wires
     from React's pointer events into it. */
  const releasePress = useCallback(() => stretch.release(), [stretch]);

  const handleTriggerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      stretch.beginGrab("trigger", event, { x: 0, y: 0 });
    },
    [stretch],
  );

  /* Grabbing the panel: same sponge, measured from the grab point itself.
     But NOT from the host's interactive content — a press there is that
     element's gesture: the pointer capture a grab takes would retarget the
     click to the panel and the element would never hear it. Content presses;
     the panel's own padding grabs. */
  const handlePanelPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!isOpenRef.current) {
        return;
      }
      if ((event.target as Element).closest(grabExclude)) {
        return;
      }
      const anchorRect = rootRef.current?.getBoundingClientRect();
      if (!anchorRect) {
        return;
      }
      stretch.beginGrab(0, event, {
        x: event.clientX - (anchorRect.left + buttonWidth / 2),
        y: event.clientY - (anchorRect.top + buttonSize / 2),
      });
    },
    [buttonSize, buttonWidth, grabExclude, stretch],
  );

  const handleGrabPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => stretch.pointerMove(event),
    [stretch],
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) {
        return;
      }
      if (outsideIgnore && (event.target as Element).closest?.(outsideIgnore)) {
        return;
      }
      closeMenu(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMenu(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeMenu, isOpen, outsideIgnore]);

  /* The stylesheet's sizes are the 32px lab defaults; the solved geometry
     overrides every size-dependent number inline, so one stylesheet serves
     any button and panel box. The panel's box is anchored off whichever
     button edge it hangs from. */
  const panelBoxStyle = {
    left: geo.panelLeft,
    width: panelWidth,
    height: panelHeight,
    ...(geo.side === "top" ? { bottom: buttonSize + gap } : { top: buttonSize + gap }),
  };

  return (
    <div
      ref={rootRef}
      className={styles.anchor}
      style={{ width: buttonWidth, height: buttonSize }}
      data-theme={theme}
    >
      {/* Layer 0: the host's backdrop — painted BEFORE every body, so its
          pieces fly BEHIND the dropdown. */}
      {backdrop}

      {/* Layer 1: crisp bodies — the resting picture. */}
      <div ref={bodiesRef} className={styles.bodies} aria-hidden="true">
        <div
          ref={triggerBodyRef}
          className={styles.triggerBody}
          style={{ width: buttonWidth, height: buttonSize, borderRadius: buttonSize / 2 }}
        />
        <svg
          ref={panelBodyRef}
          className={styles.panelBody}
          style={panelBoxStyle}
          width={panelWidth}
          height={panelHeight}
          viewBox={`0 0 ${panelWidth} ${panelHeight}`}
          focusable="false"
        >
          <path
            className={styles.panelBodyShape}
            d={squirclePath(0.5, 0.5, panelWidth - 1, panelHeight - 1, panelRadius)}
          />
        </svg>
      </div>

      {/* Layer 2: the liquid. */}
      <svg
        ref={gooRef}
        className={styles.goo}
        width={geo.gooWidth}
        height={geo.gooHeight}
        viewBox={`0 0 ${geo.gooWidth} ${geo.gooHeight}`}
        /* The stylesheet fixes the lab canvas's box, which BEATS the width/
           height attributes — without the inline sizes a differing viewBox
           gets squeezed and the whole liquid picture lands scaled and
           shifted, snapping into place when the crisp bodies take over. */
        style={{
          width: geo.gooWidth,
          height: geo.gooHeight,
          right: geo.gooRight,
          bottom: geo.gooBottom,
          filter: "var(--liquid-goo-shadow)",
        }}
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {/* The filter region is the WHOLE canvas, in user units — not a
              percentage of the group's bounding box. A percentage region is
              measured off whatever the blobs currently occupy, and at rest
              that is one small circle: 15% of it is a few px of margin, while
              the grab blur needs three σ — 15px — before its tail reaches
              zero. Everything past that margin was cut off, so a pulled
              finger lost the soft outside of its head and its rim died on a
              straight edge. It also moved: the box grows as the finger
              extends, so the crop crawled while you dragged. A fixed region
              does neither. */}
          <filter
            id={gooId}
            filterUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={geo.gooWidth}
            height={geo.gooHeight}
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur
              ref={blurRef}
              in="SourceGraphic"
              stdDeviation={GOO_BLUR_REST}
              result="blur"
            />
            {/* The outer contour IS the border's outer edge; the inner one is
                a hair inside it, and the sliver between them is the rim that
                stands in for the 1px CSS border. Both offsets ride
                GOO_THRESHOLDS — they are re-solved for every blur the liquid
                runs at, so the border keeps its weight and its place whether
                the button is resting, opening or being pulled. */}
            <feColorMatrix
              ref={rimEdgeRef}
              in="blur"
              type="matrix"
              values={gooThreshold(GOO_RIM_THRESHOLDS[GOO_BLUR_REST][0])}
              result="goo"
            />
            <feColorMatrix
              ref={innerEdgeRef}
              in="blur"
              type="matrix"
              values={gooThreshold(GOO_RIM_THRESHOLDS[GOO_BLUR_REST][1])}
              result="inner"
            />
            {/* The rim's colour is the theme's, read off the anchor: the
                flood has to be the SAME solid the crisp CSS border wears, or
                the two pictures the component crossfades between would not
                match. */}
            <feFlood style={{ floodColor: "var(--liquid-rim)" }} result="rimColor" />
            <feComposite in="rimColor" in2="goo" operator="in" result="rimFull" />
            <feMerge>
              <feMergeNode in="rimFull" />
              <feMergeNode in="inner" />
            </feMerge>
          </filter>

          {/* The SAME chain again, and it has to stay the same: one blur, one
              pair of thresholds, so the sliver this carves is the exact sliver
              the goo paints. Here the sliver is flooded WHITE and the interior
              is dropped, which makes it a mask of the border and nothing else
              — the hue can then be laid over the rim without ever spilling
              onto the drop's face or the frame behind it. */}
          <filter
            id={rimOnlyId}
            filterUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={geo.gooWidth}
            height={geo.gooHeight}
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur
              ref={maskBlurRef}
              in="SourceGraphic"
              stdDeviation={GOO_BLUR_REST}
              result="blur"
            />
            <feColorMatrix
              ref={maskRimEdgeRef}
              in="blur"
              type="matrix"
              values={gooThreshold(GOO_RIM_THRESHOLDS[GOO_BLUR_REST][0])}
              result="outer"
            />
            <feColorMatrix
              ref={maskInnerEdgeRef}
              in="blur"
              type="matrix"
              values={gooThreshold(GOO_RIM_THRESHOLDS[GOO_BLUR_REST][1])}
              result="inner"
            />
            <feComposite in="outer" in2="inner" operator="out" result="rimOnly" />
            <feFlood floodColor="#ffffff" result="white" />
            <feComposite in="white" in2="rimOnly" operator="in" />
          </filter>

          <mask
            id={rimMaskId}
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={geo.gooWidth}
            height={geo.gooHeight}
          >
            {/* The same blobs, drawn a second time through the rim filter —
                a <use> instance, so the mask cannot drift from the picture:
                every tween that moves a drop moves its mask with it. */}
            <g filter={`url(#${rimOnlyId})`}>
              <use href={`#${blobsId}`} />
            </g>
          </mask>

          {/* The joint's paint: the host's colour at the seam, dying out by
              OPACITY along each border — the rim's own colour simply shows
              through where the light ends, so the walk out of a joint is
              always clean hue over rim, never a muddy mix of the two. */}
          {SEAM_LAYERS.map((layer) => (
            <radialGradient
              key={layer}
              ref={(el) => {
                seamGradientRefs.current[layer] = el;
              }}
              id={`${seamGradientId}-${layer}`}
              gradientUnits="userSpaceOnUse"
              cx={geo.triggerCX}
              cy={geo.triggerCY}
              r={SEAM_RADIUS}
            >
              {[
                { offset: 0, alpha: 1 },
                { offset: 55, alpha: 0.9 },
                { offset: 100, alpha: 0 },
              ].map(({ offset, alpha }, stop) => (
                <stop
                  key={offset}
                  ref={(el) => {
                    seamStopRefs.current[layer] = seamStopRefs.current[layer] ?? [];
                    seamStopRefs.current[layer][stop] = el;
                  }}
                  offset={`${offset}%`}
                  stopColor="var(--liquid-seam)"
                  stopOpacity={alpha}
                />
              ))}
            </radialGradient>
          ))}
        </defs>
        <g filter={`url(#${gooId})`}>
          <g id={blobsId}>
            {/* The trigger's drop: a true circle when round, a rect with
                circular corners when a capsule — the same stadium shape the
                crisp body's border-radius draws, so the goo↔crisp handoff
                stays pixel-identical. */}
            {buttonWidth === buttonSize ? (
              <circle
                ref={(el) => {
                  blobTriggerRef.current = el;
                }}
                className={styles.blob}
                cx={geo.triggerCX}
                cy={geo.triggerCY}
                r={buttonSize / 2}
              />
            ) : (
              <rect
                ref={(el) => {
                  blobTriggerRef.current = el;
                }}
                className={styles.blob}
                x={geo.triggerX}
                y={geo.triggerY}
                width={buttonWidth}
                height={buttonSize}
                rx={buttonSize / 2}
              />
            )}
            {GRAB_CHAIN.map((link) => (
              <circle
                key={link.follow}
                ref={(el) => {
                  grabChainRefs.current[GRAB_CHAIN.indexOf(link)] = el;
                }}
                className={styles.blob}
                cx={geo.triggerCX}
                cy={geo.triggerCY}
                r={11}
              />
            ))}
            <path
              ref={blobPanelRef}
              className={styles.blob}
              d={squirclePath(geo.panelGooX, geo.panelGooY, panelWidth, panelHeight, panelRadius)}
            />
          </g>
        </g>

        {/* The hue rides the border itself: a full-canvas wash of the seam
            gradient, cut down to the rim by the mask. Its opacity is the
            engine's only output — where the joint is and how strong it is are
            in the gradient's own center and radius. */}
        {SEAM_LAYERS.map((layer) => (
          <rect
            key={layer}
            ref={(el) => {
              seamPaintRefs.current[layer] = el;
            }}
            className={styles.seam}
            x="0"
            y="0"
            width={geo.gooWidth}
            height={geo.gooHeight}
            fill={`url(#${seamGradientId}-${layer})`}
            mask={`url(#${rimMaskId})`}
          />
        ))}
      </svg>

      {/* Layer 3: the host's content above the liquid. The box is the
          shell's; everything inside it — layout, padding, roles — is the
          children's. */}
      <div
        id={panelId}
        ref={panelRef}
        className={styles.panel}
        style={{ ...panelBoxStyle, padding: 0 }}
        inert={!isOpen}
        onPointerDown={handlePanelPointerDown}
        onPointerMove={handleGrabPointerMove}
        onPointerUp={releasePress}
        onPointerCancel={releasePress}
      >
        {children}
      </div>

      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        style={{ borderRadius: buttonSize / 2 }}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={panelId}
        aria-label={triggerLabel}
        onClick={toggleMenu}
        onPointerDown={handleTriggerPointerDown}
        onPointerMove={handleGrabPointerMove}
        onPointerUp={releasePress}
        onPointerLeave={releasePress}
        onPointerCancel={releasePress}
      >
        <span ref={iconRef} className={styles.triggerIcon}>
          {triggerIcon}
        </span>
      </button>
    </div>
  );
}
