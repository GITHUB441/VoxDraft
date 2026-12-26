/**
 * 测试用的 obsidian 模块替身
 *
 * 只实现网络请求，测试用例通过 stub.handler 决定每次请求的返回内容，
 * 这样无需真实密钥就能验证请求地址、请求头和错误处理。
 */

export interface StubRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export const stub = {
  /** 收到的请求，按顺序排列 */
  calls: [] as StubRequest[],
  handler: async (_req: StubRequest): Promise<unknown> => ({
    status: 200,
    json: {},
  }),
};

export function requestUrl(req: StubRequest): Promise<unknown> {
  stub.calls.push(req);
  return stub.handler(req);
}

export class Notice {}
export class Plugin {}
export class PluginSettingTab {}
export class Setting {}
export function addIcon(): void {}
