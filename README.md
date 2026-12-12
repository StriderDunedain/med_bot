# Private med bot

Russian-language Telegram bot for two people. TypeScript, Cloudflare Workers, D1 and a minute cron. Use a separate alarm for important reminders. Delivery is best effort.

## Deploy from a trusted terminal

1. Stop the old Railway polling service and disable its GitHub auto-deploy. Existing meds.json has no trustworthy owner mapping. Keep it private and recreate courses manually. Use the same bot for its existing GIF IDs.
2. Install Node 24, then run:

       npm ci
       npm run check
       npm test
       npx wrangler login
       npx wrangler d1 create med-bot

3. Put the returned database UUID in wrangler.toml in place of REPLACE_WITH_D1_ID. Keep the DB binding named DB. Initialize the table and publish:

       npx wrangler d1 execute med-bot --remote --file=schema.sql
       npm run deploy

4. Set four Worker secrets using the hidden prompts below. The unconfigured Worker cannot accept updates. Generate DATA_KEY once with openssl rand -base64 32 and WEBHOOK_SECRET separately with openssl rand -hex 32. Save both in a password manager. USER_IDS contains your numeric Telegram ID followed by your friend's, comma separated, e.g. 123,456. Verify IDs privately. Order defines who may write letters. Do not reuse the database for a different pair.

       npx wrangler secret put DATA_KEY
       npx wrangler secret put USER_IDS
       npx wrangler secret put WEBHOOK_SECRET
       npx wrangler secret put TELEGRAM_BOT_TOKEN

5. In Bash enter the same Telegram and webhook secrets at the hidden prompts. Replace the URL with the trusted deployed Worker address.

       read -rs -p 'Bot token: ' TELEGRAM_BOT_TOKEN; echo
       read -rs -p 'Webhook secret: ' WEBHOOK_SECRET; echo
       export TELEGRAM_BOT_TOKEN WEBHOOK_SECRET
       node webhook.mjs https://YOUR-WORKER.workers.dev/telegram
       unset TELEGRAM_BOT_TOKEN WEBHOOK_SECRET

6. Both users send /start privately. Check timezone (default Europe/Vienna). Test a dummy course a few minutes ahead in both chats, check isolation, confirmation and follow-up. Confirm a third account gets no response. Test morning greetings and letters with consent before relying on the deployment.

## Behaviour

- /start and /cancel return to the menu. /delete requires confirmation. Telegram chat history and provider backups are separate.
- Up to 20 courses per person and 8 times per course. Enter 135 for Mon/Wed/Fri. Duration includes the start date and counts calendar days. Edits preserve course identity and history. Pause cancels pending follow-ups.
- Simple sends one message. Tracking adds taken/skip buttons. Persistent also nudges once after ten minutes and supports 1, 2, 5 hours or custom minutes. Snoozing only affects that occurrence. History shows the latest 30 tracked entries within 30 days. No response means unconfirmed.
- Names hidden on reminders by default. Use `/names` to show them or `/hide` to switch back. The eye button reveals a name in a popup. Menus, history and `/today` show names. Each user can send `/start` or `/help` to register chat commands. Same-minute reminders share a GIF in groups of up to eight, with individual tracking and follow-ups. Telegram bot chats are not end-to-end encrypted.
- /morning and /night set independent local schedules, initially off. Use /testmorning or /testnight for a preview. Enter 0 to disable or 00:00 for midnight. /menu opens a new panel.
- Only the first ID in USER_IDS can use /send (preview then confirm) or /letters (schedule). The second account enables letters under /settings. Immediate delivery needs no greeting schedule. Each scheduled letter replaces one greeting in its respective queue. Turning off consent clears both queues. Night greetings use the existing Telegram animation IDs in src/messages.ts. Morning animations come from gif_links.txt.
- Missing spring DST times are skipped. Repeated local minutes run once. Cron looks back four minutes within the current date. Events are claimed before Telegram sends to reduce duplicates. A crash or Telegram error can lose a notification or letter. Check logs for delivery failures. No automated dosing advice.

## Security model

D1 contains one versioned AES-256-GCM ciphertext with a fresh random 96-bit IV per write. A compare-and-swap update retries concurrent changes. The Worker reads both profiles in memory. Private chat, sender ID, owner-scoped lookups and a webhook secret gate access. D1 alone reveals approximate size and write activity. Authenticated encryption detects modifications but cannot prevent deletion or rollback of the whole row.

Keep the data key separate from database exports. Losing it loses access. Replacing the secret without decrypting and re-encrypting the record will break the bot. Anyone who can change Worker code can extract data or secrets. Protect Cloudflare and deployment access. This design is for two trusted accounts and small schedules. Large histories can hit Worker CPU or D1 row limits.
