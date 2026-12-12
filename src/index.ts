import { change } from "./vault.ts";
import { acknowledge, tick, type State, type Out } from "./model.ts";
import { commandsFor, handle } from "./dialog.ts";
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
        headers:
          body instanceof FormData
            ? undefined
            : { "content-type": "application/json" },
        body: body instanceof FormData ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (method === "sendMessage" && r.ok) {
      const data = await r.json<{ result: { message_id: number } }>();
      return { status: r.status, id: data.result.message_id };
    }
    if (method === "editMessageText" && r.status === 400) {
      const err = await r.json<{ description?: string }>();
      if (err.description?.includes("message is not modified"))
        return { status: 200 };
    }
    return { status: r.status };
  } catch {
    return { status: 0 };
  }
}
// Some short URLs redirect in ways Telegram cannot fetch. Only retry
// after an explicit rejection, never after an ambiguous send timeout.
async function uploadMorning(env: Env, link: string, note: Out) {
  try {
    const signal = AbortSignal.timeout(10000);
    let response = await fetch(link, { signal });
    if (
      response.headers.get("content-type")?.includes("text/html") &&
      link.startsWith("https://tenor.com/")
    ) {
      const html = await response.text();
      const direct = html.match(
        /property="og:image"\s+content="(https:\/\/media\d*\.tenor\.com\/[^"]+\.gif)"/i,
      )?.[1];
      if (!direct) return 400;
      response = await fetch(direct, { signal });
    }
    if (!response.ok || !response.body) return 400;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8 * 1024 * 1024) {
        await reader.cancel();
        return 400;
      }
      chunks.push(value);
    }
    const gif = new Blob(chunks, { type: "image/gif" });
    if (!/^GIF8[79]a$/.test(await gif.slice(0, 6).text())) return 400;
    const form = new FormData();
    form.set("chat_id", note.to);
    form.set("caption", note.text);
    form.set("animation", gif, "morning.gif");
    return (await api(env, "sendAnimation", form)).status;
  } catch {
    return 400;
  }
}
async function send(env: Env, o: Out, panel?: number) {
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
  const content = {
    ...base,
    text: o.text,
    link_preview_options: { is_disabled: true },
  };
  if (panel) {
    const edit = await api(env, "editMessageText", {
      ...content,
      message_id: panel,
    });
    if (edit.status === 200) return panel;
    if (edit.status !== 400) {
      console.error("Menu edit failed", edit.status);
      return;
    }
  }
  if (o.gif) {
    const animation = await api(env, "sendAnimation", {
      ...base,
      animation: o.gif,
      caption: o.text,
    });
    if (animation.status === 400 && o.gif.startsWith("https://")) {
      animation.status = await uploadMorning(env, o.gif, o);
      if (animation.status === 400)
        console.warn("Morning GIF unavailable, sending text");
    }
    if (animation.status !== 400) {
      if (animation.status !== 200)
        console.error("Animation failed", animation.status);
      return animation.status === 200 ? -1 : undefined;
    }
  }
  const sent = await api(env, "sendMessage", content);
  if (sent.status !== 200)
    console.error("Telegram delivery failed", sent.status);
  return sent.id;
}
type Message = {
  message_id: number;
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
      const text = cb
        ? ""
        : (message.text?.trim() ?? "").replace(/^\/(\w+)@\w+$/, "/$1");
      const action = cb?.data ?? "";
      if (cb && action.startsWith("reveal:")) {
        const label = await change(
          env.DB,
          env.DATA_KEY,
          (s: State) =>
            s[to]?.events.find((e) => e.id === action.slice(7))?.name,
        );
        await api(env, "answerCallbackQuery", {
          callback_query_id: cb.id,
          show_alert: true,
          text: label ?? "Напоминание больше недоступно.",
        });
        return new Response("ok");
      }
      const { notes, panel, separate, stale, previous, cleanInput } =
        await change(env.DB, env.DATA_KEY, (s: State) => {
          const current = s[to];
          // Reminder actions belong to their own message, never the navigation panel.
          const separate =
            text === "/testmorning" ||
            text === "/testnight" ||
            /^(ok|skip|later|custom):/.test(action) ||
            (!cb &&
              !text.startsWith("/") &&
              !!current?.step.startsWith("delay:"));
          if (
            cb &&
            !separate &&
            current?.panel &&
            current.panel !== message.message_id
          )
            return { notes: [], panel: undefined, separate, stale: true };
          const panel =
            separate || text.startsWith("/")
              ? undefined
              : cb
                ? message.message_id
                : current?.panel;
          // Capture the input step before handle advances or clears it.
          const cleanInput =
            !cb &&
            !!text &&
            !text.startsWith("/") &&
            !!current?.step &&
            current.step !== "review" &&
            current.step !== "erase";
          const notes = handle(s, ids, to, update.update_id, text, action, now);
          return {
            notes,
            panel,
            separate,
            stale: false,
            cleanInput,
            previous: current?.panel,
          };
        });
      if (cb)
        await api(env, "answerCallbackQuery", {
          callback_query_id: cb.id,
          text: stale
            ? "Старое меню. Отправь /start, чтобы открыть новое."
            : undefined,
        });
      if (notes.length && ["/start", "/help"].includes(text)) {
        const result = await api(env, "setMyCommands", {
          scope: { type: "chat", chat_id: to },
          commands: commandsFor(to === ids[0]),
        });
        if (result.status !== 200)
          console.warn("Command registration failed", result.status);
      }
      let letterFailed = false;
      for (const note of notes) {
        if (note.to !== to) {
          // Recipient messages must never edit either user's navigation panel.
          if (
            to !== ids[0] ||
            note.to !== ids[1] ||
            !action.startsWith("deliver:")
          )
            continue;
          letterFailed = !(await send(env, note));
          continue;
        }
        if (letterFailed)
          note.text =
            "⚠️ Telegram не подтвердил отправку. Проверь, дошло ли письмо, прежде чем отправлять повторно.";
        const next = await send(env, note, panel);
        // Preserve the reply if the next prompt could not be delivered.
        if (next && cleanInput) {
          const result = await api(env, "deleteMessage", {
            chat_id: to,
            message_id: message.message_id,
          });
          if (result.status !== 200)
            console.warn("Input cleanup failed", result.status);
        }
        if (!separate && next && next !== previous)
          await change(env.DB, env.DATA_KEY, (s: State) => {
            const user = s[to];
            if (user && user.seen.at(-1) === update.update_id)
              user.panel = next;
          });
      }
    }
    return new Response("ok");
  },
  async scheduled(_event: ScheduledController, env: Env) {
    const ids = allowed(env);
    const now = Date.now();
    const notes = await change(env.DB, env.DATA_KEY, (s: State) =>
      tick(s, ids, now),
    );
    await Promise.all(
      notes.map(async (note) => {
        if (note.lease)
          console.info(
            "Greeting delivery started",
            note.gif ? "animation" : "text",
          );
        const delivered = await send(env, note);
        if (!note.lease) return;
        if (!delivered) {
          console.warn("Greeting delivery unconfirmed");
          return;
        }
        await change(env.DB, env.DATA_KEY, (s: State) => acknowledge(s, note));
        console.info("Greeting delivery accepted");
      }),
    );
  },
};
