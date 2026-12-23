// The emoji sets' contents, read once per set from the icon service.
import { ICONIFY_HOST } from '../lib/iconify';
import { GROUPS_FROM, parseEmojiSet, type EmojiSet } from '../lib/emoji';
import { fetchJson } from './http';

const answers = new Map<string, Promise<unknown>>();

function contents(prefix: string): Promise<unknown> {
  let answer = answers.get(prefix);
  if (!answer) {
    answer = fetchJson(`${ICONIFY_HOST}/collection?prefix=${prefix}`, 'api.iconify.design');
    // A failure is not kept, so it can be tried again.
    answer.catch(() => answers.delete(prefix));
    answers.set(prefix, answer);
  }
  return answer;
}

export async function loadEmojiSet(prefix: string): Promise<EmojiSet> {
  const lender = GROUPS_FROM[prefix];
  const [own, groups] = await Promise.all([contents(prefix), lender ? contents(lender) : undefined]);
  return parseEmojiSet(prefix, own, groups);
}
