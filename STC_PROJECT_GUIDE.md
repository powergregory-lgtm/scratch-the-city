# Scratch the City — Living Project Guide

**Established:** 30 December 2026  
**Working repository:** `powergregory-lgtm/scratch-the-city`  
**Working branch:** `feature/personal-travel-plans`  
**Status:** Catalogue foundation applied to the main database and postflight metadata/counts verified by the founder. Founder reports Explore buckets, Community automatic linking/saving, and optional photo posting are working. TypeScript and disposable Community photo policy regression passed; founder applied the new narrowly scoped photo policy to the main project and reports the requested live two-account checklist passed. Founder reports the independent city save/visit checklist passed in the live app. Separate TypeScript and expanded disposable city-RLS console output has not been supplied.

This guide is the shared reference for product decisions, technical context and the next development step. It is intended to survive changes of chat, model and developer. It consolidates the project context available from earlier conversations and repository inspection; it is not a verbatim transcript of every conversation. Working features below are based on prior implementation and the founder's reported testing unless explicitly stated otherwise. Do not mistake a proposed feature, a committed SQL file, or a successful TypeScript check for a deployed and tested feature.

## 1. Purpose and non-negotiable principles

Scratch the City (STC) is a social experience-discovery and bucket-list platform. It helps people discover cities, local adventures and themed challenges, plan what they want to do, scratch off experiences, capture memories and inspire others.

**Inspire and compel people to do more, see more, live more.**

- Experiences first, commerce second, inspiration always.
- Discovery should make someone want to go out and experience something, not merely consume content or buy a product.
- Sponsors are welcome when they genuinely improve discovery or add inspiration. Do not let paid placements overwhelm real experiences, editorial integrity or community stories.
- Make everyday local adventures as meaningful as major international trips.
- Keep private personal aspirations private unless their owner chooses to share.
- Make saving an inspiring idea effortless wherever it appears.
- Build the foundations carefully before polishing or launching. The founder has pursued this idea for about ten years through Wix, Figma and now a working application.

## 2. Launch strategy

Follow this order, rather than rushing toward public release:

1. **Core functionality and foundations** — data model, permissions, catalogue, discovery, personal lists, social and planning flows; preserve what already works.
2. **Visual identity and presentation** — a significant design pass once core interactions are stable, responsive testing and accessible presentation.
3. **Legal and IP review** — inventory assets, imagery, branding, source material, licences, borrowed design elements, terms, privacy and content moderation; resolve issues before launch.
4. **Beta launch** — invite a controlled community to test real behaviour, gather feedback and seed quality content.
5. **Public launch and ongoing growth** — permanent website; mobile experience and expansion as appropriate.

Do not treat the present development interface as the final design. The desired direction is modern coastal: teal/aqua with warmer accents, imagery leading, polished and inviting rather than text-heavy.

## 3. Technical orientation

| Area | Current approach |
|---|---|
| Source control | GitHub repository above; Codespaces development; current work on feature/personal-travel-plans |
| Application | Expo, React Native, React Native Web, TypeScript; major existing UI logic in App.tsx |
| Backend | Supabase PostgreSQL, authentication, row-level security (RLS), storage and database functions |
| Local development | Chromebook via Codespaces and Expo web; iPhone and iPad available for device testing |
| Deployment | Development web preview today; permanent web presence is the goal |
| Database environments | Founder currently has only the main Supabase project; no separate test database confirmed |

Useful Codespaces commands (from the repository root):

```bash
git status
git branch --show-current
git pull
npx tsc --noEmit
npx expo start --web
```

The web preview port is determined by Expo (8083 has been used before). The app historically uses `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` through the local environment. Never put private credentials or privileged database/service keys into this guide, source code, or chat. Do not overwrite the founder's uncommitted work.

Existing database building blocks include profiles, cities, activities, user lists and list activities, completions, follows, notifications, messages, travel plans and their membership/items, Community posts/likes/comments, points/badges and memory-photo storage. Inspect current source and applied schema before changing any of them; the repository and database can be at different migration stages.

## 4. Product areas and progress

### Explore — the discovery engine

- Discover individual experiences, cities, and eventually curated collections.
- **Up Your Alley:** eight varied recommendations across locations and categories; carousel with touch and mouse dragging, automatic advance about every 6–7 seconds, stopping when manually interacted with.
- **In Your Area:** local experiences and events (concerts, sports, community activities), a separate swipeable area; cards may feature a short selection of items. Desktop sections can sit side by side.
- Strong imagery and a considered border/visual treatment are part of the presentation direction. Final design pass is later.
- **Implemented; founder reports working:** save/unsave immediately from Up Your Alley, city experience lists and Explore interest results, without leaving the page. The bucket fills gold when saved, uses the member's default list and canonical activity ID, and is synchronized with the detail action. Completed items show a check rather than a new save button. The existing detail navigation remains separate (See more); a quick-details/photo overlay remains a later enhancement.
- Saving to My Ideas is not the same as liking a Community post.

### My List / My Ideas, memories and profile

- A member can save individual catalogue experiences, entire cities and entire collections independently.
- My Ideas is the personal idea list; use canonical experience identities rather than creating duplicates when saved in multiple contexts.
- My List grouping should support geographical views (continent/country) and distance; interest/category grouping is an area for further development.
- Distance is optional: a manually chosen home city, private, removable/changeable at any time. Calculate from city centres; no GPS tracking; do not publicly expose the member's home city.
- Completing an experience creates a scratch/memory with photo, story, rating and the existing completion/reward workflow. Completions remain the shared source of truth for progress.
- Memories are not a main navigation destination; preserve memory/photo rewards and the ability to share the story to Community.
- Profile includes public/private settings, followers/following, the avatar menu (profile/settings/sign out), and My Community Posts. Profile highlights, top-three wishlist items, cities/countries and badges are part of the profile direction; verify current implementation before calling every profile enhancement finished.

### Community — the social heartbeat

The identity is **“The world is waiting.”** It is a place to catch up with fellow explorers and discover inspiration, not a sales feed.

- “From your community” shows real stories and completed-experience posts in chronological order. “A little inspiration” supports discovery.
- Top Traveller, Local Legends and Globe Trotters are desired future discovery/community features.
- Current working baseline, previously tested: share an adventure, public/follower visibility, follow/unfollow, feed and profile posts, likes, comments, collapsed comments, edit indication and timestamps, post/comment deletion.
- Notifications for likes and comments take the recipient to the relevant post on their profile rather than moving that post to the top of the chronological Community feed.
- Do not disturb these working behaviours when adding catalogue links.

**Approved linking rule: one post = one automatically linked catalogue experience, where applicable.**

First implementation (`3236b72`): published catalogue activities shared directly from the detail screen automatically carry the exact canonical activity ID and city; selectable story/visibility controls do not ask the member to select an experience. Existing completion shares already carry the IDs. Feed and My Community Posts resolve the exact published catalogue link and display the same gold bucket used in Explore; no title matching, no card for an unpublished/archived reference, no link from general posts or a personal side quest. A failed link lookup leaves the ordinary feed available with a retry. The contextual composer is independent of the general draft, does not copy private memory photos/text, defaults private profiles to Only me, and requires a public profile for sharing with others, consistent with existing completion sharing. Personal quest creation/sharing UI remains a later milestone. This update requires no new database migration.

| Sharing source | Expected behaviour |
|---|---|
| Approved catalogue experience | Carry the actual experience ID automatically into the post. No search or pick list. |
| General Community story | No experience link unless sharing an experience directly. |
| Personal side quest | Optional personal story; not a public catalogue item and not saveable by other users. |
| Future multi-stop/road-trip posts | Introduce an optional experience pick list when multiple linked experiences are actually supported. |

On a linked catalogue post, show the existing canonical experience and the bucket icon. Other members can add it directly to My Ideas; update the icon to gold when saved. The current post schema already has an activity reference, and prior review found a completion-sharing path carrying it. Confirm all creation paths and feed/profile queries actually carry the correct identifier before implementing the UI. Existing unlinked posts need to keep working. Do not create a catalogue activity from arbitrary post text.

### Social accounts and notifications

Prior two-account checks confirmed authentication/account switching, follows, profile privacy, in-app messages and notifications, the message/envelope notification indicator, Enter-to-send, mark all notifications as read, and the top-right account avatar/menu. Push notifications are a later milestone. Preserve privacy and author permissions in addition to visible UI behaviour.

### Travel Plans — collaborative planning

A plan is a named trip or destination, containing neighbourhoods/areas and experiences, with an optional Plan by Day view.

- Create and rename plans/areas, add ideas from My Ideas, set dates through a mini-calendar, optionally set hour/minute and AM/PM.
- Timed items order naturally in Plan by Day. Untimed ideas are allowed; support sensible placement among timed items.
- Drag-and-drop ordering, collapsible neighbourhoods and days, and editing times both in Ideas and Plan by Day.
- Allow the owner to invite another member by username; create an in-app notification and acceptance workflow. Accepted members can contribute and reorganise ideas without requiring approval for every change.
- Owner controls membership, invitations and destructive plan actions. Removing another member's experience should notify that contributor; removing it from a trip must not remove it from their personal list. Verify the notification on removal during testing.
- Keep confirmation/non-empty safeguards for destructive actions. Test consistency across accounts after changes.
- Prior two-account testing confirmed sharing, adding, ordering and time updates. Preserve these features; verify exact current deletion permissions in source.
- Later: shareable/profile travel plans, improved group privacy for people who prefer a private profile, push notifications.

## 5. Catalogue and personal-list decisions (approved design)

### A. Canonical city-linked experiences

Every public catalogue experience belongs to a real city/destination. Do not create placeholder or pretend cities for global challenges. Multiple people may suggest the Eiffel Tower, but STC should curate one canonical entry for the relevant experience in Paris, rather than approving unlimited duplicates. Review potential duplicates by city, title, venue and intent; distinct experiences may legitimately exist at the same landmark.

- Regular members can suggest catalogue items; approved contributors can prepare fuller submissions.
- STC administrators review, approve, publish and verify catalogue content. No self-approved submissions or self-granted contributor/admin privileges.
- Keep submission workflow and public catalogue separate. Submission approval can point to an existing entry rather than creating another.
- Publication and verification are distinct. Existing activities should remain published and usable but unverified until reviewed; never award a verification badge just because they existed before the migration.
- Introduce seasonal, limited-time, special-event and other editorial categories later. A place-specific seasonal item should remain associated with its city.
- Routine catalogue removal is **archival rather than permanent deletion**. Protect member memories, completed experiences, saved ideas, Community links, collection progress and travel plans. Permanent deletion is exceptional, restricted and dependent on a controlled dependency/impact check. No normal administrator action should silently cascade away members' history.

### Future expansion: public discovery versus official city lists

Founder raised this as a later idea on 30 December 2026, not a request to interrupt collection UI development. STC and authorized administrators for a region, country or city should retain editorial control of official city lists and collections within their assigned scope (regional role enforcement is not yet implemented). An attraction owner or aspiring contributor should be able to prepare an item and request official placement. A city list can remain selective (the founder used a New York list of under about 50 as an example) without excluding every other legitimate experience from STC.

Proposed distinction for later design review:
- **Official curated list/collection membership:** deliberate editorial selection. Applying for a place does not confer it. A business cannot self-approve, buy a guaranteed spot, or inflate completion criteria.
- **Extended city discovery:** searchable non-curated experiences, potentially under “Off the Grid” or a similar city discovery category. “Hidden Gems” could be a separately curated selection, not an automatic label for every unselected listing. An attraction can be eligible for public discovery while its request for official inclusion is pending or declined, provided it passes a separate public-content/moderation and canonical-duplicate review. Drafts, spam, unsafe or otherwise disallowed content should not become public merely because the creator requests visibility. A rejection for official selection is not automatically a rejection for public visibility.
- Keep the canonical experience identity tied to the actual city; do not make duplicates for each list, or use fake cities. Separate publication/visibility, verification, official-list membership and submission review. A single public item may belong to zero or many curated lists/collections. Protect existing personal memories, saves, Community links and achievements when changing editorial membership. Exclude extended-discovery items from official city-list completion criteria unless chosen by an authorized editor.
- Current implementation treats published city activities as discovery/city-list items; it does **not** yet separately support official membership or general searchable public directory entries. A future explicit membership model and regional admin scope/moderation workflow will be needed. Do not simply publish extra submissions under present rules or weaken the approval safeguards.

### B. Saving a city and city visits

Members may save Paris itself and also save specific Paris experiences. Saving or removing the city must not automatically save or remove all of its experiences. A member may record **Visited** even if they did none or only some of the city's experiences. Saving, visiting and completing are independent concepts.

First independent city UI committed (`8b1497a`); founder reports the live checklist passed: direct gold bucket on Explore city cards and city detail, independent green Visited/undo action on city detail, Saved and Visited filter views in My Ideas (with distinct counts), account-scoped loading/mutation and return navigation. My Ideas total counts include saved cities as separate ideas; destinations/continents are deduplicated across saved cities and saved activities. Saving/removing/visiting a city only writes to `user_saved_cities` or `user_city_visits`; it does not automatically affect any individual experience, Memory, travel plan, points or badge. Visits remain private in My Ideas at this stage; Profile counts and existing experience-based achievements are unchanged. Visit timestamp records when the user marks it, not a user-entered historical visit date. No new SQL migration is needed. City completion criteria remain a later product decision.

A **Completed!** state for completing a city list is an agreed goal. Before implementing the exact completion rule, establish which list is measured (the curated city list or a selected personal subset), what happens when its contents change, and how archived or seasonal items count. Do not equate visiting a city with completing its list.

### C. Collections are separate, first-class objects

Examples: “Visit all MLB ballparks” or a curated set of prestigious golf courses.

- Each individual ballpark or other experience belongs to its real destination.
- A collection groups existing canonical experiences across cities; it is not itself a fake city.
- Collections have their own editorial approval/verification/publication, description and item order.
- Save a collection to My List independently of saving its items. Do not bulk-add everything automatically.
- Progress uses the member's existing individual completions, even if an experience was completed before the collection was saved or via another list.
- When all eligible items are complete, offer explicit completion confirmation and keep an achievement snapshot so later editorial changes do not erase the member's achievement. Specify how archival and changing collection content affect progress before release.

**First collection proposal (not yet created or published): Five Iconic Landmarks.** The founder supplied a read-only inventory of 41 published activities across 11 real cities. The following five are exact existing catalogue titles, proposed to exercise cross-city reuse rather than create new activities:

| Position | City | Country | Existing activity title |
|---|---|---|---|
| 1 | Barcelona | Spain | Admire the Sagrada Família |
| 2 | Paris | France | See the Eiffel Tower sparkle |
| 3 | Rome | Italy | Explore the Colosseum |
| 4 | Tokyo | Japan | Explore Senso-ji Temple |
| 5 | Sydney | Australia | Walk across the Sydney Harbour Bridge |

The collection is a proposed initial editorial/QA example; confirm the selection with the founder before writing live records. Resolve exact canonical IDs by city/country/title and require a unique currently published match before any insert. Use a controlled draft/publish process, no self-appointed admin, no duplicate experience inserts, and no new main migration for the member-side UI. The existing foundation has the required tables and completion RPC. Current next implementation: published collection discovery in Explore, independent gold bucket saving, a saved collections section in My Ideas, collection detail with existing activity links and progress from existing completions, and explicit server-confirmed completion. Confirmed snapshots should remain intact; proposed first UI disallows removing an earned collection until durable achievement/unsave semantics are designed. Use only current published items for new progress, retain previously earned snapshots separately; require backend confirmation. Test with both accounts, existing completion histories and independent saves. The guarded [first collection draft SQL](supabase/maintenance/create_first_collection_draft.sql) is committed (`5c3d8a6`). It resolves the five existing unique published matches inside a transaction, refuses a duplicate collection or missing/ambiguous activity, creates only a draft/unverified collection with five ordered links, and returns an owner preview. No administrator grant, new activity, publication or verification is included; `created_by` is intentionally null for the owner SQL bootstrap. A repeat run deliberately refuses instead of overwriting. The existing disposable runner was extended (`15af813`) to apply this exact file in the synthetic database and assert missing/ambiguous/duplicate guards, ordered links, unchanged existing application row counts, and owner/editor versus ordinary member/anonymous draft visibility. Source readback and bash syntax passed. Founder subsequently ran the expanded disposable suite in Codespaces at branch head `6bf0cb9` and provided full PASS output. The original regression, independent city saves/visits, missing and ambiguous published match rejection, exact five ordered links, duplicate refusal, unchanged legacy application counts and member/anonymous draft visibility all passed. No main database connection was made. The fixture preview was `draft`/`unverified` for all five rows. The founder ran the exact tested draft SQL in the main Supabase SQL Editor and supplied the five matching rows under collection ID `a137cf05-f6f1-4ff7-864b-71b042a5bac9`; all five were `draft` and `unverified` in the approved order. Draft creation is live; it is not published. Member collection interface committed (`ca0938c`): published-only Explore Collections, independent gold bucket via `user_saved_collections`, saved collections in My Ideas, collection detail with ordered published items and existing activity navigation/buckets, account-scoped loading, paginated collection links and completion IDs, progress using canonical existing completion IDs, and explicit server confirmation through `confirm_collection_completion`. Saved collections count independently as ideas; they do not auto-add their items or affect individual destination/continent counts. An earned collection's retained snapshot is shown separately; the first UI deliberately disables unsaving it (conditional delete protects against a concurrent confirmation). The existing database still permits owner-level client deletion of a saved row; durable achievement/unsave semantics require a separate later design. Archived saved collections display their name and existing achievement but cannot be newly saved or confirmed. Only currently published linked items count toward live progress under the existing SQL rule. The exact changed source was read back; 16 Node helper/mutation mocks passed (progress/deduplication/empty, pagination, canonical join and account scope, save/remove, confirmation, errors, concurrent tap and account change). Founder reported a clean `npx tsc --noEmit` at branch head `cffde4e`. Expo/UI integration remains pending; first verify the draft is invisible in Explore/My Ideas. Prepared [guarded publication SQL](supabase/maintenance/publish_first_collection.sql) (`f486428`) targeting only the known draft UUID and exactly the original five unique published canonical IDs in approved order; refuses changed membership, duplicate title, unavailable/ambiguous activity, or non-draft/unverified status. Updates only the collection publication status and updated_at, does not verify any experience or alter membership/other data. Disposable runner extended (`560b640`) to test refusal of reordered links and repeat publication, unchanged legacy counts, published/unverified visibility, independent save, incomplete confirmation rejection, and other-account isolation. Source readback and bash syntax passed. Founder subsequently supplied full passing expanded disposable PostgreSQL output, including refusal when a membership position was changed, rejection of repeat publication, five published/unverified ordered rows, unchanged legacy counts, independent saving, incomplete confirmation rejection and cross-account privacy. No main database connection was made. If the founder confirms the live app shows the Collections and Your collections sections and the draft stays hidden, they may now deliberately run the exact tested publication SQL in the main SQL Editor. Verify the live five-row published/unverified preview and run the two-account member UI checklist. Founder reports the post-publication live checklist all works. This reports the first live published collection and successful member-side discovery/detail, prior completion progress, independent saving/unsaving, gold bucket and two-account isolation; exact raw live publication preview was not separately supplied. The explicit completion confirmation path passed the disposable database and mocked tests, but earning all five and confirming in the real interface was not part of that checklist. Do not imply this has been live-tested. A dedicated confirmation/earned snapshot live test remains for controlled QA. Next member-visible milestone: private personal experiences/side quests, with optional Community sharing, without making them catalogue entries or allowing other users to save the goal.

### D. Personal goals / side quests

Personal experiences are private by default. Examples: 100 sit-ups, hike daily for a year, or another personal aspiration.

- A member can create, manage and complete their own goal without sharing it.
- They may optionally share at creation or later with a chosen Community audience.
- Sharing is a story about the person's goal, not a request to create a public catalogue experience.
- Other users cannot use a public bucket icon to add someone else's personal goal to their catalogue-based My Ideas.
- Stopping sharing or deleting the associated Community post must not delete the personal goal.
- If the idea belongs in the public catalogue, it goes through the separately reviewed submission process.
- The owner retains control of their private goal; a shared story must not expose private-only data.

## 6. Current development checkpoint: catalogue foundation

**Repository file:** [202612300010_catalogue_and_personal_lists_foundation.sql](supabase/migrations/202612300010_catalogue_and_personal_lists_foundation.sql)

The SQL file exists on the working branch (hardened 30 December 2026, commit `e12da52`, blob `d82612ad48e2090a7e0ce45be316c06c5d5779b4`). The founder has only the main Supabase project and reports the SQL Editor returned success after deliberately running this exact tested migration. **Do not rerun or amend this migration in place.** The founder's postflight snapshot confirmed all nine new foundation tables, RLS enabled on all new tables, collection completion RPC and catalogue reference guard present, all 20 existing application table row counts unchanged, all 41 experiences published/unverified, and no effective client TRUNCATE privileges. All further schema changes must use new incremental migrations.

It introduces:
- Activity publication and verification fields; existing items remain published/unverified.
- Catalogue admin and approved-contributor roles; the first administrator needs a controlled manual bootstrap after migration.
- A city-linked submission queue.
- Collections and collection-to-activity links.
- Independently saved cities, city visits and saved collections.
- Personal experiences and a reference from Community posts.
- A collection completion confirmation function.

This migration does not establish that all review screens, app interactions, or permission safeguards are finished.

### Completed foundation rollout and next integration milestone

Foundation review and rollout status (preflight items below are historical; outstanding integration and validation remain):

1. **First draft safeguards committed:** routine catalogue city/activity/collection DELETE and TRUNCATE privileges removed, restrictive delete policies added and database triggers block hard removal even through cascading deletes or privileged SQL. This intentionally also blocks city deletion and catalogue reset operations until a controlled dependency-aware workflow exists. City archival itself remains a separate future design. Live foreign-key dependencies confirmed; draft archived-history read guards added. Validate them before applying.
2. **First draft safeguards committed:** saved-collection INSERT privileges limited to identity columns, RLS requires null achievement fields and the completion constraint requires a real positive count. The confirmation function locks the member's save, returns a previously earned snapshot, and evaluates the counts together. Review effective database privileges; decide the precise archived/seasonal eligibility rule and whether achievements must survive voluntarily unsaving a collection. Validate concurrent edits and all cases in a test database.
3. **Compatibility safeguards committed:** live policies inspected; the draft now explicitly sets narrow grants on new tables, permits archived activity reads through existing authorized history and archived collection reads through an existing save, and blocks new unpublished activity references through list, Community, travel plan and completion triggers (including the completion RPC). Anonymous EXECUTE on the existing completion RPC is removed in the draft. These changes require isolated role/integration tests. Inspect remaining storage and function logic, including the actual completion RPC, and keep private goals private. Before any catalogue admin UI or manual archival, update the existing shared activity loader so only published items appear in discovery while historical references remain accessible. This frontend change is now committed in `b61988d`: Explore, city lists, counts, recommendations and carousel bounds use published activities only; authorized history remains available for travel-plan lookups and existing lists.
4. Publication is the availability gate for new saves/completions/links; existing published but unverified activities stay usable, without a verification badge. New activity records default to draft, with publication explicitly controlled by STC. Implement editorial duplicate review and a safe admin publication workflow; confirm link eligibility and the archived/seasonal collection progress rule as part of product acceptance.
5. Live metadata inventory completed for the relevant catalogue tables; the new foundation is absent. Establish a usable backup/recovery plan. Both disposable PostgreSQL fixture runs now pass, including the expanded run exercising the original rewards and memory-return SQL. Never substitute the main project. Full Supabase compatibility and recovery planning are still required.
6. Founder reports existing Explore, saving, memories, Community likes/comments and travel plan access/reordering work after permission maintenance. Run the new isolated migration and permission tests, review the remaining integration risks and obtain explicit approval to apply the reviewed migration to the main project only after the checks and recovery plan. Verify the app again immediately afterward.

**No main database changes were made in creating or updating this guide.** The GitHub SQL revision was read back and matched the intended changes; the founder subsequently executed the migration and role-based regression assertions successfully in a disposable PostgreSQL 17 fixture. This is not a full Supabase integration or live-deployment test. Any reported TypeScript or prior UI checks are not proof that this migration is applied or safe. The first read-only schema and privilege inventory has now been run by the founder. Both targeted permission corrections have been verified across all 20 existing public tables; the project creator role's default privilege correction is now verified, and the relevant catalogue policies and completion identity constraints have been inspected. Expanded rewards/return-to-list validation has passed in the fixture, and the founder reports the manual logical export passed. The founder reports obtaining the independent download; confirm its presence on the Chromebook and remove the local-only ignored transfer copy. Live compatibility review was completed and the founder reports the migration executed successfully. Postflight metadata/count verification passed (all existing row counts unchanged; all new tables present; all 41 activities published/unverified; RLS and reference guard present and no client TRUNCATE). The post-rollout application smoke test remains pending.

## 7. Ordered roadmap after the foundation

| Milestone | Intended outcome |
|---|---|
| Database foundation (deployed; metadata verified) | Catalogue governance, privacy, data integrity and preservation of existing features; post-rollout app smoke test pending |
| 1. Catalogue management | Review submissions, canonical duplicate checks, verified roles, archive workflow |
| 2. Explore and My Ideas saving (founder reports working) | Gold bucket toggle, canonical IDs, published-only discovery and synchronized detail/list state; quick details overlay later |
| 3. Community linking (founder reports working) | Direct experience share automatically carries canonical activity and current city; published linked posts have a gold bucket in feed and My Community Posts. General/personal stories remain non-catalogue. Optional photo posting deployed; founder reports public/private photo and linked/text-only post checks passed. |
| 4. Cities, collections, side quests (founder reports first city UI working) | Independent save and visit, saved/visited city views. Next collection creation/publication, save/progress, personal quests and deliberate city-list completion rules. |
| 5. Integration and quality | Cross-account permission tests, regression checks, responsive/device testing, navigation and performance |
| 6. Visual identity | Modern coastal redesign, strong imagery, accessible polished UI |
| 7. Launch preparation | Legal/IP/content review, security/privacy/moderation review, beta feedback |

Milestones may be subdivided to reduce risk; do not treat the proposed implementation order as rigid if dependencies require a different sequence. Multi-experience posts, additional seasonal/limited-time editorial tools, larger packages/tours, sponsorship, explorer recognition and push notifications are later opportunities.

## 8. Testing and maintenance practice

For each significant change:
- Check the current branch and source first; use small, focused commits. Do not casually rewrite working features.
- Run `npx tsc --noEmit` and launch Expo web as relevant. Report what was actually run versus what still needs testing.
- For collaboration, privacy, posts, messages and notification changes, test with the two existing test accounts. Check allowed actions **and** denied actions.
- For changes to catalogue/progress, test duplicate saves, save/unsave, previously completed items, independent city visits, incomplete/complete collections, archival and preserving memories. Test ordinary member versus contributor/admin permissions, and anonymous access where applicable.
- For side quests, test private by default, voluntary sharing, no catalogue conversion, no saving by others, and unsharing without losing the goal.
- For Community linking, test automatic linking from completion, direct bucket save/unsave, general post, personal story, legacy post, feed order, likes/comments and notification-to-profile navigation.
- Never silently apply production migrations, delete real data or expose keys. Keep the database schema and source-control history aligned.

### Maintaining this living guide

Read this file at the start of new STC development chats. For a chat/model/account/developer handoff, use the current branch and this guide rather than depending on access to prior chat history. Verify repository state, founder's applied SQL status and latest tests before editing. No credentials, personal database exports or private account details belong in the handoff. After a meaningful milestone or product decision, update the relevant sections with the decision, actual implementation/test status, and the next step. Keep a concise checkpoint history; include commit references and migration status when useful. If a new decision conflicts with this guide, clarify it with the founder and then update the record. Keep future plans distinct from tested results.

| Date | Checkpoint | Next action |
|---|---|---|
| 2026-12-30 | Initial guide created from available project history and inspected catalogue migration. Archive-first catalogue policy and independent cities/collections/personal goals recorded. No database migration applied as part of this work. | Harden and validate the existing foundation before any live database change. |
| 2026-12-30 | Draft migration hardening committed (`b12d445`): block city/activity/collection hard removal and protect collection completion snapshots. Read-back and static checks passed; SQL not executed, no live database changes. | Read-only schema/privilege inventory and compatibility/role tests in isolation. |
| 2026-12-30 | Founder executed read-only preflight. Foundation absent, legacy dependencies confirmed, unnecessary client TRUNCATE privileges found. Targeted maintenance prepared, draft migration updated (`b1ee808`), source read back; no permission or data changes made yet. | Owner executes targeted maintenance if approved, then verify output and remaining role policies. |
| 2026-12-30 | Founder verified initial live privilege correction: all seven targeted tables report no client TRUNCATE. Remaining 13-table correction prepared and read back (`c5398b0`), with default-grant inventory. | Confirm the remaining change and smoke-test the application; inspect default privileges before altering them. |
| 2026-12-30 | Founder verified no client TRUNCATE across all 20 existing tables. Default grants for postgres and supabase_admin confirmed. Project-only default correction and catalogue policy inventory prepared (`0db3cb9`); no managed-role change. | Confirm project default correction, inspect live policy metadata, smoke-test app and validate catalogue migration in isolation. |
| 2026-12-30 | Founder verified project default correction and supplied live policy metadata. Draft compatibility safeguards committed (`e12da52`); inspected and read back source only, no catalogue migration applied. | Existing-app smoke test; set up disposable database validation and recovery plan; ensure discovery filters published items before archival. |
| 2026-12-30 | Founder reports existing app smoke test passed. Synthetic PostgreSQL fixture, regression assertions and Docker runner committed (`78cc63c`); initially read back and bash syntax checked. | Run isolated fixture test in Codespaces and address failures; then validate full compatibility and recovery planning. |
| 2026-12-30 | Founder successfully ran initial disposable PostgreSQL test: migration committed and all assertions passed. Expanded runner and real memory/reward regression tests committed (`235ef4e`). | Re-run the test with original reward and return-to-list SQL; confirm backup availability without restoring or changing the main project. |
| 2026-12-30 | Expanded run committed migration and successfully awarded two real completion rewards, then stopped on regression file syntax. Three test-only quote delimiters repaired (`909ef72`). Founder confirmed no automatic backups on Supabase free plan. Private manual backup script committed (`8d9089b`), source and shell syntax verified, no export attempted. | Re-run corrected expanded suite; create, download and validate private logical backup before live approval. |
| 2026-12-30 | Founder confirmed corrected expanded suite passed in disposable PostgreSQL, including original reward and return-to-list logic, archival protection and retained achievements. No main database connection. | Obtain and verify private manual backup; do not install main catalogue migration until approved recovery and live compatibility checks are complete. |
| 2026-12-30 | Founder reports manual Supabase export/checksum PASS using the shared pooler session mode after a direct connection network failure. Backup is stored privately outside GitHub in Codespaces; restoration has not been tested. | Secure a copy outside Codespaces, review recovery plan/live compatibility, then request explicit approval before catalogue migration. |
| 2026-12-30 | Founder reports obtaining the private backup archive. Before/after rollout snapshot prepared (`56508b1`), not run against the main project. | Remove the locally ignored transfer copy after verifying the Chromebook download; obtain main pre-migration snapshot and review results before approval. |
| 2026-12-30 | Founder ran the live before-migration snapshot: foundation absent, no client TRUNCATE, 41 legacy activities and PostgreSQL 17.12. Three tested RPC fingerprints match; live return_experience_to_list differs. | Inspect the exact deployed return-to-list function, validate compatibility, then obtain explicit approval before installing the draft migration. |
| 2026-12-30 | Founder provided exact deployed return-to-list definition; token comparison confirmed identical behavior to tested repo function, with formatting differences only. Verified unchanged tested migration blob. Independent logical backup reported downloaded, checksums verified by export runner, restoration not tested. | Founder explicitly approves and executes tested migration in main SQL Editor with app writes paused. If error, stop; if success, run postflight snapshot and existing-app smoke test before admin bootstrap or new data. |
| 2026-12-30 | Founder reports successful execution of the tested catalogue foundation SQL in the main Supabase SQL Editor. | Postflight read-only snapshot and application smoke test, then controlled admin bootstrap and UI milestone. Do not rerun this migration; future changes use new files. |
| 2026-12-30 | Founder supplied passing postflight snapshot: all 20 existing table counts match, all nine foundation tables present, all 41 experiences published/unverified, RLS/guard/RPC present, zero client TRUNCATE. Direct Explore bucket saving and published-only discovery committed (`b61988d`); seven mocked mutation checks passed, no database connection or full TypeScript check. | Pull and typecheck; verify save/unsave in carousel, category results and city lists, detail synchronization, completion/reward and existing Community/travel behaviour across both accounts. Then Community canonical linking/bucket or controlled admin bootstrap. |
| 2026-12-30 | Founder reports Explore bucket update works. Community automatic canonical linking and gold buckets committed (`3236b72`); five identity checks and ten mocked post-publishing cases passed. | Pull/typecheck, run two-account linked post save/unsave and visibility tests, general post and existing likes/comments/notifications regression checks; personal quest UI and editorial tools are later. |
| 2026-12-30 | Founder reports Community linking/bucket test worked; identified no photo picker in general posts. General and linked composer photo pickers committed (`4fdeacf`), explicit post/profile/follower visibility storage policy committed (`7b9cd4b`), disposable policy test runner committed (`e77dbab`). Five byte-format/size and ten mocked publish checks passed. | Pull/typecheck and run disposable policy test, then only if PASS apply the new storage-read migration in SQL Editor; test public/follower/private visibility and text-only/linked posts with both accounts. Main policy not yet applied. |
| 2026-12-30 | Founder supplied a passing TypeScript/disposable Community photo policy test result, reported successful live SQL policy application, then reported all requested two-account photo checklist items worked. Photo milestone complete for the current development baseline. | Next recommended visible milestone: independent city saving and visited state using the existing catalogue tables; plan collection progress and personal quest UI separately. |
| 2026-12-30 | Founder approved independent city saves and visits. App change committed (`8b1497a`) and disposable city membership regression added (`481c5b8`). 3 city identity and 9 mocked mutation checks passed; no main database change. Founder also raised a restaurant/menu tasting collection as a potential flexible future use case. | Pull, typecheck and rerun disposable catalogue regression; verify saved/visited city independence and cross-account privacy. Keep real cities distinct from collections; defer private custom collections and restaurant-specific features. |
| 2026-12-30 | Founder reports all six live checklist items for city saving/visits passed, including independent city/experience saves, visit status, removing a city without affecting the experience/visit, and cross-account separation. Separate console output for the expanded disposable city regression was not supplied. | Next: curated collection creation/publication and the collection save/progress UI; establish an authorized admin workflow and use an intentionally selected first collection of existing published items. |
| 2026-12-30 | Founder supplied the published activity inventory (41 items/11 cities) and proposed scoped editorial admins and public extended discovery for attractions not selected for official city lists. Future design recorded separately; first five-landmark collection proposed from exact titles. Documentation checkpoint only; no new collection, UI or main database changes. | Resume member collection interface and controlled creation/publication of the first curated collection. Keep extended discovery/region governance deferred. |
| 2026-12-30 | First collection draft SQL committed (`5c3d8a6`) and the existing isolated runner extended (`15af813`). Exact source readback and runner bash syntax passed; no PostgreSQL instance available locally and no main database connection. | Founder runs the expanded disposable suite. Only after PASS and founder confirmation, create the draft manually and inspect the five links. Build collection UI and publish separately. |
| 2026-12-30 | Founder ran expanded disposable catalogue suite at `6bf0cb9`; both original and first-collection regression checks passed, including independent city saves/visits, missing/ambiguous/duplicate guards, exact five ordered draft links and RLS visibility. No main database connection. | Founder may run the tested `supabase/maintenance/create_first_collection_draft.sql` in live SQL Editor after accepting the five titles; verify five draft/unverified rows. Do not publish yet. |
| 2026-12-30 | Founder supplied the live five-row draft preview (all draft/unverified, ID `a137cf05-f6f1-4ff7-864b-71b042a5bac9`). Collection member UI implemented (`ca0938c`); 16 Node helper/mutation checks passed, source readback verified; no full TS/Expo test yet. | Pull and typecheck; ensure existing app functions and unpublished collection remains invisible. After PASS, prepare separately approved publication and two-account collection checklist. No new migration needed. |
| 2026-12-30 | Founder supplied clean TS check (`cffde4e`). Guarded first collection publication SQL committed (`f486428`) and disposable test extended (`560b640`); readback and shell syntax passed, PostgreSQL execution pending. | Verify draft remains invisible in live app, run expanded disposable catalogue suite, then explicitly publish the existing draft and test collection UI across both accounts. |
| 2026-12-30 | Founder supplied passing publication fixture output: both draft and publication safeguards, independent saving and all earlier catalogue regression checks passed; no main connection. | Confirm live draft remains hidden in the new UI, then run the exact `supabase/maintenance/publish_first_collection.sql` in the main SQL Editor. Verify published/unverified five-row preview and test collection save, progress, confirmation and cross-account privacy. |
| 2026-12-30 | Founder reports post-publication live collection checklist all works (Explore, ordered five experiences, prior completion progress, independent save/remove/gold bucket, account-specific state). Published preview not separately supplied; actual all-five achievement confirmation not explicitly live tested. | Next: private side quest UI and optional Community story sharing. Retain controlled collection achievement QA and city-list completion rules on roadmap. |

### Live preflight findings (30 December 2026)

The founder ran the [read-only preflight](supabase/checks/catalogue_preflight_read_only.sql) on the existing main Supabase project and supplied the output. All nine new foundation tables, five new columns and the listed new catalogue functions are absent; the migration history table was also absent. This confirmed the inspected foundation objects were not deployed at the time of preflight (not proof that every older migration is tracked).

- Confirmed legacy foreign keys: activities → cities CASCADE; completions, list activities and travel-plan activities → activities CASCADE; Community links to activities/cities and the travel-plan destination link use SET NULL. These reinforce the archive-first policy.
- All seven inspected existing tables have RLS enabled. Both anon and authenticated nevertheless have effective TRUNCATE privileges on all seven. This is an unnecessary whole-table privilege; it does not establish exploitability through the application or evidence of any data loss.
- Prepared [targeted permission maintenance](supabase/maintenance/20261230_revoke_existing_client_truncate.sql), limited to those seven confirmed tables, with a transactional privilege assertion and a read-only inventory of remaining public tables. It does not execute TRUNCATE or change stored records or ordinary row-action grants. The founder ran it and supplied the output: all seven targeted tables now report false for both client roles. This is live privilege verification, not a full application regression test.
- The follow-up inventory identified 13 remaining public application tables with effective client TRUNCATE grants (20 tables total). Prepared [remaining targeted maintenance](supabase/maintenance/20261230_revoke_remaining_client_truncate.sql) with a transactional assertion across all 20 tables and a read-only inventory of default TRUNCATE grants. The founder executed it and supplied the resulting report: all 20 existing public tables now report false for both client roles. No default privileges were changed by that script. Ordinary application operations still need a smoke test.
- The default privilege report confirmed existing public-schema grants of TRUNCATE to anon and authenticated for objects created by both postgres and Supabase-managed supabase_admin. Prepared [project default correction](supabase/maintenance/20261230_revoke_postgres_default_client_truncate.sql) for postgres only, plus read-only catalogue policy, completion-key and function metadata inspection. Supabase documents that the managed role's defaults cannot be changed by the project owner and that user-created tables use postgres defaults. The managed defaults are intentionally left alone; explicit per-table protections remain necessary. The founder ran it and verified that the postgres creator role no longer lists either anon or authenticated default TRUNCATE grants. Managed-role grants remain as expected.
- The live policy inspection also confirmed the existing activity/city SELECT policy names, ownership restrictions on lists, completions and Community, membership restrictions on travel items, unique (user_id, activity_id) completions, and an existing security-definer complete_experience(uuid) RPC with anonymous and authenticated EXECUTE. The previously tested compatibility changes were included in the founder-reported successful migration: keep published legacy items available, require published activities for newly created or changed references, preserve authorized archived history, and remove anonymous execution of the completion RPC. The existing app uses a shared catalogue/history loader; explicit publication filtering is required before archival is enabled. No application source changes yet.
- The pending catalogue migration now explicitly revokes client TRUNCATE privileges on all nine new foundation tables and checks for remaining effective privilege (including inherited grants). Do not apply the full catalogue migration yet.

### Isolated catalogue validation

The founder reported the requested existing-app smoke test passed on 30 December 2026. The catalogue migration passed the isolated suite before main rollout. The following test files use a minimal fictional schema based on the confirmed live metadata, not a full copy of Supabase or any user data:

- [Disposable schema fixture](supabase/tests/catalogue_fixture.sql)
- [Regression assertions](supabase/tests/catalogue_regression.sql)
- [Docker test runner](supabase/tests/run_catalogue_test.sh)

Run in Codespaces from the repository root:

```bash
git pull
bash supabase/tests/run_catalogue_test.sh
```

The runner creates a uniquely named disposable PostgreSQL 17 container with no network, port mappings, project credentials or database mounts, applies the real draft migration to the fixture, checks anonymous/member/admin permissions, published references, achievement confirmation, privacy and archival, and cleans up its own container. If Docker is unavailable, stop and choose another isolated environment. Never point this fixture or runner at the main project.

The founder ran the original runner in Codespaces: the migration committed, every original assertion passed, and output ended with both PASS messages and "No main database connection was made." PostgreSQL's long policy identifier truncation notice was nonfatal. The draft migration itself is unchanged.

The runner has since been extended to load the real repository SQL for rewards/achievements, undo completion and return to list, replacing the placeholder completion RPC. New assertions exercise actual base points, badges, memory scratch reward idempotence, archived return/undo rollback, published return-to-list, and keeping earned collection snapshots. The founder ran the expanded runner: the draft migration again committed and the real completion RPC awarded two base rewards; the expanded assertions stopped on malformed dollar-quote delimiters. Three delimiters in the regression test (not the migration) were corrected in commit `909ef72` and read back. The founder re-ran the corrected suite successfully. The migration committed, all expanded checks (including actual scratch rewards and return-to-list compatibility) passed, and the runner printed both PASS messages plus confirmation that no main database connection was made.

Even a pass is only a safety gate: the fixture still uses representative legacy tables and policies, not the full production Supabase Auth/storage/PostgREST or independently verified live function bodies. Review remaining compatibility before applying the catalogue migration.

### Recovery checkpoint — manual backup required

The founder confirmed the main Supabase project is on the free plan and has no automatic backups. Use the [private manual backup runner](supabase/maintenance/create_private_database_backup.sh) before any main catalogue migration. It follows the documented Supabase CLI export sequence (roles, schema, data), prompts privately for a Supabase pooler/direct URI template and database password (shared transaction-pooler templates are switched to session port 5432; a direct connection may require IPv6), writes outside the repository, checks file contents for nonempty output and generates/validates checksums and a private archive. It does not apply migrations or restore anything. The script was read back and bash syntax checked, and the URI parser passed five synthetic cases after compatibility update `8ce1d62`. The founder found the database password. Direct connection from Codespaces failed with a network issue; the shared transaction-pooler template was then converted to session mode on port 5432 and the founder reported the backup PASS message. This confirms successful logical export/checksum verification according to the runner, not a tested restore. The founder reported success obtaining a copy using a temporary locally Git-ignored download folder after the Codespaces Explorer would not add the external directory. Confirm it is downloaded onto the Chromebook, then remove only that temporary archive and folder. Retain the original separately. Database exports exclude storage file contents and some managed project settings; actual restoration has not been tested. Never share credentials, private logs or backups in chat or commit them to GitHub. If the founder does not know the database password, stop and review recovery options rather than guessing or resetting without discussing consequences.

### Final rollout snapshot

The [read-only rollout snapshot](supabase/checks/catalogue_rollout_snapshot_read_only.sql) records existing application counts, foundation object presence, activity publication/verification counts, current live function-body fingerprints compared with the exact repository legacy routines tested in the fixture, and client TRUNCATE/RLS checks. It returns aggregate metadata and counts only, no records or credentials. Run before and after the catalogue migration (with app edits paused for a reliable comparison). The founder ran the before-migration snapshot successfully: 41 legacy activities, all nine new foundation tables absent, PostgreSQL 17.12, no effective client TRUNCATE privileges, and current application row counts captured in the conversation. Live complete_experience, reveal_memory_reward and undo_experience_completion body fingerprints match the tested repository SQL; return_experience_to_list initially differed by raw fingerprint. The founder supplied its exact deployed function definition. Token-by-token comparison (223 tokens each, preserving string literals) confirmed equivalent function body, signature, security definer and search path: only whitespace/formatting differed. The tested catalogue SQL blob remains unchanged (`d82612ad48e2090a7e0ce45be316c06c5d5779b4`). The discrepancy was resolved, and the founder explicitly ran the tested transaction-wrapped migration in the main SQL Editor and reported success. Postflight snapshot passed: all 20 existing row counts (including 11 cities, 41 activities, four completions, four Community posts and two plans) were unchanged, all nine foundation tables were present, all 41 activities were published/unverified, RLS was enabled on all new tables, collection completion RPC and reference guard were present, and no client TRUNCATE remained. Completion RPC anonymous execution was removed; the other existing RPC metadata was consistent with the preflight. Existing-app smoke test still required before admin bootstrap or new catalogue data. Published-only discovery filtering is committed, but do not enable archival until the updated app passes integration testing. A rollback before COMMIT is transactional; after commit, stop writes and assess a targeted recovery plan rather than blindly restoring the old dump over newer data.

### Explore bucket verification — founder reports working

- Pull `feature/personal-travel-plans`, run `npx tsc --noEmit`, then `npx expo start --web`.
- In Up Your Alley, Worth the detour/category results and a city's experience list, save an available experience with the bucket. It must stay on the same screen, become gold after success, and appear once in My Ideas. Refresh and check the bucket remains gold. Select it again to remove it, and verify the list and detail screen reflect that change. Completed items show a check instead of allowing re-saving. In Your Area remains sample-only, with no active save buttons.
- Confirm state is account-specific using both test accounts; test carousel drag, existing detail navigation, memory completion/return/scratch rewards, Community likes/comments/notifications and shared plans after the live migration. Do not use real member data for destructive tests.
- A local Node mock exercised the actual save/unsave mutation path: seven cases passed (normal save/remove, duplicate concurrent tap, first-list creation, write error, completed items, archive eligibility and unloaded account state). This is not an Expo/TypeScript/real-Supabase integration test. No main database connection was made during the code change.

### Community link verification — founder reports working

- Pull and run `npx tsc --noEmit` then `npx expo start --web`. On a public-profile test account, open a published experience, click Share experience to Community, write a short story and choose Everyone. The canonical experience and city should be automatically shown; no selector. Confirm the post appears with its catalogue card in Community and My Community Posts.
- From the second account, save the linked experience straight from the post, see the same bucket turn gold in Explore and the single entry in My Ideas, then remove it from the post. Existing completion posts with a stored activity ID also show the linked card. A completed viewer sees a check rather than a second save.
- Post an ordinary general story; it should have no bucket even if its title matches an existing experience. Test a private linked post; only the author should see it. Personal quests are not yet exposed in the UI, but linked lookup excludes any row with a personal experience ID. Test like/comment/edit/delete and existing notification-to-profile navigation; feed chronology should be unchanged.
- Five synthetic identity checks and ten mocked publishing cases passed, including canonical city/id, missing publication, failed insert, private visibility, private-profile restriction, cross-account guard, duplicate tap and blank body. No live DB connection, Expo or full TS validation in this code change. The founder's live app tests are the next verification gate.

### Community photos — deployed; founder reports checklist passed

- Both general and direct catalogue share composers now support one optional JPG/PNG/WebP photo up to the existing 10 MiB bucket limit, preview/replace/remove before posting, and preserve the existing required story text. New attachments upload to owner-ID/community/unique-file in the private memory-photos bucket, with no overwrite; general posts remain unlinked. Existing completion-photo workflow and post image rendering are unchanged. Drafts clear on account changes, errors preserve the draft, and definite database rejections attempt cleanup. A separate orphan-file audit and image-metadata/privacy review remain launch-quality tasks; existing signed URLs may survive until their expiration. No automatic removal of existing memory photos or posted images was added.
- The new [Community photo migration](supabase/migrations/202612300011_community_post_photo_access.sql) is additive and transactional. It does not make the bucket public, grant new write access, alter old journal/avatar policies or modify application records. It explicitly allows non-owner authenticated readers only for dedicated Community paths attached by the file owner to a public-profile author's public post or a followers-only post when the reader follows the author. It also respects post RLS. Only original owner rules provide private/unattached-photo access. Existing live storage policy state still needs verification.
- Run `git pull`, `npx tsc --noEmit` and `bash supabase/tests/run_community_photo_test.sh` in Codespaces. The runner uses synthetic PostgreSQL storage metadata, the legacy fixture and exact new SQL in a disposable network-isolated Docker container; asserts owner/nonfollower/follower/private-profile/forged-path/journal/unattached/other-bucket/deleted-post/anonymous boundaries. Bash syntax passed locally. The founder subsequently ran `npx tsc --noEmit` and the disposable PostgreSQL script in Codespaces; both passed (`PASS: Community photo access policy checks (disposable PostgreSQL). No main database connection was made.`). The founder then applied the exact new photo migration in the main Supabase SQL Editor and reported success. Do not rerun older migrations. No main database connection or alteration was made by the assistant.
- Test a public general post with photo on the second account, a private post visible only to its owner, followers-only posts, remove/replace before publication, text-only posts and linked posts. Confirm existing memories, likes/comments and gold buckets still behave. Verify direct signed-URL privacy before public beta. Five byte-format/size checks and ten mocked publish cases passed. Founder reports the requested live checklist passed: add/preview/replace/remove, public post photo visible to second account, private post hidden from second account, text-only general posts, and linked gold buckets. Full device testing, direct signed-URL privacy verification and live followers-only edge cases remain launch-quality tasks.

### Independent city saving and visits — founder reports live checklist passed

- Pull the working branch and run `npx tsc --noEmit` followed by `bash supabase/tests/run_catalogue_test.sh`. The new assertions exercise the original deployed foundation in the disposable test: save and visit independently, duplicate handling, undo, effects on individual experiences/completions/points, owner-only RLS, forged writes, other-account status and anonymous privileges. Three join/identity checks and nine mocked mutations passed locally; full TS and disposable PostgreSQL run are not yet verified for this change. No main SQL or migration is needed.
- In Explore, save Paris directly using the city-card bucket; open Paris and verify its bucket is gold. Save one Paris experience separately. In My Ideas check Your cities → Saved and the separate Saved experiences section. Record Visited from the Paris city page; check the Visited filter. Unsave Paris while leaving its individual experience and visit intact; undo the visit while saving Paris independently. A visit must not award points or mark the city list completed. Refresh and switch test accounts to verify private separate records, and verify previous Community and travel-plan flows still work.
- A future flexible collection use case proposed by the founder: a restaurant's menu items as a tasting checklist, with ratings/photos/private notes for returning visitors. A restaurant is not a city; public curated items could already be city-linked activities grouped in a normal catalogue collection and use existing completion journals. A member-created private menu/tasting collection would need a modest personal-collection/side-quest grouping and journal extension; personal_experiences does not yet have collection links, rating or photo fields. Do not create every changing menu as a public catalogue entry by default. Repeat-visit history would be a separate later enhancement. This is a future optional use case, not a change to the platform's experience-first purpose or current city scope.

**Guiding question:** Does this change help people do more, see more and live more while protecting the experiences and trust they have already built?
