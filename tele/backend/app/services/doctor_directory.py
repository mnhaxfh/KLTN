"""Resolve scheduling emails from their identity owner without changing SSO."""
import asyncio
import logging

from fastapi import HTTPException
from sqlalchemy import select

from app.models.user import User
from app.schemas.doctor import DoctorAdminOut
from app.services.dentai_client import DentAIClient

logger = logging.getLogger(__name__)


async def doctor_directory_outputs(doctors, db):
    if not doctors:
        return []
    users = {user.id: user for user in (
        await db.execute(select(User).where(User.id.in_([d.doctor_id for d in doctors])))
    ).scalars()}
    linked_ids = list({user.external_user_id for user in users.values()
                       if user.identity_source == "dentai" and user.external_user_id})
    client = DentAIClient()
    semaphore = asyncio.Semaphore(4)

    async def fetch(batch):
        async with semaphore:
            try:
                return await client.get_doctor_emails(batch)
            except HTTPException:
                logger.warning("Doctor scheduling emails unavailable from dentAI")
                return {}

    emails = {}
    for batch in await asyncio.gather(*(fetch(linked_ids[i:i + 100]) for i in range(0, len(linked_ids), 100))):
        emails.update(batch)
    output = []
    for doctor in doctors:
        user = users.get(doctor.doctor_id)
        # Never expose the synthetic @dentai.local login as a scheduling email.
        email = None
        if user:
            email = emails.get(user.external_user_id) if user.identity_source == "dentai" else user.email
        output.append(DoctorAdminOut.model_validate(doctor).model_copy(update={"email": email or None}))
    return output
