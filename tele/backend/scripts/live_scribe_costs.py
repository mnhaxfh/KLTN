"""Token-only evaluation accounting. Prices must be supplied through environment."""

from decimal import Decimal, InvalidOperation


def token_costs(attempts, prices):
    input_total = output_total = cached_total = reasoning_total = 0
    unknown = 0
    for attempt in attempts:
        usage = attempt.get("usage_counts", {}) if isinstance(attempt, dict) else attempt.usage_counts
        if "prompt_tokens" in usage and "completion_tokens" in usage:
            incoming, outgoing = usage["prompt_tokens"], usage["completion_tokens"]
            cached = usage.get("cached_tokens")
            reasoning = usage.get("reasoning_tokens")
        elif "promptTokenCount" in usage:
            incoming = usage["promptTokenCount"]
            visible, reasoning = usage.get("candidatesTokenCount"), usage.get("thoughtsTokenCount")
            # Gemini total includes thinking. Missing thought counts are only
            # recoverable if a reported total supplies the full billed output.
            outgoing = (usage["totalTokenCount"] - incoming if "totalTokenCount" in usage else
                        visible + reasoning if visible is not None and reasoning is not None else None)
            cached = usage.get("cachedContentTokenCount")
        else:
            incoming = outgoing = cached = reasoning = None
        if incoming is None or outgoing is None or outgoing < 0:
            unknown += 1
            continue
        input_total += incoming
        output_total += outgoing
        cached_total += cached or 0
        reasoning_total += reasoning or 0

    def number(name):
        try:
            value = Decimal(str(prices.get(name)))
            return value if value.is_finite() and value >= 0 else None
        except (InvalidOperation, ValueError):
            return None

    input_price, output_price = number("input_usd_per_million"), number("output_usd_per_million")
    cached_price, exchange = number("cached_input_usd_per_million"), number("usd_to_vnd")
    usd = None
    if not unknown and input_price is not None and output_price is not None:
        usd = ((Decimal(input_total - cached_total) * input_price + Decimal(cached_total) *
                (cached_price if cached_price is not None else input_price) +
                Decimal(output_total) * output_price) / Decimal(1_000_000))
    return {
        "input_tokens_known": input_total, "output_tokens_known": output_total,
        "reasoning_tokens_reported": reasoning_total, "cached_input_tokens_reported": cached_total,
        "attempts_with_unknown_usage": unknown, "usage_complete": unknown == 0,
        "prices": {name: str(value) if value is not None else None for name, value in (
            ("input_usd_per_million", input_price), ("output_usd_per_million", output_price),
            ("cached_input_usd_per_million", cached_price), ("usd_to_vnd", exchange))},
        "estimated_usd": float(usd) if usd is not None else None,
        "estimated_vnd": float(usd * exchange) if usd is not None and exchange is not None else None,
        "definition": "Reported usage summed across attempts; reasoning is included once in billed output. Missing usage is unknown, never zero. Env prices estimate paid token cost, not invoice/free-tier charges.",
    }
