# chatapp
WhatsApp-style chat demo: typing indicator, statuses, groups, offline queue, file sharing, voice/video calls.

## Setup
1. Create a Firebase project with a Realtime Database.
2. Enable Authentication > Anonymous.
3. Paste your web config into `js/firebase-config.js`.
4. Publish `database.rules.json` in the database Rules tab.

## Run locally
`python -m http.server 8000`, then open http://localhost:8000

Demo only: names are not password-protected.
