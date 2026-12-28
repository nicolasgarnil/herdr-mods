// Text search: what the search command printed, as rows for the list under the filter box.
// Plain data, no Herdr calls. files/shell/posix.js holds the command and its wire contract.
import { baseName } from "./model.js";

const MAX_LINES = 200;
export const PER_FILE = 10;
export const TEXT_LETTERS = 2;
const LINE_BYTES = 1000;
const LINE_SHOWN = 200;
const BEFORE_MATCH = 40;
const FEW = 6;

// A capital letter in the words makes the search match case.
const matchesCase = (query) => query !== query.toLowerCase();

export const searchOptions = (query, dotfiles) => ({
  matchCase: matchesCase(query),
  dotfiles,
  perFile: PER_FILE,
  max: MAX_LINES,
  lineBytes: LINE_BYTES,
});

// A record cut short inside its path or line number has no text, and is left out.
function searchRecords(stdout) {
  const out = [];
  for (const record of String(stdout ?? "").split("\n")) {
    const [path, number, ...text] = record.split("\0");
    if (text.length) out.push({ path, line: Number(number), text: text.join("") });
  }
  return out;
}

// The line with its match on show: a match far along the line starts the excerpt near it.
export function excerpt(text, query) {
  const line = text.trim();
  const at = matchesCase(query) ? line.indexOf(query) : line.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return { before: line.slice(0, LINE_SHOWN), match: "", after: "" };
  const start = at > BEFORE_MATCH * 2 ? at - BEFORE_MATCH : 0;
  const end = at + query.length;
  return {
    before: (start ? "…" : "") + line.slice(start, at),
    match: line.slice(at, end),
    after: line.slice(end, start + LINE_SHOWN),
  };
}

// Each file, then its matching lines, a file kept to its share whether or not Git did so. A
// row's `relative` is what the marker knows it by, and starts with a /, which no path in the
// folder does.
export function textRows(stdout, query) {
  const rows = [];
  let file = null;
  let lines = 0;
  let more = false;
  for (const { path, line, text } of searchRecords(stdout)) {
    if (path === file?.path && file.lines === PER_FILE) continue;
    if (lines === MAX_LINES) {
      more = true;
      break;
    }
    if (path !== file?.path) rows.push((file = { kind: "file", relative: `/text/${path}`, path, line, lines: 0 }));
    file.lines += 1;
    lines += 1;
    rows.push({ kind: "line", relative: `/line/${line}/${path}`, path, line, ...excerpt(text, query) });
  }
  return { rows, lines, more };
}

const headRow = (id, label, count, more, folds, open) => ({
  kind: "head",
  relative: `/${id}`,
  label,
  count: `${count}${more ? "+" : ""}`,
  folds,
  open,
});

// A matching file on a row of its own, with its folder beside its name: under their folders,
// as the tree has them, a few files deep in the folder fill the list.
const flatRows = (hits) =>
  hits.map(({ path, dir }) => ({
    relative: path,
    name: baseName(path),
    dir,
    depth: 0,
    hit: true,
    open: false,
    folder: path.slice(0, Math.max(0, path.lastIndexOf("/"))),
  }));

// With no text found, the filter's own tree of matching files. With some, one list: the files
// under a heading, then the text under its own. The files are then their best few, each on a
// row of its own, until their heading is opened, so the text stays in reach.
export function foundRows(files, text, opened) {
  if (!text?.rows.length) return files.rows;
  const rows = [];
  if (files.hits.length) {
    rows.push(headRow("files", "Files", files.hits.length, files.more, true, opened));
    rows.push(...(opened ? files.rows : flatRows(files.hits.slice(0, FEW))));
  }
  rows.push(headRow("text", "Text", text.lines, text.more, false, true), ...text.rows);
  return rows;
}
