from uuid import uuid4

import pytest
import pytest_asyncio
from pravburo_ref_common.database import engine, session_factory
from pravburo_ref_common.models import (
    Agent,
    EmploymentFormat,
    PendingRegistration,
    ReferralApplication,
)
from sqlalchemy import delete

from src.core.auth import (
    RegistrationConflict,
    RegistrationProfile,
    authenticate,
    begin_registration,
    confirm_registration,
)


@pytest_asyncio.fixture(autouse=True)
async def dispose_connections():
    yield
    await engine.dispose()


@pytest.mark.parametrize("occupied", [False, True])
async def test_confirm_email_registration_preserves_phone_and_referrer(occupied):
    email = f"{uuid4()}@example.test"
    phone = f"+7999{uuid4().int % 10**7:07d}"
    async with session_factory() as session:
        inviter = Agent(email=f"{uuid4()}@example.test", display_name="Пригласивший")
        session.add(inviter)
        await session.flush()
        application = ReferralApplication(
            agent_id=inviter.id, full_name="Будущий партнёр", phone_normalized=phone
        )
        session.add(application)
        await session.commit()
        inviter_id, application_id = inviter.id, application.id
    try:
        async with session_factory() as session:
            pending, code = await begin_registration(
                session,
                email,
                "secret1",
                RegistrationProfile("Партнёр", EmploymentFormat.INDIVIDUAL, "Карта", "", phone),
            )
            token = pending.token
            if occupied:
                # A second registration claims the number after the code was sent.
                session.add(Agent(email=f"{uuid4()}@example.test", phone_normalized=phone))
                await session.commit()
                with pytest.raises(RegistrationConflict):
                    await confirm_registration(session, token, code)
            else:
                partner = await confirm_registration(session, token, code)
                assert partner.phone_normalized == phone
                assert partner.invited_by_agent_id == inviter_id
                assert (await authenticate(session, phone, "secret1")).id == partner.id
                assert await session.get(PendingRegistration, token) is None
    finally:
        async with session_factory() as session:
            await session.execute(
                delete(PendingRegistration).where(PendingRegistration.email == email)
            )
            await session.execute(delete(Agent).where(Agent.phone_normalized == phone))
            await session.execute(
                delete(ReferralApplication).where(ReferralApplication.id == application_id)
            )
            await session.execute(delete(Agent).where(Agent.id == inviter_id))
            await session.commit()
