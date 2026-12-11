/* IE Engineer Workbench - Cross-Module Event Bus (UMD) */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IEEventBus = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var listeners = Object.create(null);

  function on(eventName, handler) {
    if (!eventName || typeof handler !== 'function') return function () {};
    if (!listeners[eventName]) listeners[eventName] = [];
    listeners[eventName].push(handler);
    return function unsubscribe() {
      off(eventName, handler);
    };
  }

  function once(eventName, handler) {
    var offFn = on(eventName, function wrapped(payload) {
      offFn();
      handler(payload);
    });
    return offFn;
  }

  function off(eventName, handler) {
    var list = listeners[eventName];
    if (!list) return;
    if (!handler) {
      delete listeners[eventName];
      return;
    }
    listeners[eventName] = list.filter(function (fn) {
      return fn !== handler;
    });
  }

  function emit(eventName, payload) {
    var list = listeners[eventName];
    if (!list || !list.length) return 0;
    var snapshot = list.slice();
    var count = 0;
    for (var i = 0; i < snapshot.length; i++) {
      try {
        snapshot[i](payload);
        count++;
      } catch (err) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[IEEventBus]', eventName, err);
        }
      }
    }
    return count;
  }

  function clear() {
    listeners = Object.create(null);
  }

  return {
    on: on,
    once: once,
    off: off,
    emit: emit,
    clear: clear
  };
});
