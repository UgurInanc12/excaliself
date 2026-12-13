# Opt-in Team screen writes through one OAuth grant

ADR 0003 remains the default. A host can explicitly delegate HTML screen editing to one existing OAuth grant on one Team drawing. Both settings must match. The grant belongs to the authenticated caller, not an identifier supplied in tool arguments. Revoking the grant removes this capability. No general scene replacement, deletion or Private autosave path is exposed.

Revision writes keep the member checks and optimistic base revision. Layout uses the authoritative Room (ADR 0002), including when no tab is connected. It broadcasts changed elements and waits for persistence. Source and placement are separate operations: a layout failure does not roll back a saved source. A failed flush can still be retried by the Room, so read back before retrying. There is no member tab undo for a server edit. The proposal tools remain available for interactive review.
