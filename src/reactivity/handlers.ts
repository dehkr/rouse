import { signal, trigger } from 'alien-signals';
import { methodIntercepts } from './arrays';
import { computed } from './computed';
import { batch, getRaw, proxiable, toReactive, untracked } from './reactive';
import { propagateTracker, reportEdit } from './tracking';

export const ITERATION_KEY = Symbol(__DEV__ ? 'rz.iteration' : '');

const signalCache = new WeakMap<object, Map<string | symbol, any>>();
const computedCache = new WeakMap<object, Map<string | symbol, () => any>>();

export const handlers: ProxyHandler<object> = {
  get(target: object, key: string | symbol, receiver: object): any {
    // Block prototype pollution. A merge patch with a `__proto__` key reads it from the store
    // and recurses into the result, which must not be `Object.prototype`.
    if (key === '__proto__') {
      return target;
    }

    const isArray = Array.isArray(target);
    if (isArray && Object.hasOwn(methodIntercepts, key)) {
      return Reflect.get(methodIntercepts, key, receiver);
    }

    const desc = Object.getOwnPropertyDescriptor(target, key);
    if (desc?.get) {
      const comp = getComputed(target, key, desc.get, receiver)();
      return toReactive(comp);
    }

    // Array indices are positions, not identities, and mutators bypass per-index
    // signals. Track the iteration signal and read the slot directly.
    let value;
    if (isArray && isIndex(key)) {
      getSignal(target, ITERATION_KEY)();
      value = Reflect.get(target, key);
    } else {
      value = getSignal(target, key)();
    }

    if (proxiable(value)) {
      propagateTracker(target, key, value, desc);
      return toReactive(value);
    }
    return value;
  },

  set(
    target: Record<string | symbol, unknown>,
    key: string | symbol,
    value: unknown,
    receiver: object,
  ): boolean {
    // Leave accessors to `Reflect.set`. The path below reads `target[key]`, which would run
    // the getter on every write, with the raw object as `this`.
    const desc = Object.getOwnPropertyDescriptor(target, key);
    if (desc?.get || desc?.set) {
      return Reflect.set(target, key, value, receiver);
    }

    const hadKey = Object.hasOwn(target, key);
    const oldValue = target[key];
    const isArray = Array.isArray(target);
    const oldLength = isArray ? target.length : 0;

    value = getRaw(value);

    const result = Reflect.set(target, key, value, receiver);

    if (value !== oldValue) {
      batch(() => {
        const sig = getSignal(target, key);

        // The signal can already hold `value`, as when it was just created or the raw
        // object was written behind the proxy. `sig(value)` would then do nothing, so
        // trigger instead. Read it untracked, or a writing effect would subscribe to the
        // key it writes.
        if (value !== untracked(sig)) {
          sig(value);
        } else {
          trigger(sig);
        }

        // An index write past the end grows `length` without the set trap
        if (isArray && target.length !== oldLength) {
          getSignal(target, 'length')(target.length);
        }

        reportEdit(target, key, value, desc);

        if (!hadKey || isArray) {
          trigger(getSignal(target, ITERATION_KEY));
        }
      });
    }
    return result;
  },

  ownKeys(target: Record<string | symbol, unknown>): (string | symbol)[] {
    // Arrays too: filling or deleting a hole changes the keys but not `length`
    getSignal(target, ITERATION_KEY)();
    return Reflect.ownKeys(target);
  },

  deleteProperty(target, key) {
    const hadKey = Object.hasOwn(target, key);
    const result = Reflect.deleteProperty(target, key);

    if (result && hadKey) {
      getSignal(target, key)(undefined);
      trigger(getSignal(target, ITERATION_KEY));

      reportEdit(target, key);
    }
    return result;
  },

  has(target, key) {
    // Track missing keys too so effects re-run if they are added later
    getSignal(target, Array.isArray(target) && isIndex(key) ? ITERATION_KEY : key)();
    return Reflect.has(target, key);
  },
};

/** Checks whether `key` is a canonical array index (`'0'` to `'4294967294'`). */
function isIndex(key: string | symbol): boolean {
  return typeof key === 'string' && key !== '4294967295' && String(+key >>> 0) === key;
}

/** Returns the signal for `key` on `target`, creating it lazily. */
export function getSignal(target: object, key: string | symbol) {
  const props = propsOf(signalCache, target);
  let sig = props.get(key);
  if (!sig) {
    sig = signal(Reflect.get(target, key));
    props.set(key, sig);
  }
  return sig;
}

/**
 * Returns the cached computed for an accessor on `target`. It calls the getter on
 * `receiver`, which tracks reads made through `this`.
 */
function getComputed(
  target: object,
  key: string | symbol,
  getter: () => any,
  receiver: object,
) {
  const props = propsOf(computedCache, target);
  let comp = props.get(key);
  if (!comp) {
    comp = computed(() => getter.call(receiver));
    props.set(key, comp);
  }
  return comp;
}

/** Returns `target`'s per-key map in `cache`, creating it on first use. */
function propsOf<V>(
  cache: WeakMap<object, Map<string | symbol, V>>,
  target: object,
): Map<string | symbol, V> {
  let props = cache.get(target);
  if (!props) {
    props = new Map();
    cache.set(target, props);
  }
  return props;
}
