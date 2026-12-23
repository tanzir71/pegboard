// Wire format shared by the sandbox (main thread) and the UI iframe.
// The UI calls named handlers that live in the sandbox; the sandbox can push events back.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Handlers = Record<string, (params: any) => unknown>;

export interface RpcRequest {
  rpc: 'req';
  id: number;
  method: string;
  params: unknown;
}

export interface RpcResponse {
  rpc: 'res';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface RpcEvent {
  rpc: 'evt';
  event: string;
  data: unknown;
}

export type RpcMessage = RpcRequest | RpcResponse | RpcEvent;

/** What the sandbox reports about the current selection. Kept small: it is sent on every change. */
export interface SelectionInfo {
  count: number;
  /** Up to the first few layer names, for the footer readout. */
  names: string[];
  types: string[];
  pageName: string;
}

/** Returned once when the UI boots. */
export interface BootInfo {
  /** The manifest menu command that opened the plugin, or '' for the default entry. */
  command: string;
  editorType: string;
  selection: SelectionInfo;
  fileName: string;
}

/** Handlers every suite gets for free from startSuite(). */
export interface BaseApi {
  boot(): BootInfo;
  'storage.get'(key: string): Promise<unknown>;
  'storage.set'(entry: { key: string; value: unknown }): Promise<void>;
  notify(entry: { message: string; error?: boolean }): void;
  resize(size: { width: number; height: number }): void;
  close(): void;
}
