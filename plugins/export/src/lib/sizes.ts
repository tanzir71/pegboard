// Sizes that sites, ad networks and stores ask for, from their own help pages wherever they have one. Checked in December 2026.

export type SizeKind = 'social' | 'ads' | 'stores' | 'web';

interface Rules {
  /** The largest file the site takes, in bytes. */
  bytes?: number;
  /** Refused with an alpha channel, even one that hides nothing. */
  opaque?: boolean;
  /** Takes nothing but PNG. */
  png?: boolean;
}

export interface Preset extends Rules {
  /** Kept in saved exports. Never change one. */
  id: string;
  kind: SizeKind;
  group: string;
  label: string;
  width: number;
  height: number;
}

type Row = readonly [id: string, label: string, width: number, height: number, rules?: Rules];

interface Site extends Rules {
  group: string;
  kind: SizeKind;
  rows: ReadonlyArray<Row>;
}

// Counted in thousands, so a file is under the limit whichever way a site counts.
const KB = 1000;
const MB = 1000 * KB;

const SITES: ReadonlyArray<Site> = [
  {
    group: 'Instagram',
    kind: 'social',
    bytes: 8 * MB,
    rows: [
      ['ig-portrait', 'Portrait post', 1080, 1350],
      ['ig-tall', 'Tall post', 1080, 1440],
      ['ig-square', 'Square post', 1080, 1080],
      ['ig-wide', 'Wide post', 1080, 566],
      ['ig-story', 'Story or reel', 1080, 1920],
      ['ig-profile', 'Profile picture', 320, 320],
    ],
  },
  {
    group: 'Facebook',
    kind: 'social',
    bytes: 8 * MB,
    rows: [
      ['fb-post', 'Post', 1080, 1350],
      ['fb-link', 'Link picture', 1200, 630],
      ['fb-story', 'Story', 1080, 1920],
      ['fb-cover', 'Page cover', 851, 315],
      ['fb-event', 'Event cover', 1920, 1005],
      ['fb-group', 'Group cover', 1640, 856],
    ],
  },
  {
    group: 'X',
    kind: 'social',
    bytes: 5 * MB,
    rows: [
      ['x-wide', 'Wide post', 1600, 900],
      ['x-portrait', 'Portrait post', 1080, 1350],
      ['x-card', 'Link card', 1200, 600],
      ['x-header', 'Header', 1500, 500],
      ['x-profile', 'Profile picture', 400, 400, { bytes: 2 * MB }],
    ],
  },
  {
    group: 'LinkedIn',
    kind: 'social',
    bytes: 5 * MB,
    rows: [
      ['li-link', 'Link picture', 1200, 627],
      ['li-portrait', 'Portrait post', 1080, 1350],
      ['li-background', 'Profile background', 1584, 396],
      ['li-company', 'Company cover', 1512, 256, { bytes: 3 * MB }],
      ['li-article', 'Article cover', 1920, 1080],
    ],
  },
  {
    group: 'YouTube',
    kind: 'social',
    rows: [
      ['yt-thumb', 'Thumbnail', 1280, 720, { bytes: 50 * MB }],
      ['yt-thumb-4k', 'Thumbnail, 4K', 3840, 2160, { bytes: 50 * MB }],
      ['yt-banner', 'Channel banner', 2560, 1440, { bytes: 6 * MB }],
      ['yt-post', 'Community post', 1080, 1080, { bytes: 16 * MB }],
    ],
  },
  { group: 'TikTok', kind: 'social', rows: [['tt-post', 'Post or cover', 1080, 1920, { bytes: 20 * MB }]] },
  { group: 'Pinterest', kind: 'social', rows: [['pin', 'Pin', 1000, 1500, { bytes: 20 * MB }]] },
  { group: 'Threads', kind: 'social', rows: [['th-post', 'Post', 1080, 1350, { bytes: 8 * MB }]] },
  {
    group: 'Bluesky',
    kind: 'social',
    rows: [
      ['bs-post', 'Post', 1200, 675, { bytes: 2 * MB }],
      ['bs-banner', 'Banner', 1500, 500, { bytes: MB }],
    ],
  },
  { group: 'Mastodon', kind: 'social', rows: [['ma-header', 'Header', 1500, 500, { bytes: 2 * MB }]] },
  {
    group: 'Reddit',
    kind: 'social',
    bytes: 20 * MB,
    rows: [
      ['rd-post', 'Post', 1200, 628],
      ['rd-banner', 'Community banner', 1080, 128],
    ],
  },
  { group: 'Discord', kind: 'social', rows: [['dc-banner', 'Server banner', 960, 540]] },
  {
    group: 'Twitch',
    kind: 'social',
    bytes: 10 * MB,
    rows: [
      ['tw-banner', 'Profile banner', 1200, 480],
      ['tw-offline', 'Offline screen', 1920, 1080],
    ],
  },
  {
    group: 'Google Display ads',
    kind: 'ads',
    bytes: 150 * KB,
    rows: [
      ['gd-300x250', 'Medium rectangle', 300, 250],
      ['gd-336x280', 'Large rectangle', 336, 280],
      ['gd-728x90', 'Leaderboard', 728, 90],
      ['gd-970x90', 'Large leaderboard', 970, 90],
      ['gd-970x250', 'Billboard', 970, 250],
      ['gd-160x600', 'Wide skyscraper', 160, 600],
      ['gd-120x600', 'Skyscraper', 120, 600],
      ['gd-300x600', 'Half page', 300, 600],
      ['gd-300x1050', 'Portrait', 300, 1050],
      ['gd-250x250', 'Square', 250, 250],
      ['gd-200x200', 'Small square', 200, 200],
      ['gd-468x60', 'Banner', 468, 60],
      ['gd-240x400', 'Vertical rectangle', 240, 400],
      ['gd-250x360', 'Triple widescreen', 250, 360],
      ['gd-580x400', 'Netboard', 580, 400],
      ['gd-930x180', 'Top banner', 930, 180],
      ['gd-980x120', 'Panorama', 980, 120],
      ['gd-320x50', 'Mobile leaderboard', 320, 50],
      ['gd-320x100', 'Large mobile banner', 320, 100],
      ['gd-300x50', 'Mobile banner', 300, 50],
    ],
  },
  {
    group: 'Google responsive ads',
    kind: 'ads',
    bytes: 5 * MB,
    rows: [
      ['gr-wide', 'Wide', 1200, 628],
      ['gr-square', 'Square', 1200, 1200],
      ['gr-portrait', 'Portrait', 900, 1600],
    ],
  },
  {
    group: 'Meta ads',
    kind: 'ads',
    bytes: 30 * MB,
    rows: [
      ['me-feed', 'Feed', 1440, 1800],
      ['me-square', 'Square', 1080, 1080],
      ['me-story', 'Stories and reels', 1440, 2560],
      ['me-link', 'Link', 1200, 628],
    ],
  },
  {
    group: 'LinkedIn ads',
    kind: 'ads',
    bytes: 5 * MB,
    rows: [
      ['la-wide', 'Wide', 1200, 628],
      ['la-square', 'Square', 1200, 1200],
      ['la-vertical', 'Vertical', 720, 900],
    ],
  },
  {
    group: 'Microsoft ads',
    kind: 'ads',
    bytes: 5 * MB,
    rows: [
      ['ms-wide', 'Wide', 1200, 628],
      ['ms-square', 'Square', 1200, 1200],
    ],
  },
  {
    group: 'TikTok ads',
    kind: 'ads',
    bytes: 100 * KB,
    rows: [
      ['ta-vertical', 'Vertical', 720, 1280],
      ['ta-square', 'Square', 640, 640],
      ['ta-wide', 'Wide', 1200, 628],
    ],
  },
  {
    group: 'Reddit ads',
    kind: 'ads',
    bytes: 20 * MB,
    rows: [
      ['ra-square', 'Square', 1080, 1080],
      ['ra-portrait', 'Portrait', 1080, 1350],
      ['ra-tall', 'Tall', 1080, 1440],
      ['ra-classic', 'Classic', 1440, 1080],
      ['ra-wide', 'Wide', 1920, 1080],
    ],
  },
  { group: 'Pinterest ads', kind: 'ads', rows: [['pa-pin', 'Pin', 1000, 1500, { bytes: 20 * MB }]] },
  {
    group: 'App Store',
    kind: 'stores',
    opaque: true,
    rows: [
      ['as-iphone-69', 'iPhone 6.9"', 1320, 2868],
      ['as-iphone-69-wide', 'iPhone 6.9", landscape', 2868, 1320],
      ['as-iphone-65', 'iPhone 6.5"', 1284, 2778],
      ['as-iphone-63', 'iPhone 6.3"', 1206, 2622],
      ['as-iphone-61', 'iPhone 6.1"', 1170, 2532],
      ['as-ipad-13', 'iPad 13"', 2064, 2752],
      ['as-ipad-13-wide', 'iPad 13", landscape', 2752, 2064],
      ['as-ipad-11', 'iPad 11"', 1668, 2420],
      ['as-mac', 'Mac', 2880, 1800],
      ['as-tv', 'Apple TV', 3840, 2160],
      ['as-vision', 'Vision Pro', 3840, 2160],
      ['as-watch-ultra', 'Apple Watch Ultra', 422, 514],
      ['as-watch', 'Apple Watch', 416, 496],
    ],
  },
  {
    group: 'Google Play',
    kind: 'stores',
    opaque: true,
    bytes: 8 * MB,
    rows: [
      ['gp-feature', 'Feature graphic', 1024, 500],
      ['gp-phone', 'Phone', 1080, 1920],
      ['gp-phone-wide', 'Phone, landscape', 1920, 1080],
      ['gp-tablet-7', 'Tablet 7"', 1080, 1920],
      ['gp-tablet-10', 'Tablet 10"', 1440, 2560],
      ['gp-chromebook', 'Chromebook', 1920, 1080],
      ['gp-tv', 'TV', 1920, 1080],
      ['gp-tv-banner', 'TV banner', 1280, 720],
      ['gp-wear', 'Wear OS', 384, 384],
      ['gp-xr', 'Android XR', 3840, 2400],
      ['gp-icon', 'App icon', 512, 512, { bytes: MB, opaque: false, png: true }],
    ],
  },
  {
    group: 'Microsoft Store',
    kind: 'stores',
    png: true,
    bytes: 50 * MB,
    rows: [
      ['mw-desktop', 'Desktop', 1920, 1080],
      ['mw-desktop-4k', 'Desktop, 4K', 3840, 2160],
    ],
  },
  {
    group: 'Chrome Web Store',
    kind: 'stores',
    rows: [
      ['cw-shot', 'Screenshot', 1280, 800],
      ['cw-tile', 'Small tile', 440, 280],
      ['cw-marquee', 'Marquee', 1400, 560],
      ['cw-icon', 'Icon', 128, 128, { png: true }],
    ],
  },
  {
    group: 'Figma Community',
    kind: 'stores',
    rows: [
      ['fc-cover', 'Cover', 1920, 1080],
      ['fc-icon', 'Icon', 128, 128],
    ],
  },
  {
    group: 'Shopify App Store',
    kind: 'stores',
    rows: [
      ['sh-feature', 'Feature picture', 1600, 900],
      ['sh-icon', 'App icon', 1200, 1200],
    ],
  },
  { group: 'Any site', kind: 'web', rows: [['og', 'Link preview', 1200, 630, { bytes: 8 * MB }]] },
  {
    group: 'Email',
    kind: 'web',
    bytes: MB,
    rows: [
      ['em-header', 'Header at 2x', 1200, 400],
      ['em-hero', 'Hero at 2x', 1200, 800],
    ],
  },
];

export const SIZES: ReadonlyArray<Preset> = SITES.flatMap(({ group, kind, bytes, opaque, png, rows }) =>
  rows.map(([id, label, width, height, rules]) => ({ id, group, kind, label, width, height, bytes, opaque, png, ...rules })),
);
