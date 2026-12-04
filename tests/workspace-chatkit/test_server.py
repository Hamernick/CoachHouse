import asyncio
import json
import os
import unittest
from unittest.mock import patch

import httpx
from app import server


class ExecutorStream(httpx.AsyncByteStream):
    def __init__(self, allow_settlement):
        self.allow_settlement = allow_settlement

    async def __aiter__(self):
        yield b'{"delta":"Hello"}\n'
        await self.allow_settlement.wait()
        yield b'{"answer":"Hello there"}\n'


class ChatKitTests(unittest.IsolatedAsyncioTestCase):
    async def test_streams_before_settlement_and_uses_saved_run_ids(self):
        for root in [None, "existing-thread"]:
            with self.subTest(root=root):
                settled = asyncio.Event()
                calls = []
                def execute(request):
                    self.assertEqual(request.headers["origin"], "http://localhost:3190")
                    calls.append(json.loads(request.content))
                    return httpx.Response(200, stream=ExecutorStream(settled))
                client = httpx.AsyncClient(transport=httpx.MockTransport(execute))
                turn = {"actor": "actor", "scope": {"organizationId": "org", "canvasId": None}, "root": root, "run": "saved-run", "prompt": "Hello"}
                thread = {"id": root, "created_at": "2026-11-19T00:00:00Z", "items": {"data": [], "has_more": False}}
                context = {"thread": thread if root else None, "turn": turn, "cookie": ""}
                message = {"input": {"content": [{"type": "input_text", "text": "Hello"}], "attachments": [], "inference_options": {}}}
                if root:
                    message["thread_id"] = root
                operation = "threads.add_user_message" if root else "threads.create"
                request = {"type": operation, "params": message, "metadata": {}}
                env = {"WORKSPACE_CHATKIT_BRIDGE_KEY": "0" * 64, "WORKSPACE_APP_ORIGIN": "http://localhost:3190"}
                events = []
                with patch.dict(os.environ, env), patch("app.httpx.AsyncClient", return_value=client):
                    result = await server.process(json.dumps(request), context)
                    async with asyncio.timeout(5):
                        async for raw in result:
                            event = json.loads(raw.removeprefix(b"data: "))
                            events.append(event)
                            if event.get("update", {}).get("delta") == "Hello":
                                self.assertFalse(context.get("settled"))
                                settled.set()
                proof = next(e for e in events if e["type"] == "client_effect")
                self.assertEqual(proof["data"]["delta"], "Hello")
                self.assertRegex(proof["data"]["proof"], r"^[0-9a-f]{64}$")
                self.assertEqual(calls, [turn])
                self.assertTrue(context["settled"])
                self.assertTrue(any(e.get("stream_options", {}).get("allow_cancel") for e in events))
                items = [e["item"] for e in events if e["type"] == "thread.item.done"]
                self.assertEqual([i["id"] for i in items], ["saved-run:user", "saved-run:assistant"])
                self.assertTrue(all(i["thread_id"] == (root or "saved-run") for i in items))
                self.assertEqual(items[-1]["content"][0]["text"], "Hello there")

    async def test_confirmed_denial_returns_actor_run_status_without_assistant_receipt(self):
        env = {"WORKSPACE_CHATKIT_BRIDGE_KEY": "0" * 64, "WORKSPACE_APP_ORIGIN": "http://localhost:3190"}
        for reason in ("credits_unavailable", "usage_limit", "staging_capacity_busy", "sources_changed",
                       "conversation_changed", "pricing_changed", "ai_disabled", "staging_not_authorized", "managed_profile_changed", "message_not_sent"):
            with self.subTest(reason=reason):
                client = httpx.AsyncClient(transport=httpx.MockTransport(
                    lambda _: httpx.Response(200, content=json.dumps({"admissionDenied": reason}) + "\n")))
                turn = {"actor": "actor", "scope": {"organizationId": "org", "canvasId": None},
                        "root": None, "run": "preserved-draft", "prompt": "Finish the plan."}
                context = {"thread": None, "turn": turn, "cookie": ""}
                request = {"type": "threads.create", "metadata": {}, "params": {"input": {
                    "content": [{"type": "input_text", "text": turn["prompt"]}], "attachments": [], "inference_options": {}}}}
                with patch.dict(os.environ, env), patch("app.httpx.AsyncClient", return_value=client):
                    result = await server.process(json.dumps(request).encode(), context)
                    events = [json.loads(chunk.decode().removeprefix("data: ").strip()) async for chunk in result]
                self.assertTrue(any(e.get("name") == "admission_denied" and e["data"] == {"run": turn["run"], "reason": reason}
                                    for e in events))
                self.assertFalse(context.get("settled"))
                self.assertFalse(any(e.get("item", {}).get("type") == "assistant_message" for e in events))
