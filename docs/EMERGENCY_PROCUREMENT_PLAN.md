# Emergency Procurement implementation plan

## Reuse

- `emergency_alerts` and `emergency_responses` remain the request and offer records.
- Existing seller inventory and seller profiles supply current catalog stock, price, distance, and supplier identity.
- `NotificationService` and `BackgroundJobQueue` remain the in-app notification path.
- Existing auth context, role guards, rate limiter, and `FacMartDatabase.transaction()` provide authorization and transaction boundaries.
- `B2BView` is the existing buyer/seller emergency interface; `FacMartApiClient` is shared by web and mobile.

## Gaps to address

- Emergency request detail is currently limited to title, machine, part code, description, urgency, and location.
- Offers do not capture physical verification or after-hours/pickup details.
- There are no contact rosters, external delivery providers, owner approvals, reservations, or one-time handovers.
- The mobile app is Expo based; Android alarm/full-screen alert capabilities require native permission and device validation. iOS cannot override silent mode with standard notifications.

## Planned changes

- Extend the existing request and offer contract additively and keep old clients compatible.
- Add relational emergency settings, contact, approval, reservation, handover, notification attempt, escalation, and audit records with indexes and constraints.
- Add authenticated APIs for settings, acknowledgment, owner approval, warehouse verification, OTP handover, and admin timelines.
- Keep external SMS, WhatsApp, push, and voice integrations behind provider interfaces. Report channels as unavailable until credentials and provider callbacks confirm them.
- Extend buyer, supplier, owner/warehouse, and admin screens using the current visual language.
- Add API tests for authorization, state transitions, OTP expiry/reuse, concurrent reservation, idempotency, and missing provider configuration.

## Database and compatibility notes

The current adapter supports both SQLite and PostgreSQL; migration SQL must work with both. Schema additions will be additive and existing emergency endpoints will continue accepting their current payloads.
