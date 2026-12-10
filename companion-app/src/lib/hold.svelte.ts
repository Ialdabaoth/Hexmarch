// Tap a roll for a plain roll. Press and hold to turn the button black and bring up what the rules offer for it
// (rules.json "modifiers"):
// - "slide": the spectrum's steps, better ones above the button and worse ones below, drawn in the button's own
//   shape; slide onto one and let go to roll at that step. Letting go on the held button makes a plain roll;
//   anywhere else cancels.
// - "pick": a panel of checkboxes that stays open after letting go; tick any and press Roll.
// Rules that offer nothing make holding the same as tapping. Keyboard users get a plain roll from Enter or Space.

import type { RollModifiers, Ruleset } from '../rules/rules';
import type { MagicEntry } from '../equipment/equipment';
import { offset, picksMod, PLAIN, stepMod, type RollMod } from './roll-mods';

const HOLD_MS = 350;
const SLOP = 10; // px of movement allowed before a press counts as a scroll
const GAP = 18; // px between the held button and each choice
const MIN_H = 40; // short buttons get taller choices, so the label clears the arrow

// A spectrum step drawn beside the held button: `n` places from the middle, + above; `dy` from the button's centre.
export interface HoldStep {
  id: string;
  label: string;
  n: number;
  dy: number;
}

// A choice a held action offers; with a card (its rules and magic entry), the panel shows the module's card for it.
export interface Choice {
  id: string;
  label: string;
  card?: { rules: Ruleset; entry: MagicEntry };
}

// The open menu, drawn by HoldMenu.svelte. x and y are the held button's centre; w, h and radius copy its frame.
export const holdMenu = $state({
  open: false as false | 'slide' | 'pick' | 'choose',
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  radius: '0px',
  steps: [] as HoldStep[],
  hover: null as string | null,
  picks: [] as { id: string; label: string; about?: string }[],
  ticked: [] as string[],
  // "choose": what a held action can be done as (a prepared slot's casts); tapping one does it.
  choices: [] as Choice[],
  choose: (_id: string) => {},
  // Rolls the ticked picks and closes the panel.
  roll: () => {},
  close: () => {}
});

// Where each step of the spectrum sits: the nearest ones a gap away from the button, the rest stacked beyond.
export function stepPlaces(m: RollModifiers, buttonH: number, h: number): HoldStep[] {
  const first = buttonH / 2 + GAP + h / 2;
  return (m.spectrum ?? [])
    .map((s) => ({ id: s.id, label: s.label, n: offset(m, s.id) }))
    .filter((s) => s.n !== 0)
    .map((s) => ({ ...s, dy: -Math.sign(s.n) * (first + (Math.abs(s.n) - 1) * (h + GAP)) }));
}

// Generous targets: anywhere past halfway toward the nearest choice, within a thumb's width sideways, then the
// nearest choice on that side.
export function hoverAt(steps: HoldStep[], dx: number, dy: number, w: number): string | null {
  if (Math.abs(dx) > w / 2 + 40) return null;
  const side = steps.filter((s) => Math.sign(s.dy) === Math.sign(dy));
  const near = side.reduce<HoldStep | null>((a, s) => (!a || Math.abs(s.dy) < Math.abs(a.dy) ? s : a), null);
  if (!near || Math.abs(dy) < Math.abs(near.dy) / 2) return null;
  return side.reduce((a, s) => (Math.abs(s.dy - dy) < Math.abs(a.dy - dy) ? s : a)).id;
}

export interface HoldArgs {
  mods: RollModifiers;
  onroll: (m: RollMod) => void;
}

export function holdRoll(node: HTMLElement, args: HoldArgs) {
  let a = args;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;
  let held = false;
  let swallowClick = false;

  const offers = () => (a.mods.hold === 'pick' ? (a.mods.picks?.length ? 'pick' : null) : (a.mods.spectrum?.length ?? 0) > 1 ? 'slide' : null);

  const reset = () => {
    clearTimeout(timer);
    start = null;
    if (held) {
      if (holdMenu.open === 'slide') holdMenu.open = false;
      holdMenu.hover = null;
      node.classList.remove('held');
    }
    held = false;
  };

  const place = () => {
    const box = node.getBoundingClientRect();
    const w = box.width;
    const h = Math.max(box.height, MIN_H);
    const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
    return { box, w, h, x: clamp(box.left + box.width / 2, w / 2 + 8, window.innerWidth - w / 2 - 8), clamp };
  };

  const openSlide = () => {
    const { box, w, h, x, clamp } = place();
    const steps = stepPlaces(a.mods, box.height, h);
    // Keep every choice on screen when the button is near an edge.
    const up = Math.max(0, ...steps.map((s) => -s.dy));
    const down = Math.max(0, ...steps.map((s) => s.dy));
    Object.assign(holdMenu, {
      open: 'slide',
      x,
      y: clamp(box.top + box.height / 2, up + h / 2 + 8, window.innerHeight - down - h / 2 - 8),
      w,
      h,
      radius: getComputedStyle(node).borderRadius || '0px',
      steps,
      hover: null
    });
  };

  const openPick = () => {
    const { box, x } = place();
    Object.assign(holdMenu, {
      open: 'pick',
      x,
      y: box.top + box.height / 2,
      w: box.width,
      h: box.height,
      picks: (a.mods.picks ?? []).map((p) => ({ id: p.id, label: p.label, about: p.about })),
      ticked: [],
      roll: () => {
        const m = picksMod(a.mods, holdMenu.ticked);
        holdMenu.open = false;
        a.onroll(m);
      },
      close: () => {
        holdMenu.open = false;
      }
    });
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || (node as HTMLButtonElement).disabled || !offers()) return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      held = true;
      swallowClick = true;
      if (offers() === 'pick') openPick();
      else openSlide();
      node.classList.add('held');
      try { node.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      window.getSelection()?.removeAllRanges();
      navigator.vibrate?.(10);
    }, HOLD_MS);
  };

  const move = (e: PointerEvent) => {
    if (!start) return;
    if (held && holdMenu.open === 'slide') holdMenu.hover = hoverAt(holdMenu.steps, e.clientX - holdMenu.x, e.clientY - holdMenu.y, holdMenu.w);
    else if (!held && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) reset();
  };

  const up = (e: PointerEvent) => {
    if (held && holdMenu.open === 'slide') {
      const box = node.getBoundingClientRect();
      const onButton = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
      if (holdMenu.hover) a.onroll(stepMod(a.mods, holdMenu.hover));
      else if (onButton) a.onroll(PLAIN);
    }
    reset();
  };

  // Stop the page from scrolling while the menu is open.
  const touchmove = (e: TouchEvent) => {
    if (held) e.preventDefault();
  };

  const click = (e: MouseEvent) => {
    e.preventDefault();
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    a.onroll(PLAIN);
  };

  const contextmenu = (e: Event) => e.preventDefault();
  // Belt and braces for iOS: refuse to start a selection, and drop any that slipped in.
  const selectstart = (e: Event) => e.preventDefault();

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', reset);
  node.addEventListener('touchmove', touchmove, { passive: false });
  node.addEventListener('click', click);
  node.addEventListener('contextmenu', contextmenu);
  node.addEventListener('selectstart', selectstart);
  node.classList.add('holdable');

  return {
    update(next: HoldArgs) {
      a = next;
    },
    destroy() {
      reset();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', reset);
      node.removeEventListener('touchmove', touchmove);
      node.removeEventListener('click', click);
      node.removeEventListener('contextmenu', contextmenu);
      node.removeEventListener('selectstart', selectstart);
    }
  };
}

// An action button with choices (a prepared slot's casts, the first being the default; Heph 2026-12-10: "make them
// work like the easy/hard options on the rollers"). Tap does the default; press and hold opens a panel of the
// choices, which stays open after letting go: tap one to do it. With one choice or none, holding is a tap.
export interface ChooseArgs {
  choices: () => Choice[];
  onpick: (id?: string) => void;
}

// Opens the choose panel over a button: the module's cards when every choice has one, else a list.
export function openChoose(node: HTMLElement, list: Choice[], onpick: (id: string) => void) {
  const box = node.getBoundingClientRect();
  Object.assign(holdMenu, {
    open: 'choose',
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
    w: box.width,
    h: box.height,
    choices: list,
    choose: (id: string) => {
      holdMenu.open = false;
      onpick(id);
    },
    close: () => {
      holdMenu.open = false;
    }
  });
}

// Choices shown as cards are opened by a tap too, even one alone (Heph 2026-12-10: "even when there aren't multiple
// options, clicking 'use' should make the spell card popup so the player can read it").
const asCards = (list: Choice[]) => list.length > 0 && list.every((c) => c.card);

export function holdChoose(node: HTMLElement, args: ChooseArgs) {
  let a = args;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;
  let swallowClick = false;

  const reset = () => {
    clearTimeout(timer);
    start = null;
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || (node as HTMLButtonElement).disabled) return;
    const list = a.choices();
    if (list.length < 2) return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      swallowClick = true;
      openChoose(node, list, (id) => a.onpick(id));
      node.classList.add('held');
      window.getSelection()?.removeAllRanges();
      navigator.vibrate?.(10);
      start = null;
    }, HOLD_MS);
  };
  const move = (e: PointerEvent) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) reset();
  };
  const click = (e: MouseEvent) => {
    e.preventDefault();
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    const list = a.choices();
    if (asCards(list)) openChoose(node, list, (id) => a.onpick(id));
    else a.onpick();
  };
  const contextmenu = (e: Event) => e.preventDefault();
  const selectstart = (e: Event) => e.preventDefault();
  // The button stays black while its panel is open.
  const unheld = $effect.root(() => {
    $effect(() => {
      if (holdMenu.open !== 'choose') node.classList.remove('held');
    });
  });

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', reset);
  node.addEventListener('pointercancel', reset);
  node.addEventListener('click', click);
  node.addEventListener('contextmenu', contextmenu);
  node.addEventListener('selectstart', selectstart);
  node.classList.add('holdable');

  return {
    update(next: ChooseArgs) {
      a = next;
    },
    destroy() {
      reset();
      unheld();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', reset);
      node.removeEventListener('pointercancel', reset);
      node.removeEventListener('click', click);
      node.removeEventListener('contextmenu', contextmenu);
      node.removeEventListener('selectstart', selectstart);
    }
  };
}
