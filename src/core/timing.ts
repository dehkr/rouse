/*
 * Timing is applied once, in `dispatchTrigger`, before a trigger is routed. A trigger
 * source that timed its own action would apply the strategy twice.
 *
 * `leading` and `trailing` are independent flags, and naming either opts out of the
 * strategy's default edges.
 */

import type { AnyFn, TriggerModifiers, VoidFn } from '../types';
import { warn } from './diagnostics';

/** Resolved timing options for debounce and throttle wrappers. */
interface TimingConfig {
  wait: number;
  leading: boolean;
  trailing: boolean;
  strategy: 'debounce' | 'throttle';
}

/** Callable function augmented with a `cancel` method for pending timers. */
interface TimedFn<T extends AnyFn> {
  (...args: Parameters<T>): void;
  cancel: VoidFn;
}

const DEFAULT_DEBOUNCE_MS = 300;
const DEFAULT_THROTTLE_MS = 150;

// The unit is optional. A number without one is milliseconds, as in `debounce-[300]`.
const TIME_REGEX = /^(\d*\.?\d+)(ms|s|m)?$/;

/**
 * Resolves a trigger's timing options into a strategy config, or `null` when the
 * trigger names no strategy.
 */
function getTimingConfig(options: TriggerModifiers): TimingConfig | null {
  const { debounce: debounceOpt, throttle: throttleOpt } = options;

  const strategy =
    debounceOpt !== undefined
      ? 'debounce'
      : throttleOpt !== undefined
        ? 'throttle'
        : null;
  if (!strategy) {
    return null;
  }

  const value = debounceOpt ?? throttleOpt;
  const explicitWait = value === undefined || value === true ? null : parseTime(value);

  // Unreadable waits fall back to the strategy default instead of 0, which would disable timing
  const wait =
    explicitWait ?? (strategy === 'throttle' ? DEFAULT_THROTTLE_MS : DEFAULT_DEBOUNCE_MS);

  // Without a named edge, debounce fires on the trailing edge only and throttle on both
  const named = options.leading !== undefined || options.trailing !== undefined;

  return {
    strategy,
    wait,
    leading: named ? !!options.leading : strategy === 'throttle',
    trailing: named ? !!options.trailing : true,
  };
}

/** Runs `fn` at the start or end of a burst of calls, or both. A pause of `wait` ms ends it. */
function debounce<T extends AnyFn>(
  fn: T,
  { wait, leading, trailing }: TimingConfig,
): TimedFn<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: Parameters<T> | undefined;

  const debounced = (...args: Parameters<T>) => {
    lastArgs = args;
    if (timer === undefined) {
      if (leading) {
        fn(...args);
        lastArgs = undefined;
      }
    } else {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = undefined;
      if (trailing && lastArgs) {
        fn(...lastArgs);
        lastArgs = undefined;
      }
    }, wait);
  };

  debounced.cancel = () => {
    clearTimeout(timer);
    timer = lastArgs = undefined;
  };

  return debounced as TimedFn<T>;
}

/** Runs `fn` at most once per `wait` ms, on the configured edges. */
function throttle<T extends AnyFn>(
  fn: T,
  { wait, leading, trailing }: TimingConfig,
): TimedFn<T> {
  let lastRun = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: Parameters<T> | undefined;

  const run = (args: Parameters<T>) => {
    fn(...args);
    lastRun = Date.now();
    clearTimeout(timer);
    timer = lastArgs = undefined;
  };

  const throttled = (...args: Parameters<T>) => {
    const elapsed = Date.now() - lastRun;
    lastArgs = args;

    if (elapsed >= wait) {
      if (leading) {
        run(args);
      } else if (trailing && !timer) {
        timer = setTimeout(() => run(lastArgs as Parameters<T>), wait);
      }
    } else if (trailing && !timer) {
      timer = setTimeout(() => run(lastArgs as Parameters<T>), wait - elapsed);
    }
  };

  throttled.cancel = () => {
    clearTimeout(timer);
    timer = lastArgs = undefined;
  };

  return throttled as TimedFn<T>;
}

/**
 * Wraps `fn` in the debounce or throttle that `options` names. Returns `null` if it names
 * neither, and the caller runs `fn` directly.
 */
export function applyTiming<T extends AnyFn>(
  fn: T,
  options: TriggerModifiers,
): TimedFn<T> | null {
  const config = getTimingConfig(options);
  if (!config) {
    return null;
  }

  return config.strategy === 'debounce' ? debounce(fn, config) : throttle(fn, config);
}

/**
 * Parses a duration into milliseconds. A string may end in `ms`, `s`, or `m`, and a value
 * without a unit is already milliseconds. An empty value gives `0`. Returns `null` and
 * warns if unreadable, which lets each caller pick its own fallback.
 *
 * @example
 * parseTime(500);     // 500
 * parseTime('500');   // 500
 * parseTime('500ms'); // 500
 * parseTime('5s');    // 5000
 * parseTime('1.5s');  // 1500
 * parseTime('0.5m');  // 30000
 * parseTime('5 sec'); // null
 */
export function parseTime(val?: string | number): number | null {
  if (!val) {
    return 0;
  }
  if (typeof val === 'number') {
    return val;
  }

  const normalized = val.trim().toLowerCase();
  const match = normalized.match(TIME_REGEX);

  if (!match) {
    if (__DEV__) {
      warn(`Invalid time value: '${val}'.`);
    }
    return null;
  }

  const [, amountStr = '0', unit] = match;
  const amount = parseFloat(amountStr);

  if (unit === 'm') {
    return amount * 60000;
  }
  return unit === 's' ? amount * 1000 : amount;
}
