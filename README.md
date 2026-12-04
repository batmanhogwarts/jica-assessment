# J-Industries Cognitive Assessment (JICA)

A pre-employment cognitive assessment platform built for AP Psychology.

**Designed by Jonathan Shiell**

## Features

- 35-question cognitive assessment across 5 categories
- Analytical Reasoning, Pattern Recognition, Working Memory, Adaptive Thinking, Processing Efficiency
- Real-time scoring with radar chart visualization
- Detailed question-by-question breakdown
- Comprehensive methodology documentation
- Instructor access mode

## Setup

```bash
npm install
npm start
```

## Tech Stack

- React 18
- Tailwind CSS
- Recharts

## Passcode-protected Astra chat

The bottom-right bubble posts to `/api/chat` on the current JICA site. Its Vercel Function calls the OpenAI Responses API with `gpt-6.2-astra`. Only the text entered in chat and recent replies are sent to the model. The function constructs a fresh upstream request and keeps both the site passcode and visitor headers out of it.

### Enable chat on Vercel

1. In the Vercel project connected to this repository, open **Settings → Environment Variables**.
2. Set **OPENAI_API_KEY** to an API project key with access to GPT-6.2 Astra and API billing enabled. Set **CHAT_PASSCODE** to a separate, randomly generated passcode (for example, use the output of `openssl rand -hex 24`). Share only the chat passcode with invited users. Both variables belong on the server and must have the exact names shown here.
3. Select the Preview and/or Production environment where chat should work. Redeploy that environment after saving the variables. For a local end-to-end run, set the same values in an ignored `.env.local` and run `npx vercel dev` from the project root. The existing `npm start` runs the frontend only.
4. Open the bubble, enter the passcode, and send a message. In browser developer tools, the unlock and chat POSTs should both go to the site's own `/api/chat`.

The passcode and conversation live in page memory and clear on reload. **New chat** clears the transcript. A turn sends up to five prior exchanges within a 24,000-character input budget. Model replies are capped at 4,096 output tokens. The function sets `store: false` and does not log message bodies. The visitor's ISP can observe the connection to the site. Vercel handles that connection and OpenAI receives the messages for inference.

All passcode holders share the site's API billing. The function allows 12 model calls per minute per warm instance. This is a burst limit and scales with the number of instances. Rotate the passcode by updating the Vercel variable and redeploying.
