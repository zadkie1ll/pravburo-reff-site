from datetime import date
from decimal import Decimal
from uuid import uuid4

import pytest
import pytest_asyncio
from pravburo_ref_common.database import engine, session_factory
from pravburo_ref_common.models import (
    Agent,
    ExistingClientImport,
    ReferralApplication,
    Reward,
)
from sqlalchemy import delete

from src.services.admin_payouts import _status_slug, mark_paid
from src.services.client_workflow import (
    WorkflowConflict,
    WorkflowInput,
    credit_stage,
    save_workflow,
    workflow_view,
)
from src.services.payouts import build_finance_summary


@pytest_asyncio.fixture(autouse=True)
async def dispose_connections():
    yield
    await engine.dispose()


@pytest.mark.parametrize("fully", [False, True])
async def test_credit_before_deposit_reduces_future_cash_and_preserves_audit(fully):
    async with session_factory() as session:
        agent = Agent(email=f"{uuid4()}@example.test")
        session.add(agent)
        await session.flush()
        application = ReferralApplication(
            agent_id=agent.id, full_name="Мама", phone_normalized=f"+7999{uuid4().int % 10**7:07d}"
        )
        session.add(application)
        await session.flush()
        record = ExistingClientImport(
            application_id=application.id,
            deal_id=str(uuid4()),
            imported_by_agent_id=agent.id,
            excluded_reward_types=[],
        )
        session.add(record)
        await session.commit()
        agent_id, app_id = agent.id, application.id
    try:
        async with session_factory() as session:
            record = await session.get(ExistingClientImport, app_id)
            body = WorkflowInput(contract_date=date(2026, 6, 8), main_amount=Decimal("13000"))
            await save_workflow(session, record, body, agent_id)
            await session.commit()
            await credit_stage(
                session,
                record,
                version=1,
                kind="main",
                amount=Decimal("5000"),
                credited_on=date(2026, 6, 9),
                beneficiary="agent",
                admin_id=agent_id,
            )
            await session.commit()
            with pytest.raises(WorkflowConflict):
                await credit_stage(
                    session,
                    record,
                    version=1,
                    kind="main",
                    amount=Decimal("5000"),
                    credited_on=date(2026, 6, 9),
                    beneficiary="client",
                    admin_id=agent_id,
                )
            with pytest.raises(ValueError):
                await credit_stage(
                    session,
                    record,
                    version=2,
                    kind="main",
                    amount=Decimal("9000"),
                    credited_on=date(2026, 6, 9),
                    beneficiary="client",
                    admin_id=agent_id,
                )
            if fully:
                await credit_stage(
                    session,
                    record,
                    version=2,
                    kind="main",
                    amount=Decimal("8000"),
                    credited_on=date(2026, 6, 10),
                    beneficiary="client",
                    admin_id=agent_id,
                )
                await session.commit()
            view = await workflow_view(session, record)
            assert view["input"]["deposit_paid_on"] is None
            assert view["outstanding"] == "0"
            assert len(view["credits"]) == (2 if fully else 1)
            assert view["stages"][1]["remaining_amount"] == ("0" if fully else "8000")
            body.version = view["version"]
            body.first_payment = Decimal("8000")
            body.deposit_paid_on = date(2026, 6, 11)
            await save_workflow(session, record, body, agent_id)
            await session.commit()
            view = await workflow_view(session, record)
            reward = await session.get(Reward, view["stages"][1]["reward_id"])
            assert reward.amount == Decimal("13000")
            assert reward.cash_amount == (0 if fully else Decimal("8000"))
            if fully:
                assert _status_slug(reward, 14, date(2026, 12, 3)) == "credited"
                assert await mark_paid(session, reward.id) is None
                assert view["outstanding"] == "0"
            else:
                assert Decimal(view["outstanding"]) == Decimal("8000")
                await credit_stage(
                    session,
                    record,
                    version=view["version"],
                    kind="main",
                    amount=Decimal("1000"),
                    credited_on=date(2026, 6, 12),
                    beneficiary="client",
                    admin_id=agent_id,
                )
                await session.commit()
                assert reward.cash_amount == Decimal("7000")
                await mark_paid(session, reward.id)
                summary = build_finance_summary([reward])
                assert summary.total_paid_label == "7 000 ₽"
                with pytest.raises(WorkflowConflict):
                    await credit_stage(
                        session,
                        record,
                        version=record.workflow_data["version"],
                        kind="main",
                        amount=Decimal("1"),
                        credited_on=date(2026, 6, 12),
                        beneficiary="client",
                        admin_id=agent_id,
                    )
            assert len(record.workflow_data["credits"]) == 2
    finally:
        async with session_factory() as session:
            await session.execute(
                delete(ExistingClientImport).where(ExistingClientImport.application_id == app_id)
            )
            await session.execute(delete(Reward).where(Reward.application_id == app_id))
            await session.execute(
                delete(ReferralApplication).where(ReferralApplication.id == app_id)
            )
            await session.execute(delete(Agent).where(Agent.id == agent_id))
            await session.commit()
