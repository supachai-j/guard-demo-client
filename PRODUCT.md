# Product

## Register

product

## Users

Two audiences share the app, in one live session:

- **Sales / solutions engineers** — drive the **Admin Console** live during a
  demo (and to prep before it): swap the demo persona, paste provider keys,
  flip the guardrail on/off, load playbooks. They are fast, expert, and often
  reconfiguring mid-conversation while a prospect watches. Speed and
  find-ability beat decoration.
- **Prospect customers (buyers + their security team)** — watch the
  **demo page** on a projector/screen-share. They are evaluating whether an AI
  guardrail is worth buying. They need to *see the value in seconds*: what a
  data leak looks like, and how the guardrail stops it.

## Product Purpose

A white-label B2B **sales demo platform** for AI LLM security/guardrails
(Lakera, Palo Alto AIRS, Bedrock, Azure, OpenAI Moderation, Cloudflare). It
re-skins per prospect (business name, logo, hero, theme color, system prompt)
and shows, side by side, an AI assistant **with vs. without** a guardrail —
including vivid PII-leak scenarios (paste + RAG-sourced). Success = the
prospect immediately grasps the risk and the guardrail's value, and the SE can
reconfigure the whole demo without leaving the room.

## Brand Personality

Security-grade, trustworthy, calm authority. Three words: **credible,
precise, unflashy.** It should feel like enterprise security tooling a CISO
already trusts — confident and legible, never a splashy marketing microsite.
The *chrome* (the demo shell + admin) carries this identity consistently; the
*content* re-skins per tenant.

## Anti-references

- The saturated B2B-SaaS landing: blue→indigo body gradient, three identical
  icon+title+text feature cards, hero-metric template. (The current demo page
  has exactly this — it's the thing to escape.)
- Marketing-site theatrics: oversized display type, scroll-driven reveals,
  gradient text, glassmorphism.
- A 12-tab horizontally-scrolling tab bar with no grouping (current admin).
- Muted light-gray body text on tinted near-white (current low-contrast tell).

## Design Principles

1. **Show the threat, then the block.** The demo page's whole job is the
   with/without contrast — make it the hero, not a secondary outline button.
2. **The tool disappears into the task.** Admin is for a person moving fast
   under pressure; earned familiarity (Linear/Cloudflare-grade nav) over
   novelty. No invented affordances for standard config.
3. **One shell, many skins.** Every visual decision must survive a tenant
   re-skin (primary color swap, logo, name) and both light + dark themes.
4. **Legible under glare.** It's shown on projectors in bright rooms — real
   contrast (WCAG AA min), clear hierarchy, no decorative low-contrast gray.
5. **Trust is a visual argument.** For a security product, restraint and
   precision *are* the pitch.

## Accessibility & Inclusion

- WCAG 2.1 AA: body text ≥ 4.5:1, large/UI text ≥ 3:1, focus-visible on all
  interactive elements, hit targets ≥ 24px.
- Dark and light both first-class (not a bolted-on patch), driven by the
  existing `html.dark` strategy.
- `prefers-reduced-motion` honored on every transition.
- Bilingual EN/TH already in place (`useUI`/`t`) — layouts must tolerate
  Thai string lengths and longer German-ish provider labels without overflow.
