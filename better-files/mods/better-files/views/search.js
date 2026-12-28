// Text search from the filter box: one search at a time, and its rows under the matching files.
// files/search.js says what the rows are; files/reads.js runs the command.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { grepText, REINDEX_MS, RESTALE_MS } from "../files/reads.js";
import { foundRows, PER_FILE, searchOptions, TEXT_LETTERS, textRows } from "../files/search.js";
import { baseName, parentOf } from "../files/model.js";
import { CLEAR, INDENT, ROW_HEIGHT } from "./tree.js";
import { Chevron, FileIcon, TEXT } from "./ui.js";

const TYPING_MS = 150;

// found: what the last search to finish found, what it was asked, and when. running: a search is out.
// typing: the wait after the last key. opened: the Files heading shows every file.
export const newSearch = () => ({ found: null, running: false, typing: null, opened: false });

const sameAsk = (a, b) => a.key === b?.key && a.query === b.query && a.dotfiles === b.dotfiles;

export const searchMethods = {
  // What the box asks the text search for, or nothing while it holds too little.
  textAsked() {
    const query = this.filterText();
    return query.length < TEXT_LETTERS ? null : { key: this.key, query, dotfiles: this.dotfiles };
  },

  // What an older search found stays on show until its replacement is in.
  textFound() {
    const { found } = this.search;
    return found?.key === this.key && this.textAsked() ? found : null;
  },

  textPending() {
    const asked = this.textAsked();
    return Boolean(asked) && !sameAsk(asked, this.search.found);
  },

  // As the list of files goes stale: once the folder has changed on disk, but at most every 5
  // seconds, and every 30 otherwise, for a folder that can't be watched.
  textStale(found) {
    const age = Date.now() - found.at;
    return age >= (found.changes === this.changes ? REINDEX_MS : RESTALE_MS);
  },

  filterChanged(cx) {
    this.ensureIndex(cx);
    const search = this.search;
    search.opened = false;
    if (!this.filterText()) search.found = null;
    const typing = (search.typing = {});
    cx.timer.after(TYPING_MS, (cx) => {
      if (search.typing !== typing) return;
      search.typing = null;
      this.searchText(cx);
    });
    cx.notify();
  },

  // Herdr can't stop a command once it's started, so only one search is ever out: words typed
  // meanwhile wait, and the newest are searched when it ends. Called on every check too, which
  // is how another folder, the dotfiles button or a change on disk gets its search.
  searchText(cx) {
    const search = this.search;
    const asked = this.textAsked();
    if (search.running || search.typing || !asked) return;
    if (sameAsk(asked, search.found) && !this.textStale(search.found)) return;
    const { root, on, changes } = this;
    search.running = true;
    cx.spawn(async (cx) => {
      let result;
      try {
        result = textRows(await grepText(asked.query, searchOptions(asked.query, asked.dotfiles), root, on), asked.query);
      } catch (e) {
        result = { rows: [], lines: 0, more: false, problem: e.message ?? String(e) };
      }
      search.running = false;
      search.found = { ...asked, ...result, changes, at: Date.now() };
      this.searchText(cx);
      cx.notify();
    });
  },

  searchRows() {
    return foundRows(this.matches(), this.textFound(), this.search.opened);
  },

  // A heading opens or closes its list; a file or a line opens the file there.
  openFound(row, cx) {
    if (row.kind !== "head") return this.openFileAt(this.fileOf(row.path), row.line, cx);
    if (!row.folds) return;
    this.search.opened = !this.search.opened;
    cx.notify();
  },

  // A row of the list of matches. None has a handler: see matchesView.
  foundRow(row, t) {
    if (!row.kind) return this.rowLook(row.relative, row.name, row.dir, row.depth, t, row);
    const marked = row.relative === this.cursor && this.showsCursor();
    const el = h_flex()
      .id(`files-row-${row.relative}`)
      .h(ROW_HEIGHT)
      .flex_none()
      .pl(row.kind === "line" ? 8 + INDENT : 8)
      .pr(8)
      .gap(6)
      .min_w(0)
      .items_center()
      .rounded(7)
      .border_1()
      .border_color(marked ? t.accent : CLEAR);
    if (row.kind === "head")
      return el
        .text_size(TEXT.caption)
        .text_color(t.dim)
        .when(row.folds, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)))
        .child(div().font_medium().child(row.label))
        .child(row.count)
        .when(row.folds, (el) => el.child(Chevron(row.open)));
    const path = `${this.root}/${row.path}`;
    el.text_size(TEXT.small)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover));
    if (row.kind === "file")
      return el
        .child(FileIcon({ icons: this.fileIcons, path, dir: false, open: false, color: t.muted, t }))
        .child(div().flex_none().child(baseName(row.path)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(parentOf(`/${row.path}`).slice(1)))
        .child(div().flex_none().text_color(t.dim).child(`${row.lines}${row.lines < PER_FILE ? "" : "+"}`));
    return el
      .child(div().flex_none().min_w(28).text_right().text_color(t.dim).child(String(row.line)))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .overflow_hidden()
          .whitespace_nowrap()
          .child(div().flex_none().text_color(t.muted).child(row.before))
          .child(div().flex_none().text_color(t.accent).font_medium().child(row.match))
          .child(div().flex_none().text_color(t.muted).child(row.after)),
      );
  },
};
