import httpx
import json
import asyncio
from typing import AsyncGenerator
from app.core.config import settings
from app.utils.prompts import (
    MAX_TRIAGE_QUESTIONS,
    BOOKING_CTA_MESSAGE,
    build_digital_twin_system_prompt,
)

VISION_JSON_INSTRUCTION = (
    "Phân tích hình ảnh y tế này. Trả lời DUY NHẤT bằng JSON hợp lệ, "
    'đúng format: {"diagnosis_text": "...", "confidence": 0.0-1.0, "key_symptoms": ["..."]}'
)

TREATMENT_RECORD_JSON_INSTRUCTION = (
    "Bạn nhận được bản ghi lời thoại (transcript) của một cuộc khám bệnh telemedicine giữa "
    "bác sĩ và bệnh nhân, mỗi dòng có nhãn [doctor] hoặc [patient]. "
    "Hãy đọc kỹ và trích xuất thông tin thành JSON hợp lệ DUY NHẤT, đúng format:\n"
    '{"trieu_chung": "...", "tien_su": "...", "kham_lam_sang": "...", '
    '"chan_doan_so_bo": "...", "huong_dieu_tri": "...", "ket_luan": "..."}\n'
    "Trong đó, 'ket_luan' là 1 đoạn văn tổng kết súc tích, đầy đủ của bác sĩ tư vấn "
    "(nêu rõ chẩn đoán tình trạng răng miệng, dặn dò chăm sóc và phương án điều trị cụ thể). "
    "Nếu transcript không đề cập một mục nào, để giá trị null cho mục đó. "
    "Không thêm bất kỳ văn bản nào ngoài JSON."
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


EXTRACTION_TRIGGER_MSG = (
    "Hãy đọc toàn bộ hội thoại ở trên và trích xuất thông tin theo đúng schema JSON đã được"
    " quy định trong system prompt. Chỉ trả về JSON, không thêm bất kỳ văn bản nào khác."
)


async def get_llama_completion_json(messages: list[dict], system_prompt: str) -> str:
    # QUAN TRỌNG: nếu messages kết thúc bằng lượt "assistant" (vd câu bot vừa mời đặt
    # lịch), một số chat template sinh ra ngay EOS (content rỗng, eval_count=1). Luôn
    # phải kết thúc bằng 1 lượt "user" yêu cầu trích xuất rõ ràng thì model mới thực
    # sự generate (xem test_chatbot.py:extract_json để đối chiếu).
    full_messages = [{"role": "system", "content": system_prompt}, *messages]
    if not full_messages or full_messages[-1]["role"] != "user":
        full_messages.append({"role": "user", "content": EXTRACTION_TRIGGER_MSG})

    payload = {
        "model": settings.LLAMA_MODEL,
        "messages": full_messages,
        "stream": False,
        "think": settings.LLAMA_EXTRACTION_THINK,
        "options": {"temperature": 0},
    }
    url = await get_llama_api_url()
    async with httpx.AsyncClient(timeout=settings.LLAMA_EXTRACTION_TIMEOUT_SECONDS) as client:
        response = await client.post(url, json=payload)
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
            "temperature": 0.3,      # Tăng nhẹ để linh hoạt hơn
            "top_p": 0.85,           # Giữ ngắn gọn, tránh lan man
            "num_predict": 80,       # GIỚI HẠN CỨ: tối đa 80 token (~50-60 từ tiếng Việt)
            "stop": ["\n\n", "User:", "Bệnh nhân:"],  # Dừng khi xuống dòng 2 lần
        },
        "think": settings.LLAMA_CHAT_THINK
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


def _count_assistant_turns(history: list[dict]) -> int:
    """Đếm số câu bot ĐÃ hỏi — dùng code đếm, không để model tự đếm trong đầu."""
    return sum(1 for m in history if m.get("role") == "assistant")


async def get_digital_twin_reply(
    history: list[dict],
    lora_adapter: str | None = None,
) -> AsyncGenerator[str, None]:
    """Luồng hội thoại triage (digital twin) với việc CHỐT đặt lịch do CODE quyết định,
    không phụ thuộc việc model qwen3.5:2b có tuân thủ prompt hay không.

    - Nếu bot đã hỏi đủ MAX_TRIAGE_QUESTIONS câu -> trả thẳng BOOKING_CTA_MESSAGE,
      KHÔNG gọi model nữa. Điều này đảm bảo 100% các lần đều chuyển hướng đặt lịch
      đúng lúc, không bị model lan man hoặc bị num_predict cắt cụt câu CTA giữa chừng.
    - Nếu chưa đủ -> gọi model CHỈ để sinh 1 câu hỏi tiếp theo, với system prompt đã
      được gắn rõ "đây là câu hỏi thứ mấy" để model không cần tự đếm.
    """
    question_index = _count_assistant_turns(history)

    if question_index >= MAX_TRIAGE_QUESTIONS:
        yield BOOKING_CTA_MESSAGE
        return

    system_prompt = build_digital_twin_system_prompt(question_index)

    # Chỉ cần sinh 1 câu hỏi ngắn nên num_predict thấp là đủ và giảm hẳn rủi ro
    # model "lan man" trước khi kịp hỏi (khác với chat tự do cần num_predict cao hơn).
    async for chunk in stream_llama_response(
        history=history,
        system_prompt=system_prompt,
        lora_adapter=lora_adapter,
    ):
        yield chunk

async def generate_treatment_record(transcript_text: str, base_model: str) -> dict:
    """Gọi 1 lần, không streaming — giống pattern analyze_image().
    Việc ép JSON có cấu trúc cứng thay vì để model tự tóm tắt tự do là chủ đích:
    tránh lặp lại vấn đề model 2B không đáng tin khi tự quản lý flow/format output.
    """
    payload = {
        "model": base_model,
        "messages": [
            {"role": "system", "content": TREATMENT_RECORD_JSON_INSTRUCTION},
            {"role": "user", "content": transcript_text},
        ],
        "stream": False,
        "think": settings.LLAMA_EXTRACTION_THINK,
    }
    url = await get_llama_api_url()
    async with httpx.AsyncClient(timeout=settings.LLAMA_EXTRACTION_TIMEOUT_SECONDS) as client:
        response = await client.post(url, json=payload)
        response.raise_for_status()
        raw_content = response.json()["message"]["content"]
        try:
            data = json.loads(raw_content)
            if not data.get("ket_luan"):
                parts = [data.get("chan_doan_so_bo"), data.get("huong_dieu_tri")]
                synthesized = ". ".join(str(p).rstrip(".") for p in parts if p)
                data["ket_luan"] = (synthesized + ".") if synthesized else None
            return data
        except json.JSONDecodeError:
            # Model thỉnh thoảng trả kèm markdown fence hoặc text thừa — fallback an toàn,
            # không để lỗi parse làm crash request; bác sĩ sẽ thấy các trường trống và
            # raw_transcript để tự đọc lại.
            return {
                "trieu_chung": None, "tien_su": None, "kham_lam_sang": None,
                "chan_doan_so_bo": None, "huong_dieu_tri": None, "ket_luan": None,
            }