// Pairs the variables or styles in use with their counterparts in another collection, theme or library, by name.

export interface Nameable {
  id: string;
  name: string;
  /** Only things of one type are ever paired: "color", "number", "paint", "text". */
  type: string;
}

export interface NameRule {
  /** What to look for in the old name. '' keeps the name. */
  find: string;
  replace: string;
}

const loose = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

export function renameBy(name: string, rule: NameRule): string {
  if (rule.find === '') return name;
  const at = name.toLowerCase().indexOf(rule.find.toLowerCase());
  return at === -1 ? name : (name.slice(0, at) + rule.replace + name.slice(at + rule.find.length)).replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
}

/**
 * Finds a counterpart for each name: the same path, then the same path whatever its case and separators, then the
 * longest tail that only one candidate has ("Light/text/primary" and "text/primary"). Never guesses between two.
 */
export function matchByName(used: ReadonlyArray<Nameable>, candidates: ReadonlyArray<Nameable>, rule: NameRule): Map<string, string> {
  const exact = new Map<string, string>();
  const relaxed = new Map<string, string[]>();
  const tails = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, key: string, id: string) => {
    const list = map.get(key);
    if (list) list.push(id);
    else map.set(key, [id]);
  };
  for (const c of candidates) {
    const key = `${c.type}\n${c.name}`;
    if (!exact.has(key)) exact.set(key, c.id);
    push(relaxed, `${c.type}\n${loose(c.name)}`, c.id);
    const parts = c.name.split('/');
    for (let i = 0; i < parts.length; i++) push(tails, `${c.type}\n${loose(parts.slice(i).join('/'))}`, c.id);
  }
  const out = new Map<string, string>();
  for (const u of used) {
    const name = renameBy(u.name, rule);
    // A rule that does not touch this name says nothing about it.
    if (rule.find !== '' && name === u.name) continue;
    let hit = exact.get(`${u.type}\n${name}`);
    if (hit === undefined) {
      const near = relaxed.get(`${u.type}\n${loose(name)}`);
      if (near && near.length === 1) hit = near[0];
    }
    if (hit === undefined && rule.find === '') {
      const parts = name.split('/');
      for (let i = 0; i < parts.length && hit === undefined; i++) {
        const near = tails.get(`${u.type}\n${loose(parts.slice(i).join('/'))}`);
        if (near && near.length === 1) hit = near[0];
        else if (near) break;
      }
    }
    if (hit !== undefined && hit !== u.id) out.set(u.id, hit);
  }
  return out;
}

/** The first words of a set of names that stand for a theme: "Light" in "Light/text/primary". */
export function leadingGroups(names: ReadonlyArray<string>): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const n of names) {
    const cut = n.indexOf('/');
    if (cut > 0) counts.set(n.slice(0, cut), (counts.get(n.slice(0, cut)) || 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}
