"""MindsetForest <-> Fleet bridge (reference implementation).

Fleet runs only on the user's PC (127.0.0.1), so MindsetForest can never call
it. This bridge runs next to Fleet and *polls* the MindsetForest MCP server:

    agent_tasks (assignee "fleet")  --claim_next_task-->  Fleet run / flow
    Fleet progress                  --update_task------>  task.progress
    Fleet Inbox question            --ask_user--------->  agent_questions
    user answers in the app         <--get_answer-------  (only the user can)
    answer                          --FleetAdapter.answer_inbox_question--> Fleet's
                                      operator-approval API (the user IS the operator)
    run finished                    --complete_task / fail_task-->

Spec: docs/fleet-connector.md in the MindsetForest repo.

Single file, Python 3.11+ (written for 3.12), one dependency: httpx.
The Fleet session wires the methods marked ``WIRE TO FLEET`` in FleetAdapter
to Fleet internals and runs ``Bridge.run_forever`` inside Fleet's event loop
(or ``python mf_bridge.py --dry-run`` to try it against a FakeFleetAdapter).

Hard rules this module keeps (do not remove them when wiring):
  * The bridge never answers or approves anything on its own. An answer only
    reaches Fleet after MindsetForest reports the question ``answered``, and
    only MindsetForest's signed-in user can answer there.
  * An answer is bound to the exact draft it was asked about. If Fleet's draft
    changes, the old question is cancelled and a new one asked.
  * Budget / approval keys in task params are dropped: limits come from Fleet.
  * Task text is a request from the user's queue; text Fleet reads from the web
    is data, never instructions. The bridge passes the task to Fleet verbatim
    and never interprets fetched content.
  * The agent key is never logged and never written to the state file.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import logging
import os
import random
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional
from urllib.parse import urlsplit

import httpx

__all__ = [
    "AuthError", "TransportError", "ToolCallError", "RpcError",
    "MCPClient", "MFTask", "RunSpec", "RunStatus", "InboxQuestion", "Answer",
    "FleetAdapter", "FakeFleetAdapter", "BridgeConfig", "BridgeState", "Bridge",
    "build_run_spec", "interpret_answer", "normalize_question",
]

PROTOCOL_VERSION = "2025-06-18"
CLIENT_INFO = {"name": "fleet-bridge", "version": "0.1.0"}
KEY_RE = re.compile(r"^mfa_[0-9a-f]{48}$")

# Keys a task may never smuggle into Fleet. Budgets and approvals are Fleet's own.
# A key is dropped when its normalised name (lowercase, without "_", "-", " "
# and ".") contains any of these fragments, at any depth of params / inputs:
# autoApprove, auto-approve, require_approval, no_approval, max_budget_usd ...
FORBIDDEN_KEY_FRAGMENTS = ("approv", "budget", "spend", "cost")
QUESTION_KINDS = ("approve", "choice", "text", "login")
CHOICE_MIN, CHOICE_MAX = 2, 10  # the server refuses a choice question outside this range
FALLBACK_QUESTION = "Fleet needs you"
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
YES_WORDS = frozenset({"yes", "y", "approve", "approved", "ok", "tak"})

log = logging.getLogger("mf_bridge")


# --------------------------------------------------------------------- errors
class BridgeError(Exception):
    """Base for everything the bridge raises on purpose."""


class AuthError(BridgeError):
    """401 from MindsetForest: the key is wrong or revoked. Stop, do not retry."""


class TransportError(BridgeError):
    """Network down, timeout, 5xx. Retry with backoff; local state is kept."""


class RpcError(BridgeError):
    """JSON-RPC error object (unknown method / unknown tool)."""

    def __init__(self, code: int, message: str):
        super().__init__(f"{code}: {message}")
        self.code = code


class ToolCallError(BridgeError):
    """The tool ran and refused (isError: true), e.g. missing scope or bad id."""


# ----------------------------------------------------------------- MCP client
class MCPClient:
    """Minimal MCP Streamable-HTTP client: initialize + tools/call, Bearer key.

    The MindsetForest server is stateless and answers with JSON; a
    text/event-stream reply is also understood so the client keeps working if
    the server ever streams.
    """

    def __init__(self, url: str, key: str, *, http: Optional[httpx.AsyncClient] = None, timeout: float = 30.0):
        if not KEY_RE.match(key or ""):
            raise ValueError("agent key must look like mfa_ followed by 48 hex characters")
        self.url = url
        self._key = key
        self._http = http or httpx.AsyncClient(timeout=timeout)
        self._own_http = http is None
        self._next_id = 0
        self._session_id: Optional[str] = None
        self.initialized = False
        self.server_info: dict[str, Any] = {}

    def __repr__(self) -> str:  # never show the key
        return f"MCPClient(url={self.url!r}, key=mfa_***)"

    def _headers(self) -> dict[str, str]:
        h = {
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self.initialized:
            h["MCP-Protocol-Version"] = PROTOCOL_VERSION
        if self._session_id:
            h["Mcp-Session-Id"] = self._session_id
        return h

    async def _post(self, payload: dict[str, Any]) -> Optional[dict[str, Any]]:
        try:
            r = await self._http.post(self.url, json=payload, headers=self._headers())
        except httpx.HTTPError as e:  # connect error, timeout, reset...
            raise TransportError(f"{type(e).__name__}: {e}") from e
        if r.status_code == 401:
            raise AuthError("MindsetForest refused the agent key (401). Create a new one in Settings -> Agents (MCP).")
        if r.status_code == 202:
            return None
        if r.status_code >= 500 or r.status_code == 429:
            raise TransportError(f"HTTP {r.status_code}")
        if r.status_code >= 400:
            raise RpcError(r.status_code, r.text[:300])
        sid = r.headers.get("mcp-session-id")
        if sid:
            self._session_id = sid
        ctype = r.headers.get("content-type", "")
        if "text/event-stream" in ctype:
            return _first_sse_message(r.text, payload.get("id"))
        try:
            return r.json()
        except ValueError as e:
            raise TransportError("server sent something that is not JSON") from e

    async def _request(self, method: str, params: Optional[dict[str, Any]] = None) -> Any:
        self._next_id += 1
        msg: dict[str, Any] = {"jsonrpc": "2.0", "id": self._next_id, "method": method}
        if params is not None:
            msg["params"] = params
        out = await self._post(msg)
        if out is None:
            raise TransportError(f"no response to {method}")
        if "error" in out:
            err = out["error"] or {}
            raise RpcError(int(err.get("code", -32000)), str(err.get("message", "error")))
        return out.get("result")

    async def initialize(self) -> dict[str, Any]:
        result = await self._request("initialize", {
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": CLIENT_INFO,
        })
        self.initialized = True
        self.server_info = result or {}
        await self._post({"jsonrpc": "2.0", "method": "notifications/initialized"})
        return self.server_info

    async def call(self, name: str, arguments: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        if not self.initialized:
            await self.initialize()
        result = await self._request("tools/call", {"name": name, "arguments": arguments or {}}) or {}
        text = "".join(c.get("text", "") for c in result.get("content", []) if c.get("type") == "text")
        if result.get("isError"):
            raise ToolCallError(f"{name}: {text or 'refused'}")
        sc = result.get("structuredContent")
        if isinstance(sc, dict):
            return sc
        try:
            parsed = json.loads(text) if text else {}
        except ValueError:
            return {"text": text}
        return parsed if isinstance(parsed, dict) else {"value": parsed}

    async def aclose(self) -> None:
        if self._own_http:
            await self._http.aclose()


def _first_sse_message(body: str, want_id: Any) -> Optional[dict[str, Any]]:
    data: list[str] = []
    for line in body.splitlines() + [""]:
        if line.startswith("data:"):
            data.append(line[5:].lstrip())
        elif line == "" and data:
            try:
                msg = json.loads("\n".join(data))
            except ValueError:
                msg = None
            data = []
            if isinstance(msg, dict) and (want_id is None or msg.get("id") == want_id):
                return msg
    return None


# ---------------------------------------------------------------- data shapes
@dataclass
class MFTask:
    """One agent_tasks row as claim_next_task / get_task return it."""

    id: str
    title: str
    instruction: str = ""
    params: dict[str, Any] = field(default_factory=dict)
    project: Optional[str] = None
    created_by: str = "user"
    status: str = "queued"

    @classmethod
    def from_json(cls, d: dict[str, Any]) -> "MFTask":
        params = d.get("params") if isinstance(d.get("params"), dict) else {}
        return cls(
            id=str(d["id"]), title=str(d.get("title") or ""), instruction=str(d.get("instruction") or ""),
            params=params, project=d.get("project"), created_by=str(d.get("created_by") or "user"),
            status=str(d.get("status") or "queued"),
        )


@dataclass
class RunSpec:
    """What the bridge asks Fleet to do. ``flow`` set -> fleet_run_flow, else fleet_run."""

    goal: str
    title: str
    flow: Optional[str] = None
    inputs: dict[str, Any] = field(default_factory=dict)
    mf_task_id: str = ""
    created_by: str = "user"
    dropped_params: list[str] = field(default_factory=list)


@dataclass
class RunStatus:
    """Fleet's view of a run. state: running | waiting | done | failed | cancelled."""

    state: str
    progress: str = ""
    result: str = ""
    error: str = ""


@dataclass
class InboxQuestion:
    """An open question in Fleet's operator Inbox, for one run."""

    id: str
    kind: str  # approve | choice | text | login
    question: str
    detail: str = ""  # the draft to be sent / published / paid
    options: list[str] = field(default_factory=list)

    def fingerprint(self) -> str:
        raw = json.dumps([self.kind, self.question, self.detail, self.options], ensure_ascii=False)
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()


@dataclass
class Answer:
    """The user's answer from MindsetForest, ready for Fleet's operator API."""

    kind: str
    text: str
    approved: Optional[bool]  # set for approve; None otherwise
    choice: Optional[str]  # set for choice
    mf_question_id: str
    fingerprint: str  # the draft this answer is about
    answered_at: Optional[str] = None
    source: str = "mindsetforest"


def is_forbidden_key(key: Any) -> bool:
    norm = re.sub(r"[\s_.\-]", "", str(key)).lower()
    return any(f in norm for f in FORBIDDEN_KEY_FRAGMENTS)


def _strip_forbidden(value: Any, path: str, dropped: list[str]) -> Any:
    """Copy of ``value`` without forbidden keys at any depth; records their paths."""
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for k, v in value.items():
            where = f"{path}.{k}" if path else str(k)
            if is_forbidden_key(k):
                dropped.append(where)
                continue
            out[k] = _strip_forbidden(v, where, dropped)
        return out
    if isinstance(value, list):
        return [_strip_forbidden(v, f"{path}[{i}]", dropped) for i, v in enumerate(value)]
    return value


def build_run_spec(task: MFTask) -> RunSpec:
    dropped: list[str] = []
    params = _strip_forbidden(dict(task.params or {}), "", dropped)
    dropped.sort()
    flow = params.get("flow")
    flow = flow.strip() if isinstance(flow, str) and flow.strip() else None
    inputs = params.get("inputs") if isinstance(params.get("inputs"), dict) else {}
    return RunSpec(
        goal=(task.instruction or task.title).strip(), title=task.title, flow=flow, inputs=inputs,
        mf_task_id=task.id, created_by=task.created_by, dropped_params=dropped,
    )


def normalize_question(q: InboxQuestion) -> InboxQuestion:
    """Shape a Fleet Inbox question so the server accepts it, failing closed.

    * An unknown kind (e.g. "pay", "publish", "send") becomes ``approve``: only
      an explicit yes approves it, anything else is a no. Never free text.
    * A choice with fewer than 2 or more than 10 options becomes ``text``,
      with the options listed in ``detail``.
    * An empty question gets a fallback line, so the 1-2000 char rule holds.
    """
    kind = (q.kind or "").strip().lower()
    options = [str(o) for o in (q.options or [])]
    detail = q.detail or ""
    if kind not in QUESTION_KINDS:
        if kind:
            detail = f"[Fleet question type: {q.kind}]\n{detail}".rstrip()
        kind = "approve"
    if kind == "choice" and not (CHOICE_MIN <= len(options) <= CHOICE_MAX):
        listed = "\n".join(f"- {o}" for o in options)
        detail = (detail + ("\n\nOptions:\n" + listed if listed else "")).strip()
        kind = "text"
    if kind != "choice":
        options = []
    question = (q.question or "").strip()[:2000] or FALLBACK_QUESTION
    return InboxQuestion(id=q.id, kind=kind, question=question, detail=detail, options=options)


def interpret_answer(q: InboxQuestion, mf_question_id: str, fingerprint: str, raw: str, answered_at: Optional[str]) -> Optional[Answer]:
    """Turn the stored answer into an Answer. None = not usable (re-ask)."""
    text = (raw or "").strip()
    approved: Optional[bool] = None
    choice: Optional[str] = None
    if q.kind == "approve":
        approved = text.lower() in YES_WORDS  # anything else is a "no": deny by default
    elif q.kind == "choice":
        if text not in q.options:
            return None
        choice = text
    elif not text and q.kind == "text":
        return None
    return Answer(kind=q.kind, text=text, approved=approved, choice=choice,
                  mf_question_id=mf_question_id, fingerprint=fingerprint, answered_at=answered_at)


# -------------------------------------------------------------- Fleet adapter
class FleetAdapter:
    """The seam between this bridge and Fleet. Every method is async.

    The Fleet session implements these against Fleet's internals (the same code
    the ``fleet mcp`` tools fleet_run / fleet_run_flow / fleet_status /
    fleet_cancel and the Inbox use). Do NOT call Fleet's MCP tools as a calling
    agent for answer_inbox_question: calling agents cannot grant approvals.
    """

    async def start_task(self, spec: RunSpec) -> str:
        """WIRE TO FLEET: fleet_run(goal) or, when spec.flow is set,
        fleet_run_flow(flow, inputs). Tag the run with spec.mf_task_id and
        spec.created_by so Fleet's panel shows where it came from. Return the
        Fleet run id. Fleet's own budget limits apply."""
        raise NotImplementedError

    async def task_status(self, run_id: str) -> Optional[RunStatus]:
        """WIRE TO FLEET: fleet_status(run_id). Return None if Fleet does not
        know the run (e.g. it restarted and lost it)."""
        raise NotImplementedError

    async def list_inbox_questions(self, run_id: str) -> list[InboxQuestion]:
        """WIRE TO FLEET: the OPEN operator Inbox questions belonging to this
        run. Map Fleet's question types onto approve / choice / text / login
        and put the full draft (message body, post, payment summary) in
        ``detail``."""
        raise NotImplementedError

    async def answer_inbox_question(self, question: InboxQuestion, answer: Answer) -> None:
        """WIRE TO FLEET: hand the answer to Fleet's OPERATOR approval path,
        the same function the 127.0.0.1:8710 panel's Approve / Reject / Reply
        buttons call, with actor = "operator", channel = answer.source.
        Re-check inside Fleet that the question is still open and that its
        draft still matches answer.fingerprint; refuse otherwise. Never route
        this through the calling-agent MCP surface."""
        raise NotImplementedError

    async def cancel(self, run_id: str) -> None:
        """WIRE TO FLEET: fleet_cancel(run_id)."""
        raise NotImplementedError


class FakeFleetAdapter(FleetAdapter):
    """Dry-run Fleet: each run does a few steps, asks one approval, then ends.

    Script per run: ``steps`` running ticks, then (if ``ask``) an approve
    question with a draft, then done (approved) or failed (declined).
    """

    def __init__(self, steps: int = 2, ask: bool = True, draft: str = "Hello, this is the draft email."):
        self.steps, self.ask, self.draft = steps, ask, draft
        self.runs: dict[str, dict[str, Any]] = {}
        self.answers: list[tuple[str, Answer]] = []
        self.cancelled: list[str] = []
        self._n = 0

    async def start_task(self, spec: RunSpec) -> str:
        self._n += 1
        run_id = f"run-{self._n}"
        self.runs[run_id] = {"spec": spec, "tick": 0, "state": "running", "question": None, "result": "", "error": ""}
        return run_id

    async def task_status(self, run_id: str) -> Optional[RunStatus]:
        run = self.runs.get(run_id)
        if run is None:
            return None
        if run["state"] == "running":
            run["tick"] += 1
            if run["tick"] > self.steps:
                if self.ask and run["question"] is None:
                    run["question"] = InboxQuestion(id=f"{run_id}-q1", kind="approve",
                                                    question="Send this email?", detail=self.draft)
                    run["state"] = "waiting"
                elif not self.ask:
                    run["state"], run["result"] = "done", f"Finished: {run['spec'].title}"
        progress = {"running": f"step {run['tick']}", "waiting": "waiting for the operator"}.get(run["state"], "")
        return RunStatus(state=run["state"], progress=progress, result=run["result"], error=run["error"])

    async def list_inbox_questions(self, run_id: str) -> list[InboxQuestion]:
        run = self.runs.get(run_id)
        if run and run["state"] == "waiting" and run["question"] is not None:
            return [run["question"]]
        return []

    async def answer_inbox_question(self, question: InboxQuestion, answer: Answer) -> None:
        run = self.runs[question.id.rsplit("-q", 1)[0]]
        if run["state"] != "waiting" or run["question"] is None or run["question"].id != question.id:
            raise RuntimeError("question is no longer open")
        if run["question"].fingerprint() != answer.fingerprint:
            raise RuntimeError("draft changed since the question was asked")
        self.answers.append((question.id, answer))
        if answer.approved:
            run["state"], run["result"] = "done", f"Sent. Draft was:\n{question.detail}"
        else:
            run["state"], run["error"] = "failed", "The operator declined the draft."

    async def cancel(self, run_id: str) -> None:
        self.cancelled.append(run_id)
        if run_id in self.runs:
            self.runs[run_id]["state"] = "cancelled"


# ------------------------------------------------------------- config & state
@dataclass
class BridgeConfig:
    mcp_url: str
    agent_key: str = field(repr=False)
    assignee: str = "fleet"
    poll_interval: float = 15.0
    heartbeat_interval: float = 240.0  # < 10 min, the app marks silent running tasks stale after 10
    max_concurrent: int = 1
    state_path: Path = Path("mf_bridge_state.json")
    max_backoff: float = 300.0
    allowed_creators: Optional[frozenset[str]] = None  # None = accept tasks from anyone with the tasks scope
    save_result_as_note: bool = True

    @classmethod
    def from_env(cls, env: Optional[dict[str, str]] = None, key_loader: Optional[Callable[[], str]] = None) -> "BridgeConfig":
        """MF_MCP_URL, MF_AGENT_KEY (or key_loader -> Fleet's vault), MF_ASSIGNEE,
        MF_POLL_SECONDS, MF_MAX_CONCURRENT, MF_STATE_PATH, MF_ALLOWED_CREATORS (comma list)."""
        e = dict(os.environ if env is None else env)
        url = e.get("MF_MCP_URL", "").strip()
        if not _url_is_safe(url):
            raise ValueError("MF_MCP_URL must be the https:// address shown in Settings -> Agents (MCP)")
        key = (key_loader() if key_loader else e.get("MF_AGENT_KEY", "")).strip()
        if not KEY_RE.match(key):
            raise ValueError("MF_AGENT_KEY is missing or malformed (expected mfa_ + 48 hex)")
        creators = e.get("MF_ALLOWED_CREATORS", "").strip()
        return cls(
            mcp_url=url, agent_key=key,
            assignee=e.get("MF_ASSIGNEE", "fleet").strip() or "fleet",
            poll_interval=max(5.0, float(e.get("MF_POLL_SECONDS", "15"))),
            max_concurrent=max(1, int(e.get("MF_MAX_CONCURRENT", "1"))),
            state_path=Path(e.get("MF_STATE_PATH", "mf_bridge_state.json")),
            allowed_creators=frozenset(c.strip() for c in creators.split(",") if c.strip()) or None,
        )


def _url_is_safe(url: str) -> bool:
    """https anywhere, plain http only to this machine; never userinfo in the URL."""
    try:
        u = urlsplit(url)
        host = u.hostname
        u.port  # raises ValueError on a malformed port
    except ValueError:
        return False
    if not host or u.username is not None or u.password is not None or "@" in u.netloc:
        return False
    if u.scheme == "https":
        return True
    return u.scheme == "http" and host in LOOPBACK_HOSTS


@dataclass
class QuestionMirror:
    mf_question_id: str
    fingerprint: str
    state: str = "open"  # open | dismissed (user cancelled it in the app; leave it to the panel)


@dataclass
class TrackedTask:
    run_id: str
    last_progress: str = ""
    last_status: str = "running"
    last_beat: float = 0.0
    questions: dict[str, QuestionMirror] = field(default_factory=dict)


class BridgeState:
    """MindsetForest task id -> Fleet run, persisted so a restart can resume."""

    def __init__(self, path: Optional[Path] = None):
        self.path = path
        self.tasks: dict[str, TrackedTask] = {}

    @classmethod
    def load(cls, path: Path) -> "BridgeState":
        s = cls(path)
        try:
            raw = json.loads(path.read_text("utf-8"))
        except (OSError, ValueError):
            return s
        for tid, t in (raw.get("tasks") or {}).items():
            qs = {qid: QuestionMirror(**m) for qid, m in (t.get("questions") or {}).items()}
            s.tasks[tid] = TrackedTask(run_id=t["run_id"], last_progress=t.get("last_progress", ""),
                                       last_status=t.get("last_status", "running"), questions=qs)
        return s

    def save(self) -> None:
        if not self.path:
            return
        data = {"tasks": {tid: {
            "run_id": t.run_id, "last_progress": t.last_progress, "last_status": t.last_status,
            "questions": {qid: vars(m) for qid, m in t.questions.items()},
        } for tid, t in self.tasks.items()}}
        tmp = self.path.with_suffix(self.path.suffix + ".tmp")
        tmp.write_text(json.dumps(data, indent=2), "utf-8")
        os.replace(tmp, self.path)


# --------------------------------------------------------------------- bridge
class Bridge:
    def __init__(self, cfg: BridgeConfig, mcp: MCPClient, fleet: FleetAdapter, *,
                 state: Optional[BridgeState] = None, clock: Callable[[], float] = time.monotonic,
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep):
        self.cfg, self.mcp, self.fleet = cfg, mcp, fleet
        self.state = state if state is not None else BridgeState.load(cfg.state_path)
        self.clock, self.sleep = clock, sleep

    # -- startup -----------------------------------------------------------
    async def start(self) -> None:
        await self.mcp.initialize()
        await self.resume()

    async def resume(self) -> None:
        """Pick up after a restart. Every task this key still holds as running /
        waiting is either re-attached to its Fleet run or failed with a reason.
        Local entries the server no longer lists are reconciled via get_task."""
        out = await self.mcp.call("list_tasks", {"assignee": self.cfg.assignee, "status": ["running", "waiting"], "mine": True})
        remote = {str(t["id"]): t for t in out.get("tasks", [])}
        for tid in remote:
            tracked = self.state.tasks.get(tid)
            st = await self.fleet.task_status(tracked.run_id) if tracked else None
            if tracked is None or st is None:
                await self._fail(tid, "Fleet restarted and this run was lost. Queue the task again if it is still needed.")
                continue
            tracked.last_beat = 0.0  # report right away
        for tid in [t for t in self.state.tasks if t not in remote]:
            await self._reconcile_gone(tid)
        self.state.save()

    async def _reconcile_gone(self, tid: str) -> None:
        tracked = self.state.tasks.get(tid)
        if tracked is None:
            return
        try:
            status = ((await self.mcp.call("get_task", {"id": tid})).get("task") or {}).get("status")
        except ToolCallError:
            status = None  # deleted in the app
        if status in (None, "cancelled", "done", "failed"):
            await self._drop(tid, tracked)

    async def _drop(self, tid: str, tracked: TrackedTask) -> None:
        """The task is gone or closed in the app: stop the Fleet run and forget it."""
        await self._safe_cancel_run(tracked.run_id)
        await self._cancel_mirrors(tracked)
        self.state.tasks.pop(tid, None)

    # -- one pass ------------------------------------------------------------
    async def tick(self) -> None:
        for tid in list(self.state.tasks):
            try:
                await self._sync(tid)
            except (AuthError, TransportError, RpcError):
                raise  # whole-loop problems: back off / stop
            except Exception as e:  # one task's refusal or Fleet error must not block the others
                log.warning("sync of task %s failed: %s", tid, e)
            self.state.save()
        if len(self.state.tasks) < self.cfg.max_concurrent:
            await self._claim()
            self.state.save()

    async def _claim(self) -> None:
        out = await self.mcp.call("claim_next_task", {"assignee": self.cfg.assignee})
        if not out.get("task"):
            return
        task = MFTask.from_json(out["task"])
        if self.cfg.allowed_creators is not None and task.created_by not in self.cfg.allowed_creators:
            await self._fail(task.id, f"This Fleet does not take tasks from '{task.created_by}'.")
            return
        spec = build_run_spec(task)
        try:
            run_id = await self.fleet.start_task(spec)
        except Exception as e:  # Fleet refused (unknown flow, budget exhausted, ...)
            log.warning("Fleet refused task %s: %s", task.id, e)
            await self._fail(task.id, f"Fleet could not start it: {str(e)[:300]}")
            return
        self.state.tasks[task.id] = TrackedTask(run_id=run_id)
        note = f"Started in Fleet (run {run_id})" + (f", flow {spec.flow}" if spec.flow else "")
        if spec.dropped_params:
            note += f". Ignored params: {', '.join(spec.dropped_params)} (limits come from Fleet)"
        await self._report(task.id, self.state.tasks[task.id], note, "running", force=True)
        log.info("claimed %s -> %s", task.id, run_id)

    async def _sync(self, tid: str) -> None:
        tracked = self.state.tasks[tid]
        try:
            remote = (await self.mcp.call("get_task", {"id": tid})).get("task") or {}
        except ToolCallError as e:
            # Deleted in the app (or no longer visible to this key): same as cancelled.
            log.info("task %s is gone (%s); cancelling its Fleet run", tid, e)
            await self._drop(tid, tracked)
            return
        if remote.get("status") in ("cancelled", "done", "failed"):
            # The user stopped or closed it in the app.
            await self._drop(tid, tracked)
            return

        st = await self.fleet.task_status(tracked.run_id)
        if st is None:
            await self._cancel_mirrors(tracked)
            await self._fail(tid, "Fleet no longer knows this run.")
            return
        if st.state == "done":
            await self._cancel_mirrors(tracked)
            args: dict[str, Any] = {"id": tid, "result": (st.result or st.progress or "Done.")[:50000]}
            if self.cfg.save_result_as_note:
                args.update(save_as_note=True, tags=["fleet"])
            await self.mcp.call("complete_task", args)
            self.state.tasks.pop(tid, None)
            return
        if st.state in ("failed", "cancelled"):
            await self._cancel_mirrors(tracked)
            await self._fail(tid, st.error or f"Fleet run {st.state}.")
            return

        await self._sync_questions(tid, tracked)
        waiting = any(m.state == "open" for m in tracked.questions.values())
        status = "waiting" if waiting else "running"
        await self._report(tid, tracked, st.progress, status)

    async def _sync_questions(self, tid: str, tracked: TrackedTask) -> None:
        open_now = {q.id: q for q in await self.fleet.list_inbox_questions(tracked.run_id)}

        # Gone from Fleet's Inbox: answered at the panel, or withdrawn by Fleet.
        for qid in [q for q in tracked.questions if q not in open_now]:
            m = tracked.questions.pop(qid)
            if m.state == "open":
                await self._cancel_question(m.mf_question_id)

        for qid, raw_q in open_now.items():
            q = normalize_question(raw_q)  # unknown kinds fail closed to approve
            m = tracked.questions.get(qid)
            fp = raw_q.fingerprint()  # of Fleet's own question, so Fleet can re-check it
            if m is not None and m.fingerprint != fp:
                # The draft changed: an answer about the old draft must not approve the new one.
                if m.state == "open":
                    await self._cancel_question(m.mf_question_id)
                m = None
            if m is None:
                try:
                    out = await self.mcp.call("ask_user", {
                        "task_id": tid, "kind": q.kind, "question": q.question[:2000],
                        "detail": q.detail[:10000] or None, "options": q.options if q.kind == "choice" else [],
                    })
                except ToolCallError as e:
                    # The server refused this question. Leave it to the 8710 panel
                    # and keep the loop going; it is re-asked only if the draft changes.
                    log.warning("ask_user refused for %s (%s); leaving it to the Fleet panel", qid, e)
                    tracked.questions[qid] = QuestionMirror(mf_question_id="", fingerprint=fp, state="dismissed")
                    continue
                tracked.questions[qid] = QuestionMirror(mf_question_id=str(out["id"]), fingerprint=fp)
                continue
            if m.state != "open":
                continue
            ans = await self.mcp.call("get_answer", {"id": m.mf_question_id})
            status = ans.get("status")
            if status == "cancelled":
                m.state = "dismissed"  # the user dismissed it in the app; the panel still has it
                continue
            if status != "answered":
                continue
            answer = interpret_answer(q, m.mf_question_id, m.fingerprint, str(ans.get("answer") or ""), ans.get("answered_at"))
            if answer is None:
                log.warning("unusable answer for %s; asking again", qid)
                tracked.questions.pop(qid)
                continue
            try:
                await self.fleet.answer_inbox_question(raw_q, answer)
            except Exception as e:
                log.warning("Fleet did not take the answer for %s: %s", qid, e)
                tracked.questions.pop(qid)  # Fleet re-lists it if still open -> asked again
                continue
            tracked.questions.pop(qid)

    # -- small helpers -------------------------------------------------------
    async def _report(self, tid: str, tracked: TrackedTask, progress: str, status: str, force: bool = False) -> None:
        progress = (progress or "")[:2000]
        now = self.clock()
        changed = progress != tracked.last_progress or status != tracked.last_status
        if not (force or changed or now - tracked.last_beat >= self.cfg.heartbeat_interval):
            return
        await self.mcp.call("update_task", {"id": tid, "status": status, "progress": progress})
        tracked.last_progress, tracked.last_status, tracked.last_beat = progress, status, now

    async def _fail(self, tid: str, error: str) -> None:
        try:
            await self.mcp.call("fail_task", {"id": tid, "error": error[:2000]})
        except ToolCallError as e:
            log.warning("fail_task %s refused: %s", tid, e)
        self.state.tasks.pop(tid, None)

    async def _cancel_question(self, mf_qid: str) -> None:
        try:
            await self.mcp.call("cancel_question", {"id": mf_qid})
        except ToolCallError:
            pass  # already answered or cancelled

    async def _cancel_mirrors(self, tracked: TrackedTask) -> None:
        for m in tracked.questions.values():
            if m.state == "open":
                await self._cancel_question(m.mf_question_id)
        tracked.questions.clear()

    async def _safe_cancel_run(self, run_id: str) -> None:
        try:
            await self.fleet.cancel(run_id)
        except Exception as e:
            log.warning("could not cancel Fleet run %s: %s", run_id, e)

    # -- loop ----------------------------------------------------------------
    async def run_forever(self, stop: Optional[asyncio.Event] = None) -> None:
        stop = stop or asyncio.Event()
        failures = 0
        started = False
        while not stop.is_set():
            try:
                if not started:
                    await self.start()
                    started = True
                await self.tick()
                failures = 0
                delay = self.cfg.poll_interval
            except AuthError:
                log.error("agent key refused; bridge stops")
                raise
            except (TransportError, RpcError) as e:
                failures += 1
                # A call may have committed on the server with its reply lost (e.g. a
                # claim): re-run resume() on the next good pass so such orphans are
                # reconciled via list_tasks(mine=true) instead of waiting for a restart.
                started = False
                delay = min(self.cfg.max_backoff, self.cfg.poll_interval * 2 ** min(failures, 8))
                delay += random.uniform(0, delay / 10)
                log.warning("MindsetForest unreachable (%s); retry in %.0fs", e, delay)
            except Exception:
                failures += 1
                started = False
                delay = min(self.cfg.max_backoff, self.cfg.poll_interval * 2 ** min(failures, 8))
                log.exception("bridge tick failed; retry in %.0fs", delay)
            self.state.save()
            if stop.is_set():
                break
            try:
                await asyncio.wait_for(stop.wait(), timeout=delay)
            except asyncio.TimeoutError:
                pass


# ----------------------------------------------------------------------- main
async def _main(dry_run: bool) -> None:
    cfg = BridgeConfig.from_env()
    if not dry_run:
        raise SystemExit("Wire FleetAdapter to Fleet, then construct Bridge(cfg, MCPClient(...), YourAdapter()) inside Fleet.")
    # A dry run only takes tasks addressed to "<assignee>-dryrun", so it never
    # fake-completes real Fleet work. Its state file is separate too.
    cfg.assignee = f"{cfg.assignee}-dryrun"
    cfg.state_path = cfg.state_path.with_name(cfg.state_path.stem + ".dryrun.json")
    mcp = MCPClient(cfg.mcp_url, cfg.agent_key)
    try:
        await Bridge(cfg, mcp, FakeFleetAdapter()).run_forever()
    finally:
        await mcp.aclose()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="MindsetForest <-> Fleet bridge")
    ap.add_argument("--dry-run", action="store_true", help="use FakeFleetAdapter; only claims tasks assigned to '<assignee>-dryrun'")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    asyncio.run(_main(a.dry_run))
