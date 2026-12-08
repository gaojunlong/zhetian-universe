// SillyTavern /scripts/reasoning.js ESM 兼容层
import { extractReasoningFromText } from '../shim/tavern/formatters.js';

export const parseReasoningFromString = (str) => {
  const res = extractReasoningFromText(String(str ?? ''));
  return { reasoning: res.reasoning || '', content: res.content || '' };
};

export const extractReasoningFromData = (data) => {
  if (!data || typeof data !== 'object') return '';
  const choice = Array.isArray(data.choices) ? data.choices[0] : null;
  const msg = choice?.message || choice?.delta || data;
  return String(msg?.reasoning_content || msg?.reasoning || msg?.thought || '');
};
