const { defineConfig } = require('@playwright/test');

// Chrome 151+ has web APIs that Playwright's bundled Chromium 148 lacks, and one of them used to leak the preview.
// `npm run test:chrome` therefore runs everything in the installed Chrome.
const channel = process.env.CNP_CHANNEL;

module.exports = defineConfig({
    testDir: 'tests',
    outputDir: 'tests/results',
    // One worker: the OS clipboard is shared by every browser window
    workers: 1,
    fullyParallel: false,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    // No retries: an intermittent leak is still a leak
    retries: 0,
    reporter: [
        ...process.env.CI ? [['github']] : [],
        ['list'],
        ['html', { open: 'never', outputFolder: 'tests/report' }],
    ],
    use: {
        // Trace DOM snapshots evaluate scripts as a user gesture, which would hide activation bugs
        trace: { mode: 'retain-on-failure', snapshots: false, screenshots: true },
        screenshot: 'only-on-failure',
    },
    projects: channel
        ? [{ name: channel, use: { browserName: 'chromium', channel } }]
        : [
            { name: 'chromium', use: { browserName: 'chromium' } },
            { name: 'firefox', use: { browserName: 'firefox' } },
        ],
});
