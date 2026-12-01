export interface Mentionable {
  user_id: string;
  full_name: string | null;
}

/**
 * The @query being typed at the caret, if any: an "@" at the start or
 * after whitespace, followed by up to 30 characters without a newline
 * or a second "@". Returns where the "@" sits so it can be replaced.
 */
export function activeMentionQuery(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > 30 || /[\n@]/.test(query)) return null;
  // Two words is enough for a full name; a third space ends the query.
  if ((query.match(/ /g) ?? []).length > 2) return null;
  return { start: at, query };
}

export function filterMentionables<T extends Mentionable>(members: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return members
    .filter((m) => (m.full_name ?? "").trim() !== "")
    .filter((m) => q === "" || (m.full_name ?? "").toLowerCase().includes(q))
    .slice(0, 6);
}

/**
 * Teammates whose "@Full Name" still appears in the note. Picking a
 * name and then deleting it from the text drops the mention.
 */
export function resolveMentions(text: string, members: Mentionable[]): string[] {
  const ids = new Set<string>();
  const lower = text.toLowerCase();
  for (const m of members) {
    const name = (m.full_name ?? "").trim();
    if (!name) continue;
    if (lower.includes(`@${name.toLowerCase()}`)) ids.add(m.user_id);
  }
  return [...ids];
}

/** Split note text into plain and @mention parts for display. */
export function splitMentions(
  text: string,
  names: string[],
): { text: string; mention: boolean }[] {
  const clean = names.map((n) => n.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  if (clean.length === 0) return [{ text, mention: false }];
  const escaped = clean.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`@(?:${escaped.join("|")})`, "gi");
  const parts: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: text.slice(last, i), mention: false });
    parts.push({ text: m[0], mention: true });
    last = i + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), mention: false });
  return parts;
}
