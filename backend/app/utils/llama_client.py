import httpx
import json
import asyncio
from typing import AsyncGenerator
from app.core.config import settings

VISION_JSON_INSTRUCTION = (
    "Phân tích hình ảnh y tế này. Trả lời DUY NHẤT bằng JSON hợp lệ, "
    'đúng format: {"diagnosis_text": "...", "confidence": 0.0-1.0, "key_symptoms": ["..."]}'
)

DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0",
    "ngrok-skip-browser-warning": "true",
}

# 1. TẠO GLOBAL CLIENT ĐỂ TÁI SỬ DỤNG KẾT NỐI (CONNECTION POOLING)
# Phân tách timeout: Connect (5s) - Read/Write (dài hơn)
timeout_config = httpx.Timeout(
    settings.LLAMA_TIMEOUT_SECONDS, 
    connect=5.0 
)
http_client = httpx.AsyncClient(timeout=timeout_config, headers=DEFAULT_HEADERS)

# 2. XÁC ĐỊNH URL 1 LẦN DUY NHẤT (Tránh fallback liên tục)
_RESOLVED_API_URL = None

async def get_llama_api_url() -> str:
    global _RESOLVED_API_URL
    if _RESOLVED_API_URL:
        return _RESOLVED_API_URL

    base_url = settings.LLAMA_API_URL.rstrip("/")
    if not base_url.endswith("/api/chat"):
        base_url += "/api/chat"
    
    # Kiểm tra xem có cần dùng host.docker.internal không
    if "localhost" in base_url or "127.0.0.1" in base_url:
        try:
            # Ping thử nghiệm nhanh
            async with httpx.AsyncClient(timeout=1.0) as test_client:
                await test_client.get(base_url.replace("/api/chat", ""))
            _RESOLVED_API_URL = base_url
        except (httpx.ConnectError, httpx.TimeoutException):
            _RESOLVED_API_URL = base_url.replace("localhost", "host.docker.internal").replace("127.0.0.1", "host.docker.internal")
    else:
        _RESOLVED_API_URL = base_url
        
    return _RESOLVED_API_URL


async def get_llama_completion_json(messages: list[dict], system_prompt: str) -> str:
    payload = {
        "model": settings.LLAMA_MODEL,
        "messages": [{"role": "system", "content": system_prompt}, *messages],
        "stream": False,
        "options": {"temperature": 0},
    }
    url = await get_llama_api_url()
    response = await http_client.post(url, json=payload)
    response.raise_for_status()
    return response.json()["message"]["content"]
        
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
    url = await get_llama_api_url()
    response = await http_client.post(url, json=payload)
    response.raise_for_status()
    return json.loads(response.json()["message"]["content"])


async def stream_llama_response(
    history: list[dict],
    system_prompt: str | None = None,
    lora_adapter: str | None = None,
) -> AsyncGenerator[str, None]:
    
    no_think_directive = "\n(Yêu cầu: Trả lời trực tiếp ngay lập tức bằng tiếng Việt, KHÔNG xuất ra thẻ <think> hay suy nghĩ nội bộ)."
    effective_prompt = (system_prompt + no_think_directive) if system_prompt else no_think_directive.strip("()\n ")

    messages = ([{"role": "system", "content": effective_prompt}] if effective_prompt else []) + history

    payload = {
        "model": settings.LLAMA_MODEL,
        "messages": messages,
        "stream": True,
        "options": {
            "temperature": 0.2,      # <— Tăng lên 0.2 để bớt "cứng nhắc"
            "top_p": 0.9,          # <— Giữ ổn định, không lan man
            "num_predict": 1024,
            "think": False    # <— Giới hạn token để tránh AI viết quá dài
        }
    }
    if lora_adapter:
        payload["lora_adapter"] = lora_adapter

    url = await get_llama_api_url()
    in_think_block = False

    try:
        async with http_client.stream("POST", url, json=payload) as response:
            response.raise_for_status()
            
            async for line in response.aiter_lines():
                if not line:
                    continue
                try:
                    chunk = json.loads(line)
                except json.JSONDecodeError:
                    continue

                text = chunk.get("message", {}).get("content", "")
                
                # Logic Fallback nếu API trả về dạng OpenAI format thay vì Ollama thuần
                if not text and "choices" in chunk:
                    text = chunk["choices"][0].get("delta", {}).get("content", "")

                if text:
                    # Lọc thẻ <think> tối ưu hơn
                    if "<think>" in text:
                        in_think_block = True
                        text = text.split("<think>")[0]
                        
                    if "</think>" in text:
                        in_think_block = False
                        text = text.split("</think>")[-1]

                    if not in_think_block and text:
                        yield text

                if chunk.get("done"):
                    break
                    
    except httpx.ConnectError:
        yield "[Lỗi: Không thể kết nối tới AI server (Ollama). Kiểm tra xem Ollama đã được bật trên máy chưa.]"
    except httpx.TimeoutException:
        yield "[Lỗi: AI server không phản hồi trong thời gian cho phép]"
    except httpx.HTTPStatusError as e:
        yield f"[Lỗi: AI server trả về HTTP {e.response.status_code}]"