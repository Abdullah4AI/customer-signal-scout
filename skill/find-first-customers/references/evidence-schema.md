# Evidence JSON schema

Create one JSON object in this shape and pass it to `scripts/build-report.mjs`.

```json
{
  "startup": {
    "name": "Product name",
    "url": "https://product.example",
    "one_liner": "Who it helps and what outcome it creates",
    "icp": "Concise ideal-customer definition"
  },
  "config": {
    "freshness_days": 90,
    "max_prospects": 20
  },
  "prospects": [
    {
      "name": "Public name or handle",
      "organization": "Organization or community context",
      "role": "Verified public role or null",
      "location": "Verified public location or null",
      "signal_type": "pain",
      "source": {
        "url": "https://original.example/post",
        "platform": "GitHub",
        "date": "2026-07-01",
        "author": "Public author or handle",
        "excerpt": "Short exact excerpt proving the signal"
      },
      "evidence": [
        {
          "url": "https://independent.example/source",
          "platform": "Company blog",
          "date": "2026-06-28",
          "author": "Organization",
          "excerpt": "Corroborating excerpt"
        }
      ],
      "why_fit": "Specific capability-to-pain match",
      "why_now": "Specific timing or intent rationale",
      "public_contact": {
        "channel": "GitHub profile",
        "url": "https://github.com/public-handle"
      },
      "scores": {
        "fit": 85,
        "intent": 70,
        "authority": 60,
        "reachability": 80
      },
      "score_rationales": {
        "fit": "Reason",
        "intent": "Reason",
        "authority": "Reason",
        "reachability": "Reason"
      }
    }
  ]
}
```

## Allowed signal types

`pain`, `buying-intent`, `migration`, `tool-switching`, `hiring`, `budget`, `evaluation`, `request-for-recommendation`, `workflow-gap`, `other`

## Null and privacy rules

- Use `null` for unknown role, location, or public contact.
- Do not add `email`, `phone`, or private-contact fields.
- Do not guess an employer, title, identity, geography, or contact route.
- A public professional profile URL is allowed only when the source exposes the same identity or organization context.
- Keep the original source URL, not a search-result URL or tracking redirect.
