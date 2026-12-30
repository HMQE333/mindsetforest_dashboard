# Save to Grove (Chrome extension)

It only saves: the page (icon or Alt+G), a quick note (Alt+N), a picture, link or selected text (right-click).

- `pnpm run build` puts the ZIP on the site as `/save-to-grove.zip`; Settings links to it. Raise `version` in package.json when the extension changes.
- `pnpm run pack:extension` writes `dist-extension/save-to-grove/` and the same as a ZIP. In Chrome: `chrome://extensions`, Developer mode, Load unpacked.
- `pnpm run walk:extension` packs it against the test database and drives it in a real Chrome.
- `worker.ts` is the only part that talks to the database. What is saved is written to a queue first and leaves it once the database has it.
- `panel.html` is the only page: framed in the site after a save, in its own window where Chrome allows no frame, and the options page. A password is asked for only on the options page, never inside a site.
