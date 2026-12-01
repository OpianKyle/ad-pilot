---
name: OpenRouter provider choice
description: The user chose direct OpenRouter access with their own key after declining managed setup.
---

Use the user's `OPENROUTER_API_KEY` on the API server for copy generation. Never expose the key to browser code or logs.

**Why:** The user asked to replace Gemini, declined the managed integration because it requires an account upgrade, and supplied their key through the secure Secrets flow.

**How to apply:** Keep OpenRouter calls server-side and do not retry managed setup unless the user explicitly changes this choice.
