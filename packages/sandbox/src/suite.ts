// Boots a suite in the Figma sandbox: opens the UI, answers its calls and reports the selection.
import type { BaseApi, BootInfo, Handlers, RpcEvent, RpcRequest, RpcResponse, SelectionInfo } from '@ofp/shared';

export interface SuiteOptions<H extends Handlers> {
  width?: number;
  height?: number;
  handlers: H;
}

export function selectionInfo(): SelectionInfo {
  const sel = figma.currentPage.selection;
  const types: string[] = [];
  for (const n of sel) if (types.indexOf(n.type) === -1) types.push(n.type);
  return {
    count: sel.length,
    names: sel.slice(0, 3).map((n) => n.name),
    types,
    pageName: figma.currentPage.name,
  };
}

/** Push an event to the UI. Safe to call before the UI has finished loading: the UI ignores what it does not know. */
export function emit(event: string, data: unknown): void {
  const msg: RpcEvent = { rpc: 'evt', event, data };
  figma.ui.postMessage(msg);
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch (_e) {
    return 'Unknown error';
  }
}

export function startSuite<H extends Handlers>(options: SuiteOptions<H>): void {
  figma.showUI(__html__, { width: options.width ?? 360, height: options.height ?? 600, themeColors: true });

  const base: BaseApi = {
    boot(): BootInfo {
      return {
        command: figma.command || '',
        editorType: figma.editorType,
        selection: selectionInfo(),
        fileName: figma.root.name,
      };
    },
    'storage.get': (key: string) => figma.clientStorage.getAsync(key),
    'storage.set': (entry: { key: string; value: unknown }) => figma.clientStorage.setAsync(entry.key, entry.value),
    notify(entry: { message: string; error?: boolean }) {
      figma.notify(entry.message, { error: entry.error === true });
    },
    resize(size: { width: number; height: number }) {
      figma.ui.resize(Math.round(size.width), Math.round(size.height));
    },
    close() {
      figma.closePlugin();
    },
  };

  const all: Handlers = Object.assign({}, base as unknown as Handlers, options.handlers);

  figma.ui.onmessage = async (msg: RpcRequest) => {
    if (!msg || msg.rpc !== 'req') return;
    const reply = (res: Omit<RpcResponse, 'rpc' | 'id'>) => figma.ui.postMessage(Object.assign({ rpc: 'res', id: msg.id }, res));
    const handler = all[msg.method];
    if (!handler) {
      reply({ ok: false, error: `Unknown method: ${msg.method}` });
      return;
    }
    try {
      const result = await handler(msg.params);
      reply({ ok: true, result });
    } catch (err) {
      reply({ ok: false, error: errorText(err) });
    }
  };

  figma.on('selectionchange', () => emit('selection', selectionInfo()));
  figma.on('currentpagechange', () => emit('selection', selectionInfo()));
}
