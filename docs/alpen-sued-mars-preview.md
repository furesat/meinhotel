# Alpen Süd · MARS 1.0.3 preview

Status: UNPUBLISHED / validation incomplete. This is a fictional hotel concept, not a claim about an existing property.

Target: hotel f680ea3c-2a13-46f2-abe0-05258f576808, German home only. No database changes, no room inventory manipulation, no rate or booking changes.

## Direction

Audience hypothesis: couples and families seeking wellness and active holidays near the Austria–Italy border. Primary action: check real dates and availability using the existing PMS. Signature moment: the geographic border as a contour-line composition leading from the mountain hero into a two-country experience and schematic map. Material palette: spruce foliage, limestone, snow and terracotta. Three directions considered: architecture-led arrival (selected; tangible visual atmosphere and immediate booking), activity-first seasonal explorer (rejected as weaker for rest-focused guests), and room-first catalogue (rejected as weaker place identity). This is a single-model design judgement, not user research.

## Implemented
Custom responsive homepage shell, navigation, editorial sections, illustrative hotel/room/spa images, geographic SVG artwork, room category cards and BookingBar from the PMS. Existing booking/contact/room paths are preserved.

## Not verified / release blockers
- Image service returned 3 images. Its URL could not be resolved from the local sandbox; URL persistence and in-browser delivery not verified. Food, winter, summer requests were rate limited. Download generated originals into durable storage and verify alt and image status.
- MARS gate script is not present in the execution filesystem. Python itself is installed. No claim of running mars_check.py or VIRE.
- Next build, TypeScript, lint, browser screenshots at 1440/390, accessibility, date search and actual reservation flow are NOT_RUN.
- Actual inventory has four rooms, not 40; target concept is clearly marked fictional. No live inventory, prices or hotel classification are fabricated.
- Other site languages and subpages remain unchanged. Actual contact destination is still the existing PMS profile.
- Do not merge or deploy before validation and resolution of these blockers.
