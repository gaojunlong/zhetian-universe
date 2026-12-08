// SillyTavern /scripts/slash-commands/SlashCommandAbortController.js ESM 兼容层
export class SlashCommandAbortController extends AbortController {
  constructor() {
    super();
    this.isQuiet = false;
  }
  get isAborted() {
    return Boolean(this.signal?.aborted);
  }
  abort(reason, isQuiet = false) {
    this.isQuiet = Boolean(isQuiet);
    try {
      super.abort(reason);
    } catch (_) {}
  }
}

export default SlashCommandAbortController;
