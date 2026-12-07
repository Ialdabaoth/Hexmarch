// mm-core comes from the data repo and is still first edition until the MM thread's 2E conversion
// (MMRPG #190 and follow-ups). Until then, read its first-edition ids with their 2E names: the
// Science skill is Craft and the Doom save is Death. Delete this once mm-core uses the 2E ids.
const RENAMES: [RegExp, string][] = [
  [/"science"/g, '"craft"'],
  [/"save:doom"/g, '"save:death"'],
  [/"doom":/g, '"death":']
];

export function secondEdition<T>(data: T): T {
  let text = JSON.stringify(data);
  for (const [from, to] of RENAMES) text = text.replace(from, to);
  return JSON.parse(text) as T;
}
