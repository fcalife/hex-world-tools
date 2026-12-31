# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
The GM of a weekly freeform map game (a fantasy RPG where players control individuals, organizations or nations). The GM runs the page live during a session and streams it, so players watch every roll. Players may also open it on their own.

## Product Purpose
Takes the round-by-round upkeep off the GM: initiative, dice, Notables, Population Actions and trade. Success is a session where the GM never stops to look up a table or do arithmetic, and players trust the rolls.

## Positioning
Rolls are true random numbers from random.org and follow this game's own rules: outcome tables, Nat 1 cancelling, critical paradoxes, turn order.

## Operating Context
One Round is 10 in-world years. The GM enters the Round number, rolls initiative, goes through each participant on the Dice tab, then finishes the Round, which downloads its log. A Round can have more than 20 participants. Rules are bent on the spot, so nothing may block an out-of-order turn, a re-roll or a custom action.

## Capabilities and Constraints
- Static page: no build step, no backend, no logins. Hosted on Vercel from a public repository.
- Data stays in the browser that entered it. Works on phones.
- Interface language: English.
- Out of scope for now: nation sheets (made elsewhere) and map tools (waiting for the new map).
- The rulebook PDFs are private and never go into the repository.

## Product Principles
- Function first: the page is a working tool, not a prop.
- Only show what the current step needs.
- The GM can always overrule the tool.
- A roll must be readable by someone watching the stream.
