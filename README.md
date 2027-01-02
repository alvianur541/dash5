# Hexindo Technical Assistant (Dash⁵)

A chat assistant for heavy-equipment field technicians. Technicians pick a unit, then ask about
fault codes, troubleshooting, specifications, procedures or parts. Answers come from the manuals
for that unit, and the assistant says so when the manuals do not cover a question instead of
guessing.

[Watch the demo video](https://youtu.be/wvkIZDnBvyI)

## Supported units

| Unit | Also answers for models that share its manual |
| --- | --- |
| ZX200-5G | ZX200LC, ZX210, ZX210F, ZX210MF, ZX210LC, ZX210H, ZX210LCH, ZX210K, ZX210LCK |
| ZX138MF-5G | ZX110MF, ZX130 |
| ZX48U-5A | |
| ZX65USB-5A | |
| ZW140 | ZW140PL |
| KCM 60ZV | |

When a manual has a separate table for one of these models, that table is used. The answer names
the manual it is based on.

## Features

- Fault codes, typed or read from a photo of the monitor
- Troubleshooting with every check in order and the standard values from the manual
- Specifications, procedures and periodic maintenance
- Part-number lookup with current prices
- Manual figures shown inside the answer
- Voice input and a live voice mode
- Answers in Indonesian or English
- Sign-in with a Google account, approved by an administrator
- Installable as a PWA on phones and desktops

## Stack

| Part | Built with |
| --- | --- |
| App | React 19, TypeScript, Vite, Tailwind CSS 4, served by Cloudflare Workers |
| Backend | Node.js 24 and Express on Google Cloud Run |
| AI | Gemini on Vertex AI, Google Ranking API |
| Data | Cloud SQL for PostgreSQL with vector search, Identity Platform, Cloud Storage |

## How an answer is made

1. The backend reads the question and works out the unit, the topic and what is being asked.
2. It searches the manuals by keyword and by meaning, then ranks the passages.
3. Gemini writes the answer from those passages and streams it to the app.
4. Matching manual figures are added to the answer.

## Repository

```text
src/        web app
public/     icons, fonts and unit pictures
cloudrun/   backend API (server/ = HTTP and data access, src/ = answers, test/ = tests by topic)
database/   schema, migrations and tests
deploy/     self-hosting, Google setup (google/) and check scripts (cek/)
docs/       notes on live voice and manual figures
```

## Development

Requires the Node.js version in `.node-version`.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Checks to run before pushing:

```bash
npm run lint
npm test
npm run build

cd cloudrun
npm ci
npm run typecheck
npm test
```

Configuration options are listed in `.env.example` and `cloudrun/.env.example`. The app talks to its
data through the Supabase client; the backend offers the same interface on top of Google services
(`cloudrun/server/google/`), and a self-hosted Supabase also works.

## Deployment

A push to `main` deploys the app, and also the backend when `cloudrun/` changed. To run everything
on your own server with Docker, see [deploy/README.md](deploy/README.md) (in Indonesian). Database
changes are described in [database/README.md](database/README.md).

## Note

This is an internal support tool. Repair decisions must still be checked against the official
manuals, service bulletins and company procedures. The manuals themselves are not part of this
repository.

## License

MIT, see [LICENSE](LICENSE).
