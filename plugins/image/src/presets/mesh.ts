// Every gradient the Mesh tool ships. The colours come from places, plants, pigments and books rather than from a hue wheel:
// national park palettes, ocean colour maps, Sanzo Wada's colour combinations, Werner's Nomenclature and Japanese dyes. See the README.
import type { MeshPoint } from '../lib/mesh';
import type { Preset } from './preset';

export interface MeshPreset extends Preset {
  points: MeshPoint[];
  /** 0 to 100. */
  softness: number;
}

const mesh = (id: string, label: string, group: string, note: string, softness: number, points: Array<[number, number, string]>): MeshPreset => ({ id, label, group, note, softness, points: points.map(([x, y, color]) => ({ x, y, color })) });

export const MESH_PRESETS: MeshPreset[] = [
  mesh('dawn', 'Dawn', 'Sky', 'Hero with a low sunrise band', 85, [[0, 0, '#212E52'], [0.5, 0, '#444E7E'], [1, 0, '#212E52'], [0, 0.5, '#8087AA'], [1, 0.48, '#B7ABBC'], [0, 1, '#FCC893'], [0.55, 1, '#FD8700'], [1, 1, '#FEB424']]),
  mesh('morning', 'Morning', 'Sky', 'Pale page background, onboarding', 85, [[0, 0, '#97ACC8'], [0.6, 0, '#A7D4E4'], [0, 0.6, '#BCE4E5'], [1, 0.35, '#F2F2F2'], [0.45, 1, '#FFEFAE'], [1, 1, '#FDD4BD']]),
  mesh('noon', 'Noon', 'Sky', 'Clear single-hue blue for product and travel', 85, [[0, 0, '#0C62AF'], [0.55, 0, '#1A3D82'], [1, 0, '#0C62AF'], [0.3, 0.55, '#4499F5'], [1, 0.6, '#4499F5'], [0, 1, '#8FCAFD'], [0.7, 1, '#F2F2F2']]),
  mesh('golden-hour', 'Golden hour', 'Sky', 'Soft warm backdrop for photos and devices', 85, [[0, 0, '#577291'], [0.55, 0, '#89A4BF'], [1, 0, '#577291'], [0, 0.55, '#F1D6B6'], [1, 0.5, '#F1D6B6'], [0, 1, '#948D2A'], [0.55, 1, '#D5B44D'], [1, 1, '#9B8358']]),
  mesh('dusk', 'Dusk', 'Sky', 'Evening mood, music, editorial covers', 85, [[0, 0, '#2F397A'], [0.55, 0, '#7391BD'], [1, 0, '#2F397A'], [0, 0.55, '#B7A7A6'], [1, 0.6, '#535260'], [0.2, 1, '#E9988C'], [1, 1, '#894846']]),
  mesh('blue-hour', 'Blue hour', 'Sky', 'Evening hero with one warm light', 84, [[0, 0, '#12354E'], [0.5, 0, '#1C4286'], [1, 0, '#12354E'], [0, 0.6, '#1C4286'], [1, 0.55, '#5A82B3'], [0, 1, '#40456A'], [0.65, 1, '#FDC57E'], [1, 1, '#97ACC8']]),
  mesh('night', 'Night', 'Sky', 'Quiet dark background for white text', 84, [[0, 0, '#051230'], [0.5, 0, '#12354E'], [1, 0, '#547076'], [0, 0.6, '#112F2C'], [0.3, 1, '#34454C'], [1, 0.6, '#051230'], [0.75, 1, '#1E0E3F']]),
  mesh('overcast', 'Overcast', 'Sky', 'Cool grey behind UI and screenshots', 88, [[0.3, 0, '#E4E4E3'], [1, 0, '#D4D9DD'], [0, 0.55, '#B6BFC1'], [1, 0.6, '#AEB2B7'], [0, 1, '#878195'], [0.65, 1, '#9DA7BF']]),
  mesh('tide', 'Tide', 'Water', 'Sea to sand, for almost anything', 84, [[0, 0, '#0B3C5D'], [0.7, 0, '#1D7A8C'], [1, 0, '#0B3C5D'], [0, 0.5, '#1D7A8C'], [1, 0.5, '#5FB7B5'], [0, 1, '#D9F0E6'], [0.6, 1, '#F3E9C6'], [1, 1, '#D9F0E6']]),
  mesh('glacier', 'Glacier', 'Water', 'Fresh cyan for tech and health', 82, [[0, 0, '#B8FCFC'], [0.5, 0, '#7AD4E4'], [0, 0.6, '#7AD4E4'], [0.55, 0.55, '#58B3C7'], [1, 0.3, '#088096'], [0.45, 1, '#088096'], [1, 1, '#01353D']]),
  mesh('pack-ice', 'Pack ice', 'Water', 'Near-white with a cold corner', 85, [[0, 0, '#EAFDFD'], [0.6, 0, '#F1EDEC'], [0, 0.7, '#EAFDFD'], [1, 0.3, '#AFDDE1'], [0.6, 1, '#79BED0'], [1, 1, '#427BB7']]),
  mesh('deep-water', 'Deep water', 'Water', 'Light from above, falling into depth', 85, [[0.35, 0, '#BBE6AC'], [1, 0, '#78CEA3'], [0, 0.35, '#55AEA3'], [1, 0.45, '#488E9E'], [0, 0.75, '#3F6F97'], [0, 1, '#3B325C'], [0.55, 1, '#404D8C'], [1, 1, '#281A2C']]),
  mesh('tarn', 'Tarn', 'Water', 'Muted multi-hue, outdoor brands', 85, [[0, 0, '#101E4F'], [0.5, 0, '#1A5C6F'], [0, 0.55, '#1A5C6F'], [0.5, 0.5, '#579285'], [1, 0, '#B7C3A3'], [1, 0.6, '#DDB18E'], [0.35, 1, '#4F5514'], [0.85, 1, '#A97731']]),
  mesh('sandstone', 'Sandstone', 'Stone', 'Warm single-hue statement', 78, [[0, 0, '#B14311'], [0.45, 0, '#CD622E'], [1, 0, '#F0AC7D'], [0.55, 0.5, '#F0AC7D'], [0, 0.65, '#F2F2F2'], [0.3, 1, '#F0AC7D'], [1, 0.6, '#CD622E'], [0.85, 1, '#832B0F']]),
  mesh('canyon', 'Canyon', 'Stone', 'Terracotta with cool shade', 84, [[0, 0, '#6592B0'], [0.45, 0, '#DDA569'], [1, 0, '#DDA569'], [0, 0.55, '#2A4866'], [1, 0.5, '#9C593E'], [0, 1, '#3F4330'], [0.6, 1, '#9C593E'], [1, 1, '#521E0F']]),
  mesh('hot-spring', 'Hot spring', 'Stone', 'Many colours for posters and events', 84, [[0, 0.35, '#0067A2'], [0, 1, '#0067A2'], [0.3, 0, '#289A84'], [0.35, 1, '#289A84'], [0.62, 0.45, '#DFCB91'], [1, 0, '#CB7223'], [0.8, 1, '#CB7223'], [1, 0.6, '#AF7E56']]),
  mesh('malachite', 'Malachite', 'Stone', 'Rich green with banded light', 86, [[0, 0, '#004F46'], [0.45, 0, '#1A7444'], [1, 0, '#96D1AA'], [0.5, 0.5, '#61AC86'], [0, 0.6, '#61AC86'], [0.1, 1, '#B5DECC'], [1, 0.6, '#1A7444'], [1, 1, '#004F46']]),
  mesh('basalt', 'Basalt', 'Stone', 'Neutral dark with a lit edge', 82, [[0, 0, '#241F20'], [0.55, 0, '#413F44'], [1, 0.35, '#9C9D9A'], [0.4, 0.6, '#413F44'], [0, 1, '#241F20'], [1, 1, '#555152']]),
  mesh('meadow', 'Meadow', 'Plants', 'Friendly light green', 84, [[0, 0, '#F4F1C9'], [0.6, 0, '#B8E0A8'], [0, 0.6, '#A7D8D0'], [0.5, 0.55, '#6FBF8E'], [1, 0.3, '#6FBF8E'], [0.4, 1, '#3E9A6D'], [1, 1, '#2F7F73']]),
  mesh('moss', 'Moss', 'Plants', 'Olive and forest, food and outdoor', 84, [[0, 0, '#3A4330'], [0.45, 0, '#426737'], [1, 0, '#3A4330'], [0, 0.5, '#BAB97D'], [1, 0.55, '#75871B'], [0, 1, '#75871B'], [0.55, 1, '#426737'], [1, 1, '#3A4330']]),
  mesh('sage', 'Sage', 'Plants', 'Calm grey-green for wellness, interiors', 86, [[0, 0, '#F2EBCD'], [0, 0.7, '#C1C494'], [0.5, 0, '#B7C2A9'], [0.5, 1, '#8FA071'], [1, 0, '#709390'], [1, 0.75, '#6D7E77']]),
  mesh('straw', 'Straw', 'Plants', 'Dry gold, crafts and bakery', 86, [[0.25, 0, '#FBE6A0'], [1, 0, '#F0D696'], [0, 0.55, '#D7C485'], [1, 0.55, '#D09B2C'], [0.2, 1, '#A77D35'], [0.8, 1, '#946943']]),
  mesh('maple', 'Maple', 'Plants', 'Autumn, high warmth', 84, [[0, 0, '#D3D175'], [0.5, 0, '#CF932C'], [1, 0, '#B50200'], [0, 0.6, '#889D35'], [0.5, 0.5, '#CF932C'], [0, 1, '#42511A'], [0.6, 1, '#882314'], [1, 0.7, '#DA6C41']]),
  mesh('blossom', 'Blossom', 'Plants', 'Pale pink that stays warm, cards and invites', 85, [[0, 0, '#F2E7CF'], [0.6, 0, '#EECFBF'], [0, 0.6, '#FCC9B9'], [1, 0.3, '#F9C1CE'], [0.5, 1, '#E0B3B6'], [1, 1, '#8C9C76']]),
  mesh('peony', 'Peony', 'Plants', 'Single flower glow, beauty and covers', 90, [[0.52, 0.45, '#F9C1CE'], [0, 0.45, '#D46D7A'], [1, 0.5, '#D46D7A'], [0.45, 0, '#D46D7A'], [1, 0, '#7E2639'], [0, 0, '#A4345D'], [0, 1, '#A4345D'], [1, 1, '#6B7140']]),
  mesh('wisteria', 'Wisteria', 'Plants', 'Muted violet cut with leaf green', 86, [[0, 0, '#B5B1D8'], [0.6, 0, '#C0A9B3'], [1, 0, '#B5B1D8'], [0, 0.55, '#89729E'], [1, 0.6, '#766980'], [0, 1, '#6B7140'], [0.6, 1, '#8C9E5E']]),
  mesh('pine', 'Pine', 'Plants', 'Dark green with mist, white text', 84, [[0.35, 0, '#709390'], [1, 0, '#547076'], [0, 0.4, '#2D4436'], [1, 0.5, '#374231'], [0, 1, '#112F2C'], [0.5, 1, '#253122'], [1, 1, '#437742']]),
  mesh('paper', 'Paper', 'Paper and cloth', 'Barely tinted page background', 86, [[0, 0, '#F6EFE6'], [0.7, 0, '#F2E7CF'], [0, 0.8, '#F3E2D3'], [1, 0.6, '#F6EFE6'], [0.8, 1, '#DDE7EE']]),
  mesh('chalk', 'Chalk', 'Paper and cloth', 'Pure neutral white to grey, product shots', 88, [[0, 0, '#FFFFFF'], [0, 0.8, '#FFFFFF'], [0.55, 0.3, '#F2F2F2'], [0.6, 1, '#E4E4E3'], [1, 0.1, '#D6D6D4'], [1, 0.9, '#B1B1B0']]),
  mesh('newsprint', 'Newsprint', 'Paper and cloth', 'Warm grey, editorial', 85, [[0, 0, '#E2DDC6'], [0.6, 0, '#CBC8B7'], [0, 0.65, '#CBC8B7'], [1, 0.4, '#B7B5AC'], [0.45, 1, '#B7B5AC'], [1, 1, '#8A8D84']]),
  mesh('linen', 'Linen', 'Paper and cloth', 'Natural beige, packaging and interiors', 86, [[0, 0, '#D3B17D'], [0.5, 0, '#EBD3A2'], [1, 0, '#FFDDCA'], [0, 1, '#F2E7CF'], [0.5, 0.55, '#F2E7CF'], [1, 0.6, '#C2AE93'], [0.75, 1, '#97867C']]),
  mesh('indigo', 'Indigo', 'Paper and cloth', 'Dyed cloth with an undyed edge', 82, [[0, 0.1, '#E6E1C9'], [0, 0.75, '#48929B'], [0.4, 0, '#1D697C'], [0.4, 1, '#264348'], [1, 0, '#264348'], [1, 1, '#181B26'], [1, 0.55, '#344D56']]),
  mesh('madder', 'Madder', 'Paper and cloth', 'Red cloth, single-hue and warm', 84, [[0, 0, '#EBD3A2'], [0.5, 0, '#D46D7A'], [0, 0.55, '#D46D7A'], [1, 0.2, '#A62C37'], [0.5, 0.55, '#C55347'], [0.35, 1, '#C55347'], [1, 1, '#82241F']]),
  mesh('ember', 'Ember', 'Paint and glaze', 'Fire glow from a dark ground', 82, [[0, 0, '#372411'], [0.5, 0, '#67342A'], [1, 0, '#372411'], [0, 0.55, '#A64644'], [1, 0.5, '#67342A'], [0, 1, '#F7D971'], [0.45, 1, '#E58751'], [1, 1, '#A64644']]),
  mesh('kingfisher', 'Kingfisher', 'Paint and glaze', 'Cool field with one orange accent', 84, [[0, 0, '#12354E'], [0.45, 0, '#005B8D'], [1, 0, '#0093A5'], [0, 0.6, '#005B8D'], [1, 0.45, '#62C6BF'], [0.15, 1, '#0093A5'], [0.62, 1, '#FFEFAE'], [1, 1, '#F37420']]),
  mesh('citrus', 'Citrus', 'Paint and glaze', 'Loud and light, sales and summer', 86, [[0, 0, '#F8ED43'], [0.55, 0, '#FFDD00'], [1, 0, '#C7D14F'], [0, 0.6, '#FCB315'], [1, 0.55, '#FFEFAE'], [0.3, 1, '#F37420'], [1, 1, '#87C540']]),
  mesh('poster', 'Poster', 'Paint and glaze', 'High contrast red, cream and near-black', 82, [[0, 0, '#FFEFAE'], [0.5, 0, '#F99D1B'], [0, 0.55, '#F99D1B'], [1, 0, '#DD4027'], [0.5, 0.55, '#F37420'], [0, 1, '#DD4027'], [1, 0.65, '#253122'], [0.65, 1, '#253122']]),
  mesh('delft', 'Delft', 'Paint and glaze', 'White centre, cobalt corners; frames a product', 84, [[0.5, 0.5, '#FFFFFF'], [0, 0.55, '#F2F2F2'], [1, 0.45, '#D4D9DD'], [0, 0, '#5A82B3'], [1, 0, '#0047AB'], [0.5, 0, '#D4D9DD'], [0, 1, '#0047AB'], [1, 1, '#1C4286']]),
  mesh('brass', 'Brass', 'Paint and glaze', 'Dark with a metal-warm edge, premium', 84, [[0, 0, '#111314'], [0.5, 0, '#4B3317'], [0, 1, '#111314'], [0.45, 1, '#4B3317'], [0.6, 0.5, '#986F2D'], [1, 0.1, '#E2B540'], [1, 0.6, '#FBE6A0'], [1, 1, '#986F2D']]),
  mesh('oxblood', 'Oxblood', 'Paint and glaze', 'Deep red-black, white text', 80, [[0, 0, '#A62C37'], [0.5, 0, '#711518'], [0, 0.6, '#7E2639'], [0.55, 0.5, '#43242A'], [1, 0, '#43242A'], [0.3, 1, '#23191E'], [1, 0.8, '#23191E']]),
];

export const samePoints = (a: MeshPoint[], b: MeshPoint[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y && p.color.toUpperCase() === b[i].color.toUpperCase());

/** The id of the preset these points came from, or '' once one was moved or recoloured. Softness may differ. */
export function meshPresetOf(points: MeshPoint[]): string {
  for (const preset of MESH_PRESETS) if (samePoints(preset.points, points)) return preset.id;
  return '';
}
