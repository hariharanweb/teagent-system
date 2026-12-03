# Slow endpoints are served by Lambda Function URLs, not API Gateway

API Gateway HTTP APIs end every integration at 30 seconds, and that limit can't be raised. Transcribing a dense Kannada page takes 32–35s with every vision model we benchmarked, so `/chapters/extract` failed on exactly the pages kids need help with. `extract`, `translate` and `narrate` are now called directly through Lambda Function URLs (timeouts of 120s/90s/90s). Each verifies the bearer JWT itself (`withFunctionUrlAuth`), because a Function URL has no authorizer. Every other endpoint stays on API Gateway.

## Consequences

- **No API Gateway throttling on these three.** An unauthenticated call is rejected with a 401 before any OpenAI call, and the per-profile daily caps still bound spend. Reserved concurrency was left out because it fails deploys on accounts with a low concurrency limit.
- **The frontend has three extra base URLs** (`VITE_EXTRACT_URL` etc.), which CD reads from the stack outputs. When they're unset, as in local dev, the client falls back to `VITE_API_BASE_URL`.
- **Slower models now fit.** For example, `gpt-6-luna` translation (28–35s, ~9× cheaper than `gpt-4.1`) is now within the timeout.

## Considered Options

- **CloudFront in front of API Gateway**: the origin timeout goes to 60s, and further only by AWS quota request. More moving parts for a ceiling that's still low.
- **Async job and polling**: the most robust option, but it needs server-side job storage, which works against the rule that chapter content is never stored server-side.
