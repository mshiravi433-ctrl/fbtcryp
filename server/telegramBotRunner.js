/** Dedicated long-running bot service. Run on the operator's persistent host,
 * never in a cron/CI loop. Does not start the trading API or deploy contracts. */
import 'dotenv/config';
import { startBot } from './bot.js';
import { normalizeBotToken } from './telegramAuth.js';
const token = normalizeBotToken(process.env.TELEGRAM_BOT_TOKEN);
if (!token) {
  console.error(
    'TELEGRAM_BOT_TOKEN is required in the service environment. Never paste it into chat.'
  );
  process.exitCode = 1;
} else {
  startBot({
    token,
    webAppUrl: process.env.WEBAPP_URL || 'https://fbtswap.ir'
  }).catch(() => {
    console.error(
      'Telegram bot did not start or its polling loop stopped unexpectedly. Verify identity, webhook mode and single-instance operation; credentials withheld.'
    );
    process.exitCode = 1;
  });
}
