import type { AIMessage } from '@langchain/core/messages';

/** Token counts for one model call, so the real cost per page can be read from CloudWatch. */
export interface LlmUsage {
  step: string;
  model: string;
  attempt: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  /** Billed as output; already included in outputTokens. */
  reasoningTokens: number;
}

/** Logs one `llm_usage` JSON line (query with CloudWatch Logs Insights) and returns the record. */
export function logLlmUsage(step: string, attempt: number, response: AIMessage): LlmUsage {
  const usage = response.usage_metadata;
  const record: LlmUsage = {
    step,
    model: String(response.response_metadata?.model_name ?? 'unknown'),
    attempt,
    inputTokens: usage?.input_tokens ?? 0,
    cachedInputTokens: usage?.input_token_details?.cache_read ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    reasoningTokens: usage?.output_token_details?.reasoning ?? 0,
  };
  console.log(JSON.stringify({ type: 'llm_usage', ...record }));
  return record;
}
