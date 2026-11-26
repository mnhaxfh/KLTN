from copy import deepcopy
from uuid import UUID


def authenticated_attachment_url(attachment_id: UUID) -> str:
    return f"/media/attachments/{attachment_id}"


def protect_analyzed_images(record_id: UUID, metadata: dict | None) -> dict | None:
    """Replace stored object references with authenticated API paths in responses."""
    if not isinstance(metadata, dict):
        return metadata

    protected_metadata = deepcopy(metadata)
    image_refs = metadata.get("analyzed_images")
    if isinstance(image_refs, list):
        protected_metadata["analyzed_images"] = [
            f"/media/medical-records/{record_id}/images/{index}"
            for index in range(len(image_refs))
        ]
    for index, image in enumerate(protected_metadata.get("images", [])):
        image["annotated_url"] = f"/media/medical-records/{record_id}/dentai-images/{index}"
        image.pop("original_url", None)
        image.pop("original_path", None)
        image.pop("annotated_path", None)
    return protected_metadata
