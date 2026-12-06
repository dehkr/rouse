import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { RouseApp } from '../../../src/app';
import { resolveRequestConfig } from '../../../src/net/config';

afterEach(() => {
  vi.restoreAllMocks();
});

const app = {
  config: { timeout: 8000, credentials: 'same-origin', headers: {} },
} as RouseApp;

const resolve = (request: string) => {
  const el = document.createElement('button');
  el.setAttribute('data-rz-request', request);
  return resolveRequestConfig(el, app);
};

describe('resolveRequestConfig', () => {
  it('overrides the app timeout with a readable one', () => {
    expect(resolve('timeout: 5s').timeout).toBe(5000);
  });

  it('keeps the app timeout when the timeout is unreadable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(resolve('timeout: 5 sec').timeout).toBe(8000);
    expect(warn).toHaveBeenCalledOnce();
  });
});
