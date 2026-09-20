st: stable
phase: active
last: "Added 28 AI-generated, optimized WebP photographs for the fictional Alpin Panorama demo hotel, plus localized alt text, generation prompts and a tenant-scoped idempotent SQL content seed."
chg:
- f: public/images/alpin-panorama/
  a: add
  n: "28 images, 1536x1024, total 6,088,374 bytes; five room types, spa, dining and seasonal activities."
- f: scripts/sql/alpin-panorama-generated-images.sql
  a: add
  n: "36 media rows, 29 editorial story images and 3 offer images. Fills only blank story/offer slots; preserves existing photographs."
- f: docs/alpin-panorama-image-prompts.json
  a: add
  n: "Built-in image_gen prompts, dimensions, byte sizes, DE/EN/TR alt text and exact slot mappings."
vfy:
- c: "Pillow decode, dimensions and byte-size checks for all 28 WebP files"
  r: pass
- c: "SQL seed executed in a transaction and rolled back against the actual demo schema"
  r: pass
- c: "Production deploy and live image audit"
  r: skip
next:
- "Wait for Netlify asset deploy, apply the data-only SQL seed, verify live images and update this snapshot."
- "Prior unrelated website work remains: older room/hotel/offer/gallery layouts, stories editor and Turkish editorial copy."
avoid:
- "Do not overwrite concurrent main changes or tenant-provided photos."
- "Generated images portray a fictional demo, not verified real hotels or attractions."
