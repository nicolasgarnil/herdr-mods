// The filter: every file under the folder, which names match, and the tree that shows them.
// Plain data, no Herdr calls.
import { baseName, sortEntries } from "./model.js";

export const MAX_MATCHES = 200;
export const MAX_INDEXED = 40000;

// The words of a name: HandleStripeEvent.kt and handle_stripe_event.kt are both handle,
// stripe, event, kt. A run of capitals is one word, so SMSRate is SMS, Rate.
const wordsOf = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
// The first letter of each word, worked out once for the list: matching runs as the view is
// drawn, where there's no time to take every name apart.
const initialsOf = (path) => wordsOf(baseName(path)).map((word) => word[0]).join("");

// A NUL-separated listing of files, relative to the folder on show, with the folders they're
// in added, since a list of files names a folder only through what's inside it. A listing that
// was cut short ends mid-name, so its last piece is dropped.
export function indexOf(stdout) {
  const text = String(stdout ?? "");
  const pieces = text.split("\0");
  const whole = text.endsWith("\0") || !text;
  if (!whole) pieces.pop();
  const files = new Set();
  let capped = !whole;
  for (const piece of pieces) {
    const path = piece.replace(/^\.\//, "");
    if (!path || path === ".") continue;
    if (files.size >= MAX_INDEXED) {
      capped = true;
      break;
    }
    files.add(path);
  }
  const dirs = new Set();
  for (const file of files)
    for (let cut = file.lastIndexOf("/"); cut > 0; cut = file.lastIndexOf("/", cut - 1)) {
      const dir = file.slice(0, cut);
      if (dirs.has(dir)) break;
      dirs.add(dir);
    }
  const index = { files: [...files], dirs: [...dirs], capped };
  return { ...index, fileInitials: index.files.map(initialsOf), dirInitials: index.dirs.map(initialsOf) };
}

// A query as the starts of words in a row: a capital starts one (HaStEv is ha, st, ev), and
// with no capital each letter does (hse is h, s, e). Only letters and digits, two at least.
function humpsOf(query) {
  if (!/^[A-Za-z0-9]{2,}$/.test(query)) return null;
  const humps = query === query.toLowerCase() ? [...query] : query.match(/[A-Z][a-z0-9]*|[a-z0-9]+/g);
  return humps.map((hump) => hump.toLowerCase());
}

// Where in a name's words the humps start, or -1. The initials rule most names out at once.
function wordsStart(path, initials, humps, firsts) {
  let at = initials.indexOf(firsts);
  if (at === -1) return -1;
  const words = wordsOf(baseName(path));
  for (; at !== -1; at = initials.indexOf(firsts, at + 1)) if (humps.every((hump, i) => words[at + i].startsWith(hump))) return at;
  return -1;
}

// A file or folder matches when its name holds the query, or, for a query with a /, its path;
// or when the query is the starts of its name's words, in a row: HSE and HaStEv both find
// HandleStripeEvent.kt. Names that start with the query come first, then names that hold it,
// then names whose words it starts, and shorter paths first among each. A capital in the
// query asks for words, so a name whose first words it starts then comes before one that only
// holds it: HSE finds HandleStripeEvent.kt ahead of AuthService.kt. With dotfiles off, nothing
// whose path has a part starting with a dot matches.
export const isHidden = (path) => path.split("/").some((part) => part.startsWith("."));

export function findMatches(index, query, { dotfiles = true } = {}) {
  const typed = String(query ?? "").trim();
  const wanted = typed.toLowerCase();
  if (!wanted || !index) return { hits: [], more: false };
  const byPath = wanted.includes("/");
  const humps = byPath ? null : humpsOf(typed);
  const firsts = humps?.map((hump) => hump[0]).join("");
  const capital = typed !== wanted;
  const hits = [];
  const consider = (path, dir, initials) => {
    if (!dotfiles && isHidden(path)) return;
    const at = (byPath ? path : baseName(path)).toLowerCase().indexOf(wanted);
    if (at === 0) return hits.push({ path, dir, rank: 0 });
    const held = at !== -1;
    const word = humps && (capital || !held) ? wordsStart(path, initials, humps, firsts) : -1;
    if (word === 0) hits.push({ path, dir, rank: capital ? 1 : 2 });
    else if (held) hits.push({ path, dir, rank: capital ? 2 : 1 });
    else if (word > 0) hits.push({ path, dir, rank: 3 });
  };
  index.dirs.forEach((dir, i) => consider(dir, true, index.dirInitials[i]));
  index.files.forEach((file, i) => consider(file, false, index.fileInitials[i]));
  hits.sort((a, b) => a.rank - b.rank || a.path.length - b.path.length || (a.path < b.path ? -1 : 1));
  return { hits: hits.slice(0, MAX_MATCHES).map(({ path, dir }) => ({ path, dir })), more: hits.length > MAX_MATCHES };
}

// The matches as tree rows, each under the folders that hold it, in the tree's own order.
// A folder shows open when matches are inside it; a matching folder is marked as a hit.
export function matchRows(hits) {
  const top = new Map();
  for (const { path, dir } of hits) {
    const parts = path.split("/");
    let level = top;
    parts.forEach((name, i) => {
      const last = i === parts.length - 1;
      let node = level.get(name);
      if (!node) level.set(name, (node = { name, dir: last ? dir : true, hit: false, inside: new Map() }));
      if (last) node.hit = true;
      level = node.inside;
    });
  }
  const rows = [];
  const walk = (level, prefix, depth) => {
    for (const { name } of sortEntries([...level.values()])) {
      const node = level.get(name);
      const relative = prefix ? `${prefix}/${name}` : name;
      rows.push({ relative, name, dir: node.dir, depth, hit: node.hit, open: node.inside.size > 0 });
      walk(node.inside, relative, depth + 1);
    }
  };
  walk(top, "", 0);
  return rows;
}

// The folders to open so a path shows in the tree: each one above it, and itself if a folder.
export function foldersTo(path, dir) {
  const parts = path.split("/");
  const count = dir ? parts.length : parts.length - 1;
  return Array.from({ length: count }, (_, i) => parts.slice(0, i + 1).join("/"));
}
