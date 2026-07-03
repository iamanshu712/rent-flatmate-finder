/**
 * Compatibility scoring service.
 *
 * Primary path: call the Anthropic Claude API with the tenant profile and
 * listing details, and ask for a JSON score + explanation.
 *
 * Fallback path: if the LLM call fails, times out, or returns malformed
 * output, fall back to a deterministic rule-based score so the feature
 * degrades gracefully instead of breaking the app.
 */

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

function buildPrompt(listing, tenantProfile) {
  const listingSummary = {
    title: listing.title,
    location: listing.location,
    rent: listing.rent,
    available_from: listing.available_from,
    room_type: listing.room_type,
    furnishing_status: listing.furnishing_status,
  };
  const tenantSummary = {
    preferred_location: tenantProfile.preferred_location,
    budget_min: tenantProfile.budget_min,
    budget_max: tenantProfile.budget_max,
    move_in_date: tenantProfile.move_in_date,
  };

  return `Given this room listing: ${JSON.stringify(listingSummary)} and this tenant profile: ${JSON.stringify(
    tenantSummary
  )}, compute a compatibility score from 0 to 100 based on budget and location match. Respond with ONLY valid JSON in this exact shape and nothing else: {"score": number, "explanation": string}. The explanation should be one short sentence (max 30 words) that a tenant would understand.`;
}

async function callAnthropic(prompt, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6',
        max_tokens: 200,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Anthropic API returned ${response.status}`);
    }

    const data = await response.json();
    const text = (data.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim();

    const cleaned = text.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleaned);

    if (
      typeof parsed.score !== 'number' ||
      parsed.score < 0 ||
      parsed.score > 100 ||
      typeof parsed.explanation !== 'string'
    ) {
      throw new Error('Malformed LLM response shape');
    }

    return {
      score: Math.round(parsed.score),
      explanation: parsed.explanation,
      source: 'llm',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic rule-based fallback. Weighs budget fit (60%) and location
 * match (40%) using simple, explainable heuristics.
 */
function ruleBasedScore(listing, tenantProfile) {
  let budgetScore;
  if (listing.rent <= tenantProfile.budget_max && listing.rent >= tenantProfile.budget_min) {
    budgetScore = 100;
  } else if (listing.rent < tenantProfile.budget_min) {
    // Cheaper than desired range - still good, small penalty for big gaps
    const gap = tenantProfile.budget_min - listing.rent;
    budgetScore = Math.max(60, 100 - Math.round((gap / tenantProfile.budget_min) * 100));
  } else {
    // Above the max budget - penalize proportionally to overage
    const overage = listing.rent - tenantProfile.budget_max;
    budgetScore = Math.max(0, 100 - Math.round((overage / tenantProfile.budget_max) * 150));
  }

  const normalize = (s) => s.trim().toLowerCase();
  const listingLoc = normalize(listing.location);
  const tenantLoc = normalize(tenantProfile.preferred_location);
  let locationScore;
  if (listingLoc === tenantLoc) {
    locationScore = 100;
  } else if (listingLoc.includes(tenantLoc) || tenantLoc.includes(listingLoc)) {
    locationScore = 70;
  } else {
    locationScore = 30;
  }

  const score = Math.round(budgetScore * 0.6 + locationScore * 0.4);

  const budgetNote =
    budgetScore === 100
      ? 'fits comfortably within the budget'
      : listing.rent > tenantProfile.budget_max
      ? 'is above the preferred budget'
      : 'is below the preferred budget range';
  const locationNote =
    locationScore === 100
      ? 'is in the exact preferred location'
      : locationScore === 70
      ? 'is close to the preferred location'
      : 'is not in the preferred location';

  return {
    score,
    explanation: `This listing ${budgetNote} and ${locationNote}.`,
    source: 'rule_based',
  };
}

/**
 * Computes a compatibility score, trying the LLM first and gracefully
 * degrading to the rule-based heuristic on any failure.
 */
export async function computeCompatibility(listing, tenantProfile) {
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 8000);

  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.startsWith('sk-ant-xxxx')) {
    // No key configured - skip straight to fallback rather than making a
    // doomed network call.
    return ruleBasedScore(listing, tenantProfile);
  }

  try {
    const prompt = buildPrompt(listing, tenantProfile);
    return await callAnthropic(prompt, timeoutMs);
  } catch (err) {
    console.warn('[llmService] LLM scoring failed, falling back to rule-based score:', err.message);
    return ruleBasedScore(listing, tenantProfile);
  }
}
