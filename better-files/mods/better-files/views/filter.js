// The filter row under the header, and the matches it shows in place of the tree: files by
// name, and, from views/search.js, lines of text.
import { div } from "gpui-kit";
import { h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { findMatches, foldersTo, matchRows, MAX_INDEXED, MAX_MATCHES } from "../files/filter.js";
import { ROW_HEIGHT } from "./tree.js";
import { IconButton, Message, TextField } from "./ui.js";

const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

const MATCHES = "files-matches";

export const filterMethods = {
  filterText() {
    return this.filter?.value().trim() ?? "";
  },

  clearFilter(cx) {
    this.filter.set_value("");
    cx.notify();
  },

  // Worked out again only when the words, the list of files or the dotfiles choice change,
  // not on every redraw.
  matches() {
    const text = this.filterText();
    const index = this.index?.key === this.key ? this.index : null;
    const { dotfiles } = this;
    if (this.matched?.index !== index || this.matched?.text !== text || this.matched?.dotfiles !== dotfiles) {
      const found = findMatches(index, text, { dotfiles });
      this.matched = { index, text, dotfiles, ...found, rows: matchRows(found.hits) };
    }
    return this.matched;
  },

  // Enter opens the marked match, else the first file that matches, else the first line of
  // text, as a click would.
  openFirstMatch(cx) {
    const row = this.visibleRows().find((r) => r.relative === this.cursor);
    if (row) return this.activateRow(row, cx);
    const hit = this.matches().hits.find((h) => !h.dir);
    if (hit) return this.openFile(this.fileOf(hit.path), cx);
    const line = this.textFound()?.rows.find((r) => r.kind === "line");
    if (line) this.openFound(line, cx);
  },

  // A folder picked from the matches opens in the tree, with the filter cleared and the tree
  // holding the keyboard on it. Its folders are read here, as a click on a chevron does: a
  // refresh skips a tree that is still loading.
  revealFolder(relative, cx) {
    const { root, on, context } = this;
    const folders = foldersTo(relative, true);
    for (const folder of folders) this.folders.add(folder);
    this.scrollTo = relative;
    this.clearFilter(cx);
    this.cursor = relative;
    this.treeFocus.focus();
    cx.spawn(async (cx) => {
      try {
        for (const folder of folders) {
          if (!this.current(context)) return;
          await this.loadFolder(folder, root, on, context);
        }
      } catch (e) {
        if (this.current(context)) this.treeError = e.message ?? String(e);
      }
      cx.notify();
    });
  },

  filterRow(t) {
    const text = this.filterText();
    return h_flex()
      .id("files-filter")
      .flex_none()
      .px(10)
      .py(8)
      .gap(6)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .on_key_down((event, cx) => {
        if (!text) return;
        if (event.keystroke === "escape") this.clearFilter(cx);
        else if (event.keystroke === "down" || event.keystroke === "up") this.moveCursor(event.keystroke === "down" ? 1 : -1, cx);
        else return;
        cx.stop_propagation();
      })
      .child(TextField({ id: "files-filter-input", state: this.filter }))
      .when(Boolean(text), (el) =>
        el.child(
          IconButton({ id: "files-filter-clear", icon: "close", label: "Clear filter", small: true, onClick: (cx) => this.clearFilter(cx) }),
        ),
      )
      .children(this.toolButtons());
  },

  matchesView(body, t) {
    const { more, index } = this.matches();
    const text = this.textFound();
    const rows = this.visibleRows();
    const problem = this.indexError ?? text?.problem;
    // Only the rows on screen are drawn: a few hundred at once is more than Herdr gives a
    // view the time to draw. A virtual list takes clicks for the whole list, not on a row.
    if (rows.length) {
      const list = v_virtual_list(
        MATCHES,
        rows.length,
        ROW_HEIGHT,
        (i) => rows[i].relative,
        (range) => rows.slice(range.start, range.end).map((r) => this.foundRow(r, t)),
      )
        .on_item_click((key, cx) => {
          this.cursor = key;
          this.activateRow(rows.find((r) => r.relative === key), cx);
        })
        .track_scroll(this.foundScroll)
        .size_full();
      body.child(div().flex_1().min_h(0).min_w(0).relative().child(list).child(Scrollbar.vertical(MATCHES).viewport_from_layout().absolute().inset_0()));
    }
    if (problem) return body.child(Message(problem, true));
    const searching = !index || this.textPending();
    if (!rows.length) return body.child(Message(searching ? "Searching…" : "No matches."));
    // With text on show, the headings count instead.
    if (more && !text?.rows.length) body.child(Message(`Showing the first ${MAX_MATCHES} matches.`));
    if (index?.capped) body.child(Message(`This folder is large, so only part of it was searched (at most ${thousands(MAX_INDEXED)} files).`));
    return body;
  },
};
