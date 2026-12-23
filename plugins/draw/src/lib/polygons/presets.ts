// Ready-made polygon backgrounds, in groups. Cell sizes are for a 1920 by 1080 frame and follow the frame's size.
import { DEFAULT_POLYGONS, type PolygonOptions } from '../polygons';

export interface PolygonPreset {
  id: string;
  label: string;
  group: string;
  options: Partial<PolygonOptions>;
}

type Row = [label: string, options: Partial<PolygonOptions>];

const group = (name: string, rows: Row[]): PolygonPreset[] => rows.map(([label, options]) => ({ id: label.toLowerCase().replace(/[^a-z]+/g, '-'), label, group: name, options }));

export const POLYGON_PRESETS: PolygonPreset[] = [
  ...group('Sky', [
    ['First light', { colors: ['#1B2A49', '#4A6283', '#C9A58B', '#F6DDAE'], angle: 90, cell: 130 }],
    ['Low sun', { colors: ['#FCE7AE', '#F2A65A', '#C8553D', '#6B2B35', '#2B1D2B'], ramp: 'radial', cx: 50, cy: 100, cell: 120, points: 'rings', variance: 60 }],
    ['Clear noon', { colors: ['#1B5A92', '#3E8FC4', '#8CC7E3', '#DDF0F7'], angle: 80, cell: 200, relief: 22, seed: 88 }],
    ['Overcast', { colors: ['#E7EBEE', '#B9C4CC', '#8798A5', '#5E6F7D'], angle: 110, cell: 150, points: 'even', relief: 18 }],
    ['Storm front', { colors: ['#10181F', '#2C3D4A', '#5F7480', '#C9CFC4'], angle: 40, cell: 90, relief: 45, seed: 512 }],
    ['Northern lights', { colors: ['#07131F', '#0E3B43', '#2FA084', '#C6E88B', '#0E3B43', '#07131F'], angle: 100, cell: 80, scatter: 22 }],
  ]),
  ...group('Water and ice', [
    ['Lagoon', { colors: ['#0B2F40', '#1E6F78', '#8DBFA9', '#F1DDB0'], angle: 65, cell: 110 }],
    ['Deep water', { colors: ['#5FB3BF', '#1F6F8B', '#123F5F', '#0A1E33'], angle: 90, cell: 170, relief: 35, points: 'even' }],
    ['Glacier', { colors: ['#F7FBFC', '#CFE5EC', '#8FBCCD', '#4E88A3'], angle: 130, cell: 210, relief: 55, scatter: 8, seed: 31 }],
    ['Ripple', { colors: ['#E3F1EC', '#7DBDB5', '#2D7F86', '#134653'], ramp: 'radial', points: 'rings', variance: 12, cell: 100, cx: 30, cy: 42, scatter: 6 }],
    ['Rock pool', { shape: 'cells', points: 'even', colors: ['#17353B', '#2F6F6B', '#7FA68A', '#D8C79A'], angle: 30, cell: 120, scatter: 45, relief: 18 }],
    ['Sea glass', { shape: 'cells', points: 'random', variance: 60, colors: ['#DDEFE6', '#A5D3C2', '#6FB3B0', '#4C8F9B'], angle: 145, cell: 150, scatter: 60, relief: 10, lines: true, lineColor: '#F6FBF8', lineWidth: 5 }],
  ]),
  ...group('Forest and field', [
    ['Pine wood', { colors: ['#0F2A24', '#1F4D3F', '#4F7F5C', '#B8C58A'], angle: 280, cell: 100, relief: 42, seed: 77 }],
    ['Meadow', { colors: ['#2F6B3C', '#7BA23F', '#D3CF5A', '#F6EBB0'], angle: 300, cell: 140, scatter: 24 }],
    ['Moss', { shape: 'cells', points: 'random', variance: 90, colors: ['#26331C', '#4E6428', '#8A9A3E'], angle: 20, cell: 60, scatter: 70, relief: 25 }],
    ['Leaf fall', { colors: ['#3C1F1A', '#96371F', '#D9772B', '#F0BE4C'], angle: 215, cell: 95, scatter: 55, points: 'random', variance: 40 }],
    ['Olive grove', { shape: 'grid', variance: 55, colors: ['#ECE8CF', '#B7B98A', '#74804F', '#3F4A30'], angle: 60, cell: 130, scatter: 26 }],
    ['Frosted fir', { colors: ['#E9F0EC', '#A9C4B8', '#5D8B7C', '#24483F'], ramp: 'radial', cx: 70, cy: 20, cell: 120, points: 'even', variance: 80 }],
  ]),
  ...group('Earth and stone', [
    ['Terracotta', { colors: ['#F3D9C0', '#DB9A6D', '#B2573A', '#6A2D23'], angle: 55, cell: 150, relief: 34 }],
    ['Canyon', { colors: ['#5A2018', '#A5432A', '#D98A4B', '#F0CC94', '#8DB4BC'], angle: 270, cell: 105, scatter: 18, relief: 40, seed: 9 }],
    ['Dunes', { colors: ['#FBF1DC', '#EBCF9E', '#CDA065', '#8E6238'], angle: 100, cell: 230, relief: 40, scatter: 10, points: 'even', variance: 60 }],
    ['Slate', { colors: ['#20272D', '#3B464F', '#66737C'], angle: 35, cell: 90, relief: 50, scatter: 30 }],
    ['Dry lake', { shape: 'cells', points: 'even', source: 'single', base: '#CDB08A', relief: 24, cell: 130, lines: true, lineColor: '#6F5236', lineWidth: 6 }],
    ['Basalt', { shape: 'cells', points: 'jitter', variance: 45, source: 'single', base: '#4A5055', relief: 60, cell: 110, lines: true, lineColor: '#22272B', lineWidth: 3 }],
  ]),
  ...group('Folded paper', [
    ['White paper', { source: 'single', base: '#F1F0EC', relief: 26, cell: 190 }],
    ['Kraft', { source: 'single', base: '#C9A177', relief: 32, cell: 160, points: 'even' }],
    ['Navy fold', { source: 'single', base: '#23406B', relief: 48, cell: 150, light: 300 }],
    ['Sage fold', { source: 'single', base: '#9DB39A', relief: 34, cell: 210, seed: 60 }],
    ['Butter fold', { source: 'single', base: '#F2D06B', relief: 34, shape: 'grid', variance: 60, cell: 170 }],
    ['Graphite', { source: 'single', base: '#33383D', relief: 62, cell: 85, light: 270 }],
  ]),
  ...group('Stained glass', [
    ['Rose window', { shape: 'cells', points: 'rings', variance: 0, colors: ['#F2C14E', '#C8372D', '#7A1F2B', '#1F3F77', '#4E86B5'], ramp: 'radial', cell: 105, scatter: 18, relief: 12, lines: true, lineColor: '#15171C', lineWidth: 6 }],
    ['Leaded blue', { shape: 'cells', points: 'random', variance: 55, colors: ['#CFE3EC', '#5D9CC4', '#1F5C99', '#143363'], angle: 20, cell: 140, scatter: 80, relief: 10, lines: true, lineColor: '#101820', lineWidth: 7 }],
    ['Amber pane', { shape: 'triangles', points: 'jitter', colors: ['#F9E2A0', '#EDA93B', '#C4622B', '#7C2F1E'], angle: 120, cell: 170, scatter: 65, relief: 8, lines: true, lineColor: '#2B1A14', lineWidth: 6 }],
    ['Bottle green', { shape: 'cells', points: 'even', variance: 90, colors: ['#E3EBC6', '#8DB46A', '#2F7A4F', '#12402F'], angle: 75, cell: 135, scatter: 60, relief: 8, lines: true, lineColor: '#F4F1E4', lineWidth: 6 }],
    ['Chapel window', { shape: 'cells', points: 'rings', variance: 35, colors: ['#FBF0C9', '#E3B04B', '#5F9A8E', '#2C5A7A', '#1D2F4F'], ramp: 'radial', cx: 50, cy: 100, cell: 125, scatter: 25, relief: 10, lines: true, lineColor: '#14181F', lineWidth: 6 }],
    ['Harlequin', { shape: 'grid', variance: 0, colors: ['#C8372D', '#F2C14E', '#F4EBDD', '#2F7F79', '#23395D'], angle: 15, cell: 190, scatter: 100, relief: 0, lines: true, lineColor: '#1B1B1F', lineWidth: 6 }],
  ]),
  ...group('Bright', [
    ['Citrus', { shape: 'grid', variance: 0, colors: ['#FFF0B8', '#FFC93C', '#FF8A2B', '#E4502A'], angle: 35, cell: 150, scatter: 35, relief: 0 }],
    ['Kite', { colors: ['#E8432E', '#F7A63B', '#F9E7B9', '#38A3A5', '#1F4E6B'], angle: 10, cell: 260, scatter: 20, relief: 20, seed: 23 }],
    ['Picnic', { shape: 'grid', variance: 70, colors: ['#F25C3F', '#FFD166', '#FFF6E0', '#49A078'], angle: 150, cell: 165, scatter: 85, relief: 0 }],
    ['Sunburst', { points: 'rings', variance: 0, colors: ['#FFF7D6', '#FFD23F', '#F58A2C', '#D8412F'], ramp: 'radial', cx: 50, cy: 50, cell: 120, scatter: 10, relief: 24 }],
    ['Watermelon', { colors: ['#1F6F4A', '#A7D59B', '#FBF3E4', '#F2716B', '#D93A46'], angle: 90, cell: 115, scatter: 12, relief: 20, points: 'even' }],
    ['Swimming pool', { shape: 'cells', points: 'jitter', variance: 90, colors: ['#CFF3F2', '#5FD0DB', '#1FA2C4'], angle: 60, cell: 120, scatter: 70, relief: 0, lines: true, lineColor: '#F2FFFE', lineWidth: 4 }],
  ]),
  ...group('Fine lines', [
    ['Blueprint', { source: 'single', base: '#1D4F8C', relief: 6, cell: 120, lines: true, lineColor: '#A9CBEA', lineWidth: 1.5 }],
    ['Wire mesh', { source: 'single', base: '#F7F7F5', relief: 0, cell: 95, points: 'even', variance: 90, lines: true, lineColor: '#2A3138', lineWidth: 1.25 }],
    ['Cracked glaze', { shape: 'cells', points: 'random', variance: 100, source: 'single', base: '#E4ECE6', relief: 5, cell: 130, lines: true, lineColor: '#7E968C', lineWidth: 2 }],
    ['Isometric paper', { shape: 'grid', variance: 0, source: 'single', base: '#FCFBF7', relief: 0, cell: 80, lines: true, lineColor: '#9CC4D8', lineWidth: 1.25 }],
    ['Gold leaf', { source: 'single', base: '#1B3029', relief: 14, points: 'random', variance: 70, cell: 150, lines: true, lineColor: '#C9A35A', lineWidth: 2 }],
    ['Web', { points: 'rings', variance: 0, colors: ['#2B343B', '#161B20'], ramp: 'radial', cx: 24, cy: 24, cell: 90, scatter: 0, relief: 0, lines: true, lineColor: '#AEBBC4', lineWidth: 1.25 }],
  ]),
];

export const PRESET_GROUPS: string[] = POLYGON_PRESETS.map((p) => p.group).filter((g, i, all) => all.indexOf(g) === i);

/** Full settings of a preset for a frame. Its cells and lines keep their share of the frame. */
export function presetFor(preset: PolygonPreset, width: number, height: number): PolygonOptions {
  const o = { ...DEFAULT_POLYGONS, ...preset.options };
  const by = Math.sqrt((width * height) / (1920 * 1080));
  return { ...o, colors: o.colors.slice(), cell: Math.min(600, Math.max(12, Math.round(o.cell * by))), lineWidth: Math.min(20, Math.max(0.5, Math.round(o.lineWidth * by * 4) / 4)) };
}

export interface FrameSize {
  id: string;
  label: string;
  w: number;
  h: number;
}

export const FRAME_SIZES: FrameSize[] = (
  [
    ['Full HD slide', 1920, 1080],
    ['Desktop', 1440, 1024],
    ['Laptop', 1280, 832],
    ['4K wallpaper', 3840, 2160],
    ['Ultrawide', 3440, 1440],
    ['Phone', 402, 874],
    ['Phone wallpaper', 1290, 2796],
    ['Tablet', 1024, 1366],
    ['Square post', 1080, 1080],
    ['Portrait post', 1080, 1350],
    ['Story', 1080, 1920],
    ['Link preview', 1200, 630],
    ['Video thumbnail', 1280, 720],
    ['Wide banner', 1500, 500],
    ['Hero section', 1440, 640],
    ['A4 page', 595, 842],
  ] as Array<[string, number, number]>
).map(([label, w, h]) => ({ id: `${w}x${h}`, label: `${label}, ${w} × ${h}`, w, h }));
