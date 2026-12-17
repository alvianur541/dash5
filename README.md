# Dash⁵ Heavy Equipment Diagnostic Assistant

A chat assistant for heavy-equipment field technicians. Technicians pick a unit, then ask about
fault codes, troubleshooting, specifications, procedures or parts. Answers come from the official
manuals for that unit, and the assistant says so when the manuals do not cover a question instead
of guessing.

## Features

- Fault codes, typed or read from a photo of the monitor
- Step-by-step troubleshooting with the checks and standard values from the manual
- Specifications, procedures and periodic maintenance
- Part-number lookup with prices
- Manual figures shown next to the answer
- Voice input and a live voice mode
- Installable as a PWA on phones and desktops

## Stack

| Part | Built with |
| --- | --- |
| App | React, TypeScript, Vite, Tailwind CSS, installable PWA |
| Backend | Node.js on Google Cloud Run |
| AI | Gemini on Vertex AI |
| Data | Supabase (Postgres with vector search, auth, storage) |

## Repository

```text
src/        web app
cloudrun/   backend API and tests
supabase/   database migrations and tests
deploy/     self-hosting and operational scripts
```

## Development

```bash
npm ci
cp .env.example .env.local
npm run dev

cd cloudrun && npm ci && npm test
```

Configuration options are listed in `.env.example` and `cloudrun/.env.example`.

## Note

This is an internal support tool. Repair decisions must still be checked against the official
manuals, service bulletins and company procedures.

## License

MIT, see [LICENSE](LICENSE).
