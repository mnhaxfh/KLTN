import httpx
import json
from typing import AsyncGenerator
from app.core.config import settings

VISION_JSON_INSTRUCTION = (
    "Phân tích hình ảnh y tế này. Trả lời DUY NHẤT bằng JSON hợp lệ, "
    'đúng format: {"diagnosis_text": "...", "confidence": 0.0-1.0, "key_symptoms": ["..."]}'
)

async def analyze_image(image_url: str, vision_analysis_style: str | None, base_model: str) -> dict:
    system_prompt = VISION_JSON_INSTRUCTION
    if vision_analysis_style:
        system_prompt += f"\nHướng dẫn phân tích riêng: {vision_analysis_style}"

    payload = {
        "model": base_model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": [{"type": "image_url", "image_url": image_url}]},
        ],
        "stream": False,
    }
    async with httpx.AsyncClient(timeout=settings.LLAMA_TIMEOUT_SECONDS) as client:
        response = await client.post(settings.LLAMA_API_URL, json=payload)
        response.raise_for_status()
        raw_content = response.json()["message"]["content"]
        return json.loads(raw_content)  # kỳ vọng model trả đúng JSON theo instruction

async def stream_llama_response(
    history: list[dict],
    system_prompt: str | None = None,
    lora_adapter: str | None = None,
) -> AsyncGenerator[str, None]:
    messages = (
        [{"role": "system", "content": system_prompt}] if system_prompt else []
    ) + history

    payload = {
        "model": settings.LLAMA_MODEL,
        "messages": messages,
        "stream": True,
    }
    # Chỉ thêm lora_adapter nếu có giá trị (Ollama không nhận key lạ)
    if lora_adapter:
        payload["lora_adapter"] = lora_adapter

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(settings.LLAMA_TIMEOUT_SECONDS),
            headers={"User-Agent": "Mozilla/5.0"},
        ) as client:
            async with client.stream(
                "POST", settings.LLAMA_API_URL, json=payload
            ) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue

                    # Ollama format: {"message": {"role": "assistant", "content": "..."}, "done": false}
                    text = chunk.get("message", {}).get("content", "")

                    # OpenAI-compat format (llama.cpp / vLLM):
                    # {"choices": [{"delta": {"content": "..."}}]}
                    if not text:
                        choices = chunk.get("choices", [])
                        if choices:
                            text = choices[0].get("delta", {}).get("content", "")

                    if text:
                        yield text

                    # Ollama signals end with "done": true
                    if chunk.get("done"):
                        break

    except httpx.ConnectError:
        yield "[Lỗi: Không thể kết nối tới AI server. Kiểm tra LLAMA_API_URL trong .env]"
    except httpx.TimeoutException:
        yield "[Lỗi: AI server không phản hồi trong thời gian cho phép]"
    except httpx.HTTPStatusError as e:
        yield f"[Lỗi: AI server trả về HTTP {e.response.status_code}]"
