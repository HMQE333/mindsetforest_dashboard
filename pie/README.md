# MindsetForest — Personal Intelligence Environment (prototype)

Phase 1, step 1: the interface on demo data. Nothing here touches the production
MindsetForest database.

    pnpm install
    pnpm --filter @mindsetforest/pie-web dev     # http://localhost:5300

## What is in it
- **Home**: chat bar ("What's on your mind?") and a widget grid (Learn, Projects,
  Remember, My Feed, Today, AI Agents, counters, tag lists, quick actions).
- **Edit mode** (Edit): drag to reorder, resize, pin/unpin, remove, configure,
  add widgets, restore the default layout.
- **Chat in demo mode**: fixed rules, clearly labelled, not a language model.
  Every reply shows the operations it applied, each with Undo.
- **Sheets**: course detail, project workspace (progress is set by you), note
  editor (tags, AI instructions kept apart from content, version history),
  notes library, Context viewer (certainty labels; edit / disable / expire /
  remove), Today timeline with corrections, Remember, tags, widget settings.

## Layout of the code (apps/web/src)
- `core/types.ts`: Zod schemas for notes, tags, widgets, context.
- `data/`: demo fixtures and the store. `Repository` is the seam where SQLite
  shared with the MCP server goes next; the UI already re-renders on external
  writes (another tab today, the MCP server later).
- `widget-engine/`: the registry. Widgets are declarative configs that pick a
  registered component; no HTML, CSS or code from agents.
- `ai/provider.ts`: `AiProvider` interface plus the demo provider. Providers
  return operations, never raw writes.

## Next
SQLite + MCP server (stdio), Electron shell, real AI provider.
