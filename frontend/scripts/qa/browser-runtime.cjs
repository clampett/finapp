// Passed browser arguments as CDP data rather than interpolating them into JavaScript source.
function browserRuntime(call) {
  function resultValue(result) {
    if (result.exceptionDetails)
      throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  return {
    async test(expression) {
      // Tested DOM references without serializing their cyclic object graphs or constructing wrapper code.
      const result = await call('Runtime.evaluate', { expression, awaitPromise: true });
      if (result.exceptionDetails) resultValue(result);
      const remote = result.result;
      if (remote.objectId) {
        await call('Runtime.releaseObject', { objectId: remote.objectId }).catch(() => {});
        return true;
      }
      return (
        Boolean(remote.value) || ['Infinity', '-Infinity'].includes(remote.unserializableValue)
      );
    },
    async evaluate(expression) {
      return resultValue(
        await call('Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: true,
        }),
      );
    },
    async invoke(fn, ...args) {
      if (typeof fn !== 'function') throw new TypeError('Expected a browser function');
      // Acquired a fresh realm after navigation/reload; released its remote handle after each call.
      const realm = await call('Runtime.evaluate', { expression: 'globalThis' });
      const objectId = realm.result.objectId;
      if (!objectId) throw new Error('Browser execution context unavailable');
      try {
        return resultValue(
          await call('Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: fn.toString(),
            arguments: args.map((value) => ({ value })),
            returnByValue: true,
            awaitPromise: true,
          }),
        );
      } finally {
        await call('Runtime.releaseObject', { objectId }).catch(() => {});
      }
    },
  };
}
module.exports = { browserRuntime };
