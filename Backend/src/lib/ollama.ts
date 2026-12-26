import { HttpError } from './errors';

// The only file that knows which LLM provider is used.
const url = () => process.env.OLLAMA_URL ?? 'http://localhost:11434';

export interface ToolCall { function: { name: string; arguments: Record<string, unknown> } }
export interface Message { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; tool_calls?: ToolCall[]; tool_name?: string }

async function call<T>(path: string, body: object): Promise<T> {
  try {
    const res = await fetch(url() + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  } catch (error) {
    console.error(error);
    throw new HttpError(503, 'The AI model is unavailable');
  }
}

export async function embed(text: string): Promise<string> {
  const model = process.env.OLLAMA_EMBED_MODEL ?? 'nomic-embed-text';
  const { embeddings } = await call<{ embeddings: number[][] }>('/api/embed', { model, input: text });
  return JSON.stringify(embeddings[0]); // pgvector accepts the '[1,2,3]' text form
}

export async function chat(messages: Message[], options: { tools?: object[]; format?: object } = {}): Promise<Message> {
  const model = process.env.OLLAMA_CHAT_MODEL ?? 'llama3.2';
  const body = { model, messages, stream: false, options: { temperature: 0 }, ...options };
  return (await call<{ message: Message }>('/api/chat', body)).message;
}
