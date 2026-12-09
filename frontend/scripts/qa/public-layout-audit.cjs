const assert = require('node:assert/strict');

// Checked public-page hierarchy and responsive geometry without submitting account forms.
module.exports = async ({ call, invoke, wait, shot, base, errors }) => {
  for (const route of [
    '',
    'features',
    'how-it-works',
    'scenarios',
    'faq',
    'login',
    'registration',
    '404',
  ]) {
    await call('Page.navigate', { url: `${base}/${route}` });
    await wait('document.querySelector("h1")');
    for (const width of [1440, 768, 390, 320]) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1040,
        deviceScaleFactor: 1,
        mobile: width < 800,
      });
      const layout = await invoke(() => {
        const heading = document.querySelector('h1');
        return {
          headings: document.querySelectorAll('h1').length,
          text: heading.textContent.trim(),
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          fontSize: parseFloat(getComputedStyle(heading).fontSize),
        };
      });
      assert.equal(layout.headings, 1, `Expected one main heading on /${route}`);
      assert(layout.text, `Missing heading on /${route}`);
      assert(!layout.overflow, `/${route} overflowed at ${width}px`);
      assert(layout.fontSize <= 52, `Heading was ${layout.fontSize}px on /${route} at ${width}px`);
      if ((!route || route === 'features') && [1440, 390].includes(width))
        await shot(`public-${route || 'home'}-${width}`);
    }
  }
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1040,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await call('Page.navigate', { url: `${base}/` });
  await wait('document.querySelector("#about")');
  assert.equal(
    await invoke(
      () => getComputedStyle(document.querySelector('#about'), '::before').animationName,
    ),
    'public-ambient-light',
  );
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  assert.equal(
    await invoke(
      () => getComputedStyle(document.querySelector('#about'), '::before').animationName,
    ),
    'none',
  );
  await invoke(() => document.querySelector('[data-theme-control]').click());
  await wait('document.documentElement.dataset.theme === "light"');
  await shot('public-home-light');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed eight public/auth pages at four widths, heading hierarchy, preserved ambient animation, reduced motion and light theme.',
  );
};
