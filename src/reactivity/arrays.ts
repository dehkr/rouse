import { trigger } from 'alien-signals';
import type { AnyFn } from '../types';
import { getSignal, ITERATION_KEY } from './handlers';
import { batch, getRaw, reactive } from './reactive';
import { reportArrayEdit } from './tracking';

/** Array-method overrides keyed by name/symbol. */
export const methodIntercepts: Record<string | symbol, AnyFn> = {};

/**
 * Methods whose arguments are stored data rather than callbacks (functions passed here
 * are kept as data instead of wrapped).
 */
const DATA_ARG_METHODS = new Set(['concat', 'with', 'toSpliced']);

/**
 * Runs an array method on the unwrapped array while registering iteration tracking,
 * passing reactive items and `this` to callbacks. When `wrapResult` is true, re-wraps
 * returned array items in proxies.
 */
function runOnRaw(proxy: any[], method: string, args: any[], wrapResult = false) {
  const raw = trackedRaw(proxy);
  const isReduce = method === 'reduce' || method === 'reduceRight';
  const isData = DATA_ARG_METHODS.has(method);
  // `reduce` has no thisArg parameter; its second argument is the initial value.
  // Without a thisArg the callback gets the proxy, where native passes `undefined`.
  const thisArg = isReduce ? proxy : (args[1] ?? proxy);

  const wrappedArgs = args.map((arg) => {
    if (isData || typeof arg !== 'function') {
      return arg;
    }

    // Pass reduce accumulators through unproxied; they belong to the caller, not the array
    return isReduce
      ? (acc: any, item: any, index: number) =>
          arg.call(thisArg, acc, reactive(item), index, proxy)
      : (item: any, index: number) => arg.call(thisArg, reactive(item), index, proxy);
  });

  const result = raw[method](...wrappedArgs);

  if (wrapResult && Array.isArray(result)) {
    return result.map((item) => reactive(item));
  }

  return result;
}

/** Unwraps `proxy` to its raw array and subscribes to its iteration signal. */
function trackedRaw(proxy: any[]) {
  const raw = getRaw(proxy) as any;
  getSignal(raw, ITERATION_KEY)();
  return raw;
}

const MUTATORS = [
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
] as const;

for (const key of MUTATORS) {
  methodIntercepts[key] = function (this: any[], ...args: any[]) {
    return batch(() => {
      const raw = getRaw(this);
      const result = raw[key].apply(raw, args);

      getSignal(raw, 'length')(raw.length);
      trigger(getSignal(raw, ITERATION_KEY));

      reportArrayEdit(raw, args);
      // Return the proxy where native returns `this` so chained writes stay reactive
      return result === raw ? this : result;
    });
  };
}

const SEARCHERS = ['includes', 'indexOf', 'lastIndexOf'] as const;

for (const key of SEARCHERS) {
  methodIntercepts[key] = function (this: any[], ...args: any[]) {
    const raw = trackedRaw(this);
    let result = raw[key](...args);
    // Retry with unwrapped args in case a reactive proxy was passed to search
    if (result === -1 || result === false) {
      const rawArgs = args.map(getRaw);
      result = raw[key](...rawArgs);
    }
    return result;
  };
}

const ITERATORS = ['entries', 'keys', 'values', Symbol.iterator] as const;

for (const key of ITERATORS) {
  methodIntercepts[key] = function* (this: any[]) {
    const raw = trackedRaw(this);
    const iterator = raw[key]();
    for (const val of iterator) {
      yield reactive(val);
    }
  };
}

const CONSUMERS = [
  'at',
  'every',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'forEach',
  'reduce',
  'reduceRight',
  'some',
] as const;

for (const key of CONSUMERS) {
  methodIntercepts[key] = function (this: any[], ...args: any[]) {
    const result = runOnRaw(this, key, args);
    return reactive(result);
  };
}

const PRODUCERS = [
  'concat',
  'filter',
  'flat',
  'flatMap',
  'map',
  'slice',
  'toReversed',
  'toSorted',
  'toSpliced',
  'with',
] as const;

// Unlike `sort()`, `toSorted()`'s comparator receives a proxied first argument via `runOnRaw`
for (const key of PRODUCERS) {
  methodIntercepts[key] = function (this: any[], ...args: any[]) {
    return runOnRaw(this, key, args, true);
  };
}

const STRINGIFIERS = ['join', 'toString', 'toLocaleString'] as const;

for (const key of STRINGIFIERS) {
  methodIntercepts[key] = function (this: any[], ...args: any[]) {
    const raw = trackedRaw(this);
    return raw[key](...args);
  };
}
