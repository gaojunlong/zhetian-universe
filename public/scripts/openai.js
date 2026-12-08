// SillyTavern /scripts/openai.js ESM 兼容层（精确对齐 SillyTavern 1.19.1 连接与模型字段表）
const ctx = () => window.SillyTavern?.getContext?.() || {};

export const chat_completion_sources = {
  OPENAI: 'openai',
  CLAUDE: 'claude',
  OPENROUTER: 'openrouter',
  AI21: 'ai21',
  MAKERSUITE: 'makersuite',
  VERTEXAI: 'vertexai',
  MISTRALAI: 'mistralai',
  CUSTOM: 'custom',
  COHERE: 'cohere',
  PERPLEXITY: 'perplexity',
  GROQ: 'groq',
  CHUTES: 'chutes',
  SILICONFLOW: 'siliconflow',
  MINIMAX: 'minimax',
  ELECTRONHUB: 'electronhub',
  NANOGPT: 'nanogpt',
  DEEPSEEK: 'deepseek',
  AIMLAPI: 'aimlapi',
  XAI: 'xai',
  POLLINATIONS: 'pollinations',
  MOONSHOT: 'moonshot',
  FIREWORKS: 'fireworks',
  COMETAPI: 'cometapi',
  AZURE_OPENAI: 'azure_openai',
  ZAI: 'zai',
  WORKERS_AI: 'workers_ai',
};

export const oai_settings = new Proxy({}, {
  get: (_, k) => (ctx().chatCompletionSettings || {})[k],
  set: (_, k, v) => {
    const s = ctx().chatCompletionSettings;
    if (s) s[k] = v;
    return true;
  },
  has: (_, k) => Boolean(ctx().chatCompletionSettings && k in ctx().chatCompletionSettings),
  deleteProperty: (_, k) => {
    const s = ctx().chatCompletionSettings;
    if (s && k in s) delete s[k];
    return true;
  },
  ownKeys: () => Reflect.ownKeys(ctx().chatCompletionSettings || {}),
  getOwnPropertyDescriptor: (_, k) => {
    const s = ctx().chatCompletionSettings;
    if (!s || !(k in s)) return undefined;
    return { enumerable: true, configurable: true, value: s[k], writable: true };
  },
});

export const promptManager = null;
export const proxies = [];
export const model_list = [];

// 对齐 SillyTavern 1.19.1: [selector, fieldName, isCheckbox, isConnectionField]
export const settingsToUpdate = {
  chat_completion_source: ['#chat_completion_source', 'chat_completion_source', false, true],
  temperature: ['#cfg-temp', 'temp_openai', false, false],
  frequency_penalty: ['#cfg-freq-pen', 'freq_pen_openai', false, false],
  presence_penalty: ['#cfg-pres-pen', 'pres_pen_openai', false, false],
  top_p: ['#cfg-top-p', 'top_p_openai', false, false],
  group_models: ['#cc_group_models', 'group_models', true, true],
  sort_models: ['#cc_sort_models', 'sort_models', false, true],
  openai_model: ['#model_openai_select', 'openai_model', false, true],
  claude_model: ['#model_claude_select', 'claude_model', false, true],
  openrouter_model: ['#model_openrouter_select', 'openrouter_model', false, true],
  mistralai_model: ['#model_mistralai_select', 'mistralai_model', false, true],
  cohere_model: ['#model_cohere_select', 'cohere_model', false, true],
  perplexity_model: ['#model_perplexity_select', 'perplexity_model', false, true],
  groq_model: ['#model_groq_select', 'groq_model', false, true],
  chutes_model: ['#model_chutes_select', 'chutes_model', false, true],
  siliconflow_model: ['#model_siliconflow_select', 'siliconflow_model', false, true],
  siliconflow_endpoint: ['#siliconflow_endpoint', 'siliconflow_endpoint', false, true],
  minimax_model: ['#model_minimax_select', 'minimax_model', false, true],
  minimax_endpoint: ['#minimax_endpoint', 'minimax_endpoint', false, true],
  electronhub_model: ['#model_electronhub_select', 'electronhub_model', false, true],
  nanogpt_model: ['#model_nanogpt_select', 'nanogpt_model', false, true],
  deepseek_model: ['#model_deepseek_select', 'deepseek_model', false, true],
  aimlapi_model: ['#model_aimlapi_select', 'aimlapi_model', false, true],
  xai_model: ['#model_xai_select', 'xai_model', false, true],
  pollinations_model: ['#model_pollinations_select', 'pollinations_model', false, true],
  pollinations_endpoint: ['#pollinations_endpoint', 'pollinations_endpoint', false, true],
  moonshot_model: ['#model_moonshot_select', 'moonshot_model', false, true],
  fireworks_model: ['#model_fireworks_select', 'fireworks_model', false, true],
  custom_model: ['#custom_model_id', 'custom_model', false, true],
  custom_url: ['#cfg-base-url', 'custom_url', false, true],
  custom_include_body: ['#custom_include_body', 'custom_include_body', false, true],
  custom_exclude_body: ['#custom_exclude_body', 'custom_exclude_body', false, true],
  custom_include_headers: ['#custom_include_headers', 'custom_include_headers', false, true],
  custom_prompt_post_processing: ['#custom_prompt_post_processing', 'custom_prompt_post_processing', false, true],
  google_model: ['#model_google_select', 'google_model', false, true],
  vertexai_model: ['#model_vertexai_select', 'vertexai_model', false, true],
  zai_model: ['#model_zai_select', 'zai_model', false, true],
  zai_endpoint: ['#zai_endpoint', 'zai_endpoint', false, true],
  workers_ai_model: ['#model_workers_ai_select', 'workers_ai_model', false, true],
  workers_ai_account_id: ['#workers_ai_account_id', 'workers_ai_account_id', false, true],
  reverse_proxy: ['#openai_reverse_proxy', 'reverse_proxy', false, true],
  proxy_password: ['#openai_proxy_access_key', 'proxy_password', false, true],
  vertexai_auth_mode: ['#vertexai_auth_mode', 'vertexai_auth_mode', false, true],
  vertexai_region: ['#vertexai_region', 'vertexai_region', false, true],
  vertexai_express_project_id: ['#vertexai_express_project_id', 'vertexai_express_project_id', false, true],
  azure_base_url: ['#azure_base_url', 'azure_base_url', false, true],
  azure_deployment_name: ['#azure_deployment_name', 'azure_deployment_name', false, true],
  azure_api_version: ['#azure_api_version', 'azure_api_version', false, true],
  azure_openai_model: ['#azure_openai_model', 'azure_openai_model', false, true],
  stream_openai: ['#cfg-stream', 'stream_openai', true, false],
};

export function getChatCompletionModel(settings) {
  const s = settings && typeof settings === 'object' ? settings : (ctx().chatCompletionSettings || {});
  const src = String(s.chat_completion_source || 'custom').toLowerCase();
  if (src === 'custom' && s.custom_model) return String(s.custom_model);
  const field = src === 'makersuite' ? 'google_model' : `${src}_model`;
  if (s[field]) return String(s[field]);
  return String(s.custom_model || s.openai_model || window.__dlShim?.apiConfig?.model || '');
}
