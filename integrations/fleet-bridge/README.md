# fleet-bridge

Connects **Fleet** (the local browser agent on the user's PC) to **MindsetForest**. Fleet polls
MindsetForest's MCP server for tasks assigned to it, runs them, mirrors its operator questions
to the app, and hands the user's answers back to Fleet's operator approval path.

Full spec: [`docs/fleet-connector.md`](../../docs/fleet-connector.md).

## Files

| File | What |
| --- | --- |
| `mf_bridge.py` | The whole bridge: MCP client, poll loop, `FleetAdapter` seam, `FakeFleetAdapter` |
| `test_mf_bridge.py` | pytest suite against an in-process fake MCP server (no network) |

Requires Python 3.11+ (written for Fleet's 3.12) and `httpx`.

## Dropping it into Fleet

1. Copy `mf_bridge.py` into the Fleet repo (e.g. `fleet/integrations/mf_bridge.py`) and add
   `httpx` with `uv add httpx` if Fleet does not already have it.
2. Subclass `FleetAdapter` and implement the five methods marked **WIRE TO FLEET**:

   | Method | Wire to |
   | --- | --- |
   | `start_task(spec)` | `fleet_run(spec.goal)`, or `fleet_run_flow(spec.flow, spec.inputs)` when `spec.flow` is set; tag the run with `spec.mf_task_id` / `spec.created_by`; return the run id |
   | `task_status(run_id)` | `fleet_status`; map to `RunStatus(state=running/waiting/done/failed/cancelled, progress, result, error)`; `None` if the run is unknown |
   | `list_inbox_questions(run_id)` | the run's open Inbox questions as `InboxQuestion(id, kind, question, detail=draft, options)` |
   | `answer_inbox_question(q, answer)` | the **service function behind the panel's Approve / Reject / Reply buttons**, as `actor="operator"`, `channel="mindsetforest"`; re-check the question is open and its draft matches `answer.fingerprint` |
   | `cancel(run_id)` | `fleet_cancel` |

   Call Fleet's internals in-process. Do not route `answer_inbox_question` through `fleet mcp`:
   that is the calling-agent surface, and calling agents cannot approve. The user answering in
   MindsetForest is the operator acting from another device.
3. Create a device key in MindsetForest: **Settings -> Agents (MCP)**, type *Urządzenie*,
   scopes `read, tasks, questions, notes`. Store it in Fleet's vault as `MF_AGENT_KEY`.
4. Start the loop with Fleet (FastAPI lifespan):

   ```python
   cfg = BridgeConfig.from_env(key_loader=lambda: vault.get("MF_AGENT_KEY"))
   bridge = Bridge(cfg, MCPClient(cfg.mcp_url, cfg.agent_key), MyFleetAdapter(...))
   bg = asyncio.create_task(bridge.run_forever(stop_event))
   ```

## Configuration

`MF_MCP_URL` (required), `MF_AGENT_KEY` (or `key_loader`), `MF_ASSIGNEE` (`fleet`),
`MF_POLL_SECONDS` (`15`), `MF_MAX_CONCURRENT` (`1`), `MF_STATE_PATH`
(`mf_bridge_state.json`), `MF_ALLOWED_CREATORS` (all). Details in the spec.

## Try it

```
python -m pytest integrations/fleet-bridge -q

# Against the real server with a fake Fleet. Only claims tasks assigned to "fleet-dryrun".
MF_MCP_URL=https://<project>.supabase.co/functions/v1/mcp MF_AGENT_KEY=mfa_... \
  python integrations/fleet-bridge/mf_bridge.py --dry-run
```

## Guarantees kept by the bridge

- Never answers or approves anything itself; forwards only answers MindsetForest reports as
  `answered` (which only the signed-in user can produce).
- An answer applies to one exact draft; a changed draft is withdrawn and asked again.
- Any reply other than an explicit yes to an approval is a no.
- Budget / approval keys in task params are dropped; limits come from Fleet.
- The key is never logged, printed in `repr`, or written to the state file.
- 401 stops the loop; network errors back off and resume with local state intact.
