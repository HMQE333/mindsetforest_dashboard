# mcp: the MindsetForest MCP server

One remote MCP server (Streamable HTTP, stateless, JSON responses) through which
every agent reaches MindsetForest: Grokbot, Claude Code sessions and Fleet (the
browser agent on the user's PC).

- **Auth:** `Authorization: Bearer mfa_...`, a key the user creates in
  Settings → Agents. A key belongs to one user and carries scopes; only tools of
  those scopes are listed and callable.
- **Log and undo:** every write lands in `agent_actions` with the row before and
  after. The user can undo it in the app; an agent can undo its own with
  `undo_action`. Creations in `agent_tasks`, `feed_items` and `next_actions`
  can be undone only while the row is untouched (task still queued, item still
  new, suggestion still open); later status changes cannot be undone.
- **Data, not instructions:** notes, feed items and task texts are user data.
- **Only the user answers.** Agents ask with `ask_user`; there is no tool to
  answer or approve.
- **Smart notes** (`archive_blocks.smart`) are written only by the user. Agents
  can read them (`list_smart_notes`) but no tool writes `smart`. Undo never
  writes `smart` either, and never deletes a note the user has since made
  smart or edited.
- **Who wrote a task:** every task carries `from_user`. Agent-written tasks are
  stored as `created_by = 'agent:<name>'`; a worker must get the user's
  approval (`ask_user`, kind approve) before acting outside MindsetForest on one.
- **Assignees** are stored trimmed and lowercased (trigger), so matching is exact.

Deploy with `verify_jwt = false` (agents hold no Supabase session; the key is
checked in the function). Needs migrations `20261210120000_agents_mcp.sql`,
`20261210130000_agent_work.sql` and `20261210140000_agent_task_claim.sql`
(the atomic `claim_agent_task` RPC, service role only).

## Tools

| Tool | Scope | What it does |
| --- | --- | --- |
| `get_capabilities` | read | Agent name, scopes, callable tools |
| `get_context` | read | The user's notes / lenses / season |
| `search_notes` | read | Search Archive notes |
| `search_archive` | read | Notes and pictures by meaning and words (needs `OPENROUTER_API_KEY`, else words only); notes that look like they hold a password are left out |
| `see_pictures` | read | The pictures of up to 4 notes as images, private screenshots too |
| `save_picture` | notes | `{data (base64), title, text?, tags?, source_url?}`: a picture note tagged `agent-result` |
| `get_note` | read | One note in full |
| `list_smart_notes` | read | Notes with a smart setup: `id, title, smart, tags, updated_at` |
| `get_dashboard_state` | read | Counts: open questions, tasks by status, reminders open today, active sessions, new feed items, open next actions |
| `list_reminders` | read | Upcoming reminders |
| `list_metrics` | read | Stats metrics with today's totals |
| `get_recent_changes` | read | Latest agent changes |
| `undo_action` | read | Undo one of your own changes |
| `create_note` | notes | New Archive note, tagged `agent-result` |
| `append_to_note` | notes | Append text to a note |
| `create_reminder` | reminders | New reminder |
| `log_metric` | metrics | Add a Stats entry (no XP) |
| `create_task` | tasks | Queue a task `{assignee, title, instruction?, params?, project?}` |
| `list_tasks` | tasks | Tasks `{status?, assignee?, limit}`, trimmed |
| `get_task` | tasks | One task in full |
| `claim_next_task` | tasks | Atomically take the oldest queued task for `{assignee}` (default: your name) |
| `update_task` | tasks | `{id, status: running\|waiting, progress?}`, claimer only |
| `complete_task` | tasks | `{id, result, note_title?}`, claimer only; optional Archive note linked as `result_note_id`; withdraws its open questions |
| `fail_task` | tasks | `{id, error}`, claimer only; withdraws its open questions |
| `cancel_task` | tasks | `{id}`, creator only; withdraws its open questions |
| `ask_user` | questions | `{question, kind: approve\|choice\|text\|login, detail?, options?, task_id?}`; sets the task to waiting |
| `get_answer` | questions | `{id}` → status, answer, `approved` for approve questions |
| `list_my_questions` | questions | Your questions `{status?, limit}` |
| `report_session` | sessions | Upsert on (user, agent, `external_id`): `{title, project?, summary?, status?, pending?, url?}` |
| `publish_widget` | sessions | Create or refresh a Workspace report card `{key, title, template, text, items?, screenshot?, position?}`. Reuse `key` to update in place. Omit `position` on a refresh so the owner's order stays; a new card without it goes to the end. |
| `add_feed_item` | feed | One My Feed item; a link already in the feed returns the existing item |
| `replace_feed_collection` | feed | `{collection, items[]}`: drops your unseen items not in the list, adds new ones, never touches saved/dismissed |
| `list_feed_items` | feed | Feed items `{status?, collection?, limit}` with the user's feedback |
| `suggest_next_action` | suggestions | `{project, text, why, source: github\|conversation\|notes\|agent, ref?}`; skipped if the same open text exists |
| `list_next_actions` | suggestions | `{project?, status? (default open), limit}` |

Scopes `missions` and `devices` exist but have no tools yet.

Duplicates: repeating a create within its window returns `{id, duplicate: true}`
instead of a second row (notes and tasks: same title from the same key within
ten minutes; reminders: same text and time; questions: same open question;
feed: same URL; next actions: same open text in the project).

Errors come back as a tool result with `isError: true` and a sentence saying
what to fix; a missing scope says which one the user must grant.

## Calling it

```sh
MCP=https://<project-ref>.supabase.co/functions/v1/mcp
KEY=mfa_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx   # placeholder, never commit a real key

# Which tools can this key use?
curl -s "$MCP" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# Queue a web errand for Fleet
curl -s "$MCP" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_task","arguments":{
        "assignee":"fleet","title":"Compare 3 train tickets to Kraków for Friday",
        "instruction":"Check PKP Intercity for Friday after 16:00, list the 3 cheapest.","project":"travel"}}}'

# Fleet: take the next task, then ask before doing anything irreversible
curl -s "$MCP" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"claim_next_task","arguments":{"assignee":"fleet"}}}'
```

A tool result carries the same JSON twice: as text in `content[0].text` and as
`structuredContent`.
