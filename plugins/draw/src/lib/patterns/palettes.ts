// Colour sets for patterns: a background and three inks. A pattern takes as many as it uses, from the left.
export interface Palette {
  name: string;
  group: string;
  colors: readonly [string, string, string, string];
}

const set = (group: string, rows: ReadonlyArray<[string, string, string, string, string]>): Palette[] => rows.map(([name, a, b, c, d]) => ({ name, group, colors: [a, b, c, d] }));

export const PALETTES: Palette[] = [
  ...set('Light', [
    ['Ink on paper', '#FAF7F0', '#1F2933', '#8A8F98', '#C9C2B4'],
    ['Lagoon', '#F1F6F4', '#1F7A78', '#E9A23B', '#7DB8AE'],
    ['Orchard', '#FBF4E6', '#B4452F', '#5E7345', '#E2A72E'],
    ['Porcelain', '#F7F9FB', '#24467A', '#7E9CC0', '#C9D8E6'],
    ['Peach', '#FCEDE3', '#D9593D', '#F2A97E', '#6E2C3E'],
    ['Linen', '#F2EADC', '#8C6A4F', '#C9AE8C', '#5A3E32'],
  ]),
  ...set('Dark', [
    ['Night harbour', '#13233F', '#F2C14E', '#5E8AB4', '#E86A4A'],
    ['Pine', '#1D3B32', '#E8D9B0', '#7FA886', '#D98E4A'],
    ['Oxblood', '#4A1E26', '#F0CDB8', '#C4574A', '#E2A95B'],
    ['Slate', '#232B34', '#DDE3E8', '#7D8B99', '#E2764F'],
    ['Cocoa', '#33231C', '#E9CFA6', '#B97E4E', '#7D9A8C'],
    ['Black and white', '#111111', '#FFFFFF', '#9A9A9A', '#4D4D4D'],
  ]),
  ...set('Bright', [
    ['Beach towel', '#FFF3D6', '#EE5A3A', '#1B8FA6', '#F7B733'],
    ['Mint and coral', '#CBEBDD', '#F0654C', '#17505B', '#FFFFFF'],
    ['Lemon', '#FFD84A', '#1E2E4F', '#F2603C', '#FFFFFF'],
    ['Sky and brick', '#BFE0F2', '#C24428', '#1E3A63', '#FFF6E5'],
    ['Lime', '#DDEB8B', '#1F5B45', '#F07F3C', '#FFFFFF'],
    ['Poster red', '#E8452C', '#FFF1DC', '#1C2B4A', '#F9B233'],
  ]),
  ...set('Quiet', [
    ['Fog', '#E9ECEE', '#C8CED3', '#AEB7BE', '#F8F9FA'],
    ['Sand', '#EFE6D8', '#DDCFB9', '#C9B79B', '#F8F3EA'],
    ['Sage', '#E2E9DF', '#C2D0BC', '#A3B79C', '#F4F7F2'],
    ['Haze', '#DFE8EF', '#BFD0DD', '#9DB6C8', '#F3F7FA'],
    ['Rosewood', '#EFDFD9', '#DBBFB5', '#C39D90', '#FAF3F0'],
    ['Graphite', '#2A2E33', '#353A40', '#434951', '#1F2327'],
  ]),
];
