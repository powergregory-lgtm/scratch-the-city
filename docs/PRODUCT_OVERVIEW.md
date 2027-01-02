# Scratch the City — Product Overview

## Product idea
A social travel and bucket-list app that helps people discover city experiences, save activities, complete them, reveal achievements, and share memories.

## Core experiences
1. Explore destinations and activities.
2. Browse city pages and activity details.
3. Save activities into personal lists.
4. Track completed experiences.
5. Celebrate completions with a scratch-style reveal.
6. Upload photos and share memories with friends.
7. Build a traveller profile.

## First working milestone
- App shell and navigation
- Account registration, sign-in, and profile
- City and activity data model
- Save/remove activities and personal lists
- Completion tracking
- Photo upload foundation

## Planned architecture
- Expo / React Native / TypeScript
- Supabase Auth
- Supabase PostgreSQL
- Supabase Storage
- Row Level Security for user-owned data

The Figma file is the design reference, not a live backend. Saving, publishing, photo selection, and scratch reveal need real implementation and persistence before launch.

[Figma prototype](https://www.figma.com/design/lccseDivlSkBz9RvgQ49T0/STC---TWFBL)

## Current development sequence (January 2027)

1. **Practical Travel Plans:** add private, shared accommodation, transport, reservations, booking references, notes and other itinerary entries alongside catalogue experiences. Practical entries are not scratches, points, memories or public catalogue submissions. Preserve accepted-member access and owner-only entry removal. Complete the migration, isolated regression and two-account UI checks before moving on.
2. **Little Traveller:** introduce the character on the profile page immediately next, even if the first version is just a simple, motivating visual introduction. Build out progress celebrations and character development later; do not make the introductory character wait for those systems.
3. **Community visual refresh:** resume the Community design improvements after the Little Traveller introduction.

### Little Traveller introductory version

The Travel Plans upgrade and its calendar/time wheel interface passed user testing. The first Little Traveller is an original starter character on the owner's profile, appearing near their identity, reusing the existing earned points and 250-point explorer levels. It adds no database writes or new points. The initial artwork is provisional; future options include customizable outfits/accessories, a souvenir fridge (magnets), a shelf (trophies), and a suitcase/briefcase (stickers), with authentic exploration milestones earned rather than purchased. Cosmetic purchases and unlocks, travel-page integration and collectible displays are separate later milestones.


### Little Traveller — creative direction (future milestone)

- Prefer original, expressive, stylized cartoon characters with oversized, playful proportions and personality rather than limiting the design to realistic human avatars. The reference supplied on January 2 illustrates the desired broad animation feel only; do not reproduce its character, art, interface, or assets.
- Let explorers choose original human and animal companions (initial ideas: a penguin, a moose, and other fun animals), with compatible outfits, accessories and expressions. Preserve the existing earned progression, identity and genuine accomplishment rules.
- Later introduce a miniature companion on Explore: it may briefly wander into a safe corner, wave hello, walk off screen, then return occasionally in another suitable position. Keep it optional, non-blocking, respectful of reduced-motion preferences, and away from text, navigation, scroll gestures and other controls. No pressure, pop-up interruption, fake achievement or purchase requirement.
- Keep this a later creative milestone; the current starter profile character remains in place while the larger product roadmap moves forward.

### Community presentation milestone

Make the chronological story feed the primary Community experience, with an original illustrative travel photograph, compact expandable composer retaining unsent drafts, readable stories with optional photo enlargement, and a separate searchable directory of real public explorers. Preserve existing earned context, audience rules, linked catalogue references, private shares, comments, reactions and profile-based post management. Community spotlight categories such as Top Travellers, Local Legends and Globe Trotters should return when they can be supported by meaningful, transparent data, not placeholder rankings. No database migration is required for this presentation step. Validate the web typecheck, narrow-screen layout and two-account privacy/social regression checks before continuing.
