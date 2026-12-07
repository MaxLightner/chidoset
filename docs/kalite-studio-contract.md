# Kalite / Studio 3.10.2 compatibility

- DB project: existing CHIDO schema; migration 20261207121326.
- Studio local folder and file naming are unchanged. Existing thumbnail manifest upload links the family palette automatically.
- The application fetches authorized families and signed storage URLs. Existing company links remain required for shared materials; company-owned families are restricted to their owner company. No hardcoded Oyaz families or synthetic swatches.
- Sample identity is the existing family/swatch code, never the slider index. The strip is used only for contiguous slots and matching count. Optional normalized bounds can be stored; absent bounds mean equal-width slots.
- Missing albedo stays preview-only. Original material reset remains available. Legacy fallback textures remain.
- Code reservation RPC is available for the next Studio update; Studio 3.10.2 itself still generates codes locally. The new DB uniqueness/immutability guards reject collisions but cannot make unmodified offline clients reserve codes automatically.
- The existing Studio uploads files in place; full versioned/atomic publication and end-to-end multi-device conflict testing remain future Studio work.
- The application refreshes published Kalite when opening the material picker. Material parameters are read from the authorized catalogue projection, which is authoritative for rendering.
