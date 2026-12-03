"""Onboarding: a new partner picks an employment format before using the cabinet."""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends
from pravburo_ref_common.database import get_session
from pravburo_ref_common.models import Agent, AgentRole, EmploymentFormat
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import get_settings
from src.core.email import send_admin_profile_change_notice
from src.core.security import normalize_registration_phone
from src.services.profile import (
    EMPLOYMENT_FORMAT_OPTIONS,
    ProfileInput,
    update_profile,
    validate_inn,
)
from src.web.api_dependencies import ApiSessionAgent, CsrfProtected
from src.web.api_errors import ApiError
from src.web.routes.api_auth import NextResponse

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/site/onboarding", tags=["site onboarding api"])
Session = Annotated[AsyncSession, Depends(get_session)]


class FormatOption(BaseModel):
    value: EmploymentFormat
    title: str
    text: str


class OnboardingOptions(BaseModel):
    options: list[FormatOption]
    telegram_manager_url: str


class OnboardingRequest(BaseModel):
    employment_format: EmploymentFormat
    display_name: str = Field(default="", max_length=200)
    payout_details: str = Field(default="", max_length=200)
    inn: str = Field(default="", max_length=12)
    phone: str = Field(default="", max_length=30)


def _already_done(agent: Agent) -> bool:
    if agent.role == AgentRole.ADMIN or agent.employment_format is None:
        return agent.role == AgentRole.ADMIN
    return bool(
        agent.display_name.strip()
        and agent.payout_details
        and (agent.employment_format == EmploymentFormat.INDIVIDUAL or agent.inn)
    )


@router.get("", response_model=OnboardingOptions)
async def options(_: ApiSessionAgent) -> OnboardingOptions:
    return OnboardingOptions(
        options=[
            FormatOption(value=value, title=title, text=text)
            for value, title, text in EMPLOYMENT_FORMAT_OPTIONS
        ],
        telegram_manager_url=get_settings().telegram_manager_url,
    )


@router.post("", response_model=NextResponse, dependencies=[CsrfProtected])
async def choose_format(
    session: Session, agent: ApiSessionAgent, body: OnboardingRequest
) -> NextResponse:
    if _already_done(agent):
        return NextResponse(next="/cabinet")

    display_name = body.display_name.strip() or agent.display_name.strip()
    payout_details = body.payout_details.strip()
    if not display_name:
        raise ApiError(400, "profile_invalid", "Укажите ФИО", {"display_name": "required"})
    if not payout_details:
        raise ApiError(
            400, "profile_invalid", "Укажите реквизиты для выплат", {"payout_details": "required"}
        )
    try:
        phone = normalize_registration_phone(body.phone)
    except ValueError as exc:
        raise ApiError(400, "profile_invalid", str(exc), {"phone": "invalid"}) from exc
    try:
        inn = validate_inn(body.employment_format, body.inn)
    except ValueError as exc:
        raise ApiError(400, "profile_invalid", str(exc), {"inn": "invalid"}) from exc

    stored_agent = await session.get(Agent, agent.id)
    try:
        await update_profile(
            session,
            stored_agent,
            ProfileInput(display_name, body.employment_format, payout_details, inn or "", phone),
        )
    except ValueError as exc:
        raise ApiError(409, "phone_conflict", str(exc)) from exc
    except IntegrityError as exc:
        await session.rollback()
        raise ApiError(
            409, "phone_conflict", "Этот номер телефона уже используется другим аккаунтом"
        ) from exc

    admin_emails = list(get_settings().admin_email_set)
    if admin_emails:
        try:
            changed_fields = ["ФИО", "реквизиты для выплат", "формат сотрудничества", "телефон"]
            if inn:
                changed_fields.append("ИНН")
            await send_admin_profile_change_notice(
                admin_emails,
                stored_agent.display_name or stored_agent.email or str(stored_agent.id),
                changed_fields,
            )
        except Exception:
            logger.warning("Failed to notify admins about onboarding: agent_id=%s", agent.id)
    return NextResponse(next="/cabinet")
