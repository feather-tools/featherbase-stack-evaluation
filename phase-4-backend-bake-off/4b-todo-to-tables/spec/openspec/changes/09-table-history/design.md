# Design

Record the design decisions before building:
- How a design change and its history entry are written in the same
  transaction, so neither exists without the other.
- How before and after are stored, so an entry can be shown in plain words
  and an undo can put things back exactly.
- How record histories find the design changes that touched a record.
- Which undos are allowed, and how a later change blocks an undo (for
  example, undoing a rename after the column was removed).
- What the framework provided and what was hand-rolled.
