// The photos on show before the first search, so opening the tool spends none of the day's searches. Only the facts about
// each photo are kept here, as Openverse lists them: every one is CC0. The pictures load from Openverse like any result.
import { openversePhoto, type FreePhoto } from './freePhotos';

type Entry = [id: string, title: string, creator: string, source: string, page: string, width: number, height: number];

const ENTRIES: ReadonlyArray<Entry> = [
  ['c4a29c12-571a-4a80-9340-266858bf20be', 'Coffee Table', 'Jess Watters', 'stocksnap', 'https://stocksnap.io/photo/coffee-table-HYR95R5IVZ', 4608, 3456],
  ['f0eea481-ba0a-4f49-a7bb-d136883902b7', 'Mountains Lake', 'Elliott Chau', 'stocksnap', 'https://stocksnap.io/photo/mountains-lake-WPOWZBGDTU', 4430, 5538],
  ['4f766dbb-61a6-43f0-b39c-88fc85a2571e', 'Mountain Lake', 'Aukje Leermakers', 'stocksnap', 'https://stocksnap.io/photo/mountain-lake-5IGV8IZMBT', 6000, 4000],
  ['16f717dd-cd18-4c41-98f6-6f2236d2c1c1', 'Coffee Table', 'Sabri Tuzcu', 'stocksnap', 'https://stocksnap.io/photo/coffee-table-Y1OCF92P69', 4928, 3264],
  ['676da0c3-85f7-410e-88cd-575447ab78ac', 'Mountain Lake', 'Burst', 'stocksnap', 'https://stocksnap.io/photo/mountain-lake-PPC5CYC0DG', 3447, 4460],
  ['bf34be1a-7aac-4126-9d7d-9d05759fd400', 'Mountains Lake', 'Matt Bango', 'stocksnap', 'https://stocksnap.io/photo/mountains-lake-3C5NLBSRKD', 6000, 4000],
  ['674cf764-9591-4f65-bf2d-05bbf576d328', 'Free tea coffee table photo', '', 'rawpixel', 'https://www.rawpixel.com/image/5915343/image-public-domain-coffee-table', 6000, 4000],
  ['1c5c04a9-552e-47b8-b9b9-fb963c0b3108', 'Architecture Interior', 'Marc-Olivier Jodoin', 'stocksnap', 'https://stocksnap.io/photo/architecture-interior-FZTHMB14SJ', 3600, 4500],
  ['7a5eae28-0c4b-41e0-9e5a-c31f2a8c2d69', 'Mountain Lake', 'Jeff Hollett', 'stocksnap', 'https://stocksnap.io/photo/mountain-lake-SSZXICHOWS', 2048, 1536],
  ['bb30388b-2219-48c5-8a66-3840003020bf', 'Cappuccino coffee table nice pattern', '', 'rawpixel', 'https://www.rawpixel.com/image/5974823/cappuccino-coffee-table-with-nice-pattern', 3319, 2489],
  ['0d8fad78-6bbf-49bd-9e98-c41627cb5f00', 'Mountains Lake', 'Bonnie Moreland', 'stocksnap', 'https://stocksnap.io/photo/mountains-lake-KDQNVQNBYD', 4952, 3301],
  ['1fa9453a-6654-4e37-9ec3-a421d6b24185', 'Mountains Lake', 'Matt Bango', 'stocksnap', 'https://stocksnap.io/photo/mountains-lake-F1H3OPXRIW', 4000, 6000],
  ['b9a80f11-7572-439c-9e12-1b77871fc106', 'White ceramic cup coffee table', '', 'rawpixel', 'https://www.rawpixel.com/image/3283375/free-photo-image-jewelry-accessory-beverage', 3000, 2000],
  ['cff8d7a0-28d1-4994-91e0-820caa1172f7', 'Mountains Lake', 'Burst', 'stocksnap', 'https://stocksnap.io/photo/mountains-lake-SYEHDT1RGK', 1968, 1245],
  ['32bb008f-a5a8-4695-96e8-258328f2373d', 'Coffee tables potted plants, two', '', 'rawpixel', 'https://www.rawpixel.com/image/3303422/free-photo-image-dining-table-home-decoration-book-images-photos', 4000, 2857],
  ['3c9662ab-65aa-42fd-8137-64be3cd864b6', 'Free coffee table flat lay', '', 'rawpixel', 'https://www.rawpixel.com/image/5922640/photo-image-public-domain-free-flat-lay', 6600, 6600],
  ['ed1643ae-fa34-4db0-867d-448dd93981f5', 'Mountains Lake', 'Bonnie Moreland', 'stocksnap', 'https://stocksnap.io/photo/mountains-lake-02W7LHFJJ9', 5202, 3464],
  ['7e9e1eb3-1d8e-43ca-999b-3e5d93aaf7bc', 'Mountain Lake', 'JJ Skys the Limit', 'stocksnap', 'https://stocksnap.io/photo/mountain-lake-3YGWIZHAHQ', 5131, 3842],
];

export const STARTER: ReadonlyArray<FreePhoto> = ENTRIES.map(([id, title, creator, source, page, width, height]) =>
  openversePhoto({ id, title, creator, source, foreign_landing_url: page, license: 'cc0', width, height }),
).filter((p): p is FreePhoto => p !== null);
