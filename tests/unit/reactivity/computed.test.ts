import { effect, signal } from 'alien-signals';
import { expect, it, vi } from 'vite-plus/test';
import { computed } from '../../../src/index';

it('caches the value until something it read changes', () => {
  const count = signal(1);
  const fn = vi.fn(() => count() * 2);
  const double = computed(fn);
  expect([double(), double()]).toEqual([2, 2]);
  expect(fn).toHaveBeenCalledOnce();
  count(2);
  expect(double()).toBe(4);
});

it('throws on every read until it recovers, without re-running the function', () => {
  const ok = signal(false);
  const fn = vi.fn(() => {
    if (!ok()) {
      throw new Error('boom');
    }
    return 'fine';
  });
  const value = computed(fn);
  expect(value).toThrow('boom');
  expect(value).toThrow('boom');
  expect(fn).toHaveBeenCalledOnce();
  ok(true);
  expect(value()).toBe('fine');
});

it('re-runs an effect that catches the error once it recovers', () => {
  const ok = signal(true);
  const value = computed(() => {
    if (!ok()) {
      throw new Error('boom');
    }
    return 'fine';
  });
  const seen: string[] = [];
  const stop = effect(() => {
    try {
      seen.push(value());
    } catch {
      seen.push('error');
    }
  });
  ok(false);
  ok(true);
  stop();
  expect(seen).toEqual(['fine', 'error', 'fine']);
});
