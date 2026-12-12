const { TELEGRAM_BOT_TOKEN: token, WEBHOOK_SECRET: secret } = process.env;
const url = new URL(process.argv[2]);
if (
  url.protocol !== "https:" ||
  url.pathname !== "/telegram" ||
  !token ||
  !secret ||
  !/^[-_A-Za-z0-9]{32,256}$/.test(secret)
)
  throw Error("Check endpoint and secrets");
try {
  const res = await fetch(
    "https://api.telegram.org/bot" + token + "/setWebhook",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: url.href,
        secret_token: secret,
        allowed_updates: ["message", "callback_query"],
        max_connections: 1,
      }),
    },
  );
  if (!(await res.json()).ok) throw Error();
  console.log("Webhook registered");
} catch {
  console.error("Webhook registration failed. Check URL and credentials.");
  process.exitCode = 1;
}
