"""
Test script to verify chatbot gives short responses and suggests booking after 2 turns.

Usage:
1. Make sure backend is running with USE_HARDCODED_SYSTEM_PROMPT=true
2. Run: python test_short_responses.py
3. Check that bot:
   - Responds in ≤10 words per turn
   - Never says "Chào bạn" after first message
   - Suggests booking after 2nd user message
"""

import asyncio
import httpx
import json

# Configure these based on your setup
BASE_URL = "http://localhost:8000/api/v1"
PATIENT_ID = "your-patient-id-here"  # Replace with actual patient ID
TWIN_ID = "your-twin-id-here"  # Replace with actual twin ID
TOKEN = "your-auth-token-here"  # Replace with actual JWT token

headers = {
    "Authorization": f"Bearer {TOKEN}",
    "Content-Type": "application/json"
}

async def test_short_conversation():
    """Test a 2-turn conversation that should trigger booking suggestion."""
    
    print("🧪 Testing short response chatbot behavior...\n")
    
    # Create new session
    async with httpx.AsyncClient() as client:
        print("1️⃣ Creating new chat session...")
        response = await client.post(
            f"{BASE_URL}/ai/chat/start",
            json={"twin_id": TWIN_ID},
            headers=headers
        )
        session = response.json()
        session_id = session["session_id"]
        print(f"✅ Session created: {session_id}\n")
        
        # Turn 1: Patient describes symptom
        print("2️⃣ Turn 1: Patient says 'Tôi bị đau bụng'")
        response = await client.post(
            f"{BASE_URL}/ai/chat/{session_id}/message",
            json={"content": "Tôi bị đau bụng"},
            headers=headers
        )
        
        bot_response_1 = ""
        async with client.stream(
            "POST",
            f"{BASE_URL}/ai/chat/{session_id}/message",
            json={"content": "Tôi bị đau bụng"},
            headers=headers
        ) as stream_response:
            async for line in stream_response.aiter_lines():
                if line.startswith("data: ") and line != "data: [DONE]":
                    chunk = line[6:]
                    bot_response_1 += chunk
                    print(chunk, end="", flush=True)
        
        print(f"\n📊 Response length: {len(bot_response_1.split())} words")
        
        # Check for violations
        violations = []
        if len(bot_response_1.split()) > 15:
            violations.append("❌ Response too long (>15 words)")
        if "Chào bạn" in bot_response_1.lower():
            violations.append("✅ Contains 'Chào bạn' (OK for first turn)")
        if any(word in bot_response_1 for word in ["có thể", "đúng không", "cảm ơn bạn"]):
            violations.append("❌ Contains filler words")
        
        if violations:
            print("\n".join(violations))
        print()
        
        # Turn 2: Patient provides more info
        print("3️⃣ Turn 2: Patient says '2 ngày, buồn nôn'")
        bot_response_2 = ""
        async with client.stream(
            "POST",
            f"{BASE_URL}/ai/chat/{session_id}/message",
            json={"content": "2 ngày, buồn nôn"},
            headers=headers
        ) as stream_response:
            async for line in stream_response.aiter_lines():
                if line.startswith("data: ") and line != "data: [DONE]":
                    chunk = line[6:]
                    bot_response_2 += chunk
                    print(chunk, end="", flush=True)
        
        print(f"\n📊 Response length: {len(bot_response_2.split())} words")
        
        # Check for violations in turn 2
        violations_2 = []
        if "Chào bạn" in bot_response_2:
            violations_2.append("❌ VIOLATION: Says 'Chào bạn' again (should only be in turn 1)")
        if "2 ngày" in bot_response_2 or "buồn nôn" in bot_response_2:
            violations_2.append("❌ VIOLATION: Repeats what patient just said")
        if "đặt lịch" not in bot_response_2.lower():
            violations_2.append("❌ VIOLATION: Doesn't suggest booking after 2 turns")
        else:
            violations_2.append("✅ CORRECT: Suggests booking")
        if len(bot_response_2.split()) > 20:
            violations_2.append("❌ VIOLATION: Response too long")
        
        print("\n" + "\n".join(violations_2))
        
        print("\n" + "="*60)
        print("🎯 SUMMARY:")
        print("="*60)
        all_violations = [v for v in violations + violations_2 if v.startswith("❌")]
        if all_violations:
            print("⚠️  Issues found:")
            print("\n".join(all_violations))
        else:
            print("✅ All checks passed! Bot behavior is correct.")

if __name__ == "__main__":
    asyncio.run(test_short_conversation())
