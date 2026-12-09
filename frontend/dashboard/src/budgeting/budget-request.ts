// Bounded network waits without retrying writes whose server outcome could be uncertain.
export function budgetRequest(input: RequestInfo | URL, options: RequestInit = {}) {
  const timeout = AbortSignal.timeout(15000);
  return fetch(input, {
    ...options,
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
}
