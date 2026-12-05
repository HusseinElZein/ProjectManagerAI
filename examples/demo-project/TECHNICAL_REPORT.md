# Checkout Service — Technical Report

## Summary

The checkout service is in good structural health but carries two areas of debt: payment
persistence has no idempotency layer, and the ledger export does not scale. The current
priorities are tracked in [[KANBAN|Kanban]]; known defects in [[QA_BOARD|QA Board]].

## Decisions

### Idempotency keys on payment intents

**Status:** decided, being implemented (TASK-1)

Clients may retry any `POST /v2/intents`. Without idempotency a retry can create and
authorize two payments. We store the response for each key and replay it.

```mermaid
stateDiagram-v
  [*] --> Created
  Created --> Authorized
  Created --> Failed
  Authorized --> Captured
  Authorized --> Voided
  Captured --> [*]
  Voided --> [*]
  Failed --> [*]
```

Rejected alternatives:

- *Client-side request ids only* — provides tracing, not safety.
- *Database unique constraint on amount and customer* — rejects legitimate repeats.

### Partitioning the ledger by month

**Status:** proposed (TASK-5)

The export behind the finance report scans the whole ledger. Partitioning keeps each
query inside one or two partitions. The break-even is around $5 \times 10^7$ rows, which
the table is expected to reach next year.

```mermaid
xychart-beta
  title "Ledger rows by quarter (millions)"
  x-axis [Q1, Q2, Q3, Q4]
  y-axis "Rows" 0 --> 60
  bar [18, 24, 31, 44]
```

## Complexity

| Area | Complexity | Reason |
| --- | --- | --- |
| Payment state machine | High | Six states, two external actors, retries |
| Cart | Low | Plain CRUD, short lifetime |
| Ledger export | Medium, rising | Full table scan today |
| Webhook processing | Medium | At-least-once delivery, ordering not guaranteed |

## Debt and risks

> [!danger] No idempotency layer
> A client retry can charge a card twice. This is the highest-value work in the queue.

> [!note]- Lower priority items
> - The refund endpoint duplicates validation from the capture endpoint.
> - Two date libraries are in use.
> - The webhook signature check uses a deprecated hash.

The diagram below is intentionally broken to show how a malformed diagram is isolated
instead of breaking the page:

```mermaid
flowchart LR
  Checkout --> ] invalid node [
```

## Open questions

- [ ] Which retry schedule does the payment provider guarantee? (blocks TASK-2)
- [ ] Do we need multi-currency before the next peak? (TASK-7)
- [x] Is envelope encryption acceptable for stored payment methods?

## Related documents

- Structure and flows: [[AI_ARCHITECTURE_MAP|AI Architecture Map]]
- Test coverage of these areas: [[TEST_CASES|Test Cases]]
