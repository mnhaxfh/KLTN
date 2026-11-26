"""Chỉ kiểm kê ảnh MinIO cũ không có image_ref; không suy diễn liên kết hay sửa dữ liệu."""
import asyncio
import json
from sqlalchemy import select
from app.db.session import AsyncSessionLocal
from app.models.medical_record import MedicalRecord


async def main():
    rows = []
    async with AsyncSessionLocal() as db:
        result = await db.stream(select(MedicalRecord.id, MedicalRecord.ai_result_metadata)
                                 .where(MedicalRecord.deleted_at.is_(None)))
        async for record_id, metadata in result:
            refs = (metadata or {}).get("analyzed_images", [])
            if refs:
                rows.append({"record_id": str(record_id), "legacy_image_count": len(refs),
                             "status": "requires_explicit_source_mapping"})
    print(json.dumps({"dry_run": True, "items": rows}))


if __name__ == "__main__":
    asyncio.run(main())
