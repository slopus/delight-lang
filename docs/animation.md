# Animation

Requirements 12 and 13 in [INPUTS.md](../INPUTS.md): animations run in the
renderer process, stay interactive, mix with gestures and each other, and are
always continuous.

## The problem

Renderer-process animations (Core Animation's render server, CSS/WAAPI
compositor animations, Android's RenderThread animators) are smooth because
they keep running when the app's threads are busy. But the app can't cheaply
read back where an element *is* right now, so the usual ways to interrupt
them jump: cancel the animation and the layer snaps to its model value; start
a new one from the model value and it starts from the wrong place with zero
velocity.

## The model: hosts know analytically where everything is

Every animated property is described by **curves the host can evaluate
itself**: a spring (mass 1, stiffness, damping, initial velocity) or a timing
curve with a duration, plus its start time. Springs have closed-form
solutions, so for any time `t` the host computes the presented value **and
velocity** without asking the renderer. The renderer runs the same curve; the
host only keeps the description.

Three rules make everything continuous (C0 in value, C1 in velocity):

1. **Retarget additively.** A new target while a property animates never
   cancels the running animation. The model value jumps to the new target,
   and an *additive* animation is added from `old target - new target` to `0`
   with the same curve family. The running animations keep playing and sum,
   so the presented value is unchanged at that instant and the velocity is the
   sum of the parts. (Core Animation: `additive = true`; WAAPI:
   `composite: "add"` on `transform`/`opacity`; Android: the host sums
   offsets.) Spent animations are pruned when they settle.
2. **Grabbing hands off value and velocity.** When a gesture grabs an
   animating element (dragging a row that is still moving), the host
   evaluates the summed presented value and velocity at `now`, removes the
   element's animations, sets the model to that value, and from then on the
   gesture writes the property directly on the main lane, once per frame. No
   jump, and the finger is attached exactly where the element was.
3. **Release hands velocity back.** When the gesture ends, the release
   velocity becomes the initial velocity of a spring to the settled target,
   which runs in the renderer again.

So control alternates between the renderer (free-running springs) and the
main lane (direct writes during a gesture), and every handover passes value
and velocity across.

## What runs where

| Work | Lane | Why |
|---|---|---|
| Running springs and curves | renderer process | survives busy threads |
| Drag, scroll and pinch tracking | main | one frame of latency at most, no hop |
| Deciding targets (state change, reorder) | app | ordinary single-threaded code |
| Layout of the new targets | background (UltraView) | off the main thread |

## In the language

- Layout changes animate by default for keyed items in lists: a row that
  moves, appears or disappears animates to its new frame with the app's
  default spring. `animate: none`, `animate: spring`, `animate: quick`,
  `animate: gentle` choose per element.
- Changing a property with `animate:` set (frame, opacity, scale, offset,
  colour) is always an additive retarget, never a cut.
- A `drag` binding writes `on main` state, and the element follows it
  directly; when it ends, the state's new value is reached with a spring that
  starts from the release velocity.
- Reordering a list during a drag moves the other rows with additive springs,
  while the dragged row stays under the finger.

## Testing continuity

Hosts keep the analytic model, so continuity is testable without a device:
drive a scripted sequence (animate, retarget mid-flight, grab, drag, release)
against a fake clock, sample the presented value every millisecond, and assert
that no step exceeds what the velocity allows and that velocity has no jump
at the handovers.
