# Checkout Service — AI Architecture Map

> [!info] How to use this document
> This map is written for people and for AI coding agents. Keep it current when structure changes. Details about decisions and debt live in [[TECHNICAL_REPORT|Technical Report]], work in [[KANBAN|Kanban]] and quality in [[QA_BOARD|QA Board]].

## System context

```mermaid
flowchart LR
  Shop[Web shop] -->|REST| Gateway[API gateway]
  Mobile[Mobile app] -->|REST| Gateway
  Gateway --> Checkout[Checkout service]
  Checkout -->|charges| PSP[Payment provider]
  Checkout -->|reads| Catalog[Catalog service]
  Checkout -->|writes| Ledger[(Ledger)]
  PSP -.->|webhooks| Checkout
  Checkout -->|events| Bus[[Event bus]]
  Bus --> Reporting[Reporting service]
```

## Components

| Component | Responsibility | Depends on | Owner |
| --- | --- | --- | --- |
| API gateway | Routing, rate limits, authentication | — | Platform |
| Checkout service | Cart, payment intents, order creation | Catalog, ledger, PSP | Payments team |
| Payment provider | Card authorization and capture (external) | — | External |
| Ledger | Double-entry records of every money movement | — | Data team |
| Event bus | Publishes `order.paid`, `payment.failed` | — | Platform |
| Reporting service | Aggregates ledger events for finance | Event bus | Data team |

## Key flows

### Payment intent

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Checkout API
  participant L as Ledger
  participant P as Payment provider
  C->>A: POST /v2/intents (Idempotency-Key)
  A->>A: replay stored response if key is known
  A->>L: reserve intent
  A->>P: authorize card
  alt authorized
    P-->>A: authorized
    A->>L: record capture
    A-->>C: 201 Created
  else declined
    P-->>A: declined
    A->>L: release reservation
    A-->>C: 402 Payment Required
  end
```

> [!warning] External dependency
> Card authorization is owned by the payment provider. Retries and timeouts there cannot be fixed inside this repository — see task TASK-2 on the board.

### Invariants

- Money is only ever moved through the ledger; the checkout service never mutates balances directly.
- Every payment intent carries an idempotency key. Retrying a request must return the original intent.
- Webhook processing must be idempotent, because the provider delivers **at least once**.

## Data model

```mermaid
classDiagram
  class Cart {
    +string id
    +string userId
    +items()
  }
  class PaymentIntent {
    +string id
    +string idempotencyKey
    +string status
    +number amount
  }
  class Order {
    +string id
    +string status
    +number total
  }
  class LedgerEntry {
    +string id
    +number debit
    +number credit
  }
  Cart "1" --> "0..1" PaymentIntent : creates
  PaymentIntent "1" --> "1" Order : confirms
  Order "1" --> "*" LedgerEntry : records
```

## Cross-cutting concerns

- [x] Structured logs with a correlation id on every request
- [x] Idempotent webhook handling
- [ ] Rate limits per API key
- [ ] Encryption of stored payment methods at rest using envelope keys

## Related documents

- Test definitions: [[TEST_CASES|Test Cases]]
- Executions and results: [[QA_RUNS|QA Runs]]
