// SillyTavern /scripts/custom-request.js ESM 兼容层
export class ChatCompletionService {
  static createRequestData({
    stream = false,
    messages = [],
    model = '',
    chat_completion_source = 'custom',
    max_tokens = 2048,
    temperature = 0.7,
    top_p = 1,
    custom_url = '',
    custom_prompt_post_processing = '',
    custom_include_headers = '',
    ...rest
  } = {}) {
    return {
      stream,
      messages,
      model,
      chat_completion_source,
      max_tokens,
      temperature,
      top_p,
      custom_url,
      custom_prompt_post_processing,
      custom_include_headers,
      ...rest,
    };
  }

  static async sendRequest(data = {}, extractData = true, signal = null) {
    const headers = window.SillyTavern?.getContext?.()?.getRequestHeaders?.()
      || { 'Content-Type': 'application/json' };
    const res = await fetch('/api/backends/chat-completions/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(data || {}),
      signal: signal || undefined,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`ChatCompletionService HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
    const json = await res.json();
    if (!extractData) return json;
    const content = json?.choices?.[0]?.message?.content
      ?? json?.choices?.[0]?.text
      ?? json?.content
      ?? '';
    return { content, raw: json };
  }

  static async processRequest(data = {}, { extractData = true, signal = null } = {}) {
    return this.sendRequest(data, extractData, signal);
  }
}

export default { ChatCompletionService };
