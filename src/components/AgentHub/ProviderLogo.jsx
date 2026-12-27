import '../../styles/provider-logo.css';
import { useState } from 'react';

const LOGOS = new Set(['openai', 'anthropic', 'gemini', 'xai', 'groq', 'mistral', 'deepseek', 'openrouter', 'cerebras', 'together', 'fireworks', 'sambanova', 'alchemy', '1inch', 'jupiter']);
const ALIASES = { chatgpt: 'openai', claude: 'anthropic', grok: 'xai' };

/** Local, allow-listed brand assets only: no tracking pixels or provider URLs. */
export default function ProviderLogo({ id, name = '', mark = '◎' }) {
  const provider = ALIASES[id] || id;
  const [failed, setFailed] = useState(null);
  return <span className="ah-provider-logo" data-provider={provider}>
    {LOGOS.has(provider) && failed !== provider
      ? <img src={`${import.meta.env.BASE_URL || '/'}agent-providers/${provider}.svg`} alt={`${name || provider} logo`} width="30" height="30" onError={() => setFailed(provider)} />
      : <span aria-label={name || provider}>{String(mark).slice(0, 4)}</span>}
  </span>;
}
