// Completed email recovery without storing passwords or reset codes in browser storage or URLs.
const requestForm = document.getElementById('reset-request-form') as HTMLFormElement | null;
const completeForm = document.getElementById('reset-complete-form') as HTMLFormElement | null;
const resetStatus = document.getElementById('reset-status');
const resetError = document.getElementById('reset-error');
let resetRequest: AbortController | null = null;
const field = (id: string) => document.getElementById(id) as HTMLInputElement;

async function resetCall(route: string, values: Record<string, string>) {
  const controller = new AbortController();
  resetRequest = controller;
  try {
    const response = await fetch(`/api/v1/auth/${route}`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        typeof body?.message === 'string'
          ? body.message
          : 'The request could not be completed. Try again.',
      );
  } finally {
    if (resetRequest === controller) resetRequest = null;
  }
}
function notice(message = '', error = '') {
  if (resetStatus) resetStatus.textContent = message;
  if (resetError) resetError.textContent = error;
}
window.addEventListener('pagehide', () => resetRequest?.abort());
window.addEventListener('pageshow', () => {
  for (const id of ['reset-code', 'reset-password', 'reset-confirm']) {
    const input = document.getElementById(id) as HTMLInputElement | null;
    if (input) input.value = '';
  }
});

requestForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (resetRequest || !requestForm.reportValidity()) return;
  const button = field('request-reset-button');
  button.disabled = true;
  notice();
  try {
    await resetCall('forgot-password', { email: field('reset-email').value.trim() });
    // Used the same response for registered and unknown addresses to avoid account enumeration.
    notice('If an account matches this email, a reset code has been sent. Enter it below.');
    if (completeForm) completeForm.hidden = false;
    field('reset-code').focus();
  } catch (error) {
    notice('', error instanceof Error ? error.message : 'The reset code could not be requested.');
  } finally {
    button.disabled = false;
  }
});
completeForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (resetRequest || !completeForm.reportValidity()) return;
  const password = field('reset-password').value;
  const bytes = new TextEncoder().encode(password).length;
  if (Array.from(password).length < 12 || bytes > 72)
    return notice(
      '',
      'Use at least 12 characters and at most 72 UTF-8 bytes. A longer, unique password is recommended.',
    );
  if (password !== field('reset-confirm').value)
    return notice('', 'The new passwords do not match.');
  if (!/^\d{6}$/.test(field('reset-code').value))
    return notice('', 'Enter the six-digit reset code.');
  const button = field('complete-reset-button');
  button.disabled = true;
  notice();
  try {
    await resetCall('reset-password', {
      email: field('reset-email').value.trim(),
      token: field('reset-code').value,
      password,
    });
    for (const id of ['reset-code', 'reset-password', 'reset-confirm']) field(id).value = '';
    completeForm.hidden = true;
    notice(
      'Password updated. Sign in with your new password. Existing sessions have been signed out.',
    );
    document.getElementById('username')?.focus();
  } catch (error) {
    notice('', error instanceof Error ? error.message : 'The password could not be updated.');
  } finally {
    button.disabled = false;
  }
});
