# Security Notes

## API Keys

- This extension does **not** ship with API keys.
- Users must provide their own YouTube/OpenAI API keys.
- Keys are stored locally in the browser using `chrome.storage.local`.

## What Is Safe To Commit

- Source files (`manifest.json`, `background.js`, `content.js`, `popup.*`, docs).
- Build/config files that do not contain secrets.

## What Must Never Be Committed

- Real API keys.
- `.env` files containing secrets.
- Exported logs or debug dumps that include authorization headers.
- Screenshots that reveal key values.

## If A Key Is Exposed

1. Revoke/rotate the affected key immediately.
2. Remove exposed data from repository history if needed.
3. Create a new key with least-privilege restrictions.

## Recommended Key Restrictions

- YouTube Data API key:
  - Restrict to YouTube Data API only.
  - Add HTTP referrer restrictions where possible.
- OpenAI API key:
  - Use a separate key for this extension/testing.
  - Set usage limits/alerts in the OpenAI dashboard.

## Production Recommendation

For stronger security, move external API calls to a backend service and avoid direct client-side key usage.
