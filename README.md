# EDUAI

EDUAI is an AI-powered learning platform built with React, Vite, Express, and the Google Gen AI SDK.

## Requirements

- Node.js 22 or newer
- A Gemini API key from Google AI Studio

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a `.env` file in the repository root:

   ```env
   GEMINI_API_KEY=your_gemini_api_key
   PORT=3000
   ```

3. Start the full-stack development server:

   ```bash
   npm run dev
   ```

4. Open the local URL printed by the server.

## Production

Build the frontend and start the Express server:

```bash
npm run build
npm start
```

The production host must run the Node.js server process. Static-only hosting (for example, publishing only the Vite `dist/` directory to a static site host) will not run the `/api/gemini/*` endpoints.

Set `GEMINI_API_KEY` as a server-side environment secret in the hosting platform. Never place this key in a React component, Vite `VITE_*` variable, or committed source file. The `/api/health` endpoint reports whether the server has detected the key without exposing it.

## AI endpoints

| Feature | Endpoint |
| --- | --- |
| Streaming tutor | `POST /api/gemini/chat-stream` |
| Document analysis | `POST /api/gemini/analyze-document` |
| Text embeddings (optional enhancement) | `POST /api/gemini/embed` |
| Learning content generation | `POST /api/gemini/generate-content` |
| Rubric decision scoring | `POST /api/gemini/decide` |
| Image generation | `POST /api/gemini/generate-image` |
| Essay, maths, and code help | `POST /api/gemini/specialized-assist` |
| Runtime health | `GET /api/health` |

## Validation

```bash
npm run lint
npm run build
```

GitHub Actions runs the same type-check and production-build checks on pushes and pull requests to `main`.
