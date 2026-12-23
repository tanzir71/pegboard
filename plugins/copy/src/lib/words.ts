// Word lists for the Populate generators. Written for this plugin; the companies are made up.

export const FIRST_NAMES = [
  'Ada', 'Amara', 'Anders', 'Aiko', 'Beatriz', 'Callum', 'Chidi', 'Clara', 'Darius', 'Elena', 'Emeka', 'Farah',
  'Felix', 'Greta', 'Hana', 'Hugo', 'Imani', 'Ines', 'Jonas', 'Kavya', 'Kenji', 'Leila', 'Luca', 'Maya',
  'Mateo', 'Nadia', 'Noor', 'Oskar', 'Priya', 'Quentin', 'Rafael', 'Rosa', 'Sanjay', 'Selma', 'Tariq', 'Thea',
  'Tomas', 'Uma', 'Viktor', 'Wren', 'Xavier', 'Yara', 'Yusuf', 'Zofia', 'Zane', 'Mei', 'Owen', 'Lucia',
] as const;

export const LAST_NAMES = [
  'Okafor', 'Lindqvist', 'Tanaka', 'Moreau', 'Castillo', 'Bianchi', 'Novak', 'Haddad', 'Sorensen', 'Kapoor', 'Mwangi', 'Fischer',
  'Alvarez', 'Petrov', 'Nakamura', 'Olsen', 'Adeyemi', 'Rossi', 'Kowalski', 'Rahman', 'Dubois', 'Jansen', 'Reyes', 'Varga',
  'Ibrahim', 'Laurent', 'Sato', 'Ferreira', 'Holm', 'Chowdhury', 'Marek', 'Osei', 'Becker', 'Ramos', 'Ahn', 'Greco',
  'Sandoval', 'Demir', 'Whitlock', 'Ashby', 'Calloway', 'Fenwick', 'Hartley', 'Marlowe', 'Pemberton', 'Radcliffe', 'Thackeray', 'Winslow',
] as const;

export const COMPANIES = [
  'Fernhill Labs', 'Quiet Orbit', 'Tidewater Supply', 'Brightfold', 'Larkspur Studio', 'Kestrel Works', 'Mossgate', 'Oakline Freight',
  'Paperkite', 'Saltmarsh Coffee', 'Linden Robotics', 'Copperleaf Bank', 'Harbor and Pine', 'Northfield Health', 'Juniper Systems', 'Bluewren Travel',
  'Stonebridge Energy', 'Marigold Foods', 'Ironwood Cycles', 'Skylane Logistics', 'Tallgrass Media', 'Pebblebrook Homes', 'Emberline Games', 'Driftwood Audio',
  'Cedarpoint Legal', 'Lanternfish Software', 'Greyfriar Press', 'Sunhollow Farms', 'Wavelength Radio', 'Redclay Ceramics', 'Halcyon Dental', 'Thistle and Rye',
] as const;

export const JOB_TITLES = [
  'Product designer', 'Staff engineer', 'Engineering manager', 'Content strategist', 'Data analyst', 'Customer success lead', 'Account executive', 'Operations manager',
  'UX researcher', 'Marketing director', 'Frontend developer', 'Backend developer', 'Finance controller', 'Head of people', 'Support specialist', 'Brand designer',
  'Chief of staff', 'Sales engineer', 'Product manager', 'Security analyst', 'QA engineer', 'Technical writer', 'Growth lead', 'Office coordinator',
  'Solutions architect', 'Recruiter', 'Design lead', 'Machine learning engineer', 'Community manager', 'Legal counsel', 'Procurement lead', 'Site reliability engineer',
] as const;

/** City and country stay together so a row never puts Lagos in Norway. */
export const PLACES: ReadonlyArray<readonly [string, string]> = [
  ['Lisbon', 'Portugal'], ['Nairobi', 'Kenya'], ['Osaka', 'Japan'], ['Toronto', 'Canada'], ['Lagos', 'Nigeria'], ['Bergen', 'Norway'],
  ['Melbourne', 'Australia'], ['Valencia', 'Spain'], ['Kraków', 'Poland'], ['Pune', 'India'], ['Medellín', 'Colombia'], ['Hamburg', 'Germany'],
  ['Lyon', 'France'], ['Dhaka', 'Bangladesh'], ['Accra', 'Ghana'], ['Busan', 'South Korea'], ['Auckland', 'New Zealand'], ['Porto Alegre', 'Brazil'],
  ['Gothenburg', 'Sweden'], ['Bologna', 'Italy'], ['Izmir', 'Turkey'], ['Denver', 'United States'], ['Leeds', 'United Kingdom'], ['Utrecht', 'Netherlands'],
  ['Tampere', 'Finland'], ['Da Nang', 'Vietnam'], ['Amman', 'Jordan'], ['Cork', 'Ireland'], ['Guadalajara', 'Mexico'], ['Cape Town', 'South Africa'],
  ['Brno', 'Czechia'], ['Chiang Mai', 'Thailand'], ['Rosario', 'Argentina'], ['Aarhus', 'Denmark'], ['Graz', 'Austria'], ['Cebu', 'Philippines'],
];

export const STREETS = [
  'Alder', 'Birch', 'Canal', 'Dover', 'Elm', 'Foundry', 'Garden', 'Harbour', 'Ivy', 'Juniper', 'Kiln', 'Linden',
  'Mill', 'Northgate', 'Orchard', 'Pier', 'Quarry', 'Riverside', 'Station', 'Tanner', 'Union', 'Vine', 'Willow', 'Yarrow',
] as const;

export const STREET_KINDS = ['Street', 'Road', 'Avenue', 'Lane', 'Way', 'Court', 'Place', 'Row'] as const;

// Sentences are assembled as subject + verb + object + ending, so they read like product copy.
export const SUBJECTS = [
  'The team', 'Every order', 'This report', 'Your workspace', 'The new dashboard', 'Each invoice', 'Our support desk', 'The weekly digest',
  'This release', 'The shared calendar', 'Every project', 'The mobile app', 'Your account', 'The review queue', 'This template', 'The onboarding guide',
] as const;

export const VERBS = [
  'keeps', 'tracks', 'brings together', 'updates', 'highlights', 'simplifies', 'collects', 'shows',
  'organises', 'summarises', 'checks', 'delivers', 'connects', 'protects', 'speeds up', 'records',
] as const;

export const OBJECTS = [
  'the latest numbers', 'each customer request', 'your open tasks', 'every change', 'the busiest hours', 'shared files', 'incoming payments', 'team notes',
  'the delivery schedule', 'past conversations', 'monthly targets', 'unread messages', 'the approval steps', 'stock levels', 'new sign-ups', 'the release plan',
] as const;

export const ENDINGS = [
  'in one place', 'without extra steps', 'as soon as they change', 'for the whole team', 'before the deadline', 'at a glance', 'across every device', 'with a single click',
  'so nothing gets lost', 'every morning', 'while you work', 'in real time', 'from any page', 'with clear owners', 'ahead of each review', 'by the end of the day',
] as const;
