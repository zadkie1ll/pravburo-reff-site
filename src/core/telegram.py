from datetime import date

import httpx
from pravburo_ref_common.models import (
    Agent,
    AgentIdentity,
    DeliveryStatus,
    ReferralApplication,
    Reward,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import get_settings


class TelegramNotificationError(RuntimeError):
    pass


def _value_or_dash(value: str | None) -> str:
    return value.strip() if value and value.strip() else "—"


def build_new_referral_message(
    agent: Agent,
    application: ReferralApplication,
    bitrix_lead_url_template: str = "",
) -> str:
    if application.delivery_status == DeliveryStatus.SENT and application.bitrix_lead_id:
        crm_result = f"создан лид #{application.bitrix_lead_id}"
        crm_url = bitrix_lead_url_template.format(lead_id=application.bitrix_lead_id)
    else:
        crm_result = "лид не создан, заявка сохранена и требует повторной отправки"
        crm_url = ""

    lines = [
            "Новая заявка по реферальной ссылке",
            f"Заявка: #{application.id}",
            f"Агент: {_value_or_dash(agent.display_name)} (#{agent.id})",
            f"Клиент: {application.full_name}",
            f"Телефон: {application.phone_normalized}",
            f"Время звонка (МСК): {_value_or_dash(application.preferred_call_time_msk)}",
            f"Город: {_value_or_dash(application.city)}",
            f"Сумма долга: {_value_or_dash(application.debt_amount)}",
            f"Ситуация: {_value_or_dash(application.situation)}",
            f"Bitrix24: {crm_result}",
    ]
    if crm_url:
        lines.append(f"Открыть лид: {crm_url}")
    return "\n".join(lines)


async def _send_message(token: str, chat_id: str, message: str) -> None:
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            url,
            json={
                "chat_id": chat_id,
                "text": message,
                "disable_web_page_preview": True,
            },
        )
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    if response.is_error or payload.get("ok") is not True:
        reason = payload.get("description") or response.text[:300]
        raise TelegramNotificationError(
            f"Telegram rejected notification for chat_id={chat_id}: {reason}"
        )


async def _send_document(
    token: str,
    chat_id: str,
    content: bytes,
    filename: str,
    caption: str = "",
    message_thread_id: str = "",
) -> None:
    url = f"https://api.telegram.org/bot{token}/sendDocument"
    data = {"chat_id": chat_id, "caption": caption}
    if message_thread_id:
        data["message_thread_id"] = message_thread_id
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.post(
            url,
            data=data,
            files={"document": (filename, content, "application/octet-stream")},
        )
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    if response.is_error or payload.get("ok") is not True:
        reason = payload.get("description") or response.text[:300]
        raise TelegramNotificationError(
            f"Telegram rejected document for chat_id={chat_id}: {reason}"
        )


async def send_backup_document(content: bytes, filename: str, caption: str = "") -> None:
    """Send a file to the dedicated backup chat/topic via the admin bot.

    Silently does nothing if DUMP_CHAT_ID isn't configured - callers that
    need to know a backup didn't go out should check for that themselves
    (e.g. to fall back to a text alert) rather than relying on an exception.
    """
    settings = get_settings()
    token = settings.telegram_notification_bot_token
    chat_id = settings.dump_chat_id
    if not token or not chat_id:
        return
    await _send_document(
        token,
        chat_id,
        content,
        filename,
        caption=caption,
        message_thread_id=settings.dump_message_thread_id,
    )


async def _send_admin_notice(message: str) -> None:
    settings = get_settings()
    token = settings.telegram_notification_bot_token
    chat_ids = settings.telegram_notification_chat_id_list
    if not token or not chat_ids:
        return
    for chat_id in chat_ids:
        await _send_message(token, chat_id, message)


async def send_partner_notice(session: AsyncSession, agent_id: int, message: str) -> None:
    """Send via the partner-facing bot (TELEGRAM_BOT_TOKEN) - only works for
    an agent who logged in with the Telegram widget (data-request-access=
    "write"), which stores their chat id as an AgentIdentity(provider=
    "telegram"). Silently does nothing if the bot isn't configured or the
    agent never linked Telegram - this is an opt-in channel, not guaranteed.
    """
    settings = get_settings()
    token = settings.telegram_bot_token
    if not token:
        return
    chat_id = await session.scalar(
        select(AgentIdentity.subject).where(
            AgentIdentity.agent_id == agent_id, AgentIdentity.provider == "telegram"
        )
    )
    if not chat_id:
        return
    await _send_message(token, chat_id, message)


async def send_new_referral_notice(agent: Agent, application: ReferralApplication) -> None:
    settings = get_settings()
    message = build_new_referral_message(agent, application, settings.bitrix_lead_url_template)
    await _send_admin_notice(message)


def build_backup_failed_message(reason: str) -> str:
    return "\n".join(["Ежедневный бэкап БД не отправлен", reason])


async def send_backup_failed_notice(reason: str) -> None:
    await _send_admin_notice(build_backup_failed_message(reason))


def build_partner_level_close_failed_message(period: str) -> str:
    return "\n".join(
        [f"Расчёт уровней партнёров за {period} не выполнился", "Нужна проверка логов"]
    )


async def send_partner_level_close_failed_notice(period: str) -> None:
    await _send_admin_notice(build_partner_level_close_failed_message(period))


def build_new_partner_message(agent: Agent) -> str:
    return "\n".join(
        [
            "Новый партнёр зарегистрировался",
            f"Партнёр: {_value_or_dash(agent.display_name)} (#{agent.id})",
            f"Почта: {_value_or_dash(agent.email)}",
            f"Телефон: {_value_or_dash(agent.phone_normalized)}",
        ]
    )


async def send_new_partner_notice(agent: Agent) -> None:
    await _send_admin_notice(build_new_partner_message(agent))


def build_payout_details_changed_message(agent: Agent) -> str:
    return "\n".join(
        [
            "Партнёр изменил реквизиты для выплат",
            f"Партнёр: {_value_or_dash(agent.display_name)} (#{agent.id})",
            f"Почта: {_value_or_dash(agent.email)}",
            "Нужна проверка перед следующей выплатой",
        ]
    )


async def send_payout_details_changed_notice(agent: Agent) -> None:
    await _send_admin_notice(build_payout_details_changed_message(agent))


def build_payout_due_message(
    reward: Reward, agent: Agent, client_name: str, target_date: date
) -> str:
    return "\n".join(
        [
            "Наступила дата запланированной выплаты",
            f"Партнёр: {_value_or_dash(agent.display_name)} (#{agent.id})",
            f"Клиент: {client_name}",
            f"Сумма: {reward.cash_amount}",
            f"Плановая дата: {target_date.isoformat()}",
        ]
    )


async def send_payout_due_notice(
    reward: Reward, agent: Agent, client_name: str, target_date: date
) -> None:
    await _send_admin_notice(build_payout_due_message(reward, agent, client_name, target_date))


def build_payout_overdue_message(
    reward: Reward, agent: Agent, client_name: str, target_date: date, days_overdue: int
) -> str:
    return "\n".join(
        [
            f"Выплата просрочена на {days_overdue} дн.",
            f"Партнёр: {_value_or_dash(agent.display_name)} (#{agent.id})",
            f"Клиент: {client_name}",
            f"Сумма: {reward.cash_amount}",
            f"Плановая дата: {target_date.isoformat()}",
        ]
    )


async def send_payout_overdue_notice(
    reward: Reward, agent: Agent, client_name: str, target_date: date, days_overdue: int
) -> None:
    await _send_admin_notice(
        build_payout_overdue_message(reward, agent, client_name, target_date, days_overdue)
    )
