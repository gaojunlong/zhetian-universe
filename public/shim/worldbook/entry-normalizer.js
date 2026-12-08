/**
 * 世界书条目格式规范化（对齐 JS-Slash-Runner 4.12.2 WorldbookEntry，同时兼容 SillyTavern Lorebook comment 字段）
 */
export const POS_TO_TYPE = {
  0: 'before_character_definition',
  1: 'after_character_definition',
  2: 'before_author_note',
  3: 'after_author_note',
  4: 'at_depth',
  5: 'before_example_messages',
  6: 'after_example_messages',
  7: 'outlet',
  before_char: 'before_character_definition',
  after_char: 'after_character_definition',
  before_character_definition: 'before_character_definition',
  after_character_definition: 'after_character_definition',
  before_author_note: 'before_author_note',
  after_author_note: 'after_author_note',
  ANTop: 'before_author_note',
  ANBottom: 'after_author_note',
  at_depth: 'at_depth',
  atDepth: 'at_depth',
  before_example_messages: 'before_example_messages',
  after_example_messages: 'after_example_messages',
  EMTop: 'before_example_messages',
  EMBottom: 'after_example_messages',
  outlet: 'outlet',
};

export const ROLE_NUM_TO_STR = { 0: 'system', 1: 'user', 2: 'assistant' };

export function toOfficialEntry(raw, enabledOverride = null, content = '') {
  if (raw && raw.strategy && raw.position && typeof raw.position === 'object') {
    const resolvedName = String(raw.name ?? raw.comment ?? '');
    const resolvedEnabled = enabledOverride !== null ? Boolean(enabledOverride) : Boolean(raw.enabled);
    return {
      ...raw,
      uid: Number(raw.uid ?? 0),
      name: resolvedName,
      comment: String(raw.comment ?? resolvedName),
      enabled: resolvedEnabled,
      content: content !== '' ? content : String(raw.content ?? ''),
    };
  }
  const ext = raw.extensions && typeof raw.extensions === 'object' ? raw.extensions : {};
  const rawPos = (ext.position !== undefined && ext.position !== null) ? ext.position : raw.position;
  const posType = POS_TO_TYPE[rawPos] || 'before_character_definition';
  const roleStr = typeof raw.role === 'string' ? raw.role : (ROLE_NUM_TO_STR[raw.role] || 'system');
  const resolvedEnabled = enabledOverride !== null
    ? Boolean(enabledOverride)
    : (raw.enabled !== undefined ? Boolean(raw.enabled) : (raw.disable !== undefined ? !raw.disable : true));
  const resolvedKeys = Array.isArray(raw.keys) ? [...raw.keys] : (Array.isArray(raw.key) ? [...raw.key] : []);
  const resolvedSecKeys = Array.isArray(raw.secondary_keys)
    ? [...raw.secondary_keys]
    : (Array.isArray(raw.keysecondary) ? [...raw.keysecondary] : []);
  const rawSelLogic = raw.selectiveLogic ?? ext.selectiveLogic ?? 0;
  const rawProb = raw.probability ?? ext.probability;
  const useProb = raw.useProbability ?? ext.useProbability;
  const resolvedProb = useProb === false ? 100 : (rawProb != null && Number.isFinite(Number(rawProb)) ? Number(rawProb) : 100);
  const resolvedName = String(raw.name ?? raw.comment ?? '');
  return {
    uid: Number(raw.uid ?? 0),
    name: resolvedName,
    comment: String(raw.comment ?? resolvedName),
    enabled: resolvedEnabled,
    strategy: {
      type: raw.constant ? 'constant' : 'selective',
      keys: resolvedKeys,
      keys_secondary: {
        logic: ['and_any', 'not_all', 'not_any', 'and_all'][Number(rawSelLogic)] || (typeof rawSelLogic === 'string' ? rawSelLogic : 'and_any'),
        keys: resolvedSecKeys,
      },
      scan_depth: raw.scanDepth ?? raw.scan_depth ?? ext.scan_depth ?? 'same_as_global',
      case_sensitive: raw.caseSensitive ?? raw.case_sensitive ?? ext.case_sensitive ?? null,
      match_whole_words: raw.matchWholeWords ?? raw.match_whole_words ?? ext.match_whole_words ?? null,
      use_regex: Boolean(raw.use_regex ?? ext.use_regex),
    },
    position: {
      type: posType,
      role: roleStr,
      depth: Number(raw.depth ?? ext.depth ?? 4),
      order: Number(raw.insertion_order ?? raw.order ?? 100),
    },
    content: content || String(raw.content ?? ''),
    probability: resolvedProb,
    recursion: {
      prevent_incoming: Boolean(raw.excludeRecursion ?? raw.exclude_recursion ?? ext.exclude_recursion ?? false),
      prevent_outgoing: Boolean(raw.preventRecursion ?? raw.prevent_recursion ?? ext.prevent_recursion ?? false),
      delay_until: raw.delayUntilRecursion ?? ext.delay_until_recursion ?? null,
    },
    effect: {
      sticky: null,
      cooldown: null,
      delay: null,
    },
    extra: raw.extra || {},
  };
}
