import hashlib
import hmac
import json
import os
import re
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from urllib.parse import urlsplit

import httpx
from chatkit.errors import CustomStreamError
from chatkit.server import ChatKitServer, StreamingResult
from chatkit.types import (
    AssistantMessageContent, AssistantMessageContentPartAdded, AssistantMessageContentPartTextDelta,
    AssistantMessageItem, ClientEffectEvent, ProgressUpdateEvent, ThreadItemAddedEvent, ThreadItemDoneEvent, ThreadItemUpdatedEvent,
)
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import Response, StreamingResponse
from starlette.routing import Route

from store import WorkspaceStore

ADMISSION_REFUSALS = (
    "credits_unavailable", "usage_limit", "staging_capacity_busy", "sources_changed",
    "conversation_changed", "pricing_changed", "ai_disabled", "staging_not_authorized", "managed_profile_changed", "message_not_sent",
)


def encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def bridge_key():
    key = os.environ.get("WORKSPACE_CHATKIT_BRIDGE_KEY", "")
    if not re.fullmatch(r"[0-9a-f]{64}", key):
        raise RuntimeError("WORKSPACE_CHATKIT_BRIDGE_KEY must be a 64-character lowercase hex key")
    return key.encode()


def workspace_origin():
    origin = os.environ.get("WORKSPACE_APP_ORIGIN", "").removesuffix("/")
    if origin != "http://localhost:3190":
        parts = urlsplit(origin)
        if (parts.scheme != "https" or not parts.hostname or parts.username is not None
                or parts.password is not None or origin != f"https://{parts.netloc}"
                or parts.port == 0):
            raise RuntimeError("WORKSPACE_APP_ORIGIN must be the HTTPS application origin")
    return origin


@asynccontextmanager
async def lifespan(_app):
    bridge_key()
    workspace_origin()
    yield


def signature(timestamp, purpose, cookie, body):
    raw = encode([timestamp, purpose, cookie, body]).encode()
    return hmac.new(bridge_key(), raw, hashlib.sha256).hexdigest()


class WorkspaceChat(ChatKitServer[dict]):
    async def handle_stream_cancelled(self, thread, pending_items, context):
        # Losing this HTTP stream does not establish user intent to stop a run.
        return

    async def respond(self, thread, input_user_message, context):
        turn = context["turn"]
        if input_user_message.id != turn["run"] + ":user" or input_user_message.content[0].text != turn["prompt"]:
            raise CustomStreamError("Chat input changed. Reopen the conversation.")
        message = AssistantMessageItem(thread_id=thread.id, id=turn["run"] + ":assistant",
                                      created_at=datetime.now(timezone.utc), content=[])
        body = encode(turn)
        stamp = str(int(time.time()))
        cookie = context["cookie"]
        headers = {"Content-Type": "application/json", "cookie": cookie, "x-chatkit-time": stamp,
                   "x-chatkit-signature": signature(stamp, "execute", cookie, body)}
        origin = workspace_origin()
        headers["Origin"] = origin
        text = ""
        async with httpx.AsyncClient(timeout=125, trust_env=False) as client:
            async with client.stream("POST", origin + "/api/internal/workspace-chatkit/execute",
                                     headers=headers, content=body.encode()) as response:
                if response.status_code != 200:
                    raise CustomStreamError("Chat could not start. Check its saved history.")
                async for line in response.aiter_lines():
                    event = json.loads(line)
                    if event.get("admissionDenied") in ADMISSION_REFUSALS:
                        yield ClientEffectEvent(name="admission_denied", data={"run": turn["run"], "reason": event["admissionDenied"]})
                        return
                    if "error" in event:
                        raise CustomStreamError("Chat could not finish. Check its saved history.")
                    if "questionnaire" in event:
                        yield ClientEffectEvent(name="questionnaire_ready", data={"run": turn["run"]})
                        return
                    if "activity" in event:
                        yield ProgressUpdateEvent(text=event["activity"])
                    elif "delta" in event:
                        if not text:
                            yield ThreadItemAddedEvent(item=message)
                            yield ThreadItemUpdatedEvent(item_id=message.id, update=AssistantMessageContentPartAdded(
                                content_index=0, content=AssistantMessageContent(text="")))
                        text += event["delta"]
                        scope = turn["scope"]
                        proof = signature("", "interrupted-reply", "", encode([
                            turn["actor"], scope["organizationId"], scope["canvasId"], turn["run"], text]))
                        yield ClientEffectEvent(name="interrupted_reply", data={
                            "run": turn["run"], "delta": event["delta"], "proof": proof})
                        yield ThreadItemUpdatedEvent(item_id=message.id, update=AssistantMessageContentPartTextDelta(
                            content_index=0, delta=event["delta"]))
                    elif "answer" in event:
                        # The authorized saved answer is canonical even when the provider
                        # omits deltas or corrects its preview at output_text.done.
                        context["settled"] = True
                        yield ThreadItemDoneEvent(item=message.model_copy(update={
                            "content": [AssistantMessageContent(text=event["answer"], annotations=event.get("annotations", []))]}))
                        return
        raise CustomStreamError("The stream was interrupted. Reopen this chat.")


server = WorkspaceChat(store=WorkspaceStore())


async def process(request: Request):
    timestamp = request.headers.get("x-chatkit-time", "")
    if not timestamp.isascii() or not timestamp.isdigit() or len(timestamp) != 10 or abs(time.time() - int(timestamp)) > 30:
        return Response(status_code=403)
    chunks = bytearray()
    async for chunk in request.stream():
        if len(chunks) + len(chunk) > 2_000_000:
            return Response(status_code=413)
        chunks.extend(chunk)
    try:
        body = chunks.decode()
    except UnicodeDecodeError:
        return Response(status_code=400)
    cookie = request.headers.get("cookie", "")
    if not hmac.compare_digest(signature(timestamp, "process", cookie, body),
                               request.headers.get("x-chatkit-signature", "")):
        return Response(status_code=403)
    context = json.loads(body)
    message = context.pop("message")
    context["cookie"] = cookie
    result = await server.process(encode(message), context=context)
    if isinstance(result, StreamingResult):
        return StreamingResponse(result, media_type="text/event-stream", headers={"Cache-Control": "no-store"})
    return Response(content=result.json, media_type="application/json", headers={"Cache-Control": "no-store"})


app = Starlette(lifespan=lifespan, routes=[Route("/chatkit", process, methods=["POST"])])
