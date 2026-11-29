# Logistics and Mobility Force journey

Status: local/staging implementation only. Production is unchanged.

The existing `#/fulfillmentbymsmes/logistics` route now supports qualified independent couriers, local riders providing B2B capacity, delivery companies, trucking operators, shipping companies, and freight providers. It explicitly excludes ordinary MarketplacePH rider booking and registration.

## Application and review

The progressive private application reuses authorized FLAME PH identity data and captures operator/representative type, service modes, vehicle or vessel classes, lanes and coverage requests, load constraints, temperature control, schedule, lead-time bands, tracking, proof of delivery, integration capability, insurance/permits, prohibited goods, quote model, incident/escalation contacts, evidence, and separate brand-delivery and hub-transfer requirements.

Submission is not approval. Applications support draft, submitted, under review, correction requested, pilot approval/accreditation, availability changes, suspension, expiry, and rejection. Coverage selection creates only a request. No public profile promises guaranteed coverage, lead time, availability, or price.

Assigned reviewers can inspect private records and use audited, 60-second evidence links. Approved profiles publish only reviewed service modes, vehicle/vessel classes, public coverage summaries, schedule summary, lead-time bands, tracking/POD capability, temperature-control indication, prohibited-goods limits, quote disclosure, and current availability. Insurance details, integration details, incident contacts, evidence, and private transaction requirements are excluded.

## Role-scoped shipment workspace

Approved logistics operators see only shipment legs assigned to their identity or organization. The workspace shows origin/destination areas, pickup windows, package and handling summaries, tracking references, waybills/shipping lists, handoffs, relevant external-payment declarations, discrepancies, proof events, and transaction messages.

Milestone and exception updates create append-only proof and shipment-history events. Pickup, transfer, delivery, and return milestones create acknowledged handoff records. Unassigned users cannot view or update the leg. MarketplacePH ordinary rider operations remain separate.

## Verification

- `npm run test:logistics`
- `npm run test:logistics-api-local`
- `npm run test:db-local`
- `npm run test:routes`
- `npm run build`

The local API test uses synthetic records and resets local Supabase after completion. Never point it at hosted or production infrastructure.
