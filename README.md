# Invoice follow-up

A free app that helps small businesses follow up unpaid invoices and unanswered quotes. It shows who to remind today and writes the email. You press send yourself.

**[Open the app](https://mccarthykayle-glitch.github.io/invoice-follow-up-app/)**

## Or download it

1. Download `index.html`.
2. Open it in a browser on a computer. There is nothing to install, and it works offline.
3. Try it with the made-up customers, then clear them and add your own.

Everything you type stays in your browser. Clearing your browser data erases it, so use the backup button.

The app does not know when money arrives. Check your bank before you send a reminder.

## The agent for Microsoft Edge and Google Chrome

The same rules as a browser extension. The agent sits beside your tabs, finds what is due, writes each reminder and queues it. Every hour it checks again and shows the number due on its button. It never sends an email itself.

**Install it**

1. [Download the ZIP file](https://github.com/mccarthykayle-glitch/invoice-follow-up-app/archive/refs/heads/main.zip) and unzip it. Keep the folder, because the browser runs the agent from it.
2. Open `edge://extensions` in Edge or `chrome://extensions` in Chrome, and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder named `extension` inside the unzipped folder.
4. Click the extensions (puzzle) button, then **Invoice follow-up agent**.

It needs Edge or Chrome 116 or later on a computer. It does not update itself: to update, replace the files in the folder and click the reload arrow on the extensions page.

**Use Claude with it (optional)**

- **With a Claude account, such as Pro:** press **Copy for Claude chat**, paste into the chat, and paste the answers back.
- **With an API key:** press **Write with Claude**. Claude rewrites each email or suggests waiting, and puts the result in the queue. Anthropic charges you for this, and a Claude Pro plan does not cover it.

**For developers:** the code is in `extension/`, and the Claude part is built from `agent-src/` with `npm install` and `npm run build`. `npm test` checks the rules.

---

Free to use, not open source: see [LICENSE.md](LICENSE.md). Also see [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).
