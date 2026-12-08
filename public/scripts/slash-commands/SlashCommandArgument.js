/** SillyTavern SlashCommandArgument ESM shim for extensions */
export const ARGUMENT_TYPE = {
  STRING: 'string',
  NUMBER: 'number',
  BOOLEAN: 'boolean',
  LIST: 'list',
  DICTIONARY: 'dictionary',
  RANGE: 'range',
  CLOSURE: 'closure',
  VARIABLE_NAME: 'variable',
};

export class SlashCommandArgument {
  constructor(props = {}) { Object.assign(this, props); }
  static fromProps(props = {}) { return new SlashCommandArgument(props); }
}

export class SlashCommandNamedArgument {
  constructor(props = {}) { Object.assign(this, props); }
  static fromProps(props = {}) { return new SlashCommandNamedArgument(props); }
}

export default { ARGUMENT_TYPE, SlashCommandArgument, SlashCommandNamedArgument };
