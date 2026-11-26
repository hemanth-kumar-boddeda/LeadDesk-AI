# CLAUDE.md

## Purpose

LeadDesk AI: an AI front desk demo for a dental clinic. Messages and phone calls become booked
appointments. Built to be screen-recorded (`/demo`) and to feel real. Persona: **Priya**.

## Architecture

- Next.js 15 App Router, TypeScript strict, Tailwind v4, Framer Motion, Zustand, Zod, Luxon.
- `src/lib/domain/`: pure logic (availability engine, seed, time, lead status, language detection). No I/O.
- `src/lib/server/`: `db.ts` (JSON store + lock), `tools.ts` (the agent tools), `agent.ts` (text tool loop, SSE),
  `gemini.ts` (Gemini adapter), `live.ts` (voice call session/tools), `persona.ts` (Priya's prompt),
  `calendar.ts` / `google.ts` (Demo or Google calendar), `tts.ts` / `stt.ts` (voice).
- `src/lib/demo/`: client state and voice (`store.tsx`, `live-engine.ts`, `voice.ts`, `use-agent.ts`).
- `src/components/demo/`: the three-panel stage; `channels/` has the WhatsApp, Website and Instagram simulators.
- Data lives in `.data/` (gitignored). All times are UTC internally, shown in Asia/Kolkata.

## Commands

`pnpm install` · `pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:e2e`

Do not run `pnpm build` while `pnpm dev` is running; e2e builds into `.next-e2e` for that reason.

## Security rules

- Secrets only in `.env.local`. Never put keys, tokens or the system prompt in browser code or responses.
- Voice calls use a one-use ephemeral token with the persona and tools locked server-side.
- Validate every request with Zod. Rate-limit public endpoints. Never leak internal errors to customers.
- Google OAuth tokens stay in a server-side file (mode 0600), never in the browser or localStorage.
- Run any model-requested action through `runTool`: validation, write lock, audit log.

## UI conventions

- Dark glass: tokens in `globals.css` (`--ld-*`), one blue accent, Jost headings, JetBrains Mono for tiny technical text.
- Layout is plain CSS (`.theater`) with breakpoints; do not rely on one generated utility for layout.
- Animate `transform`/`opacity` only; keep motion purposeful; respect reduced motion.
- Layout must work with no scrolling at laptop size and stack cleanly on tablet and phone.

## AI tool-calling rules

- Never offer a time that `check_availability` did not return. Never book without the customer's choice,
  name and mobile number. `create_booking` re-checks availability inside the lock and is idempotent.
- Emergencies (pain, swelling, bleeding, trauma) call `escalate_to_human` first.
- Priya persuades only with the truth: no invented discounts, urgency, credentials or medical claims.
  She never says she is an AI receptionist, but answers honestly if sincerely asked, and never claims to be human.
- Reply in the customer's language (English, Telugu, Hindi) and switch when they do.

## Calendar rules

- Mon-Sat 10:00-20:00, Sunday closed, 15-minute buffer around appointments, 30-minute slot grid.
- Demo Calendar is the default and is labelled "Demo Calendar". With Google connected, availability
  comes from free/busy and bookings become real events. If Google can't be read, offer no times.

## Reel-recording checklist

1. Set `DEMO_NOW` (weekday morning). 2. `pnpm dev`, Chrome full screen. 3. Reset demo, wait 10 s.
2. Headphones on, Start call, allow the mic. 5. Run the journey once off-camera. 6. Cinematic mode (C), hide drawer (D).
3. Record; keep the best take. Rotate any API key that was shared in chat.
