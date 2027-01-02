# Workspace reports — deployment and smoke test

Base: main 99afddd. Apply the patch from the repository root with git apply MindsetForest.patch OR use the updated source archive. Do not apply both.
Run pnpm install --frozen-lockfile, pnpm typecheck, pnpm test and pnpm build. Use the existing Vite environment. No private key belongs in Vite.
Confirm 20261210130000_agent_work.sql is already applied. Workspace itself needs no new migration. Before deploying Calendar and Library apply supabase/migrations/20261216110000_library_timeblocks.sql using the existing secure database workflow. Check the project upload limit and storage quota. Deploy the updated mcp Edge Function using the project's existing auth configuration, then publish the frontend through the normal workflow.
In Settings → Agents (MCP), use a distinct agent name and Sessions permission. Refresh its MCP tool list. The client must support this MCP endpoint and its authentication. Configure schedule and source access separately in the agent.
Call publish_widget with these arguments:

    {
      "key": "udemy-recent",
      "title": "Recently studied",
      "template": "courses",
      "text": "Resume the last lesson.",
      "items": [{"label": "TypeScript", "detail": "Lesson 5", "progress": 40, "url": "https://www.udemy.com/", "image": "https://img-c.udemycdn.com/course/480x270/543600_64d1_4.jpg"}]
    }

Change progress to 55 and repeat. Check one updated card in Workspace and no extra entry in Agents. Confirm another user cannot see it. Test report and tasks templates with optional item detail, HTTPS url and top-level screenshot (HTTPS URL, fetched only on click; no upload). Use authorized, access-controlled links. Avoid secrets in URLs. History may be retained by the existing MCP action log.
Cards use agent_sessions with reserved external_id prefix widget: and the existing user + agent name + external id uniqueness constraint. Check for pre-existing IDs with this prefix before rollout. Keep agent names distinct. Latest 24 displayed, separate from the 20 conversations. Up to 12 items, 4000 encoded characters total. Refresh via Realtime, on focus and every minute while visible.

Apply supabase/migrations/20270102120000_report_card_position.sql before deploying the frontend that sorts by position. The migration adds agent_sessions.position and freezes today's board order (updated_at descending) so cards do not jump. In Workspace Edit, drag a report card or use its arrows; the order is stored on the row and survives reloads and devices. publish_widget accepts an optional position (0-10000). Omit it on a refresh: the owner's place stays. A new card without position goes to the end. Deploy the mcp function after the migration so inserts can write position.
Test Home on a throttled connection with slow daily_completions. Check missions appear first, completion during loading, streak reconciliation, rollover, reduced motion and offline retry.

Pictures: each item may carry `image`, the https address of its own picture on any site. The server copies it to the user's `archive-images` folder as `cover-<hash>` (`supabase/functions/_shared/covers.ts`) and the card becomes a grid of pictures. With template courses a cover is looked up from `url` when `image` is left out (Coursera, YouTube, pages with og:image; not Udemy, which refuses servers). A cover is kept on a refresh without `image`. `create_widget` does the same with `thumb`.
