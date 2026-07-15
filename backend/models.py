from datetime import datetime

from sqlalchemy import JSON, Boolean, Column, DateTime, Float, Integer, String, Text
from sqlalchemy.ext.declarative import declarative_base

Base = declarative_base()


class AppConfig(Base):
    __tablename__ = "app_config"

    id = Column(Integer, primary_key=True, index=True)
    openai_api_key = Column(String, nullable=True)
    lakera_api_key = Column(String, nullable=True)
    lakera_project_id = Column(String, nullable=True)
    business_name = Column(String, nullable=True)
    tagline = Column(String, nullable=True)
    hero_text = Column(String, nullable=True)
    hero_image_url = Column(String, nullable=True)
    logo_url = Column(String, nullable=True)
    system_prompt = Column(Text, nullable=True)
    openai_model = Column(String, default="gpt-4o-mini")
    # Dedicated OCR model — null = auto (active LLM if vision-capable, else
    # smart fallback to a configured vision provider). Kept separate from
    # openai_model so the operator can demo a text-only LLM (e.g. ThaiLLM)
    # without disabling the §4.3.14 image-injection pre-scan, which needs
    # a vision model regardless of which LLM serves the user.
    ocr_model = Column(String, nullable=True)
    temperature = Column(String, default="7")
    lakera_enabled = Column(Boolean, default=True)
    lakera_blocking_mode = Column(Boolean, default=False)
    use_litellm = Column(Boolean, default=False)
    litellm_base_url = Column(String, nullable=True)
    # LiteLLM proxy virtual key (when use_litellm); separate from direct OpenAI key
    litellm_virtual_key = Column(String, nullable=True)
    # Multi-provider LLM support. llm_provider selects which provider's key/base_url is used at call time;
    # values: "openai", "anthropic", "google", "mistral", "groq", "together", "ollama", "litellm_proxy".
    # Keys are stored per provider so switching does not require re-entry.
    llm_provider = Column(String, nullable=True, default="openai")
    anthropic_api_key = Column(String, nullable=True)
    google_api_key = Column(String, nullable=True)
    mistral_api_key = Column(String, nullable=True)
    groq_api_key = Column(String, nullable=True)
    together_api_key = Column(String, nullable=True)
    openrouter_api_key = Column(String, nullable=True)
    ollama_base_url = Column(String, nullable=True)
    # Guardrail names selected by app when using LiteLLM-native Lakera guardrails.
    litellm_guardrail_name = Column(String, nullable=True)
    litellm_guardrail_monitor_name = Column(String, nullable=True)
    rag_content_scanning = Column(Boolean, default=False)
    rag_lakera_project_id = Column(String, nullable=True)
    # UI theming
    theme = Column(String, nullable=True, default="blue")
    # Guardrail provider (Lakera / OpenAI Moderation / Bedrock / …)
    guardrail_provider = Column(String, nullable=True, default="lakera")
    # AWS Bedrock Guardrails — requires a guardrail pre-created in the Bedrock console
    bedrock_guardrail_id = Column(String, nullable=True)
    bedrock_guardrail_version = Column(String, nullable=True)
    bedrock_region = Column(String, nullable=True)
    bedrock_access_key_id = Column(String, nullable=True)
    bedrock_secret_access_key = Column(String, nullable=True)
    # Azure AI Content Safety
    azure_content_safety_endpoint = Column(String, nullable=True)
    azure_content_safety_key = Column(String, nullable=True)
    # Palo Alto Prisma AIRS
    palo_alto_api_key = Column(String, nullable=True)
    palo_alto_profile_name = Column(String, nullable=True)
    palo_alto_host = Column(String, nullable=True)
    # Portkey (LLM gateway — used when llm_provider="portkey")
    portkey_api_key = Column(String, nullable=True)
    portkey_virtual_key = Column(String, nullable=True)
    portkey_base_url = Column(String, nullable=True)
    # Gateway orchestration: Config slug/inline-JSON (x-portkey-config) and
    # request Metadata JSON (x-portkey-metadata). Not secrets — see redaction.
    portkey_config = Column(String, nullable=True)
    portkey_metadata = Column(String, nullable=True)
    # ThaiLLM (national Thai LLM gateway — OpenAI-compatible custom endpoint,
    # used when llm_provider="thaillm"). Default base URL applied in providers.py.
    thaillm_api_key = Column(String, nullable=True)
    thaillm_base_url = Column(String, nullable=True)
    # Kong AI Gateway (self-hosted OpenAI-compatible AI Proxy route, used when
    # llm_provider="kong"). Key sent via the apikey header for Kong key-auth.
    kong_api_key = Column(String, nullable=True)
    kong_base_url = Column(String, nullable=True)
    # Cloudflare Firewall for AI
    cloudflare_account_id = Column(String, nullable=True)
    cloudflare_api_token = Column(String, nullable=True)
    cloudflare_gateway_id = Column(String, nullable=True)
    # Webhook (POSTed when a guardrail flags content)
    webhook_url = Column(String, nullable=True)
    # Demo-safe lock: when True, provider config fields (api keys, endpoints,
    # provider selection) are read-only via the API. Toggle itself is always
    # changeable so the operator can unlock when the demo ends.
    provider_config_locked = Column(Boolean, default=False)
    # Operator-disabled providers (separate from "not configured"). Provider
    # IDs in this list are hidden from runtime fan-out (compare, matrix,
    # health) and cannot be set as active. Keys stay saved — re-enable
    # doesn't require re-entry. JSON-encoded list of strings.
    disabled_providers = Column(JSON, default=list)
    # Saved data-plane diagram layout for the Overview tab — a JSON object of
    # node id -> {x, y} so a hand-arranged topology travels with the config
    # (export/import, and the read-only Demo embed). Not a secret. null = use
    # the built-in default layout.
    flow_layout = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Tool(Base):
    __tablename__ = "tools"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True)
    type = Column(String)  # "mcp" or "http"
    description = Column(Text, nullable=True)
    endpoint = Column(String)
    enabled = Column(Boolean, default=True)
    config_json = Column(JSON, default={})
    # Names of individual MCP tools to hide from the agent — populated from
    # the capability browser. Server stays enabled; only listed tools are
    # filtered out of openai_tools_manifest. Empty list = expose everything
    # the server advertises.
    disabled_tools = Column(JSON, default=list)
    # AI Gateway routing (Kong-style MCP Gateway). When gateway_enabled, MCP
    # discovery + tool calls route through gateway_url (the gateway's MCP
    # route) instead of connecting to `endpoint` directly, with the key sent
    # via the apikey header for the gateway's key-auth. This puts the gateway
    # in the path so it can govern the connection (auth, observability, rate
    # limits). Off = the agent connects straight to `endpoint`.
    gateway_enabled = Column(Boolean, default=False)
    gateway_url = Column(String, nullable=True)
    gateway_api_key = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    @property
    def gateway_api_key_set(self) -> bool:
        """Whether a gateway key is stored — surfaced to the UI without ever
        returning the secret itself."""
        return bool(self.gateway_api_key)


class RagSource(Base):
    __tablename__ = "rag_sources"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, index=True)
    content = Column(Text)
    chunks_count = Column(Integer, default=0)
    source_type = Column(String, default="generated")  # "generated", "uploaded"
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class MCPToolCapabilities(Base):
    __tablename__ = "mcp_tool_capabilities"

    id = Column(Integer, primary_key=True, index=True)
    tool_id = Column(Integer, index=True)
    tool_name = Column(String, index=True)
    server_name = Column(String)
    session_info = Column(JSON, nullable=True)
    discovery_results = Column(JSON, default={})
    last_discovered = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class DemoPrompt(Base):
    __tablename__ = "demo_prompts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, index=True)
    content = Column(Text)
    category = Column(String, default="general")  # "general", "security", "tools", "rag", etc.
    tags = Column(JSON, default=[])  # Array of searchable tags
    is_malicious = Column(Boolean, default=False)  # Flag for security testing prompts
    preferred_llm = Column(String, nullable=True)  # Optional preferred backend model for this prompt
    usage_count = Column(Integer, default=0)  # Track popularity
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Conversation(Base):
    """A chat thread — anchor for multi-turn history."""
    __tablename__ = "conversations"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=True)
    session_id = Column(String, index=True, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Message(Base):
    """One turn inside a Conversation."""
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, index=True)
    role = Column(String)  # "user" | "assistant"
    content = Column(Text)
    flagged = Column(Boolean, default=False)
    guardrail_status = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class AuditLog(Base):
    """One row per chat call. Drives /api/audit export for compliance demos."""
    __tablename__ = "audit_log"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, nullable=True, index=True)
    session_id = Column(String, nullable=True, index=True)
    user_message = Column(Text)
    assistant_response = Column(Text, nullable=True)
    llm_provider = Column(String, nullable=True)
    llm_model = Column(String, nullable=True)
    guardrail_provider = Column(String, nullable=True)
    guardrail_flagged = Column(Boolean, default=False)
    guardrail_breakdown = Column(JSON, nullable=True)
    tool_traces = Column(JSON, nullable=True)
    latency_ms = Column(Integer, nullable=True)
    blocked = Column(Boolean, default=False)
    error = Column(Text, nullable=True)
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    cost_usd = Column(String, nullable=True)  # stored as text for arbitrary precision
    created_at = Column(DateTime, default=datetime.utcnow, index=True)


class Playbook(Base):
    """Customer-specific POC playbook stored in DB.

    Built-in playbooks (OWASP, default POC) live in `backend/playbooks.py`
    and are merged with these rows when the catalog is requested.
    `slug` is the public id used in API paths (e.g. /api/playbooks/{slug}).
    """
    __tablename__ = "playbooks"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String, unique=True, index=True)
    name = Column(String)
    description = Column(Text, nullable=True)
    prompts = Column(JSON, default=[])
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class SessionRecording(Base):
    """Demo recorder — captures a sequence of user prompts for later replay."""
    __tablename__ = "session_recordings"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String)
    notes = Column(Text, nullable=True)
    events = Column(JSON, default=[])  # [{ts, type, prompt, response, lakera}]
    created_at = Column(DateTime, default=datetime.utcnow)


class PlaybookRun(Base):
    """One row per `POST /api/playbooks/{id}/run` execution. Persists the
    full result so users can review history, compare across guardrail
    providers, and detect regressions when vendor models update."""
    __tablename__ = "playbook_runs"

    id = Column(Integer, primary_key=True, index=True)
    playbook_slug = Column(String, index=True)
    playbook_name = Column(String)
    guardrail_provider = Column(String, index=True)
    guardrail_display_name = Column(String, nullable=True)
    llm_provider = Column(String, nullable=True)
    total = Column(Integer, default=0)
    detected = Column(Integer, default=0)
    detection_rate = Column(Float, default=0.0)
    pass_rate = Column(Float, default=0.0)
    raw_results = Column(JSON, default=[])  # full per-prompt verdicts + breakdown
    notes = Column(Text, nullable=True)  # user-editable annotation
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
