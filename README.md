# LeadDesk AI

A front desk that turns messages and phone calls into booked appointments, demoed on a fictional
clinic, **SmileCare Dental** (Hyderabad). A patient writes on WhatsApp, the website or Instagram,
or phones in. **Priya** replies in their language (English, Telugu or Hindi), checks the real
calendar, and books. The screen shows every step she takes, live.

`/demo` is the three-panel stage built for screen recording. `/dashboard` is the owner's side.

## Quick start

```bash
pnpm install
cp .env.example .env.local   # add GEMINI_API_KEY (free: aistudio.google.com/apikey)
pnpm dev                     # http://localhost:3000/demo
```

Without a key the app still runs; chats answer with a polite holding reply and the owner sees
"No AI key is set".

## What is in it

| Area           | What it does                                                                          |
| -------------- | ------------------------------------------------------------------------------------- |
| `/demo` left   | Channel simulators: WhatsApp, Website widget, Instagram DM, and a **live voice call** |
| `/demo` centre | "What the AI is doing": a live log of every real tool call                            |
| `/demo` right  | Patient card, openings, appointment book; updates as the booking happens              |
| `/dashboard`   | Inbox (reply, take over, hand back), Leads, Calendar, Services, Settings              |
| Live call      | Talk to Priya in real time over the Gemini Live API; interrupt her any time           |

Agent tools (all server-side, validated with Zod): `get_business_info`, `check_availability`,
`create_booking`, `notify_owner`, `escalate_to_human`, `record_customer_sentiment`.

## Commands

| Command                        | Purpose                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `pnpm dev` / `build` / `start` | Run, build, serve                                                                   |
| `pnpm lint` / `typecheck`      | ESLint, `tsc --noEmit`                                                              |
| `pnpm test`                    | Vitest unit + integration (no key needed)                                           |
| `pnpm test:e2e`                | Playwright; builds into `.next-e2e` and uses a scripted model (`LLM_PROVIDER=mock`) |

## Recording a Reel

1. Set `DEMO_NOW` to a weekday morning so "tomorrow" is open (Sundays are closed).
2. `pnpm dev`, open `/demo` in **Chrome** at full screen. Press **D** for Demo Controls, **Reset demo**, wait ~10 s.
3. Call tab: use **headphones** (no echo), press **Start call**, allow the microphone, and talk.
   Say "Hi, do you have teeth cleaning tomorrow?", pick the 4:30 slot, give a name and number.
   Speak Telugu or Hindi at any point and she switches.
4. **C** toggles cinematic mode, **D** hides the drawer. Sound is off by default; the toggle is in the drawer.
5. Record the screen (Cmd+Shift+5). A full booking takes about 30-45 seconds.

## Deploying (test on your phone)

1. Push to a **private** GitHub repo, import it in Vercel.
2. Env vars: `GEMINI_API_KEY`, `DEMO_PASSWORD` (gates every page and API), optional `DEMO_NOW`.
3. Vercel → Storage → add **Upstash Redis**; it sets `KV_REST_API_URL` / `KV_REST_API_TOKEN`. Without it data is per-instance and may reset.
4. Deploy, open the `https://` link on your phone, enter the password, allow the microphone (HTTPS is required for it).

Google Calendar OAuth stores tokens in a file, so it stays laptop-only; the Demo Calendar works everywhere.

## Design decisions

- **Gemini by default** (free tier). Claude works via `LLM_PROVIDER=anthropic`.
- **Voice calls** use a one-use token minted at `/api/live/session`, locked to Priya's instructions
  and tools, so the API key and prompt never reach the browser.
- **Data** is a JSON file in `.data/` with a process-wide write lock. Single server process only;
  swap for Postgres/Supabase to scale.
- **Calendar**: a local Demo Calendar by default; Google Calendar (free/busy + events) when OAuth is set up.
- **Persona**: Priya never calls herself an AI receptionist, but answers honestly if sincerely
  asked, never invents offers, and escalates emergencies.
- Booking is re-checked inside the write lock, is idempotent, and every action is audit-logged.

## Known limits

- Free Gemini limits can slow or interrupt a take; enabling billing removes the quota risk.
- The dashboard has **no login**. Add auth before exposing it publicly.
- Rate limiting is in-memory (per process).
- Real microphone input needs Chrome and a permission prompt.
