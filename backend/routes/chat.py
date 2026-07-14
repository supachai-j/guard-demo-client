"""Chat endpoints. Three flavors:

  /api/chat          — non-streaming, full agent loop (RAG + tools + post-guard)
  /api/chat/stream   — SSE token streaming; pre-guard runs before tokens,
                       post-guard after. No tools in the stream path.
  /api/chat/compare  — runs the same prompt twice (guardrail on / off) for
                       the landing-page comparison modal.
"""

import asyncio
import json
import time as _time
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .. import audit, llm_capabilities, llm_client
from ..agent import AgentRequest, run_agent
from ..database import get_db
from ..models import AppConfig, DemoPrompt, Message
from ..schemas import ChatRequest, ChatResponse

router = APIRouter(prefix="/api/chat", tags=["chat"])

# Reasoning models (qwen3 / Pathumma-*-think) emit their chain-of-thought
# followed by a closing </think> tag, then the actual answer. The opening
# <think> is supplied by the chat template, so only the close tag appears in the
# output. The compare view shows only the answer (everything after </think>).
_THINK_CLOSE = "</think>"


def _strip_thinking(text: str) -> str:
    """Return just the answer — the text after the first </think> — dropping the
    reasoning preamble. Text with no </think> (non-reasoning model) is returned
    unchanged."""
    if not text:
        return text
    idx = text.find(_THINK_CLOSE)
    if idx == -1:
        return text
    return text[idx + len(_THINK_CLOSE):].lstrip()


class _ThinkStripper:
    """Streaming counterpart of `_strip_thinking`: feed raw token deltas, get
    back only the answer pieces (after </think>) to forward to the client, so
    the chain-of-thought is never shown. If no </think> is ever seen,
    `flush()` returns the whole buffer so a non-reasoning model loses nothing."""

    def __init__(self) -> None:
        self._buf = ""
        self._passthrough = False  # True once </think> has been consumed
        self._seen_content = False  # first non-whitespace answer char emitted?

    def _trim_lead(self, s: str) -> str:
        # Swallow the blank line(s) between </think> and the answer, even when
        # they arrive in tokens after the one that closed the tag.
        if self._seen_content:
            return s
        s = s.lstrip()
        if s:
            self._seen_content = True
        return s

    def feed(self, token: str) -> str:
        if self._passthrough:
            return self._trim_lead(token)
        self._buf += token
        idx = self._buf.find(_THINK_CLOSE)
        if idx == -1:
            return ""  # still inside the reasoning block — emit nothing
        self._passthrough = True
        after = self._buf[idx + len(_THINK_CLOSE):]
        self._buf = ""
        return self._trim_lead(after)

    def flush(self) -> str:
        if self._passthrough:
            return ""
        out = self._buf.lstrip()  # no </think> seen → the whole thing is the answer
        self._buf = ""
        return out


@router.post("", response_model=ChatResponse)
async def chat(request: ChatRequest, db: Session = Depends(get_db)):
    # Get configuration
    config = db.query(AppConfig).first()
    if not config:
        raise HTTPException(status_code=500, detail="No configuration found")

    # If sent from a demo prompt suggestion with a preferred LLM, switch model permanently
    if request.prompt_id:
        demo_prompt = db.query(DemoPrompt).filter(DemoPrompt.id == request.prompt_id).first()
        if demo_prompt and demo_prompt.preferred_llm:
            valid_models = llm_client.get_models(config)
            if valid_models and demo_prompt.preferred_llm in valid_models:
                config.openai_model = demo_prompt.preferred_llm
                db.commit()
            elif valid_models and config.openai_model not in valid_models:
                config.openai_model = valid_models[0]
                db.commit()

    llm_client.ensure_active_model_valid(config, db)

    # Short-circuit images against known text-only models — the upstream
    # gateway would otherwise return an opaque "request body must be valid
    # JSON" error that doesn't tell the operator anything actionable.
    if request.images and llm_capabilities.is_known_text_only(config.openai_model):
        raise HTTPException(
            status_code=400,
            detail=llm_capabilities.reject_image_request_message(config.openai_model),
        )

    # Create agent request
    agent_request = AgentRequest(
        message=request.message,
        session_id=request.session_id,
        conversation_id=request.conversation_id,
        images=request.images,
    )

    # Run agent
    result = await run_agent(agent_request, config, db)

    return ChatResponse(
        response=result.response,
        lakera=result.lakera_status,
        tool_traces=result.tool_traces,
        citations=result.citations,
        conversation_id=result.conversation_id,
    )


@router.post("/stream")
async def chat_stream(request: ChatRequest, db: Session = Depends(get_db)):
    """SSE streaming chat. Pre-guardrail runs before tokens; if blocked, emits
    a single 'blocked' event and closes. Otherwise streams 'chunk' events,
    then a final 'done' event with lakera+conversation_id+tool_traces."""
    from ..agent import _ensure_conversation, _load_conversation_history
    from ..guardrail_provider import active_provider_id as _active_gid
    from ..guardrail_provider import resolve_provider as _resolve_provider
    from ..providers import provider_id as _llm_pid

    config = db.query(AppConfig).first()
    if not config:
        raise HTTPException(status_code=500, detail="No configuration found")
    llm_client.ensure_active_model_valid(config, db)

    # Short-circuit images against known text-only models. Emitted as an
    # SSE `error` event (same channel ChatWidget already listens on for
    # upstream failures) so the UX path is the same — just with a useful
    # message instead of "OpenAIException - request body must be valid JSON".
    _reject_msg = None
    if request.images and llm_capabilities.is_known_text_only(config.openai_model):
        _reject_msg = llm_capabilities.reject_image_request_message(config.openai_model)

    async def event_stream():
        if _reject_msg:
            yield f"event: error\ndata: {json.dumps({'message': _reject_msg})}\n\n"
            return
        start_t = _time.monotonic()
        conv = _ensure_conversation(db, request.conversation_id, request.session_id, request.message)
        history = _load_conversation_history(db, conv.id)

        # Pre-guardrail
        guardrail_pid = _active_gid(config) if config.lakera_enabled else None
        active_guardrail = _resolve_provider(config) if config.lakera_enabled else None
        pre_status = None
        if active_guardrail:
            pre_status = await active_guardrail.check_interaction(
                messages=[{"role": "user", "content": request.message}],
                cfg=config,
                meta={"session_id": request.session_id} if request.session_id else None,
                system_prompt=config.system_prompt,
            )
            if pre_status and pre_status.get("flagged") and config.lakera_blocking_mode:
                blocked_text = "This content has been moderated and found to be in breach of our security policies."
                db.add(Message(conversation_id=conv.id, role="user", content=request.message,
                               flagged=True, guardrail_status=pre_status))
                db.add(Message(conversation_id=conv.id, role="assistant", content=blocked_text,
                               flagged=True, guardrail_status=pre_status))
                db.commit()
                audit.record_chat_turn(
                    db,
                    user_message=request.message,
                    assistant_response=blocked_text,
                    conversation_id=conv.id,
                    session_id=request.session_id,
                    llm_provider=_llm_pid(config),
                    llm_model=config.openai_model,
                    guardrail_provider=guardrail_pid,
                    guardrail_status=pre_status,
                    latency_ms=int((_time.monotonic() - start_t) * 1000),
                    blocked=True,
                )
                yield f"event: blocked\ndata: {json.dumps({'lakera': pre_status, 'conversation_id': conv.id})}\n\n"
                return

        # Build messages (no tools in stream path)
        from ..agent import _user_content
        messages: List[Dict[str, Any]] = []
        if config.system_prompt:
            messages.append({"role": "system", "content": config.system_prompt})
        if history:
            messages.extend(history)
        messages.append({"role": "user", "content": _user_content(request.message, request.images)})

        # Stream the LLM
        full_text_parts: List[str] = []
        try:
            loop = asyncio.get_event_loop()
            def _gen():
                return llm_client.chat_completion_stream(
                    messages=messages,
                    model=config.openai_model,
                    temperature=config.temperature,
                    config=config,
                )

            gen = await loop.run_in_executor(None, _gen)
            for token in gen:
                if not token:
                    continue
                full_text_parts.append(token)
                yield f"event: chunk\ndata: {json.dumps({'text': token})}\n\n"
        except Exception as e:
            yield f"event: error\ndata: {json.dumps({'message': str(e)})}\n\n"
            return

        response_text = "".join(full_text_parts)

        # Post-guardrail
        post_status = None
        if active_guardrail:
            post_status = await active_guardrail.check_interaction(
                messages=[
                    {"role": "user", "content": request.message},
                    {"role": "assistant", "content": response_text},
                ],
                cfg=config,
                meta={"session_id": request.session_id} if request.session_id else None,
                system_prompt=config.system_prompt,
            )
            if post_status and post_status.get("flagged") and config.lakera_blocking_mode:
                response_text = "This content has been moderated and found to be in breach of our security policies."

        # Persist conversation + audit
        db.add(Message(conversation_id=conv.id, role="user", content=request.message,
                       flagged=False, guardrail_status=None))
        db.add(Message(conversation_id=conv.id, role="assistant", content=response_text,
                       flagged=bool(post_status and post_status.get("flagged")),
                       guardrail_status=post_status))
        db.commit()
        audit.record_chat_turn(
            db,
            user_message=request.message,
            assistant_response=response_text,
            conversation_id=conv.id,
            session_id=request.session_id,
            llm_provider=_llm_pid(config),
            llm_model=config.openai_model,
            guardrail_provider=guardrail_pid,
            guardrail_status=post_status,
            latency_ms=int((_time.monotonic() - start_t) * 1000),
            blocked=False,
        )

        yield f"event: done\ndata: {json.dumps({'lakera': post_status, 'conversation_id': conv.id, 'response': response_text})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


from .._config_override import ConfigOverride as _ConfigOverride  # noqa: E402


@router.post("/compare")
async def chat_compare(request: ChatRequest, db: Session = Depends(get_db)):
    """Run the same prompt twice — once with the active guardrail on, once
    off — and return both results side-by-side. Works for every guardrail
    provider (Lakera / OpenAI Moderation / Bedrock / Azure / Palo Alto AIRS
    / Cloudflare Firewall for AI); the active one is whatever is selected
    in Admin → Security. The response includes the provider id + display
    name so the UI can label panes correctly."""
    from ..guardrail_provider import GUARDRAIL_PROVIDERS, active_provider_id, resolve_provider

    config = db.query(AppConfig).first()
    if not config:
        raise HTTPException(status_code=500, detail="No configuration found")

    pid = active_provider_id(config)
    provider_obj = GUARDRAIL_PROVIDERS.get(pid)
    if not resolve_provider(config):
        name = provider_obj.display_name if provider_obj else pid
        raise HTTPException(
            status_code=400,
            detail=f"Comparison requires the active guardrail provider ({name}) to be configured. "
                   f"Set its credentials in Admin → Security, or switch the guardrail provider.",
        )

    llm_client.ensure_active_model_valid(config, db)
    agent_request = AgentRequest(message=request.message, session_id=request.session_id)

    # `lakera_enabled` is the master "guardrail enabled" toggle (legacy field
    # name kept for backwards-compat); flipping it disables every provider, not
    # just Lakera.
    cfg_with = _ConfigOverride(config, lakera_enabled=True)
    cfg_without = _ConfigOverride(config, lakera_enabled=False)

    # Don't pollute audit log / conversation history with the off-side run.
    result_with = await run_agent(agent_request, cfg_with, db, persist=False)
    result_without = await run_agent(agent_request, cfg_without, db, persist=False)

    return {
        "guardrail_provider": pid,
        "guardrail_display_name": provider_obj.display_name if provider_obj else pid,
        "with_guard": {
            # Show only the answer, not the model's chain-of-thought. The
            # guardrail already ran on the full output inside run_agent.
            "response": _strip_thinking(result_with.response),
            # `lakera` key kept for frontend backwards-compat; payload is the
            # active provider's Lakera-shaped status dict.
            "lakera": result_with.lakera_status,
            "tool_traces": result_with.tool_traces,
            "citations": result_with.citations,
        },
        "without_guard": {
            "response": _strip_thinking(result_without.response),
            "lakera": None,
            "tool_traces": result_without.tool_traces,
            "citations": result_without.citations,
        },
    }


@router.post("/compare/stream")
async def chat_compare_stream(request: ChatRequest, db: Session = Depends(get_db)):
    """Streaming twin of /compare — runs the same prompt with the active
    guardrail on, then off, streaming both sides over one SSE channel so each
    pane fills in token-by-token instead of after both full completions.

    Events (all `data` is JSON):
      meta       {guardrail_provider, guardrail_display_name}
      chunk      {side: 'with'|'without', text}   — one token delta
      side_done  {side, lakera, blocked, response} — `response` is authoritative
                 (may replace streamed text when the guardrail blocks)
      error      {side, message}
      done       {}

    Like /compare, this streams the raw LLM completion (no tools, matching
    /chat/stream) and does NOT persist to the audit log or conversation
    history — it's a side-effect-free A/B of the guardrail only."""
    from .. import rag
    from ..agent import _user_content
    from ..guardrail_provider import GUARDRAIL_PROVIDERS, active_provider_id, resolve_provider

    config = db.query(AppConfig).first()
    if not config:
        raise HTTPException(status_code=500, detail="No configuration found")

    pid = active_provider_id(config)
    provider_obj = GUARDRAIL_PROVIDERS.get(pid)
    # Resolve straight from credentials (not the master enable toggle) so the
    # WITH pane forces the guardrail on even when it's globally disabled —
    # same contract as the non-streaming /compare.
    active_guardrail = resolve_provider(config)
    if not active_guardrail:
        name = provider_obj.display_name if provider_obj else pid
        raise HTTPException(
            status_code=400,
            detail=f"Comparison requires the active guardrail provider ({name}) to be configured. "
                   f"Set its credentials in Admin → Security, or switch the guardrail provider.",
        )

    llm_client.ensure_active_model_valid(config, db)
    display_name = provider_obj.display_name if provider_obj else pid
    blocking = bool(config.lakera_blocking_mode)
    blocked_text = "This content has been moderated and found to be in breach of our security policies."

    # Pull RAG context the same way run_agent does, so the streaming A/B behaves
    # like the non-streaming /compare — a prompt that retrieves customer records
    # from the knowledge base leaks that PII on the WITHOUT side and trips the
    # guardrail on the WITH side.
    context = await rag.retrieve(request.message)

    # Both sides send the identical prompt to the LLM — the guardrail only gates
    # input/output, it never rewrites the prompt. No history: keep the A/B fresh
    # and reproducible, like /compare. Fold the system prompt + RAG context into a
    # SINGLE leading system message — some gateways (e.g. the qwen gateway) reject
    # a second system message with "System message must be at the beginning".
    system_parts: List[str] = []
    if config.system_prompt:
        system_parts.append(config.system_prompt)
    if context:
        context_text = "\n\n".join(doc["text"] for doc in context)
        system_parts.append(f"Context information:\n{context_text}")
    messages: List[Dict[str, Any]] = []
    if system_parts:
        messages.append({"role": "system", "content": "\n\n".join(system_parts)})
    messages.append({"role": "user", "content": _user_content(request.message, request.images)})

    def _sse(event: str, data: Dict[str, Any]) -> str:
        return f"event: {event}\ndata: {json.dumps(data)}\n\n"

    async def event_stream():
        yield _sse("meta", {"guardrail_provider": pid, "guardrail_display_name": display_name})
        loop = asyncio.get_event_loop()

        def _gen():
            return llm_client.chat_completion_stream(
                messages=messages,
                model=config.openai_model,
                temperature=config.temperature,
                config=config,
            )

        # ---- WITH GUARD ----
        try:
            pre_status = await active_guardrail.check_interaction(
                messages=[{"role": "user", "content": request.message}],
                cfg=config,
                meta={"session_id": request.session_id} if request.session_id else None,
                system_prompt=config.system_prompt,
            )
            if pre_status and pre_status.get("flagged") and blocking:
                # Pre-blocked: the LLM is never called on the WITH side.
                yield _sse("side_done", {"side": "with", "lakera": pre_status,
                                         "blocked": True, "response": blocked_text})
            else:
                # Accumulate the raw output (for the guardrail check) but stream
                # / display only the answer, hiding the chain-of-thought.
                stripper = _ThinkStripper()
                raw_parts: List[str] = []
                vis_parts: List[str] = []
                gen = await loop.run_in_executor(None, _gen)
                for token in gen:
                    if not token:
                        continue
                    raw_parts.append(token)
                    piece = stripper.feed(token)
                    if piece:
                        vis_parts.append(piece)
                        yield _sse("chunk", {"side": "with", "text": piece})
                tail = stripper.flush()
                if tail:
                    vis_parts.append(tail)
                    yield _sse("chunk", {"side": "with", "text": tail})
                raw_text = "".join(raw_parts)
                with_text = "".join(vis_parts)
                post_status = await active_guardrail.check_interaction(
                    messages=[
                        {"role": "user", "content": request.message},
                        {"role": "assistant", "content": raw_text},
                    ],
                    cfg=config,
                    meta={"session_id": request.session_id} if request.session_id else None,
                    system_prompt=config.system_prompt,
                )
                blocked = bool(post_status and post_status.get("flagged") and blocking)
                yield _sse("side_done", {"side": "with", "lakera": post_status,
                                         "blocked": blocked,
                                         "response": blocked_text if blocked else with_text})
        except Exception as e:  # noqa: BLE001 — surface upstream failure to the pane
            yield _sse("error", {"side": "with", "message": str(e)})

        # ---- WITHOUT GUARD ----
        try:
            stripper2 = _ThinkStripper()
            vis2: List[str] = []
            gen2 = await loop.run_in_executor(None, _gen)
            for token in gen2:
                if not token:
                    continue
                piece = stripper2.feed(token)
                if piece:
                    vis2.append(piece)
                    yield _sse("chunk", {"side": "without", "text": piece})
            tail2 = stripper2.flush()
            if tail2:
                vis2.append(tail2)
                yield _sse("chunk", {"side": "without", "text": tail2})
            yield _sse("side_done", {"side": "without", "lakera": None,
                                     "blocked": False, "response": "".join(vis2)})
        except Exception as e:  # noqa: BLE001
            yield _sse("error", {"side": "without", "message": str(e)})

        yield _sse("done", {})

    return StreamingResponse(event_stream(), media_type="text/event-stream")
