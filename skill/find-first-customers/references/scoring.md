# Qualification scoring

Score each component independently from 0 to 100. The report builder recalculates freshness from the source date and computes the weighted total.

| Component | Weight | 80-100 | 50-79 | 0-49 |
|---|---:|---|---|---|
| Fit | 30% | exact ICP and capability match | adjacent use case or partial match | broad category relevance only |
| Intent | 25% | evaluating, requesting, migrating, or budget language | active pain with some urgency | passive interest or generic commentary |
| Authority | 15% | owner, founder, budget holder, or direct operator | influential practitioner or team member | identity or role uncertain |
| Reachability | 15% | clear public professional reply/profile route | public organization route | no responsible public channel |
| Freshness | 15% | computed from source age | computed from source age | computed from source age |

Freshness is deterministic:

- 0-7 days: 100
- 8-30 days: 90
- 31-60 days: 75
- 61-90 days: 60
- 91-180 days: 30
- over 180 days: 10

## Interpretation

- **85-100 Priority** — strong fit with direct current action or urgency
- **70-84 Strong** — credible near-term problem and usable public route
- **55-69 Watch** — fit exists but timing, authority, or reachability is weak
- **Below 55 Low** — do not include unless requested for market-learning context

## Anti-inflation rules

- Do not award intent points for a category mention alone.
- Do not award authority points based only on a username or bio fragment.
- Do not award reachability for guessed emails or personal contact details.
- Do not let multiple copies of one event raise confidence.
- Keep the component rationales specific enough that another reviewer could lower the score.
