# Portrait-to-overworld sprite worker

This worker produces versioned sprite packages for the existing DOM overworld.
The private fitted descriptor, painted sheet and frozen movement release are
the rerender sources. The game client does not load a 3D character.

**Status:** the owner approved all 51 NPCs and both starters. Generation
defaults off. The hosted fresh-avatar trial still needs to verify recognition,
storage, job timing, billing and cleanup. The deployment commands below require
authorized provider access and spending.

## Sources and versions

- `sprite-worker-painted-review.json` pins the exact intake and movement ZIP
  hashes for the painted human templates. `sprite-worker-release.json` pins the
  earlier reader release. Deployment chooses the painted release with
  `SPRITE_PAINTED_COSTUMES=1`.
- `install_sprite_worker.py` checks both archives before installing them.
  A mismatched movement release cannot resume or complete another release's work.
- The image pins CPython 3.12.14 by its registry digest. The dispatcher SDK pins
  are in `requirements-dispatch.txt`; paint/reader/recognition dependencies have
  separate requirement files. Recognition's overlapping pins are tested against
  the existing paint and dispatcher pins.
- Large archives, kit sources and review evidence stay outside Git. Keep the
  exact inputs and their hashes for rollback. Do not replace an archive under an
  existing hash or rewrite a published character revision.

## Local tests

Use Python 3.12.14 and an isolated environment. Install
`requirements-dispatch.txt` and `requirements-recognition.txt` for the standalone
recognition, dispatch and publication tests. Tests use storage/provider doubles;
leave provider keys unset.

```sh
python -m unittest discover -s workers/avatar-model/tests -p 'test_recognition_*.py' -v
python -m unittest discover -s workers/avatar-model/tests -p 'test_dispatch*.py' -v
```

Some movement tests import `avatar_worker` from the installed, hash-verified
movement archive. They need that private release in their Python import path.
Passing the standalone tests does not establish the frozen movement release's
visual quality or a successful hosted generation.

## Complete portrait motion for one-style jobs

This is an opt-in release. Start with
`powershell -File scripts/deploy-avatar-worker.ps1 -CheckOnly -PortraitMotion`
to verify all pinned archives, the packaged references and the local dispatch
and trial tests. This uses the local Modal environment without signing in,
submitting a job or deploying. It cannot be combined with `-SmokeOnly`.
Use the private portrait trial below to test a new model without updating
the deployed worker. For a wider rollout, deploy
the game server and clients with support for the Home manifest and terminal
art refusals first. Keep the movement and recognition pins in place. When
authorized to update the hosted worker, use
`scripts/deploy-avatar-worker.ps1 -PortraitMotion` with the inputs below.
`-SmokeOnly -PortraitMotion` checks an existing deployment, including the
renderer setting, the pinned pose guide and the combat stance. Both commands
run hosted checks and a portrait read. A smoke pass alone does not test a paid
paint, publication or equip. Deploy without the switch to return to the earlier
painter for new jobs. Let in-flight jobs finish before changing the setting.

Only a one-style A request carrying the admitted portrait uses this path.
Existing multi-style jobs keep their original movement contract. The new
renderer checks the portrait, fitted master, costume and movement hashes
before sending artwork. The first painting establishes the outfit. All other
poses and the separate combat painting use that same reference.
`gallery-v1.png` contains four 144 px views each of the indigo and crimson
starters, merchant and medic. It sets the finish of the human costume and
first full figure. The portrait supplies identity and colors. New portrait
jobs use `starter-poses-v1.webp` for walks and runs and `portrait-poses-v1.webp`
for other world poses. Pass `-StarterGuide:$false` to use the mannequin for
movement. Keep the original guide setting when resuming older submissions.

- Each full first pass uses 22 image edits including combat. Repairs share
  the 32-edit render allowance, with at most three attempts per sheet.
  The existing 64-edit job cap includes interrupted renders. The initial
  costume fit, visual checks, moderation and recognition are separate steps.
- The art checks look for missing limbs, extra hands, a stuck arm, sliding
  shoulders, clipped silhouettes, opaque or hazy backgrounds and warm fringes.
  Reviewers also judge head placement relative to the neck and shoulders
  and report the actual camera view of each idle and movement drawing.
  A failed head or facing check requires new artwork. Rear movement takes
  its identity reference from the approved rear poses. Review still checks
  the result against the original portrait.
  Walking also gets a separate stride verdict in the same review. Check the
  order of the two steps and the join from the last pose back to the first.
  Before review and again after packing, the worker compares all eight
  drawings in each walk and run at a common scale. Moving an unchanged
  drawing higher on the page cannot count as another step. Idle and Home
  actions may intentionally hold a pose.
- If the first two failing walk reviews agree on both the stride fault and
  the exact correction, the worker can reorder eight intact drawings or
  replace one or two specific poses. A reorder consumes a repair round
  without another image edit. A redraw uses the original strip as a reference
  and keeps every unaffected pose. Both paths require two fresh passes on
  the assembled cycle. Disagreement, a bad likeness or broken anatomy calls
  for a whole new strip within the same limit.
- A blank or incorrectly sized painting uses a repair for that sheet only.
  A definitive refusal ends the job. An interrupted request cannot reuse its
  submission slot. If the final encode fails, the server retries assembly
  once with the completed painting. An expired worker result can still require
  a new render. Incomplete motion cannot publish.
- Check both resolution tiers on a player and a nearby party member. Walk
  north, cross the screen both ways, turn, sprint and stop. Look for a low
  passing hand and a planted foot. The same eight facings serve the world,
  underground maps and Coast. A starter stays available during loading.
- Check travel and all nine practice activities in Home, also with reduced
  motion enabled and after changing slots. Each activity loads separately.
  Confirm the equipped combat image matches the outfit. Recheck the published
  file hashes, monthly usage and cleanup as in the staging procedure below.
  A change to delivered artwork needs a fresh recognition result bound to
  that revision. Never transfer a receipt to different pixels.

For offline coverage with the paint environment and its encoder installed,
run `python -m unittest discover -s workers/avatar-model/tests -p 'test_paint_portrait_motion.py' -v`.
The test substitutes the remote responses and exercises the actual packer.

### Optional combat weapons

Make Model defaults to unarmed. A new model can bind one Sword, Spear,
Axe, Staff, Twin Daggers or War Fan Medallion. The portrait check records that
choice and the background job resumes it even if the window closes. Existing
models cannot be changed. This affects only the artwork and melee timing.
Equipment, damage, spell range and world movement stay the same.

The server rolls a separate bonus on each eligible reward. Relic Dungeon
clears have a 10% chance. Weekly Boss and World Boss payouts each have a
20% chance. A successful roll selects one of the six items with equal
probability. Replaying settlement cannot grant another copy.

The portrait motion worker advertises `combatWeapons` during the read.
An earlier worker cannot accept an armed job. The renderer verifies
`weapon-poses-v1.webp` and uses the appropriate pair of rows for the chosen
weapon. Its first cell guides the combat guard. The normal outfit review
identifies the portrait detail to echo and picks a motif, metal and inlay
from a fixed vocabulary. The painter matches the portrait's palette and
shapes the weapon around that motif. Only the motion comes from the guide.
An unarmed job skips the design step and uses the last pair of rows for
a straight punch and reactions. For armed models the approved stance
supplies the outfit and weapon reference. The two paintings share the
existing edit allowance. Review checks grip, weapon continuity, body motion,
healing and hand seals. The reviewers reject generic
equipment, color-only substitutions, mismatched themes and ornaments that
change during a strike. The verified `technique-poses-v1.webp` guide shows
the hand seals and palm releases for ranged casts, then the healing light
and bandaging drill. These use the existing jutsu and healer pages.
The healing review says what the hands hold in each pose, and
`portrait_painter.POSE_ACTIONS` decides whether the action is there. Asked instead
to name a fault called `heal`, the reviewer gave that name to correct healing
sheets and refused all five of Rill's on 2026-12-31.

With `SPRITE_PORTRAIT_MOTION=1` the costume sheet is only an outfit reference, so
an arm painted on its torso is logged (`painted-arm-allowed`) and the sheet is kept.
The rigged builder attaches separate arms to that torso and still refuses it.

`portrait_details.py` lists up to six unmistakable details of the portrait once per
model and, in a separate question, what the painted outfit shows on the hands and feet.
Asked together, a sword the outfit painter had invented was listed as the character's
own. It then looks at two poses in every row of the standing, walking and running
sheets, each on its own and enlarged, and logs the tokens spent
(`portrait-details-used`). Measured on 2027-01-01 a question costs about 1.3 cents
and a model with no repairs about 70 cents. A standing pose that holds a hand out is replaced by a
still one of its row (`arms_down`, no painting). Hands are not judged in views from behind, where the
body hides them. When two poses of a sheet lack a detail the camera could show, or carry a weapon the portrait does not have,
the painter edits that same sheet (at most twice). A detail alone never ends a job:
if the allowance runs low, the best sheet is kept and `portrait-details-allowed` is
logged. The number of tails, stray marks on the face and extra hands are not covered. The base sheet is painted from the five outfit views that do
not face right (`leftward`). When the only fault of a standing sheet is that some figures
turned, `reuse_poses` replaces them with good figures of the same row and the sheet is
reviewed again (`portrait-poses-reused`). No painting is used for that.

The worker marks new archives and delivery manifests with
`combatReactions: "recoil-v1"`. The first row of the vanguard page contains
stance, wind-up, contact and recovery. The second holds a light flinch,
recoil, stagger and one-knee defeat. Older archives keep their original
revision and use the legacy reaction sequence.

The archive, delivery manifest and library entry record `combatWeapon`.
An unarmed model omits this field. Only successful publication commits the
matching one-item deduction, ready asset and monthly slot together.
Declines, cancellations, failed paintings and failed publication leave
the medallion in the backpack. The existing monthly cancellation rule
still applies.

## One-time hosted setup

Use `shinobix-avatar-staging` for the staged trial. The staging game server's
`AVATAR_MODEL_MODAL_ENVIRONMENT` must select the same environment. Authenticate
through the provider's normal local setup; never paste credentials into chat or
commit them.

Supply `SPRITE_INTAKE_ZIP` and `SPRITE_MOVEMENT_ZIP` as paths to the verified
deployment inputs. The image builds and installs these inputs; a player's job
does not read files from the owner's PC. `SPRITE_BLENDER_ARCHIVE` can supply the
existing pinned Blender tarball. Without it, the image build fetches that exact
tarball and verifies its checksum.

The current movement pin is the player-finish release (2026-11-30): arms that hang beside the
body and reach 8% further, a crisp repaint of every fitted part, walk-to-run changes with no
backward-bent knees, a running pump that carries the leading fist to the chest, compact CRF 20
sprite pages, and 1.5x resolution (`mapWidth` 1620, with a
1080 `styles1x` tier for low-memory phones) for new player models. Deploy it only after the NPC
branch's client, which can show 1620 models, is on main. It is built from the stocky movement archive below; the intake archive is unchanged.
See [player-finish/README.md](player-finish/README.md) for the pipeline map, what changed and why,
and how to rebuild it. Rollback is the stocky movement pin `d79f4cb1…`.

The stocky candidate was pinned in `sprite-worker-painted-review.json` before that. Its guide and
source patches live in `stocky/`. To reproduce the two archives, run
`python stocky/package_bundles.py <previous-intake.zip> <previous-movement.zip> <new-directory>`
from this directory. The command verifies the base hashes and writes both ZIPs, their
changed members and the new manifest. Unchanged entries are copied byte for byte and
changed entries are stored uncompressed, so the ZIP hashes match the pins on any machine
and Python version. Verify the ZIP pair with `install_sprite_worker.install`
before building a worker image. A built copy is kept in the main checkout under
`.ci-evidence/avatar-model/stocky-release/`.

Only an admitted upright animal can take the stocky route. The portrait screen checks
for a visible bare two-legged body, a large head, a rounded belly and short legs.
It asks three proportion reads and the dressed-or-bare question together. Each read states
the head's and legs' share of standing height before answering, and those numbers must agree
with its answers. At least two reads must call the portrait stocky, and the build question
must answer bare. On 2026-11-22 this rule routed both chibi dinosaurs and none of 22 other
upright animals (dressed ninjas, long-legged birds, borderline chibis) in two full passes.
It seals the selected guide in the ordinary fitted master. A missing guide, uncertain
answer or unavailable proportion screen uses the existing animal template. People and
armored close-ups skip the proportion question. Repairs use the first edit's stocky
prompt binding. The shorter leg follows the calibrated joint path at a faster cadence.
Planted travel and clip times scale together. The working upper canvas gains 60 pixels
above the figure. When a pitched head reaches the side edge, the renderer draws the
pose on a wider canvas and offsets the ground anchor by the added margin.
The stocky Blender pass bends the bare leg painting from hip to sole in one mesh.
It follows the existing knee and foot contacts and blends adjacent paintings during
planted turns. Each new stocky painting requests the portrait's toes and rear heel.
Paint repairs replay that request only when the first painting used it.

Production screening enables this route only when the pinned recognition pool supplies
three distinct approved comparison portraits for `stocky-template.json`, excluding the
upload itself. The standalone portrait trial can qualify candidate art ahead of pool
approval. Publishing still uses the ordinary recognition check.

The previous painted release archives are `portable-fit-worker/painted-sleeves-tail.zip`
and `portable-motion-worker/painted-sleeves-tail-animal-legs.zip` under the avatar-model
evidence folder. Their hashes are the base pins in `stocky/package_bundles.py`. The animal-legs
movement archive (2026-11-21, movement `e6816a5d…`) is `painted-sleeves-tail-legs.zip`
(movement `10e9fe95…`, the rollback) with only `render_fitted_roster.py` replaced by
`painted-sleeves-tail-animal-legs.render_fitted_roster.py`: `leg_slim()` reads
`SHINOBIX_LEG_SLIM` (0.5–1), and an animal keeps its painted legs. Narrowed, a bare
cartoon dinosaur's thighs made its flared torso read as a skirt on stick legs, and the
armored raccoon was built with full legs. The costume call records every animal portrait
(`upright-animal` and `armored-raccoon` close-ups; `modal_sprite_worker.record_painted_legs`)
in the `shinobix-avatar-leg-builds` Dict for its fitted master; each style render reads it
(`painted_legs`, which fails the render rather than guess when the Dict is unreadable, since
the three styles must agree) and passes `--painted-legs` to `paint_sprite_style.py`, which
sets `SHINOBIX_LEG_SLIM=1` for the style's render and turn processes. Proven on real
paintings: a human renders byte-identical to `10e9fe95…`, the armored raccoon with painted
legs byte-identical to `ad5f2d05…` (how it was built), and the bare dinosaur's front
trouser radius returns from about 39 to about 50.

Painting: an upright animal is asked one more question at paint time (`animal_build.py`,
the screen's pinned model, once per job, kept in the work folder): is it dressed? A
dressed animal (the armored raccoon, a tiger in a coat) is painted with exactly the
prompt it had before. A bare one gets `BARE_ANIMAL` (binding `bareAnimal`): its own skin,
scales or fur, its own feet in the boot cutouts, hips and thighs in the torso's flared
bottom instead of a coat hem, no invented boots, scarf or belt, and a tail thick at its
base. The tail's length rule (`TAIL_FIT`) is unchanged on purpose: the rig reads a tail at
hip height as torso width, and a wider torso is refused. Any failure of the question paints
the animal dressed. The legs
movement archive (2026-11-21, movement `10e9fe95…`) is `painted-sleeves-tail-uncapped.zip`
movement archive (2026-11-21, movement `10e9fe95…`) is `painted-sleeves-tail-uncapped.zip`
(movement `ad5f2d05…`, the rollback) with only `render_fitted_roster.py` replaced by
`painted-sleeves-tail-legs.render_fitted_roster.py` and its hash updated in
`motion-worker.json`: every painted leg fills the rig's baggy-trouser cutout, so every
model walked on legs as thick as the template's. `slim_painted_leg` narrows each leg
texture about its hip-knee-ankle chain when the parts are read, after the rig has
accepted the painting, so it can never refuse one: full width at the hip (the leg still
meets the torso), 78% (`LEG_SLIM`) from mid-thigh to three quarters down the shin, back
to full at the ankle, and the boot below it untouched (foot, sole and foot span keep
their shape). The Blender leg pass measures its trouser and boot-shaft radii from that
texture, so walking and running legs narrow with it; the planted turns read the same
parts. On Nero's 2026-11-21 painting the front trouser radii went from about 48 to 38.
Models published before the change keep their legs until remade. The uncapped
movement archive (2026-11-20, movement `ad5f2d05…`) is `painted-sleeves-tail.zip`
(movement `bcd49663…`, the rollback) with the 8 MiB whole-model checks deleted from
`avatar_worker/motion_delivery.py` and `avatar_worker/game_package.py` and their two
hashes updated in `motion-worker.json`: an 8 MiB cap failed a finished 8,431,780 B
model, and a player model now has no total size cap. Before that, each is
the matching `painted-sleeves.zip` with one file changed, and its index carries
the new file hash (`intake.json` also a recomputed `paintingRevision`); every
other entry is byte-identical. The release before them, and the rollback, is
`painted-sleeves-fit.zip` (intake `88b82b0d…`) with
`painted-sleeves-wide-torso.zip` (movement `6fc5ea69…`).

- `register_painted_kit.py` (intake) checks each painted torso's width-to-height
  ratio against its guide at paint time. Every view outside 0.6–1.75 is named in
  one `PaintingGeometryError` that says how much narrower or wider to paint it.
  A costume gets one painting and up to two repairs (`PAINT_ATTEMPTS`), each shown
  the sheet just rejected. On the last one, a torso up to 30% past the range is
  drawn at the nearest bound. A round whose three paintings are all refused exits
  `paint_admitted_costume.py` with code 3, and `paint_costume` paints one fresh round
  (`--round 2`, its own `edits-2` folder and billing identity) while `REPAINT_ROOM`
  is left; only a refused second round fails the job and refunds the slot. Each
  repair is told the rig's codes in words (`explain`: "ne/leg1:silhouette" names the
  second leg in column 4, row 5), since the bare code got the same leg repainted
  twice on 2026-11-21. Before any repair is paid for, `limb_repair.py` (hooked between
  `register_sheet` and the rig check by `paint_admitted_costume.with_limb_repair`)
  redraws each refused arm or leg from the same painting: a leg bent to the rig's
  leg line, or the best matching limb of its kind from the mirror view (flipped) or
  the same view, whichever fits its cutout best. It only runs when every refusal is
  a limb, keeps a change only if the check then accepts that piece and refuses
  nothing new, and never touches an accepted sheet. Before this, the sheet was accepted and `render_fitted_roster.py` refused it on
  every render retry ("Invalid painted body proportions").
- `render_fitted_roster.py` (movement) accepts the same 0.6–1.75 range, up from
  0.72–1.45, so bulky armor keeps its painted breadth. The renderer widens the
  torso about the hip axis and moves the sleeve sockets with it; at 1.75 the
  figure stays well inside the 400 px render frame.

- A tail has no rig piece of its own, so the painter attaches it to the torso
  cutout. Counted as torso width it pushed the trunk off the hips and left the
  sleeve socket on the tail side out past the shoulder, with ground showing
  between arm and body. `register_painted_kit.py` now tells a part that trails
  off one side from the trunk (`trailing_part`): it compares the painted chest
  with the guide's chest, and only a one-sided excess of 0.2 chest widths or
  more counts, so a costume that is broader on both sides fits as before. The
  measure runs from the cutout's edges, so anything one-sided counts, not only a
  tail: a ponytail or a cape end streaming to one side is kept off the trunk the
  same way, which centres those characters better than before. The
  torso range is judged on the trunk alone, and the trailing part is recorded
  per view as `bodyOverhang` (trunk widths per side). `render_fitted_roster.py`
  places the trunk on the hips, keeps the sockets on the painted shoulders and
  lets the trailing part hang past the trunk. A fitted master with no trailing
  part has no `bodyOverhang` and renders byte-identical to before. A part that
  would leave the render frame is sent back for a repaint; on the last attempt
  it is trimmed.

`paint_portrait.py` adds the torso-fit rule to the first prompt for new jobs
(and, for an animal character, where its tail goes), and
`paint_admitted_costume.py` reserves three edits. The packer's source tree must
carry the same bundle edits, or a later repack drops them; the edited files sit
next to the archives with the archive's name as a prefix. For the earlier
reader release the matching files are `portable-fit-worker/profile-intake.zip`
and `portable-motion-worker/browser-motion.zip`. Use the two inputs from the
same release.

For painted costumes, the dedicated secret `shinobix-avatar-costume-paint`
contains that feature's OpenAI key as `OPENAI_API_KEY` by default.
Set `SPRITE_OPENAI_SECRET` at deployment to reuse an existing Modal secret
for painting and recognition. The portrait reader uses the same key for one
two-legged-character question (`upright_animal.py`, pinned model, no retries).
Every model is painted on the same human-shaped rig, so the question admits any
single illustrated character that walks on two legs: an animal becomes
`upright-animal` (painted with the species, muzzle, fur and tail prompt), anyone
else becomes `upright-character` (painted with the human close-up prompt), which
covers the bald, helmeted, masked, horned and animated humans, elves and robots
that the detector's strict human checks decline. It refuses photos, groups and
four-legged animals. The question is asked after any intake decline. If the
fallback fails on a decline that is not `*-uncertain` (the ones it reaches only
since every bipedal character is screened), the original decline stands, so the
player keeps the monthly model instead of seeing a failure. It is
never asked about a human close-up or an armored raccoon that the detector
already admits. A
provider error fails the read and never admits a portrait. The game server must
know both styles (`api/avatar-model/read.ts`) before a worker that emits them is
deployed.

Every painted sheet is checked for likeness before the rig accepts it
(`painted_likeness.py`, same key and pinned model). The head-and-torso row of
all eight directions goes to the vision model beside the portrait, which says
whether the species, the head and the main costume colors still match. A
mismatch is refused like a geometry failure, so `paint_screened_upload` asks for
another painting with the check's note. After three refusals the costume call
paints one more round of three, and then the job ends (a system failure, so the
creation is returned). This exists because a raccoon
was painted on 2026-11-19 as the black-haired human in a dark coat and red scarf
from `sector-costume-light.png`, and only the blind review an hour later noticed.
On 2026-11-22 Snow White was painted as that same person and the check passed
her, because species, black hair and a red accent all matched. So the check
describes both outfits, then says whether the garment is the same kind (a dress
stays a dress) and whether the painting copies the reference's person instead of
the portrait. Either one refuses the painting with a note that says what the
portrait shows. The check is told about that person in words and must never be
shown the picture: with it, the model described his outfit as the painting's and
refused 21 of 45 correct rows (2027-01-01 trial; without it, 0 of 45).

Only a job's first painting is shown `sector-costume-light.png` and, for a human,
`gallery-v1.png`. An animal is never shown the gallery. The painter can copy the
person in the reference, so every later painting gets
its material directions in words (`MATERIALS` in `paint_portrait.py`). A wrong
character is painted again from the layout and the portrait alone, without the
refused sheet. A right character that does not fit the rig is repaired from its
own sheet. The worker log has one `painting-refused <number> <reason>` line for
every refused painting.

The check asks twice at most. A provider error or a malformed answer accepts the
painting, and the final review still decides.

Painted costumes keep the portrait's colors (`costume_palette.py`). The edit
prompt names the portrait's main colors. The returned sheet is then corrected
per hue family until, shrunk to world-sprite size, it carries the portrait's
saturation and brightness. A world sprite is about 36 pixels wide and its frames
are H.264 with half-resolution color, so an uncorrected sheet reads grey in the
world. The correction only adds color, it leaves fur, steel and outlines as
painted, and a failure keeps the paid painting unchanged. A job whose first edit
was billed before this step replays with its original prompt. For recognition, follow
[RECOGNITION.md](RECOGNITION.md): deploy the owner-approved pool ZIP, its complete
hash and a pinned vision model. The separate `shinobix-avatar-recognition`
secret supplies the scoped private R2 credentials. No session,
admin or database credentials belong in the worker. No production decoy pool is
approved yet.

After authorization and configuration, the installed Modal 1.6.3 CLI accepts:

```sh
python -m modal deploy --env shinobix-avatar-staging workers/avatar-model/modal_sprite_worker.py
```

This command builds/deploys the application and can incur provider costs. It was
not executed during local qualification. Record the deployed source commit,
environment, kit/movement hashes and pool/model pins before enabling admission.

The server needs the scoped private/public R2 configuration, moderation key,
Modal interpreter/environment and a server-owned reservation policy. The policy
holds one job's Modal cost while it runs, in the current UTC month; OpenAI spend is
guarded by the OpenAI account's own limit, not by the policy. There is no daily cap.
Display, creation and dispatch are independent flags. Missing configuration must
be handled without preventing login, travel or NPC display.

Roll out the game server before updating the Modal worker. The updated dispatcher
can publish both existing motion-only revisions and new revisions with a combat
WebP. Use the existing dispatch pause if you need to hold new finishes between
the two deployments.

Style A binds the combat sprite's WebP checksum to its stage receipt. Assembly
includes that WebP in the new public revision. Previously completed stages and
published revisions retain their original art.

The combat sprite is its own painting (`paint_battle_sprite.py`). The world
model is drawn to read at 73 pixels, so posing it for the battle board gave a
soft, stiff fighter. After the costume sheet is accepted, the costume call sends
one more image edit: the portrait for identity, the accepted sheet for the rest
of the outfit, and `battle-stance-reference.png` (one of the bundled fighters)
for stance, camera and finish. The result is refused unless it is one whole
figure on a transparent ground; a refused painting gets one repair, shown the
refused art and told what was wrong. It is then framed like a bundled fighter (384 px
canvas, figure on the 368 px line), moderated with the same check the server
runs on the sheet, mirrored if a vision check says it faces right, and saved as
WebP. It waits in the Modal Dict `shinobix-avatar-battle-sprites`, keyed by
asset and bound to the painted master, until style A publishes it; assembly then
drops the waiting copy, and an entry that is never collected expires after
seven days. The edit shares the costume call's single execution, so it is never
sent twice, and each edit's billing record joins that call's `edits`. Any failure, a
flagged sprite, or too little time left in the call leaves the job on the posed
world model (`battle_pose.py`), framed on the same canvas; the combat painting never fails a job. Deploy
the worker before or after the game server; neither depends on the other.

### Standalone online portrait trial

The standalone trial runs in `shinobix-avatar-staging` and returns a private
game package. It uses hosted compute, portrait reading and paid image editing.
It does not deploy the worker, publish art, spend a player's monthly slot or
run a paid recognition check. The full game server flow, final recognition,
publication and equip belong to the separate staging test below.

Use the matching intake and motion archives. When testing a candidate pair, set `SPRITE_WORKER_RELEASE_MANIFEST` to its verified manifest. If the staging OpenAI template was saved as `openai-secret`, set `SPRITE_TRIAL_PAINT_SECRET=openai-secret` for this trial. From the project root with the Modal client authenticated:

```sh
export SPRITE_INTAKE_ZIP=/path/to/intake.zip
export SPRITE_MOVEMENT_ZIP=/path/to/motion.zip
export SPRITE_WORKER_RELEASE_MANIFEST=/path/to/matching-worker-pins.json
python workers/avatar-model/modal_portrait_trial.py submit --portrait-motion /path/to/portrait.png /path/to/new-trial-directory
```

Use `--portrait-motion` for the complete portrait painter. It sends the
portrait to style A once, checks the final combat and Home files and skips
the legacy video. Start with the current images. Unset the
`SPRITE_TRIAL_READER_IMAGE_ID`, `SPRITE_TRIAL_MOTION_IMAGE_ID`,
`SPRITE_TRIAL_ASSEMBLY_IMAGE_ID` and `SPRITE_TRIAL_ASSEMBLY_COMBINER`
overrides. Omitting the switch retains the earlier three-style trial.

For an armed private trial, add `--combat-weapon sword` alongside
`--portrait-motion`. The other choices are `spear`, `axe`, `staff`,
`daggers` and `fan`. Omit the weapon flag for unarmed. Submission, rendering,
assembly and collection verify the same choice. The standalone trial has no
access to a player's medallions or monthly allowance.

The private motion trial reviews walking and running first, reserving the
initial edit for every other sheet. If the art budget or quality limit
prevents a full model, the trial can return accepted movement strips in
`incomplete-review/` for diagnosis. Check the direction, neck and head
in motion before accepting any visual result. These files have no model
manifest and cannot be equipped. A moderation or provider refusal never
returns this preview. Production jobs still require a complete package.

Submission records the hosted call ID in `submission.json`. The Modal job is detached and continues when the submitting computer disconnects. Image and rendering charges are incurred by the hosted stages. After the job finishes, retrieve and verify the exact returned objects with:

```sh
python workers/avatar-model/modal_portrait_trial.py collect /path/to/trial-directory
```

### Fresh-avatar acceptance in staging

1. Confirm the staging database, both buckets, art origin and Modal environment
   belong to the same isolated deployment. Keep creation disabled while checking
   private object access, public art and CDN purge. Record the source revision and
   worker, template, movement and recognition pins.
2. Set the approved trial reservations and enable creation for the staging
   Supporter. Use the owner's fresh portrait and submit through Profile. Confirm
   the request creates one monthly slot and one job. Close the client after
   submission and stop any local render workers for the unattended portion.
3. Reopen the account from a second browser. Verify the original job reaches
   the library and that the model can be equipped, seen by a nearby player and
   moved through the requested run styles. Start a fight and verify the battle board
   loads the WebP named by the equipped manifest and shows the guard from the
   Combat row of the package preview. Record elapsed time, recognition
   outcome, the equipped manifest hash and delivery checks on desktop and mobile.
4. Settle the provider statements against that job. Revoke the staging model
   after priming its public URLs, confirm the starter returns, and verify the
   public files, including the combat WebP, CDN variants and retained private fit
   have been erased. Keep the receipts and stage timings with the release evidence.

## Job execution and recovery

The server owns entitlement, monthly slots, job IDs and reservations. The worker
must not select a new design or change a source portrait on retry. Each style
and assembly call acknowledges its reserved identity before work. Final assembly
validates the requested styles and the complete delivery graph. Recognition uses
the delivered pixels and a persistent private R2 journal before a single paid
request. A matching passed receipt is required before public publication.

The portrait reader, style renderer and assemblers need outbound HTTPS for
Modal's private blob transport. A background `spawn()` call can use blob
storage for its portrait or fitted sheet on input and for its art on output.
Assembly also downloads the three finished style results. These functions
have no mounted application credentials. The game dispatcher verifies result
bindings before moving a job forward.

The three run styles render side by side. The dispatcher still walks A, B, C,
finish in order. Once the current style's call is known, it also starts every
style that is neither finished nor running, records those calls in the job's
`running` map and `providerCalls`, and adopts each one when the walk reaches it.
A style that fails is retried alone, and the others keep their renders. An
early start whose reply was lost keeps its attempt in `startingAt` until its
call is known, so a later retry cannot orphan a call it started, and the walk
waits for it (with the usual six-hour grace) instead of starting a second
render. An early start that errors is logged and skipped, so it never holds up
the style being polled. An early start cannot know the first style's movement
revision, so polls leave that check to the dispatcher: a style that finishes on
another revision (a worker redeploy mid-job) is rendered again, bound to the
job's revision.
`render_style` runs the three in one container, three inputs at a time, not in
three containers. The styles share their walking and standing frames, assembly
requires those to match byte for byte, and the leg renderer's output differs by
a few edge pixels between machines: a 2026-11-18 trial on three containers
rendered every style and then failed assembly with "Incompatible movement
banks". Keep it at one container unless that check is first made tolerant, or a
job's three styles are rendered inside one call. Every other step runs up to
`PARALLEL_JOBS` (3) machines, so several players' checks, paintings,
recognitions and assemblies run side by side; renders still go one job at a time. Ending a job does not stop
style calls already running, so one cancelled early can still bill up to three
renders, all recorded on the job.

Unknown submissions retain their original operation. Do not manually resubmit a
paint or recognition operation because a response was lost. Reconcile it from
its journal, provider call and billing records. Token usage is not a billing
statement. See the private accounting CLI and recovery rules in
`docs/sector-model-delivery.md`.

The monthly slot returns on a system failure; incurred costs stay reserved.
Player cancellation and moderator removal keep the slot used. Moderation fences
late completion by incrementing the account's authority revision. File cleanup
has its own durable pending record and must finish before reporting deletion as
complete.

## Private-file lifecycle

The server allocates an opaque, server-owned model identity in the character
save. Read tokens, jobs, finished assets and a durable private-file index bind
to that identity. Re-registering a deleted name cannot use the previous
account's tokens, jobs or equipment. Normal character saves cannot choose or
erase this identity; it is omitted from public and combat projections.

File references are recorded before uploads. A failed upload leaves its erasure
anchor intact. Shared content-addressed files remain available while any other
reference needs them. Erasure replaces unreferenced private bytes with a fresh
32-byte random marker and verifies the marker. Immutable uploads and marker
restoration use signed R2 preconditions; a delayed earlier upload or restoration
cannot overwrite a later marker. A new authorized upload can reuse the artwork.

`AVATAR_MODEL_CLEANUP_ENABLED=1` enables the independent minute scheduler. Each
tick holds a distributed lease, checks at most 100 rotating references and
attempts at most four erasures. It expires unused reads and handles cancelled,
failed, revoked and deleting-account references. Failures retain the index for
retry. Creation, dispatch and their kill switch do not disable this cleanup.
The last batch counters are in `avatar-model:private-cleanup-last`.

Interactive account deletion and guest reclamation fence the model identity,
cancel pending jobs, revoke assets, remove name-scoped slots/read receipts and
queue public erasure before account teardown. Definitely unclaimed jobs release
unused reservations atomically; dispatched jobs keep their billing evidence.
A failed fencing transaction retains account teardown's retry anchor.

After verified publication, the sweep retains only the final private fitted
descriptor and sheet for maintenance and releases the generation portrait copy
and superseded fits. Revocation or account deletion releases the final fit.

Full server reset fences avatar writes before it deletes player saves and
preserves the cleanup queues, account references and billing evidence. It also
erases private profile detail for removed accounts. A failed reset retains the
fence until an administrator retries and completes the reset.

These paths have local in-memory and mocked-R2 tests. Hosted bucket erasure
and retention of settled billing records remain part of release qualification.

## Revoked and discarded sprite cleanup

The same independent cleanup scheduler consumes `avatar-model:cleanup` after
moderator removal, dispatched-job failure/cancellation or account deletion.
Each queue entry binds the opaque account identity, exact asset and terminal
jobs. A late billing update does not discard the cleanup operation or its
provider receipts. Definitely unclaimed jobs have no worker journal to erase.

The game-side `cleanup_sprite.py` control script makes storage/cache requests,
not Modal function submissions. It creates and verifies an immutable revocation
marker in the player's public folder. Publishing and publication recovery
refuse that marker; publishing checks it before and after writes. Cleanup
enumerates the complete bounded folder, refuses foreign/unexpected keys,
checks every bulk-delete result, and verifies the folder is empty except for
the minimal marker. It never enumerates or deletes NPC/built-in art.

Cleanup redacts each bound private recognition journal with its conditional
write protocol. The image/challenge/provider-body content goes; the separate
minimal billing receipt remains for reconciliation. It then purges only the
avatar's directory from the CDN and verifies that public files have not
reappeared. Before the database operation can become complete, its private-file
references must also finish erasure (or release shared files still owned by
another reference). Any storage, authority, receipt or purge failure retains
the pending queue row and schedules a bounded exponential backoff. A publishing
operation gets a 15-minute settling window. The public pass advances one due
entry per leased tick and rotates past delayed entries. Private erasure has
its own bounded rotating pass.

The script uses Cloudflare's [prefix purge API](https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/)
so the same directory is purged across cached query-string variants. Configure
the exact art origin without path transforms or custom routing aliases; verify
this against the real zone during the hosted trial.

Required server configuration for this control path:

- `AVATAR_MODEL_CLEANUP_ENABLED=1` enables the minute scheduler independently
  of generation and dispatch.
- `AVATAR_MODEL_CLEANUP_PYTHON` optionally selects the SDK-only Python
  interpreter; otherwise it uses `AVATAR_MODEL_MODAL_PYTHON`.
- The existing separately scoped public/private R2 credentials need the
  corresponding read, list, write and delete permissions. Buckets stay distinct.
- `AVATAR_MODEL_CDN_ZONE_ID` names the art domain's Cloudflare zone.
- `AVATAR_MODEL_CDN_PURGE_TOKEN` is server-only, scoped to that zone's cache
  purge operation; it must never enter the client bundle or logs.
- `R2_PUBLIC_BASE` is the HTTPS art origin used by the game.

No real bucket or CDN erasure has been claimed from the offline tests. The
hosted acceptance must prime cached files, revoke the model, verify the fallback
for self/peers and confirm that old object URLs no longer deliver the removed
files. Permanent-marker and billing-record retention still needs the policy
and pruning work listed in the implementation handoff.

## Rollback

Stop admission first. For an emergency, set the kill switch. It pauses the
queue: no new paid stage starts and nothing publishes, and every pending job
keeps its monthly slot, reservations and provider call ID. Clearing the switch
resumes each job where it stopped. A paused job is not ended or refunded, so a
player can still cancel it, and an operator who wants the queue emptied must
end those jobs deliberately. Work already accepted by a provider can still be
billed. Preserve its job records and unresolved private journals.

After the queues are settled, disable dispatch if needed and redeploy the exact
previous source plus its verified archives and recognition pins. Never mix
movement releases or overwrite an existing public revision. Display can be
disabled independently to restore the existing portrait fallback. Confirm normal
login/travel and the expected library/job state before reopening generation.

Full release qualification still requires the hosted fresh-avatar test and the
requirements tracked in the implementation handoff; a local preview is not that
test. The old 808-pose runtime does not estimate the current complete package.
