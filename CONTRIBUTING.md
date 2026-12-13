# Contributing to Leafmark

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug

[Open an issue](https://github.com/satheez/leafmark/issues/new/choose) and include:

- Mac or Windows, and the system version (for example macOS 15.2, or Windows 11 24H2)
- The Leafmark version (Mac: Leafmark → About Leafmark; Windows: Menu → About Leafmark)
- What went wrong, and if you can, a small Markdown file that shows it
- On Windows, anything in `%APPDATA%\Leafmark\errors.log`

## Making a change

1. Fork the repository and create a branch from `main`.
2. Build and try your change:
   - Mac: `cd mac && ./build.sh --run` (see [mac/README.md](mac/README.md))
   - Windows: `./windows/build.ps1 -Run` (see [windows/README.md](windows/README.md))
   - Renderer (shared by both apps): `cd renderer && npm install && npm run build`, then check with `npm install && npm test` from the repository root
3. Keep the two apps in step where it makes sense. If you add a feature to one, say in the pull request whether the other needs it too.
4. Open a pull request describing what changed and why. The GitHub build checks that both apps still build, starts the Windows app, and runs the renderer checks.

## Style

- Follow the style of the code around your change.
- Keep Leafmark small and focused on reading and writing Markdown. Features that need an account, a server or an internet connection don't fit.
- Write interface text in plain, short sentences, the way the rest of the app does.
- Leafmark's code, styles and icon are original work. Don't copy code from other apps; use open source libraries under compatible licences and list them in THIRD_PARTY_NOTICES.md (`node scripts/collect-notices.mjs`).

By contributing, you agree that your work is released under the [MIT licence](LICENSE).
