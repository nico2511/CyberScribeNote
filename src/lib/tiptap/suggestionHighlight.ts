import { Extension } from "@tiptap/core";
import type { CommandProps } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const suggestionHighlightPluginKey = new PluginKey("suggestionHighlight");

export type SuggestionHighlightRange = { from: number; to: number } | null;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    suggestionHighlight: {
      setSuggestionHighlight: (range: SuggestionHighlightRange) => ReturnType;
    };
  }
}

export const SuggestionHighlight = Extension.create({
  name: "suggestionHighlight",

  addCommands() {
    return {
      setSuggestionHighlight:
        (range: SuggestionHighlightRange) =>
        ({ tr, dispatch }: CommandProps) => {
          if (dispatch) {
            tr.setMeta(suggestionHighlightPluginKey, range);
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: suggestionHighlightPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const meta = tr.getMeta(suggestionHighlightPluginKey) as SuggestionHighlightRange | undefined;
            if (meta === null) return DecorationSet.empty;
            if (meta && typeof meta === "object" && "from" in meta && "to" in meta) {
              const { from, to } = meta;
              if (from >= to) return DecorationSet.empty;
              const deco = Decoration.inline(from, to, { class: "suggestion-range-highlight" });
              return DecorationSet.create(tr.doc, [deco]);
            }
            if (tr.docChanged) return old.map(tr.mapping, tr.doc);
            return old;
          },
        },
        props: {
          decorations(state) {
            return suggestionHighlightPluginKey.getState(state);
          },
        },
      }),
    ];
  },
});