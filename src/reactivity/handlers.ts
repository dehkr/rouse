import { computed, signal, trigger } from 'alien-signals';
import { methodIntercepts } from './arrays';
import { getRaw, proxiable, reactive, untracked } from './reactive';
import { propagateTracker, reportEdit } from './tracking';

export const ITERATION_KEY = Symbol(__DEV__ ? 'rz.iteration' : '');

const signalCache = new WeakMap<object, Map<string | symbol, any>>();
const computedCache = new WeakMap<object, Map<string | symbol, () => any>>();

export const handlers: ProxyHandler<object> = {
  get(target: object, key: string | symbol, receiver: object): any {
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
      return reactive(comp);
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
      return reactive(value);
    }
    return value;
  },

  set(
    target: Record<string | symbol, unknown>,
    key: string | symbol,
    value: unknown,
    receiver: object,
  ): boolean {
    // Delegate accessors via `Reflect.set`; falling through would read `target[key]` untracked
    const desc = Object.getOwnPropertyDescriptor(target, key);
    if (desc?.get || desc?.set) {
      return Reflect.set(target, key, value, receiver);
    }

    const hadKey = Object.hasOwn(target, key);
    const oldValue = target[key];

    value = getRaw(value);

    const result = Reflect.set(target, key, value, receiver);

    if (value !== oldValue) {
      const sig = getSignal(target, key);

      // Update signal on reference change or trigger on same-object mutation; read
      // untracked so a writing effect doesn't subscribe to the key it writes.
      if (value !== untracked(sig)) {
        sig(value);
      } else {
        trigger(sig);
      }

      reportEdit(target, key, value, desc);

      if (!hadKey || Array.isArray(target)) {
        trigger(getSignal(target, ITERATION_KEY));
      }
    }
    return result;
  },

  ownKeys(target: Record<string | symbol, unknown>): (string | symbol)[] {
    getSignal(target, Array.isArray(target) ? 'length' : ITERATION_KEY)();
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
 * Returns the computed for an accessor on `target`, bound to `receiver` so `this`
 * tracks through the proxy.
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
