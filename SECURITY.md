# Security

Leafmark opens files from anywhere, so security problems matter. Thank you for reporting them responsibly.

## Reporting a problem

Please **don't** open a public issue for a security problem. Instead, use GitHub's private reporting: go to the [Security tab](https://github.com/satheez/leafmark/security) and choose **Report a vulnerability**.

Include what you found, how to reproduce it (a Markdown file helps), and which version and system you used. You'll get a reply as soon as possible, and credit in the release notes if you'd like.

## How Leafmark handles documents

- Scripts in Markdown files never run. Raw HTML is cleaned before it's shown, and the preview runs under a strict content security policy.
- A document can show images and media from your computer, but it can't read other files.
- Leafmark makes no network connections of its own: no accounts, analytics or update checks. A document can show images from the web when it links to them.
- Links open in your browser only when you click them.

## Supported versions

Security fixes go into the latest release.
