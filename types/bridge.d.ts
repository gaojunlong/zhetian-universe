/**
 * 「斗罗宇宙」跨层全局契约声明（Android WebView Bridge + SillyTavern / JS-Slash-Runner Shim）
 * 所有在 window 上挂载的跨模块共享能力均应在此登记，避免隐式全局依赖漂移。
 */

interface DouluoAndroidBridge {
  /** 通过 Android ACTION_CREATE_DOCUMENT 系统文件选择器保存 Base64 内容 */
  saveFile(filename: string, mimeType: string, base64Data: string): boolean;
  /** 同步 AI 生成状态以驱动原生前台保活服务与表情差分悬浮球 */
  setGenerationState?(state: 'generating' | 'done' | 'idle' | string): void;
  /** 查询原生保活与权限状态 JSON */
  getKeepAliveStatus?(): string;
  /** 更新原生保活与悬浮球开关 */
  setKeepAliveOptions?(keepAliveEnabled: boolean, floatingEnabled: boolean): void;
  requestOverlayPermission?(): void;
  requestNotificationPermission?(): void;
  /** 原生自建 OTA 状态与操作接口 */
  getOtaStatus?(): string;
  setOtaBaseUrl?(url: string): string;
  checkOtaUpdate?(): void;
  applyWebOtaUpdate?(bundleUrl: string, sha256: string, webVersion: string, webBuild: string): void;
  resetOtaToBuiltin?(): void;
  openExternalUrl?(url: string): void;
  /** 可选：读取原生运行环境元信息 */
  getDeviceInfo?(): string;
}

interface MacroRegistryEntry {
  name: string;
  handler: (...args: any[]) => any;
  description?: string;
}

interface Window {
  DouluoAndroid?: DouluoAndroidBridge;
  /** 统一大容量持久化存储实例（供 local-api-proxy 与 globals-bridge 同步访问） */
  __dlKvStore?: {
    cache: Map<string, any>;
    getSync: (key: string, fallback?: any) => any;
    set: (key: string, val: any, delayMs?: number) => void;
    remove: (key: string) => void;
    keys: () => string[];
    keysWithPrefix: (prefix: string) => string[];
    flush: () => Promise<void>;
    flushPending: () => Promise<boolean>[];
  };
  /** 统一宏注册表（getContext().registerMacro 与 MacrosParser.registerMacro 共享） */
  __dlMacroRegistry?: Map<string, MacroRegistryEntry> | Record<string, any>;
  /** 原生 onPause / 页面卸载前触发的异步存储落盘钩子 */
  __dlFlushStorage?: () => Promise<void> | void;
  /** 原生返回键拦截钩子（返回 true 表示已由前端弹层消费） */
  __dlHandleBack?: () => boolean;
  /** 主聊天生成、续写与切分支全局桥接钩子 */
  __dlRunAiGeneration?: (opts?: { mode?: string; emitUserIdx?: number }) => Promise<void>;
  __dlTriggerMainSend?: (text?: string) => Promise<void>;
  __dlTriggerContinue?: () => Promise<void> | void;
  __dlSwipeMessage?: (mesIdx: number, deltaOrTarget: number, isAbsolute?: boolean) => Promise<void>;
  __dlRenderSingleMessage?: (mesIdx: number, opts?: { scrollBottom?: boolean; scrollToTop?: boolean }) => Promise<void>;
  __dlReloadCurrentChat?: (opts?: { scrollBottom?: boolean; emitUserIdx?: number }) => Promise<void>;
  __dlDoNewChat?: () => Promise<void>;
  /** SillyTavern 兼容上下文 */
  SillyTavern?: {
    getContext: () => Record<string, any>;
    [key: string]: any;
  };
  /** JS-Slash-Runner / TavernHelper 兼容层 */
  TavernHelper?: Record<string, any>;
  eventSource?: {
    on: (event: string, fn: (...args: any[]) => any) => any;
    once: (event: string, fn: (...args: any[]) => any) => any;
    off: (event: string, fn: (...args: any[]) => any) => any;
    emit: (event: string, ...args: any[]) => Promise<any> | any;
    [key: string]: any;
  };
  event_types?: Record<string, string>;
}
