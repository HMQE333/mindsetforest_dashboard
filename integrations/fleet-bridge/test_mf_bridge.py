"""Tests for mf_bridge against an in-process fake MindsetForest MCP server.

No network: httpx.MockTransport answers every request. Plain pytest, no
plugins (each test drives asyncio itself).

    python -m pytest integrations/fleet-bridge -q
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from typing import Any, Optional

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mf_bridge as mb  # noqa: E402

KEY = "mfa_" + "ab" * 24
URL = "https://example.supabase.co/functions/v1/mcp"


class FakeMF:
    """Enough of the MindsetForest MCP server for the bridge's contract."""

    def __init__(self) -> None:
        self.tasks: dict[str, dict[str, Any]] = {}
        self.questions: dict[str, dict[str, Any]] = {}
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.auth_headers: list[str] = []
        self.down = False
        self.revoked = False
        self.drop_next_reply_to: Optional[str] = None  # commit the tool call, then lose the reply
        self._n = 0

    # what the user does in the app
    def add_task(self, title: str = "Find 5 leads", assignee: str = "fleet", **kw: Any) -> str:
        self._n += 1
        tid = f"00000000-0000-0000-0000-{self._n:012d}"
        self.tasks[tid] = {"id": tid, "title": title, "instruction": kw.get("instruction", title), "params": kw.get("params", {}),
                           "project": None, "created_by": kw.get("created_by", "user"), "assignee": assignee,
                           "status": kw.get("status", "queued"), "progress": "", "result": None, "error": None,
                           "claimed_by_me": kw.get("claimed_by_me", False)}
        return tid

    def user_answers(self, qid: str, answer: str) -> None:
        q = self.questions[qid]
        assert q["status"] == "open"
        q.update(status="answered", answer=answer, answered_at="2026-12-09T10:00:00Z")

    def open_questions(self) -> list[dict[str, Any]]:
        return [q for q in self.questions.values() if q["status"] == "open"]

    def tool_names(self) -> list[str]:
        return [n for n, _ in self.calls]

    # server side
    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("network is down", request=request)
        self.auth_headers.append(request.headers.get("authorization", ""))
        if self.revoked or request.headers.get("authorization") != f"Bearer {KEY}":
            return httpx.Response(401, json={"error": "Unauthorized"})
        msg = json.loads(request.content)
        method = msg.get("method")
        if method == "initialize":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": msg["id"], "result": {
                "protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "mindsetforest"}}})
        if method == "notifications/initialized":
            return httpx.Response(202)
        if method != "tools/call":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32601, "message": "nope"}})
        name, args = msg["params"]["name"], msg["params"].get("arguments", {})
        self.calls.append((name, args))
        try:
            out = getattr(self, f"t_{name}")(args)
        except LookupError as e:
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": msg["id"], "result": {"isError": True, "content": [{"type": "text", "text": str(e)}]}})
        if self.drop_next_reply_to == name:
            self.drop_next_reply_to = None
            raise httpx.ReadTimeout("reply lost", request=request)
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": msg["id"], "result": {
            "content": [{"type": "text", "text": json.dumps(out)}], "structuredContent": out}})

    def _task(self, tid: str) -> dict[str, Any]:
        if tid not in self.tasks:
            raise LookupError("Task not found")
        return self.tasks[tid]

    def t_claim_next_task(self, a: dict[str, Any]) -> dict[str, Any]:
        for t in self.tasks.values():
            if t["assignee"] == a["assignee"] and t["status"] == "queued":
                t.update(status="running", claimed_by_me=True)
                return {"task": t}
        return {"task": None}

    def t_list_tasks(self, a: dict[str, Any]) -> dict[str, Any]:
        return {"tasks": [t for t in self.tasks.values() if t["assignee"] == a["assignee"]
                          and t["status"] in a["status"] and (t["claimed_by_me"] or not a.get("mine"))]}

    def t_get_task(self, a: dict[str, Any]) -> dict[str, Any]:
        return {"task": self._task(a["id"])}

    def t_update_task(self, a: dict[str, Any]) -> dict[str, Any]:
        t = self._task(a["id"])
        t.update(status=a["status"], progress=a["progress"])
        return {"id": t["id"]}

    def t_complete_task(self, a: dict[str, Any]) -> dict[str, Any]:
        t = self._task(a["id"])
        t.update(status="done", result=a["result"])
        return {"id": t["id"], "result_note_id": "note-1" if a.get("save_as_note") else None}

    def t_fail_task(self, a: dict[str, Any]) -> dict[str, Any]:
        t = self._task(a["id"])
        t.update(status="failed", error=a["error"])
        return {"id": t["id"]}

    def t_ask_user(self, a: dict[str, Any]) -> dict[str, Any]:
        if a["kind"] == "choice" and not (2 <= len(a.get("options") or []) <= 10):
            raise LookupError("choice needs 2-10 options")
        if not (1 <= len(a.get("question") or "") <= 2000):
            raise LookupError("question must be 1-2000 characters")
        self._n += 1
        qid = f"q-{self._n}"
        self.questions[qid] = {**a, "id": qid, "status": "open", "answer": None, "answered_at": None}
        return {"id": qid}

    def t_get_answer(self, a: dict[str, Any]) -> dict[str, Any]:
        q = self.questions.get(a["id"])
        if not q:
            raise LookupError("Question not found")
        return {"id": q["id"], "status": q["status"], "answer": q["answer"], "answered_at": q["answered_at"]}

    def t_cancel_question(self, a: dict[str, Any]) -> dict[str, Any]:
        q = self.questions.get(a["id"])
        if not q or q["status"] != "open":
            raise LookupError("Question is not open")
        q["status"] = "cancelled"
        return {"id": q["id"]}


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


def make(fake: FakeMF, fleet: Optional[mb.FleetAdapter] = None, state: Optional[mb.BridgeState] = None, **cfg: Any):
    http = httpx.AsyncClient(transport=httpx.MockTransport(fake.handler))
    mcp = mb.MCPClient(URL, KEY, http=http)
    config = mb.BridgeConfig(mcp_url=URL, agent_key=KEY, state_path=Path("unused.json"), **cfg)
    clock = Clock()
    bridge = mb.Bridge(config, mcp, fleet or mb.FakeFleetAdapter(), state=state or mb.BridgeState(None), clock=clock)
    return bridge, clock


def run(coro):
    return asyncio.run(coro)


# ------------------------------------------------------------------ client
def test_client_initializes_with_bearer_and_parses_tool_results():
    fake = FakeMF()

    async def go():
        bridge, _ = make(fake)
        info = await bridge.mcp.initialize()
        assert info["serverInfo"]["name"] == "mindsetforest"
        out = await bridge.mcp.call("claim_next_task", {"assignee": "fleet"})
        assert out == {"task": None}
        with pytest.raises(mb.ToolCallError):
            await bridge.mcp.call("get_task", {"id": "missing"})

    run(go())
    assert fake.auth_headers and all(h == f"Bearer {KEY}" for h in fake.auth_headers)


def test_client_maps_401_to_auth_error_and_network_to_transport_error():
    fake = FakeMF()

    async def go():
        bridge, _ = make(fake)
        fake.revoked = True
        with pytest.raises(mb.AuthError):
            await bridge.mcp.initialize()
        fake.revoked, fake.down = False, True
        with pytest.raises(mb.TransportError):
            await bridge.mcp.initialize()

    run(go())


def test_client_never_shows_the_key():
    http = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    c = mb.MCPClient(URL, KEY, http=http)
    cfg = mb.BridgeConfig(mcp_url=URL, agent_key=KEY)
    assert KEY not in repr(c) and KEY not in repr(cfg)
    with pytest.raises(ValueError):
        mb.MCPClient(URL, "sk-not-a-mindsetforest-key")


def test_sse_reply_is_understood():
    body = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n'
    assert mb._first_sse_message(body, 1) == {"jsonrpc": "2.0", "id": 1, "result": {"ok": True}}


# ------------------------------------------------------------------ pure logic
def test_run_spec_maps_flow_and_drops_budget_and_approval_keys():
    t = mb.MFTask(id="t1", title="Leads", instruction="Find leads", params={
        "flow": "leads-search", "inputs": {"city": "Kraków", "max_cost": 100}, "budget": 999, "auto_approve": True})
    spec = mb.build_run_spec(t)
    assert spec.flow == "leads-search"
    assert spec.inputs == {"city": "Kraków"}
    assert spec.dropped_params == ["auto_approve", "budget", "inputs.max_cost"]
    assert spec.goal == "Find leads" and spec.mf_task_id == "t1"
    assert mb.build_run_spec(mb.MFTask(id="t2", title="Just do it")).flow is None


def test_interpret_answer_denies_by_default_and_validates_choices():
    q = mb.InboxQuestion(id="a", kind="approve", question="Send?", detail="draft")
    assert mb.interpret_answer(q, "m", "fp", "yes", None).approved is True
    assert mb.interpret_answer(q, "m", "fp", "Tak", None).approved is True
    assert mb.interpret_answer(q, "m", "fp", "no", None).approved is False
    assert mb.interpret_answer(q, "m", "fp", "send it, but later", None).approved is False
    c = mb.InboxQuestion(id="c", kind="choice", question="Which?", options=["A", "B"])
    assert mb.interpret_answer(c, "m", "fp", "B", None).choice == "B"
    assert mb.interpret_answer(c, "m", "fp", "C", None) is None


def test_config_from_env_validates_and_reads_vault_loader():
    env = {"MF_MCP_URL": URL, "MF_POLL_SECONDS": "2", "MF_ALLOWED_CREATORS": "user, grokbot"}
    cfg = mb.BridgeConfig.from_env(env, key_loader=lambda: KEY)
    assert cfg.agent_key == KEY and cfg.poll_interval == 5.0 and cfg.allowed_creators == frozenset({"user", "grokbot"})
    with pytest.raises(ValueError):
        mb.BridgeConfig.from_env({"MF_MCP_URL": URL, "MF_AGENT_KEY": "nope"})
    with pytest.raises(ValueError):
        mb.BridgeConfig.from_env({"MF_MCP_URL": "http://evil.example", "MF_AGENT_KEY": KEY})


# ------------------------------------------------------------------ the loop
def test_full_flow_claim_progress_question_answer_complete():
    fake = FakeMF()
    tid = fake.add_task("Email the venue", instruction="Ask the venue about Saturday")
    fleet = mb.FakeFleetAdapter(steps=1, draft="Dear venue, is Saturday free?")

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()  # claim + start
        assert fake.tasks[tid]["status"] == "running"
        assert "Started in Fleet" in fake.tasks[tid]["progress"]
        await bridge.tick()  # step 1
        await bridge.tick()  # Fleet asks -> mirrored
        qs = fake.open_questions()
        assert len(qs) == 1 and qs[0]["kind"] == "approve" and qs[0]["detail"] == "Dear venue, is Saturday free?"
        assert qs[0]["task_id"] == tid
        assert fake.tasks[tid]["status"] == "waiting"

        await bridge.tick()  # still unanswered: nothing reaches Fleet
        assert fleet.answers == []

        fake.user_answers(qs[0]["id"], "yes")
        await bridge.tick()  # answer forwarded to Fleet's operator path
        assert len(fleet.answers) == 1
        _, ans = fleet.answers[0]
        assert ans.approved is True and ans.source == "mindsetforest" and ans.mf_question_id == qs[0]["id"]
        await bridge.tick()  # run done -> complete_task
        assert fake.tasks[tid]["status"] == "done"
        assert "Dear venue" in fake.tasks[tid]["result"]
        assert bridge.state.tasks == {}

    run(go())
    # The bridge never tries to answer questions itself.
    assert not any("answer" in n and n != "get_answer" for n in fake.tool_names())
    done = [a for n, a in fake.calls if n == "complete_task"][0]
    assert done["save_as_note"] is True and done["tags"] == ["fleet"]


def test_declined_approval_fails_the_task():
    fake = FakeMF()
    tid = fake.add_task()
    fleet = mb.FakeFleetAdapter(steps=0)

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        await bridge.tick()
        fake.user_answers(fake.open_questions()[0]["id"], "no")
        await bridge.tick()
        await bridge.tick()

    run(go())
    assert fleet.answers[0][1].approved is False
    assert fake.tasks[tid]["status"] == "failed" and "declined" in fake.tasks[tid]["error"]


class EditableFleet(mb.FakeFleetAdapter):
    def edit_draft(self, run_id: str, text: str) -> None:
        q = self.runs[run_id]["question"]
        self.runs[run_id]["question"] = mb.InboxQuestion(id=q.id, kind=q.kind, question=q.question, detail=text)

    def operator_answers_at_panel(self, run_id: str) -> None:
        self.runs[run_id]["state"], self.runs[run_id]["result"] = "done", "answered at the panel"


def test_changed_draft_cancels_old_question_and_asks_again():
    fake = FakeMF()
    fake.add_task()
    fleet = EditableFleet(steps=0, draft="v1")

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        await bridge.tick()
        first = fake.open_questions()[0]
        fleet.edit_draft("run-1", "v2 with a different price")
        fake.user_answers(first["id"], "yes")  # the user approved v1 ...
        await bridge.tick()
        # ... which must not approve v2.
        assert fleet.answers == []
        now_open = fake.open_questions()
        assert len(now_open) == 1 and now_open[0]["detail"] == "v2 with a different price"

    run(go())


def test_question_answered_at_panel_is_withdrawn_in_app():
    fake = FakeMF()
    tid = fake.add_task()
    fleet = EditableFleet(steps=0)

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        await bridge.tick()
        qid = fake.open_questions()[0]["id"]
        fleet.operator_answers_at_panel("run-1")
        await bridge.tick()
        assert fake.questions[qid]["status"] == "cancelled"
        assert fake.tasks[tid]["status"] == "done"

    run(go())


def test_user_cancelling_task_in_app_cancels_fleet_run():
    fake = FakeMF()
    tid = fake.add_task()
    fleet = mb.FakeFleetAdapter(steps=5)

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        fake.tasks[tid]["status"] = "cancelled"
        await bridge.tick()

    run(go())
    assert fleet.cancelled == ["run-1"]


def test_heartbeat_keeps_a_quiet_run_from_going_stale():
    fake = FakeMF()
    tid = fake.add_task()

    class Quiet(mb.FakeFleetAdapter):
        async def task_status(self, run_id):
            return mb.RunStatus(state="running", progress="browsing")

    async def go():
        bridge, clock = make(fake, Quiet(), heartbeat_interval=240)
        await bridge.start()
        await bridge.tick()
        await bridge.tick()  # progress changed -> update
        n = fake.tool_names().count("update_task")
        clock.t += 60
        await bridge.tick()
        assert fake.tool_names().count("update_task") == n  # unchanged and recent: quiet
        clock.t += 240
        await bridge.tick()
        assert fake.tool_names().count("update_task") == n + 1

    run(go())
    assert fake.tasks[tid]["progress"] == "browsing"


def test_resume_fails_runs_fleet_lost_and_keeps_live_ones(tmp_path):
    fake = FakeMF()
    lost = fake.add_task("lost", status="running", claimed_by_me=True)
    live = fake.add_task("live", status="running", claimed_by_me=True)
    someone_else = fake.add_task("other device", status="running", claimed_by_me=False)
    fleet = mb.FakeFleetAdapter(steps=10)
    path = tmp_path / "state.json"
    st = mb.BridgeState(path)
    st.tasks[live] = mb.TrackedTask(run_id="run-1")
    st.save()

    async def go():
        await fleet.start_task(mb.RunSpec(goal="g", title="live"))  # run-1 still alive in Fleet
        bridge, _ = make(fake, fleet, state=mb.BridgeState.load(path))
        await bridge.start()
        assert set(bridge.state.tasks) == {live}

    run(go())
    assert fake.tasks[lost]["status"] == "failed" and "restarted" in fake.tasks[lost]["error"]
    assert fake.tasks[live]["status"] == "running"
    assert fake.tasks[someone_else]["status"] == "running"
    assert json.loads(path.read_text())["tasks"][live]["run_id"] == "run-1"
    assert KEY not in path.read_text()


def test_resume_drops_local_task_the_user_cancelled_while_bridge_was_off():
    fake = FakeMF()
    tid = fake.add_task(status="cancelled", claimed_by_me=True)
    fleet = mb.FakeFleetAdapter()
    st = mb.BridgeState(None)
    st.tasks[tid] = mb.TrackedTask(run_id="run-9", questions={"x": mb.QuestionMirror("q-404", "fp")})

    async def go():
        bridge, _ = make(fake, fleet, state=st)
        await bridge.start()
        assert bridge.state.tasks == {}

    run(go())
    assert fleet.cancelled == ["run-9"]


def test_fleet_refusing_to_start_fails_the_task():
    fake = FakeMF()
    tid = fake.add_task(params={"flow": "nope"})

    class Refuses(mb.FakeFleetAdapter):
        async def start_task(self, spec):
            raise ValueError(f"unknown flow {spec.flow}")

    async def go():
        bridge, _ = make(fake, Refuses())
        await bridge.start()
        await bridge.tick()

    run(go())
    assert fake.tasks[tid]["status"] == "failed" and "unknown flow nope" in fake.tasks[tid]["error"]


def test_allowed_creators_rejects_tasks_from_other_agents():
    fake = FakeMF()
    tid = fake.add_task(created_by="some-agent")

    async def go():
        bridge, _ = make(fake, allowed_creators=frozenset({"user"}))
        await bridge.start()
        await bridge.tick()

    run(go())
    assert fake.tasks[tid]["status"] == "failed"


def test_max_concurrent_limits_claims():
    fake = FakeMF()
    a, b = fake.add_task("a"), fake.add_task("b")

    async def go():
        bridge, _ = make(fake, mb.FakeFleetAdapter(steps=10))
        await bridge.start()
        await bridge.tick()
        await bridge.tick()

    run(go())
    assert fake.tasks[a]["status"] == "running" and fake.tasks[b]["status"] == "queued"


def test_run_forever_survives_network_outage_and_stops_on_revoked_key():
    fake = FakeMF()
    fake.add_task()

    async def go():
        bridge, _ = make(fake, poll_interval=0.01, max_backoff=0.02)
        fake.down = True
        stop = asyncio.Event()
        loop_task = asyncio.create_task(bridge.run_forever(stop))
        await asyncio.sleep(0.1)
        assert not loop_task.done()  # kept retrying
        fake.down = False
        await asyncio.sleep(0.1)
        assert bridge.state.tasks  # recovered and claimed
        fake.revoked = True
        with pytest.raises(mb.AuthError):
            await asyncio.wait_for(loop_task, timeout=2)

    run(go())


# ------------------------------------------------------------------ review fixes
def test_nested_and_variant_budget_and_approval_keys_are_dropped():
    t = mb.MFTask(id="t1", title="Leads", params={
        "flow": "leads", "autoApprove": True, "auto-approve": 1, "max_budget_usd": 5, "require_approval": False,
        "no_approval": True, "inputs": {"city": "Kraków", "opts": {"spendLimit": 9, "depth": 2},
                                        "steps": [{"Cost-Cap": 1, "q": "x"}]}})
    spec = mb.build_run_spec(t)
    assert spec.inputs == {"city": "Kraków", "opts": {"depth": 2}, "steps": [{"q": "x"}]}
    assert set(spec.dropped_params) == {"autoApprove", "auto-approve", "max_budget_usd", "require_approval",
                                        "no_approval", "inputs.opts.spendLimit", "inputs.steps[0].Cost-Cap"}


def test_url_check_only_allows_plain_http_for_loopback():
    ok = ["https://x.supabase.co/functions/v1/mcp", "http://127.0.0.1:54321/functions/v1/mcp", "http://localhost:54321/mcp"]
    bad = ["http://127.0.0.1.attacker.example/mcp", "http://127.0.0.1@attacker.example/", "https://u:p@x.supabase.co/mcp",
           "http://x.supabase.co/mcp", "ftp://127.0.0.1/", ""]
    for u in ok:
        assert mb.BridgeConfig.from_env({"MF_MCP_URL": u, "MF_AGENT_KEY": KEY}).mcp_url == u
    for u in bad:
        with pytest.raises(ValueError):
            mb.BridgeConfig.from_env({"MF_MCP_URL": u, "MF_AGENT_KEY": KEY})


def test_task_deleted_in_app_cancels_run_and_next_task_is_claimed():
    fake = FakeMF()
    first, second = fake.add_task("a"), fake.add_task("b")
    fleet = mb.FakeFleetAdapter(steps=10)

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        assert set(bridge.state.tasks) == {first}
        del fake.tasks[first]  # the user deleted the row
        await bridge.tick()
        assert fleet.cancelled == ["run-1"]
        assert set(bridge.state.tasks) == {second}

    run(go())
    assert fake.tasks[second]["status"] == "running"


class AskingFleet(mb.FakeFleetAdapter):
    """Asks one fixed Inbox question on the first status call."""

    def __init__(self, question: mb.InboxQuestion):
        super().__init__(steps=0)
        self.q = question

    async def task_status(self, run_id):
        run = self.runs[run_id]
        if run["state"] == "running" and run["question"] is None:
            run["question"] = mb.InboxQuestion(id=f"{run_id}-q1", kind=self.q.kind, question=self.q.question,
                                               detail=self.q.detail, options=self.q.options)
            run["state"] = "waiting"
        return mb.RunStatus(state=run["state"], progress="", result=run["result"], error=run["error"])


def test_unknown_question_kind_fails_closed_to_approve():
    fake = FakeMF()
    tid = fake.add_task()
    fleet = AskingFleet(mb.InboxQuestion(id="x", kind="pay", question="Pay 300 PLN?", detail="Invoice 12"))

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        await bridge.tick()
        q = fake.open_questions()[0]
        assert q["kind"] == "approve" and "pay" in q["detail"] and "Invoice 12" in q["detail"]
        fake.user_answers(q["id"], "sure, whatever you think")
        await bridge.tick()
        await bridge.tick()  # Fleet reports the declined run -> fail_task

    run(go())
    (_, ans), = fleet.answers
    assert ans.kind == "approve" and ans.approved is False
    assert fake.tasks[tid]["status"] == "failed"


def test_bad_choice_and_empty_question_are_normalised_not_looping():
    one = mb.normalize_question(mb.InboxQuestion(id="a", kind="choice", question="", options=["only"]))
    assert one.kind == "text" and one.options == [] and "- only" in one.detail and one.question == "Fleet needs you"
    many = mb.normalize_question(mb.InboxQuestion(id="b", kind="choice", question="Pick", options=[str(i) for i in range(11)]))
    assert many.kind == "text"
    fake = FakeMF()
    tid = fake.add_task()
    fleet = AskingFleet(mb.InboxQuestion(id="x", kind="choice", question="", options=["only"]))

    async def go():
        bridge, _ = make(fake, fleet)
        await bridge.start()
        await bridge.tick()
        await bridge.tick()
        q = fake.open_questions()[0]
        assert q["kind"] == "text" and q["question"] == "Fleet needs you"
        assert fake.tasks[tid]["status"] == "waiting"

    run(go())


def test_ask_user_refusal_does_not_block_the_loop():
    fake = FakeMF()
    tid, other = fake.add_task("a"), fake.add_task("b")
    fleet = AskingFleet(mb.InboxQuestion(id="x", kind="text", question="?"))
    fake.t_ask_user = lambda a: (_ for _ in ()).throw(LookupError("missing scope: questions"))

    async def go():
        bridge, _ = make(fake, fleet, max_concurrent=2)
        await bridge.start()
        await bridge.tick()  # claims a, b
        await bridge.tick()  # both ask -> refused, loop keeps going
        await bridge.tick()
        assert set(bridge.state.tasks) == {tid, other}

    run(go())
    assert fake.tool_names().count("ask_user") == 2  # asked once each, not every tick


def test_lost_claim_reply_is_reconciled_without_a_restart():
    fake = FakeMF()
    tid = fake.add_task()
    fake.drop_next_reply_to = "claim_next_task"

    async def go():
        bridge, _ = make(fake, mb.FakeFleetAdapter(steps=10), poll_interval=0.01, max_backoff=0.02)
        stop = asyncio.Event()
        loop_task = asyncio.create_task(bridge.run_forever(stop))
        await asyncio.sleep(0.2)
        stop.set()
        await asyncio.wait_for(loop_task, timeout=2)

    run(go())
    assert fake.tasks[tid]["status"] == "failed" and "lost" in fake.tasks[tid]["error"]
