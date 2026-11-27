import { config } from '../config.js';

const BASE = 'https://api.groq.com/openai/v1';
let model: string | null = null;
let available = false;

export const llmEnabled = () => available && !!model;

const PREFER = ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-70b-versatile', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'];

/** Validate GROQ_MODEL (or pick a default) against Groq's /models list. */
export async function initLlm() {
  if (!config.groqKey) { console.log('[groq] GROQ_API_KEY not set: deciding stage uses rules only'); return; }
  try {
    const r = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${config.groqKey}` } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const ids: string[] = ((await r.json()) as any).data.map((m: any) => m.id as string);
    const chat = ids.filter((i) => !/whisper|guard|tts|orpheus|playai|distil/i.test(i));
    if (config.groqModel && ids.includes(config.groqModel)) model = config.groqModel;
    else {
      if (config.groqModel) console.warn(`[groq] GROQ_MODEL "${config.groqModel}" not in /models; choosing another`);
      model = PREFER.find((p) => chat.includes(p)) ?? chat.find((i) => /llama|gpt-oss|qwen|kimi/i.test(i)) ?? chat[0] ?? null;
    }
    available = !!model;
    console.log(`[groq] using model ${model} (${ids.length} models available)`);
  } catch (e) { console.warn(`[groq] unavailable (${(e as Error).message}); falling back to rules`); }
}

export async function chatJson<T = any>(system: string, user: string): Promise<T> {
  if (!llmEnabled()) throw new Error('llm disabled');
  const r = await fetch(`${BASE}/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${config.groqKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!r.ok) throw new Error(`Groq ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const text = ((await r.json()) as any).choices?.[0]?.message?.content ?? '{}';
  return JSON.parse(text) as T;
}
