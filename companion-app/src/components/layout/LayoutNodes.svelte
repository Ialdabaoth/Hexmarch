<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { Action, Check, LNode, Widget } from '../../lib/layout/parse';
  import type { Scope } from '../../lib/layout/values';
  import type { RollMod } from '../../lib/roll-mods';
  import type { RollModifiers } from '../../rules/rules';
  import type { Choice } from '../../lib/hold.svelte';

  // What the surface around a layout wires in: rolls, the Companion's own editors, the portrait.
  export interface LayoutFrame {
    // Undefined on a printout: roll buttons are then plain text.
    roll?: (check: Check, value: unknown, opts: { label?: string; min?: number; mod?: RollMod }) => void;
    // What holding a roll button offers, by its check (the rules' "modifiers"); left out, holding is a plain roll.
    modifiers?: (check: Check) => RollModifiers;
    // An action's handler gets the tapped value and, when one was chosen by holding, the choice's id.
    actions: Partial<Record<Action, (value: unknown, choice?: string) => void>>;
    // What holding an action offers (a prepared slot's casts, the default first); left out, holding is a tap.
    choices?: Partial<Record<Action, (value: unknown) => Choice[]>>;
    portrait?: Snippet<[string]>;
    // The Companion's own editors a screen layout places (hexmarch-widget); left out, they show nothing.
    widgets?: Partial<Record<Widget, Snippet<[unknown]>>>;
    // The picker for a rules slot (hexmarch-slot): the slot's id.
    slot?: Snippet<[string]>;
    // The value a quick popup was opened with (the link's key: a slot, a circle), handed to its widgets.
    value?: unknown;
    // Deep links (hexmarch-go): open the screen sheet at a panel or spot, or first the quick popup. Undefined in print.
    go?: (to: string, quick: string | undefined, value: unknown) => void;
    // Values a layout may change (hexmarch-do verb add/set, hexmarch-field), by key ("me.hp"); left out, nothing is editable.
    // roll: roll-and-change (by="-1d6"): roll the dice, log them under label, add the total (negative dice take away).
    edit?: { can: (key: string) => boolean; set: (key: string, value: number) => void; roll?: (key: string, dice: string, label?: string) => void };
    // Closes the quick popup (hexmarch-do verb="close").
    close?: () => void;
    // Opens the picker for a rules slot (hexmarch-do verb="pick"): the slot's id.
    pick?: (slot: string) => void;
    // Folding panels (hexmarch-panel) on the screen; without it a panel is a plain section, always open.
    panels?: { open: (name: string) => boolean; toggle: (name: string, open: boolean) => void };
  }
</script>

<script lang="ts">
  import Self from './LayoutNodes.svelte';
  import PageRef from '../PageRef.svelte';
  import RichText from '../RichText.svelte';
  import { holdChoose, holdRoll } from '../../lib/hold.svelte';
  import { lookup, show, truthy } from '../../lib/layout/values';

  let { nodes, scope, frame }: { nodes: LNode[]; scope: Scope; frame: LayoutFrame } = $props();

  function classes(n: Exclude<LNode, { t: 'text' }>, extra = ''): string {
    const on = n.when.filter((w) => truthy(lookup(scope, w.key))).map((w) => w.cls);
    const print = n.print === 'only' ? 'print-only' : n.print === 'never' ? 'screen-only' : '';
    return [extra, n.cls, ...on, print].filter(Boolean).join(' ');
  }

  // An hexmarch-each's list, capped at max and padded to min with blank entries ({ blank: true }).
  function items(n: Extract<LNode, { t: 'each' }>): unknown[] {
    const v = lookup(scope, n.list);
    let list = Array.isArray(v) ? v : [];
    if (n.from !== undefined) list = list.slice(n.from);
    if (n.max !== undefined) list = list.slice(0, n.max);
    if (n.min !== undefined && list.length < n.min) list = [...list, ...Array.from({ length: n.min - list.length }, () => ({ blank: true }))];
    return list;
  }

  const within = (as: string, item: unknown): Scope => ({ ...scope, [as]: item });
  const num = (k: string): number => Number(lookup(scope, k));
  // What an edit button would make the value: add "by", or the number or value "to" names.
  function target(n: Extract<LNode, { t: 'edit' }>): number {
    if (n.op === 'add') {
      if (n.kind === 'number') return num(n.key) + Number(n.by);
      if (n.kind === 'value') return num(n.key) + (n.by.startsWith('-') ? -num(n.by.slice(1)) : num(n.by));
      return NaN;
    }
    return /^-?\d+$/.test(n.to) ? Number(n.to) : num(n.to);
  }
  function selectOnOpen(el: HTMLInputElement, on: boolean) {
    if (on) queueMicrotask(() => el.select());
  }
  const tip = (n: Exclude<LNode, { t: 'text' }>): string | undefined => (n.title ? show(lookup(scope, n.title)) || undefined : undefined);
  // A panel's heading is its first <h2>; the rest is what folds away.
  const headOf = (n: Extract<LNode, { t: 'panel' }>) => n.children.find((x) => x.t === 'el' && x.tag === 'h2');
</script>

{#each nodes as n, idx (idx)}
  {#if n.t === 'text'}{n.text}{:else if n.t === 'el'}
    <svelte:element this={n.tag} class={classes(n) || undefined} title={tip(n)}>{#if n.children.length}<Self nodes={n.children} {scope} {frame} />{/if}</svelte:element>
  {:else if n.t === 'value'}
    {@const text = show(lookup(scope, n.key), n.format)}
    {#if n.cls || n.when.length || n.print || n.title}<span class={classes(n)} title={tip(n)}>{text || n.fallback || ''}</span>{:else}{text || n.fallback || ''}{/if}
  {:else if n.t === 'roll'}
    {@const value = lookup(scope, n.key)}
    <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!frame.roll} use:holdRoll={{ mods: frame.modifiers?.(n.check) ?? {}, onroll: (mod) => frame.roll?.(n.check, value, { label: n.label, min: n.min, mod }) }}><Self nodes={n.children} {scope} {frame} /></button>
  {:else if n.t === 'action'}
    {@const handler = frame.actions[n.do]}
    {@const value = n.key ? lookup(scope, n.key) : undefined}
    {@const offer = frame.choices?.[n.do]}
    {#if offer}
      <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!handler || (!!n.off && truthy(lookup(scope, n.off)))} use:holdChoose={{ choices: () => offer(value), onpick: (id) => handler?.(value, id) }}><Self nodes={n.children} {scope} {frame} /></button>
    {:else}
      <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!handler || (!!n.off && truthy(lookup(scope, n.off)))} onclick={() => handler?.(value)}><Self nodes={n.children} {scope} {frame} /></button>
    {/if}
  {:else if n.t === 'edit' && n.op === 'add' && n.kind === 'dice'}
    {@const dice = n.by.replace(/\{([^{}]*)\}/g, (_m, k) => String(Math.round(num(k)) || 0))}
    <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!frame.edit?.can(n.key) || !frame.edit?.roll} onclick={() => frame.edit?.roll?.(n.key, dice, n.op === 'add' ? n.label : undefined)}><Self nodes={n.children} {scope} {frame} /></button>
  {:else if n.t === 'edit'}
    {@const to = target(n)}
    <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!frame.edit?.can(n.key) || !Number.isFinite(to) || to === num(n.key)} onclick={() => frame.edit?.set(n.key, to)}><Self nodes={n.children} {scope} {frame} /></button>
  {:else if n.t === 'field'}
    <input type="number" inputmode="numeric" class={classes(n, 'field') || undefined} title={tip(n)} aria-label={n.label} value={num(n.key)} disabled={!frame.edit?.can(n.key)} use:selectOnOpen={n.focus}
      onchange={(e) => { const v = Math.round(+(e.currentTarget as HTMLInputElement).value); if (Number.isFinite(v)) frame.edit?.set(n.key, v); }} />
  {:else if n.t === 'pick'}
    <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!frame.pick || (!!n.off && truthy(lookup(scope, n.off)))} onclick={() => frame.pick?.(n.slot)}><Self nodes={n.children} {scope} {frame} /></button>
  {:else if n.t === 'close'}
    <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!frame.close} onclick={() => frame.close?.()}><Self nodes={n.children} {scope} {frame} /></button>
  {:else if n.t === 'each'}
    {#each items(n) as item, i (i)}<Self nodes={n.children} scope={within(n.as, item)} {frame} />{/each}
  {:else if n.t === 'if'}
    {@const v = lookup(scope, n.key)}
    {#if (n.over !== undefined ? Array.isArray(v) && v.length > n.over : truthy(v)) !== n.not}<Self nodes={n.children} {scope} {frame} />{/if}
  {:else if n.t === 'rich'}
    <RichText text={show(lookup(scope, n.key))} cls={classes(n)} />
  {:else if n.t === 'portrait'}
    {@render frame.portrait?.(classes(n))}
  {:else if n.t === 'panel'}
    {@const head = headOf(n)}
    {@const body = n.children.filter((x) => x !== head)}
    {#if frame.panels}
      <details class={classes(n, 'section panel')} id={n.name} open={frame.panels.open(n.name)} ontoggle={(e) => frame.panels?.toggle(n.name, (e.currentTarget as HTMLDetailsElement).open)}>
        <summary>{#if head}<Self nodes={[head]} {scope} {frame} />{/if}</summary>
        <Self nodes={body} {scope} {frame} />
      </details>
    {:else}
      <section class={classes(n, 'section panel')} id={n.name}><Self nodes={n.children} {scope} {frame} /></section>
    {/if}
  {:else if n.t === 'slot'}
    {@const id = n.name ?? String(frame.value ?? '')}
    {#if frame.slot && id}<div class={classes(n, 'widget slot-picker')}>{@render frame.slot(id)}</div>{/if}
  {:else if n.t === 'widget'}
    {@const w = frame.widgets?.[n.name]}
    {#if w}<div class={classes(n, `widget widget-${n.name}`)}>{@render w(frame.value)}</div>{/if}
  {:else if n.t === 'go'}
    {@const value = n.key ? lookup(scope, n.key) : undefined}
    <button type="button" class={classes(n, 'tap')} title={tip(n)} disabled={!frame.go || (!!n.off && truthy(lookup(scope, n.off)))} onclick={() => frame.go?.(n.to, n.quick, value)}><Self nodes={n.children} {scope} {frame} /></button>
  {:else if n.t === 'anchor'}
    <span class={classes(n, 'anchor')} id="spot-{n.name}"></span>
  {:else if n.t === 'ref'}
    {@const page = lookup(scope, n.ref)}
    <PageRef page={typeof page === 'number' || typeof page === 'string' ? page : n.ref} />
  {/if}
{/each}
