import { change } from "./vault.ts";
import { tick, type State, type Out } from "./model.ts";
import { handle } from "./dialog.ts";
interface Env {
  DB: D1Database;
  DATA_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  USER_IDS: string;
}
function allowed(env: Env) {
  const ids = env.USER_IDS.split(",").map((s) => s.trim());
  if (
    ids.length > 2 ||
    new Set(ids).size !== ids.length ||
    ids.some((x) => !/^\d{1,16}$/.test(x))
  )
    throw Error("Invalid allowlist");
  return ids;
}
async function api(env: Env, method: string, body: object) {
  try {
    const r = await fetch(
      "https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/" + method,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      },
    );
    return r.status;
  } catch {
    return 0;
  }
}
async function send(env: Env, o: Out) {
  const base = {
    chat_id: o.to,
    reply_markup: {
      inline_keyboard: o.buttons.map((row) =>
        row.map((b) => {
          const [text, callback_data] = b.split("|");
          return { text, callback_data };
        }),
      ),
    },
  };
  let status = o.gif
    ? await api(env, "sendAnimation", {
        ...base,
        animation: o.gif,
        caption: o.text,
      })
    : 400;
  if (status === 400)
    status = await api(env, "sendMessage", {
      ...base,
      text: o.text,
      link_preview_options: { is_disabled: true },
    });
  if (status !== 200) console.error("Telegram delivery failed", status);
}
type Message = {
  from?: { id: number };
  chat: { id: number; type: string };
  text?: string;
};
type Update = {
  update_id: number;
  message?: Message;
  callback_query?: {
    from: { id: number };
    message?: Message;
    data?: string;
    id: string;
  };
};
export default {
  async fetch(req: Request, env: Env) {
    if (
      req.method !== "POST" ||
      new URL(req.url).pathname !== "/telegram" ||
      !env.WEBHOOK_SECRET ||
      req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET
    )
      return new Response(null, { status: 403 });
    const ids = allowed(env);
    const update = await req.json<Update>();
    const cb = update.callback_query;
    const message = cb ? cb.message : update.message;
    const to = String((cb ?? message)?.from?.id);
    if (
      message?.chat.type === "private" &&
      String(message.chat.id) === to &&
      ids.includes(to)
    ) {
      const now = Date.now();
      const notes = await change(env.DB, env.DATA_KEY, (s: State) =>
        handle(
          s,
          ids,
          to,
          update.update_id,
          cb ? "" : (message.text?.trim() ?? ""),
          cb?.data ?? "",
          now,
        ),
      );
      if (cb)
        await api(env, "answerCallbackQuery", { callback_query_id: cb.id });
      for (const note of notes) await send(env, note);
    }
    return new Response("ok");
  },
  async scheduled(_event: ScheduledController, env: Env) {
    const ids = allowed(env);
    const now = Date.now();
    const notes = await change(env.DB, env.DATA_KEY, (s: State) =>
      tick(s, ids, now),
    );
    await Promise.all(notes.map((o) => send(env, o)));
  },
};
