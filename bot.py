import json
import logging
import os
import random
from zoneinfo import ZoneInfo
from datetime import datetime, time
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

VIENNA_TZ = ZoneInfo("Europe/Vienna")

GIFS = [
    "CgACAgIAAxkBAAMMamsNCkKW80Ef57XroU8XJt4FqEQAApKdAAKgdFhLIWK9imR0ZI09BA",
    "CgACAgIAAxkBAAMnamsflvkY3l89c3GnD7mkuk9YYWkAAmOeAAKgdFhLYlSQUKvzq4M9BA",
    "CgACAgIAAxkBAAMpamsf4MEz1FhsLPKI5hkrPLIAAReGAAJqngACoHRYSzrQypKp-t1WPQQ",
    "CgACAgIAAxkBAAMramsf77ZBnutaSJZ42M9kfn7ZzGoAAmyeAAKgdFhLiN33-yB9H9Y9BA",
    "CgACAgIAAxkBAAMtamsf-2lbuw1XYByGiDomjd0dtk0AAm2eAAKgdFhLlOYHUg8-8GQ9BA",
    "CgACAgIAAxkBAAMvamsgBfElNg_VBYkQ4ynXa6Ax57YAAm-eAAKgdFhLU1jgcEMGVMI9BA",
    "CgACAgIAAxkBAAMxamsgDwLRJQfP-RdKFDMqKL6sEBEAAnGeAAKgdFhL-5iRmnQpvHc9BA",
    "CgACAgIAAxkBAAMzamsgGe6i2F4Tt6AnwDV1vn5TvFwAAnOeAAKgdFhLN3jwLI2ZF2E9BA",
    "CgACAgIAAxkBAAM1amsgIiQUxxbKjjmParXlt90o4ZsAAnWeAAKgdFhLlaaAUNyea6g9BA",
    "CgACAgIAAxkBAAM3amsgLAjmBScl13vKtKM_4bq6p2kAAnaeAAKgdFhLAmTNsY8l5Ck9BA",
    "CgACAgIAAxkBAAM5amsgNfmeF0Q0fg7DsBy-RojKtUMAAnieAAKgdFhL_MPvsXBZqco9BA",
    "CgACAgIAAxkBAAM8amsgw1pg4cOGokSh9lp9roSzSysAAnueAAKgdFhLWHbiw0KnZqI9BA",
    "CgACAgIAAxkBAAM-amsg3KGA37m95R9zTYruLC5cJO4AAn2eAAKgdFhLTNuz7UZB5_s9BA",
    "CgACAgIAAxkBAANAamsg6aXTrgGoz9MGHW03HaZ6esEAAn6eAAKgdFhLJC_nj4MDcZw9BA",
    "CgACAgIAAxkBAANCamsg83-bk6y9pRTSgCoSsAABdQo_AAKAngACoHRYS07mzysbP4nVPQQ",
    "CgACAgIAAxkBAANEamsg_SezFcc90JecRJjurQxVBiEAAoKeAAKgdFhLmEE2zZMjFdc9BA",
    "CgACAgIAAxkBAANGamshBvKhkZ88OyIBxt3SglTnxGQAAoOeAAKgdFhLDvDyWh_PN5U9BA",
    "CgACAgIAAxkBAANIamshD4cJuUZ154Gx2zkBgrRG-4UAAoSeAAKgdFhLNeHcHbcxa589BA",
    "CgACAgIAAxkBAANKamshGVYsqR4zo-LazGdOPoFkGfYAAoWeAAKgdFhLh2fMYYJiKn09BA",
    "CgACAgIAAxkBAANMamshJg4voAABNs1RGFrMBbLkXKiyAAKGngACoHRYS9KUMz9Jq22JPQQ",
    "CgACAgIAAxkBAANOamsiAAG3seSHD99wBd9QCYxIAgfJAAKQngACoHRYS5anfa5C9o01PQQ",
    "CgACAgIAAxkBAANQamsiAcJHWs6cUkbXAAFLK64oruruAAKRngACoHRYS3qIAAGhN5scVD0E",
    "CgACAgIAAxkBAANSamsiAgsU3eXhBbxU2K3z5fC0ZeIAApKeAAKgdFhLJXUNy4Xknac9BA",
    "CgACAgIAAxkBAANUamsiAu8o4CLfxNxrqBkdJ9ntZEUAApOeAAKgdFhLIOdt3Mc154o9BA",
    "CgACAgIAAxkBAANWamsiAhhgUO4Zzc-q4oYo1_41AeIAApSeAAKgdFhLgg61kD3oDtQ9BA",
    "CgACAgIAAxkBAANYamsiOOXPb2_MZITRHI1MjVESmhIAApieAAKgdFhL4DUE7zDXDzY9BA",
    "CgACAgIAAxkBAANaamsiOd4u2uy5XTRS0a8evTg_EKwAApmeAAKgdFhLN6CeGe88ch89BA",
]

DATA_DIR = Path(os.getenv("DATA_DIR", "."))
DATA_FILE = DATA_DIR / "meds.json"

(
    WAITING_FOR_NAME,
    WAITING_FOR_TIME,
    WAITING_FOR_EDIT_NAME,
    WAITING_FOR_EDIT_TIME,
) = range(4)


logging.basicConfig(
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    level=logging.INFO,
)

logger = logging.getLogger(__name__)


def ensure_data_file() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    if not DATA_FILE.exists():
        with DATA_FILE.open("w", encoding="utf-8") as file:
            json.dump(default_data(), file, indent=4)


async def inspect_gif(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    if update.message and update.message.animation:
        await update.message.reply_text(update.message.animation.file_id)


def default_data() -> dict[str, Any]:
    return {
        "chat_id": None,
        "medications": [],
    }


def load_data() -> dict:
    ensure_data_file()

    with DATA_FILE.open("r", encoding="utf-8") as file:
        return json.load(file)


def save_data(data: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    temporary_file = DATA_FILE.with_suffix(".tmp")

    with temporary_file.open("w", encoding="utf-8") as file:
        json.dump(data, file, indent=4)

    temporary_file.replace(DATA_FILE)


def main_menu() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(
                    "➕ Добавить лекарство",
                    callback_data="add_med",
                )
            ],
            [
                InlineKeyboardButton(
                    "📋 Показать лекарства",
                    callback_data="show_meds",
                )
            ],
            [
                InlineKeyboardButton(
                    "✏️ Редактировать лекарство",
                    callback_data="edit_med",
                ),
                InlineKeyboardButton(
                    "🗑 Удалить лекарство",
                    callback_data="delete_med",
                ),
            ],
        ]
    )


def cancel_menu() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(
                    "❌ Отменить",
                    callback_data="cancel_add",
                )
            ]
        ]
    )


def is_valid_time(value: str) -> bool:
    try:
        datetime.strptime(value, "%H:%M")
    except ValueError:
        return False

    return True


async def start(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    if update.message is None:
        return

    data = load_data()
    data["chat_id"] = update.effective_chat.id
    save_data(data)

    await update.message.reply_text(
        "💊 Напоминалка о лекарствах от Паймон!\n\n" "Что хочешь сделать?",
        reply_markup=main_menu(),
    )


async def add_medication(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    query = update.callback_query

    if query is None:
        return ConversationHandler.END

    await query.answer()

    context.user_data.pop("pending_medication", None)

    await query.edit_message_text(
        "Как называется лекарство?",
        reply_markup=cancel_menu(),
    )

    return WAITING_FOR_NAME


async def receive_medication_name(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    if update.message is None or update.message.text is None:
        return WAITING_FOR_NAME

    name = update.message.text.strip()

    if not name:
        await update.message.reply_text(
            "Имя не может быть пустым. Крути еще раз!",
            reply_markup=cancel_menu(),
        )
        return WAITING_FOR_NAME

    context.user_data["pending_medication"] = {
        "name": name,
    }

    await update.message.reply_text(
        f"Когда тебе напомнить о {name}?\n\n"
        "Введи время в формате HH:MM, например 09:30.",
        reply_markup=cancel_menu(),
    )

    return WAITING_FOR_TIME


async def receive_medication_time(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    if update.message is None or update.message.text is None:
        return WAITING_FOR_TIME

    reminder_time = update.message.text.strip()

    if not is_valid_time(reminder_time):
        await update.message.reply_text(
            "Время неправильное.\n\n"
            "Используй 24-часовой HH:MM формат, например 09:30.",
            reply_markup=cancel_menu(),
        )
        return WAITING_FOR_TIME

    pending = context.user_data.get("pending_medication")

    if pending is None:
        await update.message.reply_text(
            "Незаконченное лекарство не добавилось. Крути еще 10!",
            reply_markup=main_menu(),
        )
        return ConversationHandler.END

    medication = {
        "name": pending["name"],
        "time": reminder_time,
    }

    data = load_data()
    data["chat_id"] = update.effective_chat.id
    data["medications"].append(medication)
    save_data(data)

    schedule_medications(context.application)

    context.user_data.pop("pending_medication", None)

    await update.message.reply_text(
        f"✅ Добавила {medication['name']} в {medication['time']}.",
        reply_markup=main_menu(),
    )

    return ConversationHandler.END


async def cancel_add(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    query = update.callback_query

    if query is None:
        return ConversationHandler.END

    await query.answer()

    context.user_data.pop("pending_medication", None)
    context.user_data.pop("edit_index", None)
    context.user_data.pop("edited_medication", None)

    await query.edit_message_text(
        "Операция отменена.",
        reply_markup=main_menu(),
    )

    return ConversationHandler.END


async def show_medications(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    query = update.callback_query

    if query is None:
        return

    await query.answer()

    medications = load_data()["medications"]

    if not medications:
        text = "Пока лекарств нет!"
    else:
        lines = [
            "💊 Твои лекарства:",
            "",
        ]

        for index, medication in enumerate(medications, start=1):
            lines.append(f"{index}. {medication['name']} — {medication['time']}")

        text = "\n".join(lines)

    await query.edit_message_text(
        text,
        reply_markup=main_menu(),
    )


async def placeholder_button(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    query = update.callback_query

    if query is None:
        return

    await query.answer("Это будет добавлено в следующем патче.")


async def cancel_command(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    context.user_data.pop("pending_medication", None)
    context.user_data.pop("edit_index", None)
    context.user_data.pop("edited_medication", None)

    if update.message is not None:
        await update.message.reply_text(
            "Операция отменена.",
            reply_markup=main_menu(),
        )

    return ConversationHandler.END


async def error_handler(
    update: object,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    logger.exception(
        "Исключение в обработке ошибки",
        exc_info=context.error,
    )


def get_token() -> str:
    load_dotenv()

    token = os.getenv("TELEGRAM_BOT_TOKEN")

    if not token:
        raise RuntimeError("TELEGRAM_BOT_TOKEN нет в .env")

    return token


def delete_menu(
    medications: list[dict[str, str]],
) -> InlineKeyboardMarkup:
    keyboard = []

    for index, medication in enumerate(medications):
        keyboard.append(
            [
                InlineKeyboardButton(
                    text=(f"❌ {medication['name']} " f"— {medication['time']}"),
                    callback_data=f"delete_med:{index}",
                )
            ]
        )

    keyboard.append(
        [
            InlineKeyboardButton(
                "⬅️ Назад к баннеру",
                callback_data="back_to_menu",
            )
        ]
    )

    return InlineKeyboardMarkup(keyboard)


async def choose_medication_to_delete(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    query = update.callback_query

    if query is None:
        return

    await query.answer()

    medications = load_data()["medications"]

    if not medications:
        await query.edit_message_text(
            "Нечего удалять — Паймон ничего не прописывала.",
            reply_markup=main_menu(),
        )
        return

    await query.edit_message_text(
        "Какое лекарство удалить?",
        reply_markup=delete_menu(medications),
    )


async def delete_medication(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    query = update.callback_query

    if query is None or query.data is None:
        return

    await query.answer()

    try:
        index = int(query.data.split(":", maxsplit=1)[1])
    except (IndexError, ValueError):
        await query.edit_message_text(
            "Такого лекарства нет.",
            reply_markup=main_menu(),
        )
        return

    data = load_data()
    medications = data["medications"]

    if index < 0 or index >= len(medications):
        await query.edit_message_text(
            "Такого лекарства нет.",
            reply_markup=main_menu(),
        )
        return

    deleted = medications.pop(index)
    save_data(data)

    schedule_medications(context.application)

    if medications:
        await query.edit_message_text(
            f"🗑 Удалила {deleted['name']}.\n\n"
            "Выбери что еще удалить:",  # TODO: Add md strikethrough
            reply_markup=delete_menu(medications),
        )
    else:
        await query.edit_message_text(
            f"🗑 Удалила {deleted['name']}.\n\n"
            "Больше лекарств нет — Паймон говорит, что ты здорова, Путешественник.",
            reply_markup=main_menu(),
        )


async def back_to_menu(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    query = update.callback_query

    if query is None:
        return

    await query.answer()

    await query.edit_message_text(
        "💊 Напоминалка о лекарствах от Паймон!\n\n" "Что хочешь сделать?",
        reply_markup=main_menu(),
    )


def remove_medication_jobs(
    application: Application,
) -> None:
    for job in application.job_queue.jobs():
        if job.name and job.name.startswith("medication:"):
            job.schedule_removal()


def schedule_medications(
    application: Application,
) -> None:
    remove_medication_jobs(application)

    data = load_data()

    for index, medication in enumerate(data["medications"]):
        hour, minute = map(
            int,
            medication["time"].split(":"),
        )

        application.job_queue.run_daily(
            callback=send_medication_reminder,
            time=time(
                hour=hour,
                minute=minute,
                tzinfo=VIENNA_TZ,
            ),
            data=medication.copy(),
            name=f"medication:{index}",
        )

        logger.info(
            "Scheduled %s at %s",
            medication["name"],
            medication["time"],
        )


async def send_medication_reminder(
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    medication = context.job.data
    chat_id = load_data()["chat_id"]

    if chat_id is None:
        logger.warning("No chat_id saved; reminder skipped")
        return

    caption = f"💊 Время принимать лекарства {medication['name']}, Путешественник!"

    if GIFS:
        await context.bot.send_animation(
            chat_id=chat_id,
            animation=random.choice(GIFS),
            caption=caption,
        )
    else:
        await context.bot.send_message(
            chat_id=chat_id,
            text=caption,
        )


async def choose_medication_to_edit(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> None:
    query = update.callback_query

    if query is None:
        return

    await query.answer()

    medications = load_data()["medications"]

    if not medications:
        await query.edit_message_text(
            "Больше лекарств нет — Паймон говорит, что ты здорова, Путешественник!",
            reply_markup=main_menu(),
        )
        return

    await query.edit_message_text(
        "Какое лекарство отредактировать?",
        reply_markup=edit_menu(medications),
    )


async def begin_edit_medication(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    query = update.callback_query

    if query is None or query.data is None:
        return ConversationHandler.END

    await query.answer()

    try:
        index = int(query.data.split(":", maxsplit=1)[1])
    except (IndexError, ValueError):
        await query.edit_message_text(
            "Такого лекарства нет.",
            reply_markup=main_menu(),
        )
        return ConversationHandler.END

    medications = load_data()["medications"]

    if index < 0 or index >= len(medications):
        await query.edit_message_text(
            "That medication no longer exists.",
            reply_markup=main_menu(),
        )
        return ConversationHandler.END

    context.user_data["edit_index"] = index
    context.user_data["edited_medication"] = {}

    medication = medications[index]

    await query.edit_message_text(
        f"Название сейчас: {medication['name']}\n\n" "Введи новое название:",
        reply_markup=cancel_menu(),
    )

    return WAITING_FOR_EDIT_NAME


async def receive_edited_name(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    if update.message is None or update.message.text is None:
        return WAITING_FOR_EDIT_NAME

    name = update.message.text.strip()

    if not name:
        await update.message.reply_text(
            "Имя не может быть пустым. Крути еще раз!",
            reply_markup=cancel_menu(),
        )
        return WAITING_FOR_EDIT_NAME

    context.user_data["edited_medication"]["name"] = name

    index = context.user_data.get("edit_index")
    medications = load_data()["medications"]

    if index is None or index >= len(medications):
        await update.message.reply_text(
            "Такого лекарства больше нет",
            reply_markup=main_menu(),
        )
        return ConversationHandler.END

    current_time = medications[index]["time"]

    await update.message.reply_text(
        f"Время напоминания сейчас: {current_time}\n\n"
        "Введи новое время в формате HH:MM:",
        reply_markup=cancel_menu(),
    )

    return WAITING_FOR_EDIT_TIME


async def receive_edited_time(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
) -> int:
    if update.message is None or update.message.text is None:
        return WAITING_FOR_EDIT_TIME

    reminder_time = update.message.text.strip()

    if not is_valid_time(reminder_time):
        await update.message.reply_text(
            "Невалидное - прям как реверсивное - время. Используй HH:MM, например 09:30.",
            reply_markup=cancel_menu(),
        )
        return WAITING_FOR_EDIT_TIME

    index = context.user_data.get("edit_index")
    edited = context.user_data.get("edited_medication")

    data = load_data()
    medications = data["medications"]

    if index is None or edited is None or index < 0 or index >= len(medications):
        await update.message.reply_text(
            "Операция редактирования прервана.",
            reply_markup=main_menu(),
        )
        return ConversationHandler.END

    edited["time"] = reminder_time
    medications[index] = edited

    save_data(data)
    schedule_medications(context.application)

    context.user_data.pop("edit_index", None)
    context.user_data.pop("edited_medication", None)

    await update.message.reply_text(
        f"✅ Обновила лекарство:\n\n" f"💊 {edited['name']}\n" f"⏰ {edited['time']}",
        reply_markup=main_menu(),
    )

    return ConversationHandler.END


def edit_menu(
    medications: list[dict[str, str]],
) -> InlineKeyboardMarkup:
    keyboard = []

    for index, medication in enumerate(medications):
        keyboard.append(
            [
                InlineKeyboardButton(
                    text=(f"✏️ {medication['name']} " f"— {medication['time']}"),
                    callback_data=f"edit_med:{index}",
                )
            ]
        )

    keyboard.append(
        [
            InlineKeyboardButton(
                "⬅️ Назад к баннеру",
                callback_data="back_to_menu",
            )
        ]
    )

    return InlineKeyboardMarkup(keyboard)


def main() -> None:
    ensure_data_file()

    application = Application.builder().token(get_token()).build()

    add_conversation = ConversationHandler(
        entry_points=[
            CallbackQueryHandler(
                add_medication,
                pattern="^add_med$",
            )
        ],
        states={
            WAITING_FOR_NAME: [
                MessageHandler(
                    filters.TEXT & ~filters.COMMAND,
                    receive_medication_name,
                ),
                CallbackQueryHandler(
                    cancel_add,
                    pattern="^cancel_add$",
                ),
            ],
            WAITING_FOR_TIME: [
                MessageHandler(
                    filters.TEXT & ~filters.COMMAND,
                    receive_medication_time,
                ),
                CallbackQueryHandler(
                    cancel_add,
                    pattern="^cancel_add$",
                ),
            ],
        },
        fallbacks=[
            CommandHandler("cancel", cancel_command),
        ],
    )

    edit_conversation = ConversationHandler(
        entry_points=[
            CallbackQueryHandler(
                begin_edit_medication,
                pattern=r"^edit_med:\d+$",
            )
        ],
        states={
            WAITING_FOR_EDIT_NAME: [
                MessageHandler(
                    filters.TEXT & ~filters.COMMAND,
                    receive_edited_name,
                ),
                CallbackQueryHandler(
                    cancel_add,
                    pattern="^cancel_add$",
                ),
            ],
            WAITING_FOR_EDIT_TIME: [
                MessageHandler(
                    filters.TEXT & ~filters.COMMAND,
                    receive_edited_time,
                ),
                CallbackQueryHandler(
                    cancel_add,
                    pattern="^cancel_add$",
                ),
            ],
        },
        fallbacks=[
            CommandHandler("cancel", cancel_command),
        ],
    )

    application.add_handler(add_conversation)
    application.add_handler(edit_conversation)
    application.add_handler(CommandHandler("start", start))

    application.add_handler(
        CallbackQueryHandler(
            show_medications,
            pattern="^show_meds$",
        )
    )

    application.add_handler(
        CallbackQueryHandler(
            choose_medication_to_edit,
            pattern="^edit_med$",
        )
    )

    application.add_handler(
        CallbackQueryHandler(
            choose_medication_to_delete,
            pattern="^delete_med$",
        )
    )

    application.add_handler(
        CallbackQueryHandler(
            delete_medication,
            pattern=r"^delete_med:\d+$",
        )
    )

    application.add_handler(
        CallbackQueryHandler(
            back_to_menu,
            pattern="^back_to_menu$",
        )
    )

    application.add_handler(
        CallbackQueryHandler(
            placeholder_button,
            pattern="^edit_med$",
        )
    )

    application.add_handler(
        MessageHandler(
            filters.ANIMATION,
            inspect_gif,
        )
    )

    application.add_error_handler(error_handler)

    schedule_medications(application)

    application.run_polling()


if __name__ == "__main__":
    main()
