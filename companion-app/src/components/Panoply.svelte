<script lang="ts">
  import { rankName } from '../lib/resources';
  import { wikiForCantrip, wikiForEntry, wikiPage } from '../lib/wiki';
  import PageRef from './PageRef.svelte';
  import { app } from '../lib/app.svelte';
  import type { Ruleset } from '../rules/rules';
  import type { EquipmentItem, MagicEntry } from '../equipment/equipment';

  // The equipment the chosen rules use: the book's gear and magic, plus custom entries.
  let { rules }: { rules: Ruleset } = $props();

  let query = $state('');
  let customCount = $derived(app.local.items.length + app.local.magic.length);

  let catalog = $derived.by(() => {
    // Redraw when custom equipment or the campaign changes.
    void app.sheets;
    void app.local;
    return rules.equipment;
  });

  // The panoply as a tree: Gear (weapons, armor, other) and Magic, one list per system the rules name
  // (rules.json "magic"), each by circle or by rarity as the rules say.
  interface Entry { key: string; ref: string; cardRef?: string; name: string; page?: number; summary?: string; note?: string; href?: string; card?: boolean }
  interface Node { label: string; entries?: Entry[]; children?: Node[]; href?: string | null }

  const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name);
  const entry = (x: (EquipmentItem | MagicEntry) & { ref: string }, extra: Partial<Entry> = {}): Entry =>
    ({ key: x.ref, ref: x.ref, name: x.name, page: x.page, summary: x.summary, ...('system' in x ? { card: true } : {}), ...extra });
  // Print magic cards (3 × 5, Heph 2026-12-08) for these entries.
  const printCards = (refs: string[]) => (app.view = { name: 'cards', refs: [...new Set(refs)] });
  const cardRefs = (n: Node) => (n.entries ?? []).filter((e) => e.card).map((e) => e.cardRef ?? e.ref);

  let tree = $derived.by((): Node[] => {
    const items = catalog.items;
    const magic = catalog.magic;
    const { systems, rarities } = rules.magic;
    const of = (id: string) => magic.filter((m) => m.system === id);
    // One list per rank (the system's "by", e.g. circle), up to the highest the data has for that system.
    const circles = (id: string, rank: string | undefined): Node[] =>
      Array.from({ length: Math.max(0, ...of(id).map((m) => m.circle ?? 0)) }, (_, i) => ({
        label: rankName(rules, rank, i + 1),
        entries: of(id).filter((m) => m.circle === i + 1).map((m) => entry(m)).sort(byName)
      }));
    const rarityOf = (m: MagicEntry) => m.rarities ?? (m.rarity ? [m.rarity] : []);
    // A rarity system's lists, rarity by rarity, split into the rules' groups by form.
    const byRarity = (sys: (typeof systems)[number]): Node[] =>
      rarities.flatMap((r) => {
        const at = of(sys.id).filter((m) => (rarityOf(m) as string[]).includes(r.id));
        const groups = sys.groups?.length ? sys.groups : [{ label: '{rarity}' }];
        return groups.map((g) => ({
          label: g.label.replace('{rarity}', r.name),
          entries: at
            .filter((m) => (!g.forms || g.forms.includes(m.form ?? '')) && !g.except?.includes(m.form ?? ''))
            .map((m) => entry(m, { key: `${m.ref}@${r.id}`, cardRef: `${m.ref}@${r.id}` }))
            .sort(byName)
        }));
      });
    // Cantrips: several entries share one, so each shows once with its entries.
    const cantrips = (id: string): Entry[] => {
      const by = new Map<string, string[]>();
      for (const m of of(id)) if (m.cantrip) by.set(m.cantrip, [...(by.get(m.cantrip) ?? []), m.name]);
      return [...by].map(([name, from]) => ({ key: `cantrip:${name}`, ref: '', name, note: `from ${from.sort().join(', ')}`, href: wikiForCantrip(name) })).sort(byName);
    };
    const magicNodes: Node[] = systems
      .filter((sys) => of(sys.id).length)
      .map((sys) => ({
        label: sys.heading ?? sys.name ?? sys.id,
        children: [
          ...(sys.cantrips ? [{ label: sys.cantrips, entries: cantrips(sys.id) }] : []),
          ...(sys.links ?? []).map((l) => ({ label: l.label, href: wikiPage(l.wiki) })),
          ...(sys.by === 'rarity' ? byRarity(sys) : circles(sys.id, sys.by))
        ]
      }));
    return [
      {
        label: 'Gear',
        children: [
          { label: 'Weapons', entries: items.filter((i) => i.kind === 'weapon' && !i.shield).map((i) => entry(i)).sort(byName) },
          { label: 'Armor', entries: items.filter((i) => i.kind === 'armor' || i.shield).map((i) => entry(i)).sort(byName) },
          { label: 'Other Gear', entries: items.filter((i) => i.kind !== 'weapon' && i.kind !== 'armor').map((i) => entry(i)).sort(byName) }
        ]
      },
      ...(magicNodes.length ? [{ label: 'Magic', children: magicNodes }] : [])
    ];
  });

  // While searching, only branches with matches show, opened.
  const matches = (e: Entry, q: string) => !q || e.name.toLowerCase().includes(q) || !!e.note?.toLowerCase().includes(q);
  function prune(nodes: Node[], q: string): Node[] {
    if (!q) return nodes;
    return nodes.flatMap((n) => {
      if (n.href) return n.label.toLowerCase().includes(q) ? [n] : [];
      const entries = n.entries?.filter((e) => matches(e, q));
      const children = n.children ? prune(n.children, q) : undefined;
      return entries?.length || children?.length ? [{ ...n, entries, children }] : [];
    });
  }
  let q = $derived(query.trim().toLowerCase());
  let shown = $derived(prune(tree, q));
  const count = (n: Node): number => (n.entries?.length ?? 0) + (n.children ?? []).reduce((t, c) => t + count(c), 0);
</script>

<details class="section">
  <summary><h2>Panoply</h2></summary>
  <input type="search" bind:value={query} placeholder="Find gear or magic" aria-label="Find gear or magic" autocomplete="off" />
  {#snippet branch(nodes: Node[], depth: number)}
    {#each nodes as n (n.label)}
      {#if n.href}
        <p class="leaf" style:--depth={depth}><a href={n.href} target="_blank" rel="noopener">{n.label}</a></p>
      {:else}
        <details class="node" style:--depth={depth} open={!!q}>
          <summary><span class:top={depth === 0}>{n.label}</span> <span class="small muted">{count(n)}</span></summary>
          {#if n.children}{@render branch(n.children, depth + 1)}{/if}
          {#if n.entries}
            {#if cardRefs(n).length > 1}<button class="quiet small print-all" onclick={() => printCards(cardRefs(n))} title="One 3×5 card for each entry in this list">Print these {cardRefs(n).length} cards</button>{/if}
            <ul class="entries">
              {#each n.entries as e (e.key)}
                <li>
                  <strong>{e.name}</strong>
                  {#if e.card}<button class="quiet small card-btn" onclick={() => printCards([e.cardRef ?? e.ref])} title="Print it as a 3×5 card">Card</button>{/if}
                  <span class="small muted">{#if e.note}· {e.note}{/if}{#if e.page || e.href}{' · '}<PageRef page={e.page} href={e.href ?? wikiForEntry(e.ref)} />{/if}{e.ref.startsWith('local:') ? ' · custom' : ''}</span>
                  {#if e.summary}<div class="small">{e.summary}</div>{/if}
                </li>
              {:else}
                <li class="small muted">None.</li>
              {/each}
            </ul>
          {/if}
        </details>
      {/if}
    {/each}
  {/snippet}
  <div class="tree">
    {@render branch(shown, 0)}
    {#if !shown.length}<p class="small muted">Nothing matches.</p>{/if}
  </div>

  <section class="card" style="margin-top:0.75rem">
    <h3>Custom equipment</h3>
    <p class="small muted">
      Items, spells and dweomers your referee has approved that aren't in the book. {customCount
        ? `${customCount} entr${customCount === 1 ? 'y' : 'ies'} on this device.`
        : 'None yet.'}
    </p>
    <button onclick={() => (app.view = { name: 'equipment' })}>Edit custom equipment</button>
  </section>
</details>

<style>
  .tree { margin-top: 0.5rem; }
  .card-btn { min-height: 0; padding: 0 0.4rem; margin-left: 0.3rem; font-size: 0.75rem; }
  .print-all { min-height: 0; margin: 0.2rem 0 0.3rem; font-size: 0.8rem; }
  .node, .leaf { margin: 0.15rem 0 0 calc(var(--depth) * 0.9rem); }
  .node > summary { cursor: pointer; padding: 0.3rem 0; font-weight: 600; }
  .node > summary .top { font-family: Georgia, serif; font-size: 1.05rem; }
  .leaf { padding: 0.3rem 0 0.3rem 1rem; font-weight: 600; margin-top: 0; margin-bottom: 0; }
  .leaf a { color: var(--accent); }
  .entries { list-style: none; padding: 0; margin: 0 0 0.4rem 1.1rem; }
  .entries li { padding: 0.35rem 0; border-bottom: 1px solid var(--line); }
</style>
