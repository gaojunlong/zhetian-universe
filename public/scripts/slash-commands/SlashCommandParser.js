/** SillyTavern SlashCommandParser ESM shim for extensions (e.g. ST-BaiBai-Book) */
export const SlashCommandParser = {
  commands: {},
  addCommandObject(cmd) {
    if (!cmd || !cmd.name) return;
    this.commands[cmd.name] = cmd;
    if (Array.isArray(cmd.aliases)) {
      for (const a of cmd.aliases) {
        if (a) this.commands[a] = cmd;
      }
    }
  },
};
export default SlashCommandParser;
